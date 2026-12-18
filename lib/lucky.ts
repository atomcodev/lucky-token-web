"use client";

import { useEffect, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";
import {
  BaseError,
  ContractFunctionRevertedError,
  erc20Abi,
  formatUnits,
  zeroAddress,
  type Address,
  type PublicClient,
} from "viem";
import { luckyAbi } from "./abi";
import { chain, contractAddress } from "./chain";

export type Charm = {
  id: number;
  guardian: Address;
  expiresAt: number; // unix seconds
  journeyCount: number;
  nonce: bigint;
  offerId: number; // the guardian's open gift link offer, or 0
};

export type Settings = {
  totalMinted: number;
  maxSupply: number;
  passFee: bigint;
  feeToken: Address;
  guardianPeriod: number;
  reclaimCooldown: number;
  claimLimit: number;
  claimSigner: Address;
  paused: boolean;
  fee: { symbol: string; decimals: number; native: boolean };
};

const lucky = () => {
  if (!contractAddress) throw new Error("NEXT_PUBLIC_CONTRACT_ADDRESS is not set");
  return { address: contractAddress, abi: luckyAbi } as const;
};

function useClient(): PublicClient {
  const client = usePublicClient();
  if (!client) throw new Error("No RPC client for the configured chain");
  return client as PublicClient;
}

// ------------------------------------------------------------------------------ reads

export function useSettings() {
  const client = useClient();
  return useQuery({
    queryKey: ["settings"],
    enabled: !!contractAddress,
    queryFn: async (): Promise<Settings> => {
      const c = lucky();
      const read = <T,>(functionName: string) =>
        client.readContract({ ...c, functionName: functionName as never }) as Promise<T>;
      const [totalMinted, maxSupply, passFee, feeToken, guardianPeriod, reclaimCooldown, claimLimit, claimSigner, paused] =
        await Promise.all([
          read<bigint>("totalMinted"),
          read<bigint>("maxSupply"),
          read<bigint>("passFee"),
          read<Address>("feeToken"),
          read<bigint>("guardianPeriod"),
          read<bigint>("reclaimCooldown"),
          read<number>("claimLimit"),
          read<Address>("claimSigner"),
          read<boolean>("paused"),
        ]);
      const native = feeToken === zeroAddress;
      const fee = native
        ? { symbol: chain.nativeCurrency.symbol, decimals: chain.nativeCurrency.decimals, native }
        : {
            symbol: await client.readContract({ address: feeToken, abi: erc20Abi, functionName: "symbol" }),
            decimals: await client.readContract({ address: feeToken, abi: erc20Abi, functionName: "decimals" }),
            native,
          };
      return {
        totalMinted: Number(totalMinted),
        maxSupply: Number(maxSupply),
        passFee,
        feeToken,
        guardianPeriod: Number(guardianPeriod),
        reclaimCooldown: Number(reclaimCooldown),
        claimLimit: Number(claimLimit),
        claimSigner,
        paused,
        fee,
      };
    },
  });
}

const PAGE = 250;

/** Every charm, read in pages of 250 (the RPC client batches them into a few requests). */
async function readCharms(client: PublicClient, total: number): Promise<Charm[]> {
  const pages: Promise<readonly RawCharm[]>[] = [];
  for (let from = 1; from <= total; from += PAGE) {
    pages.push(client.readContract({ ...lucky(), functionName: "charmsInRange", args: [BigInt(from), BigInt(PAGE)] }));
  }
  const results = await Promise.all(pages);
  return results.flat().map((raw, i) => toCharm(i + 1, raw));
}

export function useCharms(total: number | undefined) {
  const client = useClient();
  return useQuery({
    queryKey: ["charms", total],
    enabled: !!contractAddress && total !== undefined,
    refetchInterval: 15_000,
    queryFn: () => readCharms(client, total ?? 0),
  });
}

/** A charm that's free to claim, picked at random (so people choosing at the same moment rarely pick the same one). */
export function randomFreeCharm(charms: Charm[], now: number, except?: number) {
  const pool = charms.filter((c) => !isActive(c, now) && c.id !== except);
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
}

/** Finds a random free charm when asked, reading the charms only then (or reusing them if the home screen has). */
export function useFindFreeCharm(total: number | undefined) {
  const client = useClient();
  const queryClient = useQueryClient();
  return async (except?: number) => {
    if (!total) return null;
    const charms = await queryClient.fetchQuery({
      queryKey: ["charms", total],
      queryFn: () => readCharms(client, total),
      staleTime: 10_000,
    });
    return randomFreeCharm(charms, Date.now() / 1000, except);
  };
}

export function useCharm(id: number) {
  const client = useClient();
  return useQuery({
    queryKey: ["charm", id],
    enabled: !!contractAddress && id > 0,
    refetchInterval: 10_000,
    queryFn: async () => toCharm(id, await client.readContract({ ...lucky(), functionName: "charm", args: [BigInt(id)] })),
  });
}

export function useClaimableAt(id: number, account: Address | undefined) {
  const client = useClient();
  return useQuery({
    queryKey: ["claimableAt", id, account],
    enabled: !!contractAddress && !!account,
    queryFn: async () =>
      Number(await client.readContract({ ...lucky(), functionName: "claimableAt", args: [BigInt(id), account!] })),
  });
}

type RawCharm = { guardian: Address; expiresAt: bigint; journeyCount: number; nonce: bigint; offerId: number };

function toCharm(id: number, raw: RawCharm): Charm {
  return {
    id,
    guardian: raw.guardian,
    expiresAt: Number(raw.expiresAt),
    journeyCount: Number(raw.journeyCount),
    nonce: raw.nonce,
    offerId: Number(raw.offerId),
  };
}

// ------------------------------------------------------------------------------ gift offers

export const OfferStatus = { None: 0, Open: 1, Accepted: 2, Cancelled: 3 } as const;

export type Offer = {
  id: number;
  from: Address;
  tokenId: number;
  status: number;
  linkKey: Address;
  fee: bigint;
  blessing: string;
};

async function readOffer(client: PublicClient, id: number): Promise<Offer> {
  const o = await client.readContract({ ...lucky(), functionName: "offer", args: [BigInt(id)] });
  return {
    id,
    from: o.from,
    tokenId: Number(o.tokenId),
    status: o.status,
    linkKey: o.linkKey,
    fee: o.fee,
    blessing: o.blessing,
  };
}

export function useOffer(id: number) {
  const client = useClient();
  return useQuery({
    queryKey: ["offer", id],
    enabled: !!contractAddress && id > 0,
    refetchInterval: 10_000,
    queryFn: () => readOffer(client, id),
  });
}

/** Fees refunded to this account (from gift links nobody accepted) waiting to be collected. */
export function useRefund(account: Address | undefined) {
  const client = useClient();
  return useQuery({
    queryKey: ["refund", account],
    enabled: !!contractAddress && !!account,
    refetchInterval: 30_000,
    queryFn: () => client.readContract({ ...lucky(), functionName: "refundOf", args: [account!] }),
  });
}

// ------------------------------------------------------------------------------ history

/** One stop on a charm's journey. Stops reached through a gift link carry the sender and their blessing. */
export type Stop = { guardian: Address; startedAt: number; offer: Offer | null };
export type Visit = { tokenId: number; startedAt: number; passed: boolean };

const HISTORY_PAGE = 200n;

/** A charm's journey with its blessings, oldest first, read straight from the contract (no log queries needed). */
export function useCharmHistory(id: number, journeyCount: number | undefined) {
  const client = useClient();
  return useQuery({
    queryKey: ["history", id, journeyCount],
    enabled: !!contractAddress && id > 0 && journeyCount !== undefined,
    queryFn: async (): Promise<Stop[]> => {
      const pages = [];
      for (let offset = 0n; offset < BigInt(journeyCount ?? 0); offset += HISTORY_PAGE) {
        pages.push(
          client.readContract({ ...lucky(), functionName: "journey", args: [BigInt(id), offset, HISTORY_PAGE] }),
        );
      }
      const stops = (await Promise.all(pages)).flat();
      // The RPC client batches these reads into a few requests.
      const offers = await Promise.all(stops.map((s) => (s.offerId ? readOffer(client, s.offerId) : null)));
      return stops.map((s, i) => ({ guardian: s.guardian, startedAt: Number(s.startedAt), offer: offers[i] }));
    },
  });
}

/** The latest blessings on accepted gifts, newest first: read from the most recent gift links. */
export function useRecentBlessings(limit = 6) {
  const client = useClient();
  return useQuery({
    queryKey: ["recentBlessings", limit],
    enabled: !!contractAddress,
    refetchInterval: 60_000,
    queryFn: async (): Promise<Offer[]> => {
      const count = Number(await client.readContract({ ...lucky(), functionName: "offerCount" }));
      const ids = Array.from({ length: Math.min(count, 40) }, (_, i) => count - i);
      // The RPC client batches these reads into a few requests.
      const offers = await Promise.all(ids.map((id) => readOffer(client, id)));
      return offers.filter((o) => o.status === OfferStatus.Accepted && o.blessing.trim() !== "").slice(0, limit);
    },
  });
}

/** Several gift offers at once, by id. */
export function useOffers(ids: number[]) {
  const client = useClient();
  return useQuery({
    queryKey: ["offers", ids.join(",")],
    enabled: !!contractAddress && ids.length > 0,
    // The RPC client batches these reads into a few requests.
    queryFn: async () => new Map((await Promise.all(ids.map((id) => readOffer(client, id)))).map((o) => [o.id, o])),
  });
}

/** One stop on any charm's journey, as passports read them. offerId is the gift it arrived by, or 0 if claimed. */
export type JourneyStop = { tokenId: number; guardian: Address; startedAt: number; offerId: number };

// Journeys only ever grow, so each charm's stops are kept here and only the new ones are read.
const journeyCache = new Map<number, JourneyStop[]>();

async function readJourney(client: PublicClient, id: number, count: number): Promise<JourneyStop[]> {
  const known = journeyCache.get(id) ?? [];
  if (known.length >= count) return known;
  const pages = [];
  for (let offset = BigInt(known.length); offset < BigInt(count); offset += HISTORY_PAGE) {
    pages.push(client.readContract({ ...lucky(), functionName: "journey", args: [BigInt(id), offset, HISTORY_PAGE] }));
  }
  const fresh = (await Promise.all(pages)).flat().map((s) => ({
    tokenId: id,
    guardian: s.guardian,
    startedAt: Number(s.startedAt),
    offerId: Number(s.offerId),
  }));
  const stops = [...known, ...fresh];
  journeyCache.set(id, stops);
  return stops;
}

/**
 * Every charm's journey, oldest stop first, for passports. Read from the contract like the rest of the site (no log
 * queries), 100 charms at a time so the RPC isn't sent a thousand calls at once. With many charms and long journeys
 * this is a lot to read in each visitor's browser; at that point it belongs on a server with a cache.
 */
export function useAllJourneys() {
  const client = useClient();
  const settings = useSettings();
  const charms = useCharms(settings.data?.totalMinted);
  const counts = charms.data?.map((c) => c.journeyCount);
  return useQuery({
    queryKey: ["allJourneys", counts?.join(",")],
    enabled: !!contractAddress && !!counts,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<JourneyStop[][]> => {
      const all: JourneyStop[][] = [];
      for (let i = 0; i < counts!.length; i += 100) {
        const group = counts!.slice(i, i + 100).map((count, j) => readJourney(client, i + j + 1, count));
        all.push(...(await Promise.all(group)));
      }
      return all;
    },
  });
}

/** Every charm this account has guarded, newest first (latest 50). */
export function useAccountHistory(account: Address | undefined) {
  const client = useClient();
  return useQuery({
    queryKey: ["accountHistory", account],
    enabled: !!contractAddress && !!account,
    queryFn: async (): Promise<Visit[]> => {
      const count = await client.readContract({ ...lucky(), functionName: "visitCount", args: [account!] });
      const offset = count > 50n ? count - 50n : 0n;
      const visits = await client.readContract({ ...lucky(), functionName: "visitsOf", args: [account!, offset, 50n] });
      return visits
        .map((v) => ({ tokenId: Number(v.tokenId), startedAt: Number(v.startedAt), passed: v.passed }))
        .reverse();
    },
  });
}

// ------------------------------------------------------------------------------ helpers

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/**
 * When a signature should stop being valid: ten minutes after the chain's latest block. Uses the chain's
 * clock, not the device's, so a phone with a wrong clock can't produce a signature that's already expired.
 */
export async function signatureDeadline(client: PublicClient, seconds = 600) {
  const block = await client.getBlock();
  return Number(block.timestamp) + seconds;
}

export function isActive(c: Charm, now: number) {
  return now < c.expiresAt;
}

export function formatFee(s: Settings) {
  return formatAmount(s, s.passFee);
}

/** An amount in the fee currency, e.g. "0.0015 tBNB". */
export function formatAmount(s: Settings, amount: bigint) {
  return `${formatUnits(amount, s.fee.decimals)} ${s.fee.symbol}`;
}

export function shortAddress(a: string) {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

export function formatDuration(seconds: number) {
  if (seconds <= 0) return "0s";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

/** Fixed periods in words: "7 days", "10 minutes", "1 day 12 hours". */
export function formatPeriod(seconds: number) {
  const units: [number, string][] = [
    [86400, "day"],
    [3600, "hour"],
    [60, "minute"],
  ];
  const parts: string[] = [];
  let rest = seconds;
  for (const [size, name] of units) {
    const n = Math.floor(rest / size);
    if (n > 0) parts.push(`${n} ${name}${n === 1 ? "" : "s"}`);
    rest -= n * size;
  }
  if (rest > 0 || parts.length === 0) parts.push(`${rest} second${rest === 1 ? "" : "s"}`);
  return parts.slice(0, 2).join(" ");
}

export function formatDate(ts: number) {
  return new Date(ts * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** A date without the time, e.g. "Dec 11, 2026". */
export function formatDay(ts: number) {
  return new Date(ts * 1000).toLocaleDateString(undefined, { dateStyle: "medium" });
}

/** "2 hours ago", "yesterday", "3 days ago"; older than a month shows the date. */
export function timeAgo(ts: number, now: number) {
  const diff = ts - now;
  const abs = Math.abs(diff);
  if (abs > 30 * 86400) return formatDay(ts);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  if (abs < 60) return rtf.format(0, "second");
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  return rtf.format(Math.round(diff / 86400), "day");
}

/** A length of time in its largest whole unit: "3 days", "5 hours", "20 minutes". */
export function formatSpan(seconds: number) {
  const unit = (n: number, name: string) => `${n} ${name}${n === 1 ? "" : "s"}`;
  if (seconds >= 86400) return unit(Math.round(seconds / 86400), "day");
  if (seconds >= 3600) return unit(Math.round(seconds / 3600), "hour");
  return unit(Math.max(1, Math.round(seconds / 60)), "minute");
}

export function charmLabel(id: number) {
  return `#${String(id).padStart(4, "0")}`;
}

const errorMessages: Record<string, string> = {
  NotAvailable: "Someone is already guarding this charm.",
  NotGuardian: "Only the current guardian can pass this charm, and only before their guardianship ends.",
  InvalidRecipient: "That recipient can't receive this charm.",
  ConsentExpired: "This signature or voucher has expired. Try again.",
  InvalidConsent: "Your wallet's signature didn't match this gift. Reload the page and accept again.",
  OfferNotOpen: "This gift link can't be used any more: it was accepted, taken back, or the sender's time with the charm ran out.",
  NotOfferSender: "Only the person who made this gift link can cancel it.",
  InvalidGiftLink: "This gift link is incomplete or has been changed. Ask your friend to copy the whole link again.",
  BlessingTooLong: "The blessing is too long. Shorten it a little.",
  NothingToRefund: "There's nothing to collect.",
  UnsupportedFeeToken: "This site's fee token takes a cut on every transfer, so gift links can't use it.",
  VoucherRequired: "Claims are limited to invited participants right now.",
  InvalidVoucher: "The claim voucher isn't valid for this wallet or this charm.",
  ReclaimCooldownActive: "You guarded this charm recently. Give someone else a turn, or try again after the cooldown.",
  ClaimLimitReached: "You're already guarding as many claimed charms as allowed. Pass one on or let it expire first.",
  FeeAboveMax: "The service fee changed since you opened this page. Reload to see the new fee.",
  WrongPayment: "The payment amount doesn't match the service fee.",
  EnforcedPause: "Lucky Token is paused for maintenance. Try again later.",
  NonexistentCharm: "That charm doesn't exist.",
  InvalidClaimRequest: "Your claim request no longer matches this charm. Reload the page and try again.",
  NotRelayer: "Free claims are switched off right now.",
  // The owner's own actions (the admin page).
  SupplyExceeded: "That's more charms than are left to mint.",
  FeeAboveCap: "That fee is above the cap fixed when the contract was deployed.",
  OutOfBounds: "That value is outside what the contract allows.",
  ZeroAddress: "Enter a real address, not the zero address.",
  OwnableUnauthorizedAccount: "Only the contract's owner can do this. Connect the owner's wallet.",
  ExpectedPause: "Lucky Token isn't paused.",
};

export function messageForError(name: string | undefined): string | undefined {
  return name ? errorMessages[name] : undefined;
}

/** What GET /api/claim says about claiming on this site. */
export type ClaimInfo = {
  /** This site sponsors claims: the claimant signs, the site pays the gas. */
  enabled?: boolean;
  /** The human check's public site key, while every claim through this site needs one. */
  humanCheck?: string;
  /** Only half of the human check's settings are there, so claims through this site are refused. */
  humanCheckBroken?: boolean;
  relayer?: Address;
  signer?: Address;
};

const claimInfo = {
  queryKey: ["claimInfo"],
  staleTime: 60_000,
  queryFn: async (): Promise<ClaimInfo> => {
    const res = await fetch("/api/claim");
    return res.ok ? ((await res.json()) as ClaimInfo) : {};
  },
};

/** Whether this site sponsors claims (the claimant signs; the site pays the gas). */
export function useFreeClaims() {
  return useQuery({ ...claimInfo, select: (info) => info.enabled === true });
}

/** The human check's site key while claims need one, else null. */
export function useHumanCheckKey() {
  return useQuery({ ...claimInfo, select: (info) => info.humanCheck ?? null });
}

/** Whether this site pays the gas for accepting gift links. */
export function useFreeAccepts() {
  return useQuery({
    queryKey: ["freeAccepts"],
    staleTime: 60_000,
    queryFn: async () => {
      const res = await fetch("/api/accept");
      if (!res.ok) return false;
      return ((await res.json()) as { enabled?: boolean }).enabled === true;
    },
  });
}

export function friendlyError(error: unknown): string {
  if (error instanceof BaseError) {
    const revert = error.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName;
      if (name && errorMessages[name]) return errorMessages[name];
    }
    const named = (n: string) => !!error.walk((e) => (e as { name?: string }).name === n);
    if (named("UserRejectedRequestError")) return "You cancelled the request in your wallet.";
    if (error.walk((e) => (e as { code?: number }).code === 4100)) {
      return `Your wallet hasn't given this site access to this account on ${chain.name}. Open your wallet's connected-sites settings for this site, allow this account and ${chain.name}, then try again.`;
    }
    if (named("InsufficientFundsError")) {
      return `This wallet doesn't have enough ${chain.nativeCurrency.symbol} to pay the network fee. Add some from a ${chain.testnet ? "testnet faucet" : "exchange"} and try again.`;
    }
    return error.shortMessage;
  }
  return error instanceof Error ? error.message : String(error);
}

export { lucky as luckyContract };
