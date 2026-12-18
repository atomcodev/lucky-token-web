import { chain, contractAddress } from "./chain";

/** The contract's EIP-712 domain. Wallets show the name and network when asking for a signature. */
export function eip712Domain() {
  return {
    name: "Lucky Token",
    version: "1",
    chainId: chain.id,
    verifyingContract: contractAddress!,
  } as const;
}

/** Signed by someone claiming for free; the site's relayer submits it and pays the gas. */
export const claimRequestTypes = {
  ClaimRequest: [
    { name: "tokenId", type: "uint256" },
    { name: "claimant", type: "address" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

/** Signed by the recipient of a gift link. It includes the blessing, so their wallet shows what they accept. */
export const passAcceptanceTypes = {
  PassAcceptance: [
    { name: "tokenId", type: "uint256" },
    { name: "offerId", type: "uint256" },
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "blessing", type: "string" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

/** Signed in the recipient's browser by the gift link's one-time key: proves they have the link. */
export const passLinkTypes = {
  PassLink: [
    { name: "offerId", type: "uint256" },
    { name: "to", type: "address" },
  ],
} as const;
