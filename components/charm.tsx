"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { zeroAddress, type Hex, type PublicClient } from "viem";
import { charmName } from "@/lib/charmNames";
import { charmDataUri } from "@/lib/charmSvg.mjs";
import { usePublicClient, useSignTypedData } from "wagmi";
import {
  charmLabel,
  formatDuration,
  formatPeriod,
  isActive,
  luckyContract,
  messageForError,
  useClaimableAt,
  useFreeClaims,
  useHumanCheckKey,
  signatureDeadline,
  useFindFreeCharm,
  useNow,
  type Charm,
  type Settings,
} from "@/lib/lucky";
import { claimRequestTypes, eip712Domain } from "@/lib/eip712";
import { luckyAbi } from "@/lib/abi";
import { chain } from "@/lib/config";
import { useHumanCheck } from "./HumanCheck";
import { TxStatus, WalletGate, useTx, useWallet, useWalletAuthRetry } from "./wallet";

export function CharmImage({ id, size = 160 }: { id: number; size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={charmDataUri(id)} width={size} height={size} alt={`${charmName(id)}, Lucky Token ${charmLabel(id)}`} />;
}

/** For a charm that isn't free: a button to another charm that is, picked at random. */
export function FindFreeCharm({ settings, except }: { settings: Settings; except: number }) {
  const find = useFindFreeCharm(settings.totalMinted);
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "none">("idle");

  async function go() {
    setState("busy");
    try {
      const charm = await find(except);
      if (!charm) return setState("none");
      router.push(`/charm/${charm.id}`);
      setState("idle");
    } catch {
      setState("idle");
    }
  }

  if (state === "none") return <p className="muted small">Every charm is in someone&apos;s care right now. Check back soon.</p>;
  return (
    <button type="button" className="btn gold" disabled={state === "busy"} onClick={go}>
      {state === "busy" ? "Finding one…" : "🎲 Find a free charm to claim"}
    </button>
  );
}

/** A charm's state in a word: free to claim, traveling with someone, or in your care. */
export function StatePill({ charm }: { charm: Charm }) {
  const now = useNow();
  const { address } = useWallet();
  if (!isActive(charm, now)) return <span className="pill free">Free to claim</span>;
  if (address && charm.guardian === address) return <span className="pill mine">In your care</span>;
  return <span className="pill traveling">Traveling</span>;
}

/** How much of a guardianship is left, as a bar that empties over time. */
export function TimeBar({ left, total, label }: { left: number; total: number; label: string }) {
  const pct = total > 0 ? Math.max(0, Math.min(100, (left / total) * 100)) : 0;
  return (
    <div className="timebar">
      <div className="track" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Guardianship time left">
        <span style={{ width: `${pct}%` }} />
      </div>
      <span className="timebar-label">{label}</span>
    </div>
  );
}

export function ClaimPanel({ charm, settings }: { charm: Charm; settings: Settings }) {
  const { address } = useWallet();
  const now = useNow();
  const tx = useTx();
  const sign = useSignTypedData();
  const withAuth = useWalletAuthRetry();
  const freeClaims = useFreeClaims();
  const humanKey = useHumanCheckKey();
  // Only set up once a wallet is connected: nobody can claim without one, so nobody else loads Cloudflare's script.
  const human = useHumanCheck(address ? (humanKey.data ?? null) : null);
  const [problem, setProblem] = useState<string | null>(null);
  /** Getting a claim voucher from this site, before the wallet opens. */
  const [preparing, setPreparing] = useState(false);
  const client = usePublicClient();
  const cooldown = useClaimableAt(charm.id, address);
  const coolingUntil = cooldown.data && cooldown.data > now ? cooldown.data : 0;
  const vouchers = settings.claimSigner !== zeroAddress;
  // Set when the site can't sponsor this wallet (e.g. a smart-contract wallet): it can still pay its own gas.
  const [selfPay, setSelfPay] = useState(false);
  const free = freeClaims.data === true && !selfPay;

  /** The human check, when this site has one. Usually invisible. Null means it failed (the reason is shown). */
  async function checkHuman(): Promise<string | undefined | null> {
    setProblem(null);
    try {
      return await human.run();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
      return null;
    }
  }

  /** Free claim: the human check, then the user signs a request (no gas); the site's relayer submits it and pays. */
  async function claimFree() {
    const humanCheck = await checkHuman();
    if (humanCheck === null) return;
    await tx.track(async () => {
      const deadline = await signatureDeadline(client! as PublicClient);
      const signature = await withAuth(() =>
        sign.mutateAsync({
          domain: eip712Domain(),
          types: claimRequestTypes,
          primaryType: "ClaimRequest",
          message: { tokenId: BigInt(charm.id), claimant: address!, nonce: charm.nonce, deadline: BigInt(deadline) },
        }),
      );
      const res = await fetch("/api/claim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tokenId: charm.id, claimant: address, deadline, signature, humanCheck }),
      });
      const body = (await res.json()) as { hash?: Hex; error?: string; errorName?: string; selfPay?: boolean };
      if (!res.ok || !body.hash) {
        if (body.selfPay) setSelfPay(true);
        throw new Error(messageForError(body.errorName) ?? body.error ?? "The claim didn't go through.");
      }
      return body.hash;
    });
  }

  /**
   * Fallback when the site doesn't sponsor claims: the user sends the transaction and pays gas. Without vouchers it goes
   * straight to the contract, so no check on this site could stand in front of it (and it costs the claimant gas).
   * With vouchers, this site signs one only after the human check.
   */
  async function claimPaidGas() {
    if (!address) return;
    if (!vouchers) {
      await tx.send({ ...luckyContract(), abi: luckyAbi, functionName: "claim", args: [BigInt(charm.id)] });
      return;
    }
    setPreparing(true);
    let body: { deadline?: number; voucher?: Hex; error?: string };
    try {
      const humanCheck = await checkHuman();
      if (humanCheck === null) return;
      const res = await fetch(`/api/voucher?id=${charm.id}&address=${address}`, {
        headers: humanCheck ? { "x-human-check": humanCheck } : {},
      });
      body = (await res.json().catch(() => ({}))) as typeof body;
      if (!res.ok || !body.voucher || !body.deadline) {
        setProblem(body.error ?? "Couldn't get a claim voucher.");
        return;
      }
    } finally {
      setPreparing(false);
    }
    await tx.send({
      ...luckyContract(),
      abi: luckyAbi,
      functionName: "claimWithVoucher",
      args: [BigInt(charm.id), BigInt(body.deadline), body.voucher],
    });
  }

  return (
    <div className="panel claim-panel">
      <h3>Become its guardian</h3>
      <ul className="checks">
        {free ? (
          <li>
            Claiming is <b>free</b>: you sign a message in your wallet. There&apos;s no fee and no gas; Lucky Token pays
            the network fee.
          </li>
        ) : (
          <li>Claiming has no service fee. You pay the network gas fee in {chain.nativeCurrency.symbol}.</li>
        )}
        <li>
          You hold guardian rights for <b>{formatPeriod(settings.guardianPeriod)}</b>, then the charm becomes available
          to anyone. Nothing is charged when it expires.
        </li>
        <li>
          While you guard it, the charm sits in your wallet as an NFT. It can&apos;t be sold or sent: it only moves when
          you pass it on, or when someone claims it after your time is up.
        </li>
        <li>Your wallet address and this claim are recorded publicly and permanently on-chain.</li>
      </ul>
      <WalletGate action="claim this charm">
        {settings.paused ? (
          <button className="btn" disabled>Paused</button>
        ) : coolingUntil ? (
          <p className="muted">
            You guarded this charm recently. You can claim it again in {formatDuration(coolingUntil - now)}, or claim a
            different one now.
          </p>
        ) : (
          <button
            className="btn primary big wide"
            disabled={tx.busy || human.checking || preparing || freeClaims.isLoading}
            onClick={free ? claimFree : claimPaidGas}
          >
            {human.checking || preparing
              ? "Just a moment…"
              : tx.busy
                ? "Claiming…"
                : free
                  ? `Claim ${charmName(charm.id)} for free`
                  : `Claim ${charmName(charm.id)}`}
          </button>
        )}
      </WalletGate>
      {human.element}
      <TxStatus state={tx.state} />
      {problem && <p className="status err">{problem}</p>}
    </div>
  );
}
