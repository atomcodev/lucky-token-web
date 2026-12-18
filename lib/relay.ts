import { NextResponse } from "next/server";
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  http,
  isHex,
  recoverAddress,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { luckyAbi } from "./abi";
import { chain, contractAddress, rpcUrl } from "./chain";

/**
 * The relayer: a server wallet that submits transactions people signed for free (claims and gift
 * acceptances) and pays their gas. Its limits are shared, so one budget caps what it can spend.
 *
 * Server-only settings:
 *   RELAYER_PRIVATE_KEY  key of the relayer wallet (keep it funded with a little BNB)
 *   CLAIM_RATE_LIMIT     free transactions per IP address and per wallet per hour (default 10)
 *   CLAIM_GLOBAL_LIMIT   free transactions per hour across everyone (default 100); caps relayer spending
 *   CLIENT_IP_HEADER     header holding the visitor's IP, set by your proxy or host (default
 *                        x-forwarded-for, last entry). Without a proxy in front, any visitor can fake it,
 *                        so the per-IP limit only works behind one; the global limit always works.
 *
 * Only signatures made with the wallet's own key are sponsored. The contract checks those without running
 * any wallet code, so the dry run predicts the real transaction. A smart-contract wallet's signature
 * would run that wallet's code, which could pass the dry run and fail on-chain, so those wallets act
 * themselves and pay their own gas. A sponsored transaction that still fails (someone changed the state in
 * between) counts against the wallet, IP address, charm and offer; two in a day stops sponsoring them.
 *
 * The limits live in this server's memory: run one server process, or move them to a shared store
 * (for example Redis) before running several.
 */

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const rateLimit = Number(process.env.CLAIM_RATE_LIMIT || 10);
const globalLimit = Number(process.env.CLAIM_GLOBAL_LIMIT || 100);
const ipHeader = (process.env.CLIENT_IP_HEADER || "x-forwarded-for").toLowerCase();
const attempts = new Map<string, number[]>();
const strikes = new Map<string, number[]>();
/** Requests per IP per hour that may reach the RPC at all, counted before any dry run. */
const tryLimit = rateLimit * 6;
/** Charms, offers and wallets with a sponsored transaction on its way, so concurrent requests can't make the relayer pay for reverts. */
const inFlight = new Set<string>();

export function relayerAccount() {
  const key = process.env.RELAYER_PRIVATE_KEY;
  if (!key || !isHex(key) || key.length !== 66 || !contractAddress) return null;
  return privateKeyToAccount(key);
}

export const publicClient = () => createPublicClient({ chain, transport: http(rpcUrl) });

/** True if `key` has used up its hourly allowance; otherwise records this attempt. */
function limited(key: string, limit = rateLimit) {
  const now = Date.now();
  const recent = (attempts.get(key) ?? []).filter((t) => now - t < HOUR_MS);
  if (recent.length >= limit) return true;
  recent.push(now);
  attempts.set(key, recent);
  if (attempts.size > 50_000) {
    for (const [k, times] of attempts) if (times.every((t) => now - t >= HOUR_MS)) attempts.delete(k);
  }
  return false;
}

/** Records a failed sponsored transaction against each key. */
function strike(keys: string[]) {
  const now = Date.now();
  for (const k of keys) strikes.set(k, [...(strikes.get(k) ?? []).filter((t) => now - t < DAY_MS), now]);
}

/** True if any key had two sponsored transactions fail in the last day. */
function struckOut(keys: string[]) {
  const now = Date.now();
  return keys.some((k) => (strikes.get(k) ?? []).filter((t) => now - t < DAY_MS).length >= 2);
}

/**
 * Call first in a sponsoring endpoint, before any RPC call: caps how many requests one IP address can make
 * the server look up, so nobody can spend the site's RPC quota for free.
 */
export function tooManyAttempts(req: Request): NextResponse | null {
  if (!limited(`try:${clientIp(req)}`, tryLimit)) return null;
  return NextResponse.json({ error: "Too many requests for now. Try again in an hour." }, { status: 429 });
}

/**
 * The visitor's IP as reported by the proxy in front of this server. For x-forwarded-for the last entry
 * is the one the nearest proxy added; earlier entries come from the visitor and can be anything.
 */
export function clientIp(req: Request) {
  const value = req.headers.get(ipHeader);
  if (!value) return "unknown";
  const parts = value.split(",").map((p) => p.trim()).filter(Boolean);
  return parts[parts.length - 1] ?? "unknown";
}

/** The visitor's IP for the human check, or null when this server can't tell. */
export function knownClientIp(req: Request) {
  const ip = clientIp(req);
  return ip === "unknown" ? null : ip;
}

// Send one transaction at a time so the relayer's nonces never collide.
let sendQueue: Promise<unknown> = Promise.resolve();
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = sendQueue.then(fn, fn);
  sendQueue = run.catch(() => undefined);
  return run;
}

