"use client";

// The owner's page (/admin): how Lucky Token is doing, and the few things its owner can change: minting charms, the
// rules, free claims, fees, pausing, and handing ownership over. Every change is one transaction from the owner's own
// wallet. The page needs no secrets and stores nothing; other wallets just see a short note.

import { useState, type FormEvent, type ReactNode } from "react";
import { formatUnits, getAddress, isAddress, parseUnits, zeroAddress, type Address } from "viem";
import { NoticeScene, Scene, Tabs } from "./Stage";
import { TxStatus, WalletGate, useTx, useWallet } from "./wallet";
import { luckyAbi } from "@/lib/abi";
import { MINT_BATCH, RELAYER_LOW, claimsLeft, isZero, sameAddress, useAdminState, type AdminState } from "@/lib/admin";
import { chain } from "@/lib/chain";
import {
  formatAmount,
  formatPeriod,
  isActive,
  luckyContract,
  shortAddress,
  useCharms,
  useNow,
  useSettings,
  type Settings,
} from "@/lib/lucky";

export function AdminView() {
  const { address, wrongChain } = useWallet();
  const settings = useSettings();
  const admin = useAdminState();

  if (!address || wrongChain)
    return (
      <NoticeScene title="Owner's page">
        <p>Where Lucky Token&apos;s owner looks after it: minting charms, the rules, free claims and fees.</p>
        <WalletGate action="open the owner's page">{null}</WalletGate>
      </NoticeScene>
    );
  const error = settings.error ?? admin.error;
  if (error)
    return (
      <NoticeScene title="Couldn't read Lucky Token">
        <p>{error.message}</p>
      </NoticeScene>
    );
  if (!settings.data || !admin.data) return <NoticeScene title="Opening the owner's page…" />;

  const s = settings.data;
  const a = admin.data;
  if (sameAddress(address, a.owner)) return <AdminScreen s={s} a={a} me={address} />;
  if (sameAddress(address, a.pendingOwner)) return <AcceptOwnership owner={a.owner} />;
  return (
    <NoticeScene title="This page is for Lucky Token's owner">
      <p>
        The wallet you&apos;ve connected ({shortAddress(address)}) isn&apos;t the owner. To look after Lucky Token,
        connect the owner&apos;s wallet ({shortAddress(a.owner)}).
      </p>
    </NoticeScene>
  );
}

type Props = { s: Settings; a: AdminState; me: Address };

function AdminScreen({ s, a, me }: Props) {
  return (
    <Scene name="admin">
      <div className="admin-screen">
        <Overview s={s} a={a} />
        <section className="side-panel glass" aria-label="What you can change">
          <Tabs
            label="What you can change"
            tabs={[
              { id: "charms", label: "Charms", content: <MintPanel s={s} /> },
              { id: "rules", label: "Rules", content: <RulesPanel s={s} a={a} /> },
              {
                id: "claims",
                label: (
                  <>
                    <span className="tab-long">Free claims</span>
                    <span className="tab-short">Claims</span>
                  </>
                ),
                content: <ClaimsPanel s={s} a={a} />,
              },
              { id: "fees", label: "Fees", content: <FeesPanel s={s} a={a} me={me} /> },
              { id: "safety", label: "Safety", content: <SafetyPanel s={s} a={a} me={me} /> },
            ]}
          />
        </section>
      </div>
    </Scene>
  );
}

// ------------------------------------------------------------------------------ overview

