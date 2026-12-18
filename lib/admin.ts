"use client";

// What the owner's page (/admin) reads: who owns the contract, what the owner can change and within which limits
// (read from the contract itself, so the page can't drift from it), the fees waiting to be withdrawn, and the
// wallet that pays for free claims (the relayer) with its balance.

import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";
import { zeroAddress, type Address, type PublicClient } from "viem";
import { luckyAbi } from "./abi";
import { contractAddress } from "./chain";

/** Gas a free claim uses (about 283k, see app/api/claim); accepting a gift uses less. For "about N left". */
export const SPONSORED_GAS = 283_000n;
/** Charms minted per transaction. Each costs about 26k gas, so a batch of 250 is about 6.5M. */
export const MINT_BATCH = 250;
export const MINT_GAS_EACH = 26_000;
/** Below this many free claims' worth of gas, the relayer's balance shows as running low. */
export const RELAYER_LOW = 50n;

export type AdminState = {
  owner: Address;
  /** Set while ownership is being handed over, until the new owner accepts. Otherwise the zero address. */
  pendingOwner: Address;
  feeCap: bigint;
  /** Collected fees the owner can take out. */
  withdrawable: bigint;
  /** Fees of open gift links and refunds not yet collected: they belong to senders and stay in the contract. */
  held: bigint;
  limits: { minPeriod: number; maxPeriod: number; maxCooldown: number; maxClaimLimit: number };
  /** The wallet this site uses to pay for free claims, if it has one. */
  relayer: { address: Address; allowed: boolean; balance: bigint } | null;
  /** The wallet this site signs claim vouchers with, if it has one. */
  siteSigner: Address | null;
  /** Whether claims through this site start with a human check: on, off, or only half set up (claims refused). */
  humanCheck: "on" | "off" | "broken";
  gasPrice: bigint;
};

export function useAdminState() {
  const client = usePublicClient() as PublicClient | undefined;
  return useQuery({
    queryKey: ["admin"],
    enabled: !!client && !!contractAddress,
    refetchInterval: 30_000,
    queryFn: async (): Promise<AdminState> => {
      const c = { address: contractAddress!, abi: luckyAbi } as const;
      const read = <T,>(functionName: string, args?: readonly unknown[]) =>
        client!.readContract({ ...c, functionName: functionName as never, args: args as never }) as Promise<T>;
      const status = (await fetch("/api/claim")
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({}))) as { relayer?: Address; signer?: Address; humanCheck?: string; humanCheckBroken?: boolean };
      const [owner, pendingOwner, feeCap, withdrawable, held, minPeriod, maxPeriod, maxCooldown, maxClaimLimit, gasPrice] =
        await Promise.all([
          read<Address>("owner"),
          read<Address>("pendingOwner"),
          read<bigint>("feeCap"),
          read<bigint>("withdrawableFees"),
          read<bigint>("heldForSenders"),
          read<bigint>("MIN_GUARDIAN_PERIOD"),
          read<bigint>("MAX_GUARDIAN_PERIOD"),
          read<bigint>("MAX_RECLAIM_COOLDOWN"),
          read<number>("MAX_CLAIM_LIMIT"),
          client!.getGasPrice(),
        ]);
      const relayer = status.relayer
        ? {
            address: status.relayer,
            allowed: await read<boolean>("isRelayer", [status.relayer]),
            balance: await client!.getBalance({ address: status.relayer }),
          }
        : null;
      return {
        owner,
        pendingOwner,
        feeCap,
        withdrawable,
        held,
        limits: {
          minPeriod: Number(minPeriod),
          maxPeriod: Number(maxPeriod),
          maxCooldown: Number(maxCooldown),
          maxClaimLimit: Number(maxClaimLimit),
        },
        relayer,
        siteSigner: status.signer ?? null,
        humanCheck: status.humanCheck ? "on" : status.humanCheckBroken ? "broken" : "off",
        gasPrice,
      };
    },
  });
}

/** About how many free claims the relayer's balance still pays for, at today's gas price. */
export function claimsLeft(balance: bigint, gasPrice: bigint) {
  const each = SPONSORED_GAS * (gasPrice > 0n ? gasPrice : 1n);
  return balance / each;
}

export const sameAddress = (a: string | undefined, b: string | undefined) =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase();

export const isZero = (a: Address) => a === zeroAddress;
