import { NextResponse } from "next/server";
import { getAddress, hashTypedData, isAddress, isHex, type Hex } from "viem";
import { luckyAbi } from "@/lib/abi";
import { contractAddress } from "@/lib/chain";
import { eip712Domain, passAcceptanceTypes } from "@/lib/eip712";
import { publicClient, relay, relayerAccount, tooManyAttempts } from "@/lib/relay";

/**
 * Free gift acceptance. The recipient signs a PassAcceptance in their wallet (no gas) and their browser
 * signs with the gift link's key; this server submits acceptPass() from the relayer wallet and pays the
 * gas. The sender already paid the service fee when making the link. Anyone may submit acceptPass, so
 * the relayer needs no role on the contract. Limits are shared with free claims (lib/relay.ts).
 */
export const dynamic = "force-dynamic";

/** A normal acceptance uses about 250k gas. Refuse wallets (e.g. odd smart-contract wallets) that need far more. */
const MAX_ACCEPT_GAS = 450_000n;

/** Tells the site whether accepting gift links is free here. */
export async function GET() {
  return NextResponse.json({ enabled: !!relayerAccount() });
}

export async function POST(req: Request) {
  if (!relayerAccount()) {
    return NextResponse.json({ error: "Free acceptances aren't enabled on this site." }, { status: 404 });
  }
  const tooMany = tooManyAttempts(req);
  if (tooMany) return tooMany;

  let body: { offerId?: unknown; to?: unknown; deadline?: unknown; signature?: unknown; linkSignature?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const offerId = Number(body.offerId);
  const deadline = Number(body.deadline);
  const toRaw = String(body.to ?? "");
  const signature = String(body.signature ?? "");
  const linkSignature = String(body.linkSignature ?? "");
  if (
    !Number.isInteger(offerId) ||
    offerId < 1 ||
    !Number.isInteger(deadline) ||
    !isAddress(toRaw) ||
    !isHex(signature) ||
    !isHex(linkSignature)
  ) {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const to = getAddress(toRaw);

  // Lock the charm as well as the offer, so a claim and an acceptance of the same charm can't race.
  let tokenId: bigint;
  let digest: Hex;
  try {
    const offer = await publicClient().readContract({
      address: contractAddress!,
      abi: luckyAbi,
      functionName: "offer",
      args: [BigInt(offerId)],
    });
    tokenId = offer.tokenId;
    // What the recipient signed; relay() sponsors it only if their own key signed it.
    digest = hashTypedData({
      domain: eip712Domain(),
      types: passAcceptanceTypes,
      primaryType: "PassAcceptance",
      message: {
        tokenId,
        offerId: BigInt(offerId),
        from: offer.from,
        to,
        blessing: offer.blessing,
        deadline: BigInt(deadline),
      },
    });
  } catch {
    return NextResponse.json({ error: "This acceptance can't go through right now." }, { status: 400 });
  }

  return relay(
    req,
    { functionName: "acceptPass", args: [BigInt(offerId), to, BigInt(deadline), signature as Hex, linkSignature as Hex] },
    {
      keys: [`offer:${offerId}`, `charm:${tokenId}`, `wallet:${to}`],
      wallet: to,
      signed: { digest, signature: signature as Hex },
      maxGas: MAX_ACCEPT_GAS,
      what: "acceptance",
    },
  );
}