function Overview({ s, a }: { s: Settings; a: AdminState }) {
  const charms = useCharms(s.totalMinted);
  const now = useNow(30_000);
  const traveling = charms.data?.filter((c) => isActive(c, now)).length;
  const free = charms.data && traveling !== undefined ? charms.data.length - traveling : undefined;
  const left = a.relayer ? claimsLeft(a.relayer.balance, a.gasPrice) : null;
  const notes = needsAttention(s, a, left);

  return (
    <section className="admin-overview glass" aria-labelledby="admin-title">
      <p className="eyebrow">Owner&apos;s page</p>
      <h1 id="admin-title">Lucky Token today</h1>
      <p className={s.paused ? "admin-state paused" : "admin-state"}>
        <span className="dot" aria-hidden />
        {s.paused ? "Paused: claims, gift links and passes are stopped." : "Open: charms are free to travel."}
      </p>
      {notes.length > 0 && (
        <ul className="admin-notes" aria-label="Needs a look">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <dl className="admin-facts">
        <Fact label="Charms minted" value={`${num(s.totalMinted)} of ${num(s.maxSupply)}`} />
        <Fact label="Free right now" value={free === undefined ? "…" : num(free)} />
        <Fact label="In someone's care" value={traveling === undefined ? "…" : num(traveling)} />
        <Fact
          label="Free claims"
          value={!a.relayer ? "Not set up" : !a.relayer.allowed ? "Off" : "On"}
          hint={a.relayer?.allowed && left !== null ? `about ${num(left)} left` : undefined}
        />
        <Fact label="Service fee" value={formatAmount(s, s.passFee)} hint={`cap ${formatAmount(s, a.feeCap)}`} />
        <Fact label="Time with a charm" value={formatPeriod(s.guardianPeriod)} />
        <Fact label="Wait to reclaim" value={s.reclaimCooldown ? formatPeriod(s.reclaimCooldown) : "None"} />
        <Fact label="Charms per person" value={num(s.claimLimit)} />
        <Fact label="Who may claim" value={isZero(s.claimSigner) ? "Anyone" : "Invited only"} />
        <Fact label="Human check" value={HUMAN_WORDS[a.humanCheck]} />
        <Fact label="Fees to withdraw" value={formatAmount(s, a.withdrawable)} />
      </dl>
    </section>
  );
}

function needsAttention(s: Settings, a: AdminState, left: bigint | null): string[] {
  const notes: string[] = [];
  if (s.totalMinted === 0) notes.push("No charms exist yet. Mint them in the Charms tab.");
  else if (s.totalMinted < s.maxSupply) notes.push(`${num(s.maxSupply - s.totalMinted)} charms aren't minted yet.`);
  if (a.relayer && !a.relayer.allowed) notes.push("Free claims are off: the site's gas wallet isn't allowed yet.");
  if (a.relayer?.allowed && left !== null && left < RELAYER_LOW)
    notes.push(`The gas wallet is running low: about ${num(left)} free claims left.`);
  if (!isZero(s.claimSigner) && !sameAddress(s.claimSigner, a.siteSigner ?? undefined))
    notes.push("Claims need vouchers this site can't sign, so nobody can claim here. See Free claims.");
  if (a.humanCheck === "broken")
    notes.push("The human check is only half set up, so claims through this site are refused. See Free claims.");
  if (!isZero(a.pendingOwner)) notes.push(`Handing over to ${shortAddress(a.pendingOwner)}: waiting for them to accept.`);
  return notes;
}

const HUMAN_WORDS = { on: "On", off: "Off", broken: "Not set up right" } as const;

function Fact({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {value}
        {hint && <small>{hint}</small>}
      </dd>
    </div>
  );
}

// ------------------------------------------------------------------------------ charms

function MintPanel({ s }: { s: Settings }) {
  const tx = useTx();
  const left = s.maxSupply - s.totalMinted;
  const [typed, setTyped] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const count = typed ?? String(left);
  const want = Number(count);
  const valid = count.trim() !== "" && Number.isInteger(want) && want >= 1 && want <= left;
  const batches = valid ? Math.ceil(want / MINT_BATCH) : 0;

  async function mint(e: FormEvent) {
    e.preventDefault();
    if (!valid || tx.busy) return;
    let rest = want;
    setProgress({ done: 0, of: batches });
    for (let i = 0; i < batches; i++) {
      const size = Math.min(rest, MINT_BATCH);
      const ok = await tx.send({ ...luckyContract(), abi: luckyAbi, functionName: "mint", args: [BigInt(size)] });
      if (!ok) return;
      rest -= size;
      setProgress({ done: i + 1, of: batches });
    }
    setTyped(null);
  }

  if (left === 0)
    return (
      <div className="panel admin-form">
        <h3>Every charm is minted</h3>
        <p className="muted">
          All {num(s.maxSupply)} charms exist. That number was fixed when the contract was deployed, so no more can
          ever be made.
        </p>
        <TxStatus state={tx.state} />
      </div>
    );

  const presets = [...new Set([10, MINT_BATCH, left])].filter((v) => v <= left);
  return (
    <form className="panel admin-form" onSubmit={mint}>
      <h3>Mint charms</h3>
      <p className="muted">
        {num(s.totalMinted)} of {num(s.maxSupply)} charms exist. New charms start free, waiting on the home page for
        their first guardian. They&apos;re minted up to {MINT_BATCH} at a time, so a big number takes a few
        confirmations in your wallet.
      </p>
      <label className="admin-field">
        <span>How many</span>
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={left}
          step={1}
          value={count}
          onChange={(e) => setTyped(e.target.value)}
        />
      </label>
      <div className="admin-presets">
        {presets.map((v) => (
          <button key={v} type="button" className="btn subtle" onClick={() => setTyped(String(v))}>
            {v === left ? `All ${num(left)} left` : num(v)}
          </button>
        ))}
      </div>
      {!valid && count.trim() !== "" && <p className="status err">Choose a whole number from 1 to {num(left)}.</p>}
      <button className="btn primary" disabled={!valid || tx.busy}>
        {tx.busy && progress && progress.of > 1
          ? `Minting batch ${progress.done + 1} of ${progress.of}…`
          : valid
            ? `Mint ${num(want)} charm${want === 1 ? "" : "s"}`
            : "Mint"}
      </button>
      {valid && batches > 1 && !progress && (
        <p className="muted small">That&apos;s {batches} transactions of up to {MINT_BATCH}.</p>
      )}
      {progress && progress.of > 1 && progress.done > 0 && (
        <p className="status">
          {progress.done} of {progress.of} batches minted.
        </p>
      )}
      <TxStatus state={tx.state} />
    </form>
  );
}

// ------------------------------------------------------------------------------ rules

const UNITS = [
  { name: "minutes", seconds: 60 },
  { name: "hours", seconds: 3600 },
  { name: "days", seconds: 86400 },
] as const;
type Unit = (typeof UNITS)[number]["name"];

/** A duration as a number in its largest whole unit, for the inputs: 604800 → 7 days. */
function split(seconds: number): { value: string; unit: Unit } {
  for (const u of [...UNITS].reverse()) if (seconds > 0 && seconds % u.seconds === 0) return { value: String(seconds / u.seconds), unit: u.name };
  return { value: String(Math.round(seconds / 60)), unit: "minutes" };
}

function toSeconds(value: string, unit: Unit): number | null {
  const n = Number(value);
  if (value.trim() === "" || !Number.isFinite(n) || n < 0) return null;
  return Math.round(n * UNITS.find((u) => u.name === unit)!.seconds);
}

function RulesPanel({ s, a }: { s: Settings; a: AdminState }) {
  return (
    <>
      <p className="tab-intro muted">
        Each change is one transaction from your wallet, and applies from then on. A guardian who already has a charm
        keeps the time they were given.
      </p>
      <FeeSetting s={s} a={a} />
      <DurationSetting
        title="Time with a charm"
        about="How long a guardian looks after a charm before it's free again."
        current={s.guardianPeriod}
        min={a.limits.minPeriod}
        max={a.limits.maxPeriod}
        fn="setGuardianPeriod"
      />
      <DurationSetting
        title="Wait to reclaim"
        about="After someone's time with a charm ends, how long before they can claim that same charm again, so it travels on. 0 means no wait."
        current={s.reclaimCooldown}
        min={0}
        max={a.limits.maxCooldown}
        fn="setReclaimCooldown"
      />
      <LimitSetting s={s} a={a} />
    </>
  );
}

type Change = { functionName: string; args: readonly unknown[] };

/** One rule: what it is now, an input for the new value, and a button that sends the change. */
function ChangeForm({
  title,
  about,
  current,
  next,
  problem,
  change,
  children,
}: {
  title: string;
  about: string;
  current: string;
  /** The new value in words, while it's valid and different. */
  next: string | null;
  problem: string | null;
  change: Change | null;
  children: ReactNode;
}) {
  const tx = useTx();
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!change || tx.busy) return;
    await tx.send({ ...luckyContract(), abi: luckyAbi, ...change });
  }
  return (
    <form className="panel admin-form" onSubmit={submit}>
      <h3>{title}</h3>
      <p className="muted small">{about}</p>
      <p className="admin-now">
        Now: <b>{current}</b>
        {next && (
          <>
            {" "}
            → <b className="admin-next">{next}</b>
          </>
        )}
      </p>
      <div className="admin-inputs">
        {children}
        <button className="btn primary" disabled={!change || tx.busy}>
          Change
        </button>
      </div>
      {problem && <p className="status err">{problem}</p>}
      <TxStatus state={tx.state} />
    </form>
  );
}

