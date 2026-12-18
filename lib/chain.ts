import { anvil, bsc, bscTestnet } from "viem/chains";
import { getAddress, type Address, type Chain } from "viem";

const chains = { anvil, bscTestnet, bsc } as const satisfies Record<string, Chain>;
type ChainKey = keyof typeof chains;

const chainKey = (process.env.NEXT_PUBLIC_CHAIN ?? "anvil") as ChainKey;
if (!(chainKey in chains)) {
  throw new Error(`NEXT_PUBLIC_CHAIN must be one of ${Object.keys(chains).join(", ")}`);
}

export const chain: Chain = chains[chainKey];

const rawAddress = process.env.NEXT_PUBLIC_CONTRACT_ADDRESS;
export const contractAddress: Address | undefined = rawAddress ? getAddress(rawAddress) : undefined;

export const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL || chain.rpcUrls.default.http[0];
