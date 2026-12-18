import { NextResponse } from "next/server";
import { getAddress, hashTypedData, isAddress, isHex, zeroAddress, type Hex } from "viem";
import { luckyAbi } from "@/lib/abi";
import { contractAddress } from "@/lib/chain";
import { claimRequestTypes, eip712Domain } from "@/lib/eip712";
import { humanCheckFails, humanCheckStatus } from "@/lib/human";
import { knownClientIp, publicClient, relay, relayerAccount, revertName, tooManyAttempts } from "@/lib/relay";
import { allowlisted, notOnListMessage, signVoucher, voucherSigner } from "@/lib/voucher";

/**
 * Free claims. The claimant signs a ClaimRequest in their wallet (no gas); this server submits
 * claimFor() from the relayer wallet and pays the gas. The relayer must be allowed on the contract
 * (setRelayer). This is where pilot rules live: the allowlist here, and the limits in lib/relay.ts.
 *
 * Server-only settings (and the relayer's, in lib/relay.ts):
 *   CLAIM_ALLOWLIST      comma-separated wallets allowed to claim, or * / empty for anyone. While the
 *                        contract requires vouchers, an empty list lets nobody in (use * for anyone).
 *   CLAIM_SIGNER_PRIVATE_KEY  needed while the contract requires vouchers: the server signs one per claim
 *   TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY  the human check every claim passes first (lib/human.ts)
 */
export const dynamic = "force-dynamic";

/** A normal free claim uses about 283k gas. Refuse wallets (e.g. odd smart-contract wallets) that need far more. */
const MAX_CLAIM_GAS = 450_000n;

/**
 * Tells the site whether free claims are available, and the human check's public site key while the check is on.
 * Also names the wallet that pays for claims (the relayer) and the wallet that signs claim vouchers (the signer), if
 * this site has them. Both addresses are public anyway (sponsored transactions come from one; the contract stores
 * the other); the owner's page (/admin) uses them.
 */
export async function GET() {
  const account = relayerAccount();
  const signer = voucherSigner()?.address;
  const human = humanCheckStatus();
  if (!account) return NextResponse.json({ enabled: false, signer, ...human });
  try {
    const allowed = await publicClient().readContract({
      address: contractAddress!,
      abi: luckyAbi,
      functionName: "isRelayer",
      args: [account.address],
    });
    return NextResponse.json({ enabled: allowed, relayer: account.address, signer, ...human });
  } catch {
    return NextResponse.json({ enabled: false, relayer: account.address, signer, ...human });
  }
}

export async function POST(req: Request) {
  if (!relayerAccount()) {
    return NextResponse.json({ error: "Free claims aren't enabled on this site." }, { status: 404 });
  }
  const tooMany = tooManyAttempts(req);
  if (tooMany) return tooMany;

  let body: { tokenId?: unknown; claimant?: unknown; deadline?: unknown; signature?: unknown; humanCheck?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const tokenId = Number(body.tokenId);
  const deadline = Number(body.deadline);
  const claimantRaw = String(body.claimant ?? "");
  const signature = String(body.signature ?? "");
  if (
    !Number.isInteger(tokenId) ||
    tokenId < 1 ||
    !Number.isInteger(deadline) ||
    !isAddress(claimantRaw) ||
    !isHex(signature)
  ) {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const claimant = getAddress(claimantRaw);
  if (!allowlisted(claimant, true)) {
    return NextResponse.json({ error: notOnListMessage }, { status: 403 });
  }
  const notHuman = await humanCheckFails(body.humanCheck, knownClientIp(req));
  if (notHuman) return notHuman;

  // While the contract requires vouchers, sponsored claims need one too: sign it here, for listed wallets only.
  let voucher: Hex = "0x";
  let digest: Hex;
  try {
    const pub = publicClient();
    const [claimSigner, nonce] = await Promise.all([
      pub.readContract({ address: contractAddress!, abi: luckyAbi, functionName: "claimSigner" }),
      pub.readContract({ address: contractAddress!, abi: luckyAbi, functionName: "nonceOf", args: [BigInt(tokenId)] }),
    ]);
    // What the claimant signed; relay() sponsors it only if their own key signed it.
    digest = hashTypedData({
      domain: eip712Domain(),
      types: claimRequestTypes,
      primaryType: "ClaimRequest",
      message: { tokenId: BigInt(tokenId), claimant, nonce, deadline: BigInt(deadline) },
    });
    if (claimSigner !== zeroAddress) {
      const signer = voucherSigner();
      if (!signer || signer.address !== claimSigner) {
        return NextResponse.json({ error: "Free claims are paused while the pilot list is being set up." }, { status: 503 });
      }
      if (!allowlisted(claimant, false)) {
        return NextResponse.json({ error: notOnListMessage }, { status: 403 });
      }
      voucher = await signVoucher(signer, { tokenId: BigInt(tokenId), claimant, nonce, deadline: BigInt(deadline) });
    }
  } catch (e) {
    const errorName = revertName(e);
    return NextResponse.json(
      { errorName, error: errorName ? undefined : "This claim can't go through right now." },
      { status: 400 },
    );
  }

  return relay(
    req,
    { functionName: "claimFor", args: [BigInt(tokenId), claimant, BigInt(deadline), signature as Hex, voucher] },
    {
      keys: [`charm:${tokenId}`, `wallet:${claimant}`],
      wallet: claimant,
      signed: { digest, signature: signature as Hex },
      maxGas: MAX_CLAIM_GAS,
      what: "claim",
    },
  );
}