function FeeSetting({ s, a }: { s: Settings; a: AdminState }) {
  const [typed, setTyped] = useState<string | null>(null);
  const value = typed ?? formatUnits(s.passFee, s.fee.decimals);
  let fee: bigint | null = null;
  try {
    fee = value.trim() === "" ? null : parseUnits(value.trim(), s.fee.decimals);
  } catch {
    fee = null;
  }
  const problem =
    value.trim() === ""
      ? null
      : fee === null || fee < 0n
        ? `Enter an amount in ${s.fee.symbol}, like 0.002.`
        : fee > a.feeCap
          ? `That's above the cap of ${formatAmount(s, a.feeCap)}, fixed when the contract was deployed.`
          : null;
  const ok = fee !== null && !problem && fee !== s.passFee;
  return (
    <ChangeForm
      title="Service fee"
      about="What a guardian pays when they make a gift link to pass a charm on. Claiming a charm and accepting a gift have no fee."
      current={formatAmount(s, s.passFee)}
      next={ok ? formatAmount(s, fee!) : null}
      problem={problem}
      change={ok ? { functionName: "setPassFee", args: [fee] } : null}
    >
      <label className="admin-field grow">
        <span>New fee in {s.fee.symbol}</span>
        <input inputMode="decimal" autoComplete="off" value={value} onChange={(e) => setTyped(e.target.value)} />
      </label>
    </ChangeForm>
  );
}

