// Server-side only: claim vouchers and the pilot allowlist, shared by /api/claim and /api/voucher.
// Never import this from a client component; it reads private keys from the environment.
import { isHex, type Address, type Hex } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { chain, contractAddress } from "./chain";

const claimVoucherTypes = {
  ClaimVoucher: [
    { name: "tokenId", type: "uint256" },
    { name: "claimant", type: "address" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

/** The voucher signer configured on this server (CLAIM_SIGNER_PRIVATE_KEY), or null. */
export function voucherSigner(): PrivateKeyAccount | null {
  const key = process.env.CLAIM_SIGNER_PRIVATE_KEY;
  if (!key || !isHex(key) || key.length !== 66) return null;
  return privateKeyToAccount(key);
}

export function signVoucher(
  signer: PrivateKeyAccount,
  voucher: { tokenId: bigint; claimant: Address; nonce: bigint; deadline: bigint },
): Promise<Hex> {
  return signer.signTypedData({
    domain: { name: "Lucky Token", version: "1", chainId: chain.id, verifyingContract: contractAddress! },
    types: claimVoucherTypes,
    primaryType: "ClaimVoucher",
    message: voucher,
  });
}

/**
 * Whether CLAIM_ALLOWLIST lets `claimant` in. "*" means anyone. An empty list means anyone only when
 * `openWhenEmpty` is set: free claims on an open site use that; vouchers never do (they exist to restrict).
 */
export function allowlisted(claimant: Address, openWhenEmpty: boolean): boolean {
  const list = (process.env.CLAIM_ALLOWLIST ?? "")
    .split(",")
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean);
  if (list.includes("*")) return true;
  if (list.length === 0) return openWhenEmpty;
  return list.includes(claimant.toLowerCase());
}

export const notOnListMessage = "Claims are open to invited pilot participants only. This wallet isn't on the list.";
