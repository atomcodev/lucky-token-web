import { NextResponse } from "next/server";
import { createPublicClient, getAddress, http, isAddress } from "viem";
import { luckyAbi } from "@/lib/abi";
import { chain, contractAddress, rpcUrl } from "@/lib/chain";
import { humanCheckFails } from "@/lib/human";
import { knownClientIp } from "@/lib/relay";
import { allowlisted, notOnListMessage, signVoucher, voucherSigner } from "@/lib/voucher";

/**
 * Issues claim vouchers when the contract restricts claims (claimSigner is set).
 * A voucher is only usable by the wallet it names, for one charm, for 10 minutes,
 * and only until that charm is next reassigned.
 *
 * This is the place to add pilot rules: the allowlist below, the human check (its token comes in the
 * X-Human-Check header; see lib/human.ts), rate limits, etc.
 * Vouchers exist to restrict claims, so this fails closed: CLAIM_ALLOWLIST must list wallets, or be "*"
 * to sign for anyone.
 */
export const dynamic = "force-dynamic";

const VOUCHER_TTL_SECONDS = 600;

export async function GET(req: Request) {
  const account = voucherSigner();
  if (!account || !contractAddress) {
    return NextResponse.json({ error: "Claim vouchers aren't enabled on this site." }, { status: 404 });
  }

  const params = new URL(req.url).searchParams;
  const id = Number(params.get("id"));
  const rawAddress = params.get("address") ?? "";
  if (!Number.isInteger(id) || id < 1 || !isAddress(rawAddress)) {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const claimant = getAddress(rawAddress);

  if (!allowlisted(claimant, false)) {
    return NextResponse.json({ error: notOnListMessage }, { status: 403 });
  }
  const notHuman = await humanCheckFails(req.headers.get("x-human-check"), knownClientIp(req));
  if (notHuman) return notHuman;

  const client = createPublicClient({ chain, transport: http(rpcUrl) });
  let nonce: bigint, signer: `0x${string}`, block: { timestamp: bigint };
  try {
    [nonce, signer, block] = await Promise.all([
      client.readContract({ address: contractAddress, abi: luckyAbi, functionName: "nonceOf", args: [BigInt(id)] }),
      client.readContract({ address: contractAddress, abi: luckyAbi, functionName: "claimSigner" }),
      client.getBlock(),
    ]);
  } catch {
    return NextResponse.json({ error: "That charm doesn't exist, or the network can't be reached." }, { status: 400 });
  }
  if (signer !== account.address) {
    return NextResponse.json({ error: "Voucher signer doesn't match the contract's claimSigner." }, { status: 500 });
  }

  // Use chain time, not server time: the contract checks the deadline against block.timestamp.
  const deadline = Number(block.timestamp) + VOUCHER_TTL_SECONDS;
  const voucher = await signVoucher(account, { tokenId: BigInt(id), claimant, nonce, deadline: BigInt(deadline) });

  return NextResponse.json({ deadline, voucher });
}