function DurationSetting({
  title,
  about,
  current,
  min,
  max,
  fn,
}: {
  title: string;
  about: string;
  current: number;
  min: number;
  max: number;
  fn: "setGuardianPeriod" | "setReclaimCooldown";
}) {
  const start = split(current);
  const [typed, setTyped] = useState<string | null>(null);
  const [unit, setUnit] = useState<Unit>(start.unit);
  const value = typed ?? (unit === start.unit ? start.value : "");
  const seconds = toSeconds(value, unit);
  const words = (n: number) => (n === 0 ? "no wait" : formatPeriod(n));
  const problem =
    value.trim() === ""
      ? null
      : seconds === null
        ? "Enter a number."
        : seconds < min || seconds > max
          ? min > 0
            ? `Choose between ${formatPeriod(min)} and ${formatPeriod(max)}.`
            : `Choose up to ${formatPeriod(max)}, or 0 for no wait.`
          : null;
  const ok = seconds !== null && !problem && seconds !== current;
  return (
    <ChangeForm
      title={title}
      about={about}
      current={words(current)}
      next={ok ? words(seconds!) : null}
      problem={problem}
      change={ok ? { functionName: fn, args: [BigInt(seconds!)] } : null}
    >
      <label className="admin-field">
        <span>New length</span>
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          value={value}
          onChange={(e) => setTyped(e.target.value)}
        />
      </label>
      <label className="admin-field">
        <span className="sr-only">Unit</span>
        <select
          value={unit}
          onChange={(e) => {
            setUnit(e.target.value as Unit);
            if (typed === null) setTyped(value);
          }}
        >
          {UNITS.map((u) => (
            <option key={u.name} value={u.name}>
              {u.name}
            </option>
          ))}
        </select>
      </label>
    </ChangeForm>
  );
}