export function revertName(e: unknown) {
  if (!(e instanceof BaseError)) return undefined;
  const revert = e.walk((x) => x instanceof ContractFunctionRevertedError);
  return revert instanceof ContractFunctionRevertedError ? revert.data?.errorName : undefined;
}

export function busy(keys: string[]) {
  return keys.some((k) => inFlight.has(k));
}

type Call =
  | { functionName: "claimFor"; args: readonly [bigint, `0x${string}`, bigint, Hex, Hex] }
  | { functionName: "acceptPass"; args: readonly [bigint, `0x${string}`, bigint, Hex, Hex] };

/**
 * Dry-runs a sponsored call, applies the gas cap and rate limits, then sends it and waits for the receipt.
 * `keys` name what the call touches (charm, offer, wallet); `wallet` is the one the per-wallet limit counts.
 * `signed` is the wallet's signature and the EIP-712 digest it must have signed with its own key.
 * Responses with `selfPay: true` mean the user can still do it from their wallet and pay the gas.
 */
export async function relay(
  req: Request,
  call: Call,
  {
    keys,
    wallet,
    signed,
    maxGas,
    what,
  }: { keys: string[]; wallet: Address; signed: { digest: Hex; signature: Hex }; maxGas: bigint; what: string },
): Promise<NextResponse> {
  const account = relayerAccount();
  if (!account) return NextResponse.json({ error: `Free ${what}s aren't enabled on this site.` }, { status: 404 });
  const busyMessage = `A ${what} for this charm or wallet is already on its way. Try again in a few seconds.`;
  if (busy(keys)) return NextResponse.json({ error: busyMessage }, { status: 409 });
  const ipKey = `ip:${clientIp(req)}`;
  if (struckOut([...keys, ipKey])) {
    return NextResponse.json(
      { selfPay: true, error: `This free ${what} isn't available right now. You can still do it and pay the gas yourself.` },
      { status: 429 },
    );
  }

  const pub = publicClient();
  const request = { address: contractAddress!, abi: luckyAbi, account, ...call } as const;
  let gas: bigint;
  try {
    // Dry run first: a request that would fail costs the relayer nothing.
    await pub.simulateContract(request);
    gas = await pub.estimateContractGas(request);
  } catch (e) {
    const errorName = revertName(e);
    return NextResponse.json(
      { errorName, error: errorName ? undefined : `This ${what} can't go through right now.` },
      { status: 400 },
    );
  }
  if (gas > maxGas) {
    return NextResponse.json(
      { selfPay: true, error: `Free ${what}s don't support this kind of wallet. You can still do it and pay the gas yourself.` },
      { status: 400 },
    );
  }

  // Sponsor only signatures from the wallet's own key; see the note at the top of this file. The dry run
  // passed, so a signature that isn't from the key was accepted as a smart-contract wallet's (ERC-1271).
  let signer: Address | undefined;
  try {
    signer = await recoverAddress({ hash: signed.digest, signature: signed.signature });
  } catch {
    signer = undefined;
  }
  if (signer !== wallet) {
    return NextResponse.json(
      {
        selfPay: true,
        error: `Free ${what}s work with ordinary wallets. From a smart-contract wallet, do it yourself and pay the gas.`,
      },
      { status: 400 },
    );
  }

  // Checked again after the dry run's await, which another request for the same charm may have overlapped.
  if (busy(keys)) return NextResponse.json({ error: busyMessage }, { status: 409 });
  if (limited(ipKey) || limited(`wallet:${wallet}`)) {
    return NextResponse.json({ error: `Too many free ${what}s for now. Try again in an hour.` }, { status: 429 });
  }
  if (limited("global", globalLimit)) {
    return NextResponse.json({ error: `Free ${what}s are busy right now. Try again later.` }, { status: 429 });
  }

  for (const k of keys) inFlight.add(k);
  try {
    const walletClient = createWalletClient({ account, chain, transport: http(rpcUrl) });
    // Use the network's quoted gas price; EIP-1559 estimates on BSC can come out too low to be mined.
    const gasPrice = await pub.getGasPrice();
    const hash = await enqueue(() =>
      walletClient.writeContract({ ...request, type: "legacy", gasPrice, gas: (gas * 12n) / 10n }),
    );
    const receipt = await pub.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") {
      strike([...keys, ipKey]);
      return NextResponse.json({ error: `The ${what} transaction failed.`, hash }, { status: 500 });
    }
    return NextResponse.json({ hash });
  } catch (e) {
    const message = e instanceof BaseError ? e.shortMessage : `The relayer couldn't send the ${what}.`;
    console.error(`${what} relay failed:`, e);
    return NextResponse.json({ error: message }, { status: 502 });
  } finally {
    for (const k of keys) inFlight.delete(k);
  }
}