function LimitSetting({ s, a }: { s: Settings; a: AdminState }) {
  const [typed, setTyped] = useState<string | null>(null);
  const value = typed ?? String(s.claimLimit);
  const n = Number(value);
  const max = a.limits.maxClaimLimit;
  const problem =
    value.trim() === "" ? null : !Number.isInteger(n) || n < 1 || n > max ? `Choose a whole number from 1 to ${max}.` : null;
  const ok = value.trim() !== "" && !problem && n !== s.claimLimit;
  return (
    <ChangeForm
      title="Charms per person"
      about="How many claimed charms one wallet can look after at once. Gifts from friends don't count."
      current={num(s.claimLimit)}
      next={ok ? num(n) : null}
      problem={problem}
      change={ok ? { functionName: "setClaimLimit", args: [n] } : null}
    >
      <label className="admin-field">
        <span>New limit</span>
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={max}
          step={1}
          value={value}
          onChange={(e) => setTyped(e.target.value)}
        />
      </label>
    </ChangeForm>
  );
}

// ------------------------------------------------------------------------------ free claims

function ClaimsPanel({ s, a }: { s: Settings; a: AdminState }) {
  return (
    <>
      <GasWallet a={a} />
      <WhoMayClaim s={s} a={a} />
      <HumanCheckInfo a={a} />
    </>
  );
}

function GasWallet({ a }: { a: AdminState }) {
  const tx = useTx();
  const r = a.relayer;
  const symbol = chain.nativeCurrency.symbol;
  if (!r)
    return (
      <div className="panel admin-form">
        <h3>The gas wallet</h3>
        <p className="muted">
          This site has no gas wallet (RELAYER_PRIVATE_KEY isn&apos;t set on its server), so people pay their own
          network fee to claim a charm and to accept a gift.
        </p>
      </div>
    );
  const left = claimsLeft(r.balance, a.gasPrice);
  return (
    <div className="panel admin-form">
      <h3>The gas wallet</h3>
      <p className="muted small">
        This site pays the network fee for free claims and gift acceptances from this wallet. Claims need your
        permission on the contract; accepting gifts doesn&apos;t.
      </p>
      <dl className="admin-facts">
        <Fact label="Address" value={<code className="wrap">{r.address}</code>} />
        <Fact
          label="Balance"
          value={`${roundAmount(formatUnits(r.balance, chain.nativeCurrency.decimals))} ${symbol}`}
          hint={`about ${num(left)} free claims`}
        />
        <Fact label="Free claims" value={r.allowed ? "Allowed" : "Not allowed"} />
      </dl>
      {left < RELAYER_LOW && (
        <p className="status err">
          It&apos;s running low. Send it some {symbol} from any wallet to keep claims free.
        </p>
      )}
      <button
        className={r.allowed ? "btn" : "btn primary"}
        disabled={tx.busy}
        onClick={() =>
          tx.send({ ...luckyContract(), abi: luckyAbi, functionName: "setRelayer", args: [r.address, !r.allowed] })
        }
      >
        {r.allowed ? "Turn free claims off" : "Allow free claims"}
      </button>
      {r.allowed && <p className="muted small">With free claims off, people can still claim and pay the network fee themselves.</p>}
      <TxStatus state={tx.state} />
    </div>
  );
}

function WhoMayClaim({ s, a }: { s: Settings; a: AdminState }) {
  const tx = useTx();
  const open = isZero(s.claimSigner);
  const ours = sameAddress(s.claimSigner, a.siteSigner ?? undefined);
  const setSigner = (to: Address) =>
    tx.send({ ...luckyContract(), abi: luckyAbi, functionName: "setClaimSigner", args: [to] });

  return (
    <div className="panel admin-form">
      <h3>Who may claim</h3>
      {open ? (
        <p>Anyone may claim a free charm.</p>
      ) : (
        <p>
          Invited only: each claim needs a voucher signed by <code className="wrap">{s.claimSigner}</code>
          {ours ? ", this site's signer. The site signs for the wallets on its invite list (CLAIM_ALLOWLIST)." : "."}
        </p>
      )}
      {!open && !ours && (
        <p className="status err">
          {a.siteSigner
            ? `This site signs with a different key (${shortAddress(a.siteSigner)}), so nobody can claim here until the two match.`
            : "This site has no voucher key (CLAIM_SIGNER_PRIVATE_KEY), so nobody can claim here."}
        </p>
      )}
      <div className="row">
        {open && a.siteSigner && (
          <button className="btn" disabled={tx.busy} onClick={() => setSigner(a.siteSigner!)}>
            Invited only
          </button>
        )}
        {!open && !ours && a.siteSigner && (
          <button className="btn primary" disabled={tx.busy} onClick={() => setSigner(a.siteSigner!)}>
            Use this site&apos;s signer
          </button>
        )}
        {!open && (
          <button className="btn" disabled={tx.busy} onClick={() => setSigner(zeroAddress)}>
            Open claims to everyone
          </button>
        )}
      </div>
      {open && !a.siteSigner && (
        <p className="muted small">
          To invite people only, first give the site a voucher key and an invite list (CLAIM_SIGNER_PRIVATE_KEY and
          CLAIM_ALLOWLIST on its server).
        </p>
      )}
      <TxStatus state={tx.state} />
    </div>
  );
}

function HumanCheckInfo({ a }: { a: AdminState }) {
  return (
    <div className="panel admin-form">
      <h3>Human check</h3>
      {a.humanCheck === "on" ? (
        <p>
          On. Every claim through this site starts with a quick check that a person is there (Cloudflare Turnstile).
          Most people never see it; Cloudflare asks for a tap only when it isn&apos;t sure.
        </p>
      ) : a.humanCheck === "broken" ? (
        <p className="status err">
          Only one of TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY is set on the server, so claims through this site
          are refused. Set both, or neither.
        </p>
      ) : (
        <p>Off. Claims go ahead without checking that a person is there.</p>
      )}
      <p className="muted small">
        It&apos;s set on the server, not on the contract: create a Turnstile widget in the Cloudflare dashboard, then
        put its keys in TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY. A claim that someone pays for themselves while
        anyone may claim goes straight to the contract, so no check on this site can stand in front of it.
      </p>
    </div>
  );
}

// ------------------------------------------------------------------------------ fees

function FeesPanel({ s, a, me }: Props) {
  const tx = useTx();
  const [to, setTo] = useState<string>(me);
  const valid = isAddress(to.trim()) && !isZero(to.trim() as Address);
  const nothing = a.withdrawable === 0n;

  async function withdraw(e: FormEvent) {
    e.preventDefault();
    if (!valid || nothing || tx.busy) return;
    await tx.send({ ...luckyContract(), abi: luckyAbi, functionName: "withdrawFees", args: [getAddress(to.trim())] });
  }

  return (
    <form className="panel admin-form" onSubmit={withdraw}>
      <h3>Collected fees</h3>
      <dl className="admin-facts">
        <Fact label="Ready to withdraw" value={formatAmount(s, a.withdrawable)} />
        <Fact label="Kept for senders" value={formatAmount(s, a.held)} />
      </dl>
      <p className="muted small">
        A gift link&apos;s fee stays in the contract until the gift is accepted, and a refund stays until its sender
        collects it. Everything else is yours to withdraw.
      </p>
      <label className="admin-field">
        <span>Send to</span>
        <input value={to} onChange={(e) => setTo(e.target.value)} autoComplete="off" spellCheck={false} />
      </label>
      {to.trim() !== "" && !valid && <p className="status err">That isn&apos;t a wallet address.</p>}
      <button className="btn primary" disabled={!valid || nothing || tx.busy}>
        {nothing ? "Nothing to withdraw yet" : `Withdraw ${formatAmount(s, a.withdrawable)}`}
      </button>
      <TxStatus state={tx.state} />
    </form>
  );
}

// ------------------------------------------------------------------------------ safety

function SafetyPanel({ s, a, me }: Props) {
  return (
    <>
      <PauseSetting paused={s.paused} />
      <HandOver a={a} me={me} />
    </>
  );
}

const PAUSE_WORD = "PAUSE";

function PauseSetting({ paused }: { paused: boolean }) {
  const tx = useTx();
  const [word, setWord] = useState("");
  const send = (functionName: "pause" | "unpause") => tx.send({ ...luckyContract(), abi: luckyAbi, functionName });

  if (paused)
    return (
      <div className="panel admin-form">
        <h3>Lucky Token is paused</h3>
        <p className="muted small">
          Nobody can claim, make gift links or pass charms on. Time with each charm keeps running, and senders can
          still take back gift links and collect refunds.
        </p>
        <button className="btn primary" disabled={tx.busy} onClick={() => send("unpause")}>
          Resume Lucky Token
        </button>
        <TxStatus state={tx.state} />
      </div>
    );

  const ready = word.trim().toUpperCase() === PAUSE_WORD;
  return (
    <form
      className="panel admin-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (ready && !tx.busy && (await send("pause"))) setWord("");
      }}
    >
      <h3>Pause, if something goes wrong</h3>
      <p className="muted small">
        Pausing stops claims, new gift links and passes until you resume. Time with each charm keeps running, and
        senders can still take back gift links and collect refunds.
      </p>
      <label className="admin-field">
        <span>Type {PAUSE_WORD} to confirm</span>
        <input value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" spellCheck={false} />
      </label>
      <button className="btn warn" disabled={!ready || tx.busy}>
        Pause Lucky Token
      </button>
      <TxStatus state={tx.state} />
    </form>
  );
}

function HandOver({ a, me }: { a: AdminState; me: Address }) {
  const tx = useTx();
  const [to, setTo] = useState("");
  const [sure, setSure] = useState(false);
  const typed = to.trim();
  const self = sameAddress(typed, me);
  const valid = isAddress(typed) && !isZero(typed as Address) && !self;
  const pending = !isZero(a.pendingOwner);
  const hand = (next: Address) =>
    tx.send({ ...luckyContract(), abi: luckyAbi, functionName: "transferOwnership", args: [next] });

  return (
    <form
      className="panel admin-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid || !sure || tx.busy) return;
        if (await hand(getAddress(typed))) {
          setTo("");
          setSure(false);
        }
      }}
    >
      <h3>Hand over ownership</h3>
      <p className="muted small">
        It takes two steps: you name the new owner here, then they open this page from their own wallet and accept.
        Until they do, you stay the owner and can change your mind. Ownership can&apos;t be given up altogether, so
        someone can always lift a pause or withdraw fees. On mainnet, a hardware wallet or a multisig is the safest
        owner.
      </p>
      {pending && (
        <div className="admin-pending">
          <p>
            Waiting for <code className="wrap">{a.pendingOwner}</code> to accept.
          </p>
          <button type="button" className="btn subtle" disabled={tx.busy} onClick={() => hand(zeroAddress)}>
            Cancel the handover
          </button>
        </div>
      )}
      <label className="admin-field">
        <span>New owner&apos;s address</span>
        <input
          value={to}
          placeholder="0x…"
          onChange={(e) => setTo(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      {typed !== "" && !valid && (
        <p className="status err">{self ? "That's you already." : "That isn't a wallet address."}</p>
      )}
      <label className="admin-check">
        <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
        <span>I control this address, or I trust the person who does.</span>
      </label>
      <button className="btn warn" disabled={!valid || !sure || tx.busy}>
        Hand over
      </button>
      <TxStatus state={tx.state} />
    </form>
  );
}

// ------------------------------------------------------------------------------ the new owner

function AcceptOwnership({ owner }: { owner: Address }) {
  const tx = useTx();
  return (
    <NoticeScene title="Lucky Token is being handed to you">
      <p>
        The owner ({shortAddress(owner)}) asked this wallet to take over. Accept, and you&apos;ll be the one who mints
        charms, sets the rules and collects the fees.
      </p>
      <button
        className="btn primary big"
        disabled={tx.busy}
        onClick={() => tx.send({ ...luckyContract(), abi: luckyAbi, functionName: "acceptOwnership" })}
      >
        Accept ownership
      </button>
      <TxStatus state={tx.state} />
    </NoticeScene>
  );
}

// ------------------------------------------------------------------------------ helpers

const num = (n: number | bigint) => n.toLocaleString("en-US");

/** A balance to four decimal places at most: "0.48213…" → "0.4821". */
function roundAmount(value: string) {
  const [whole, part = ""] = value.split(".");
  const short = part.slice(0, 4).replace(/0+$/, "");
  return short ? `${whole}.${short}` : whole;
}
