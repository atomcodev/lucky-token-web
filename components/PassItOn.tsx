"use client";

// Passing a charm on, made playful: three steps (your luck, your wish, send), with Clover cheering you on, pops that
// fly from the cursor as you write, emoji and idea stickers to tap, and your words shown as a postcard before you
// send them. The story and the wish are sent as one blessing (see joinBlessing), so nothing changes on-chain.

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";
import { erc20Abi, type Hex } from "viem";
import { charmName } from "@/lib/charmNames";
import { luckyAbi } from "@/lib/abi";
import { contractAddress } from "@/lib/config";
import {
  MAX_BLESSING_BYTES,
  blessingBytes,
  cleanBlessing,
  createLinkKey,
  giftUrl,
  isBlessingHidden,
  joinBlessing,
  partTooShort,
  savedLinkKey,
  storyStarters,
  wishStarters,
} from "@/lib/gift";
import {
  charmLabel,
  formatAmount,
  formatDate,
  formatDuration,
  formatFee,
  luckyContract,
  useNow,
  type Charm,
  type Offer,
  type Settings,
} from "@/lib/lucky";
import { CharmImage } from "./charm";
import { Mascot, caretPoint, useFx, wobble, type Mood } from "./fun";
import { Blessing } from "./Journey";
import { TxStatus, useTx, useWallet } from "./wallet";

const STEPS = [
  { icon: "🍀", label: "Your luck" },
  { icon: "🌈", label: "Your wish" },
  { icon: "🎁", label: "Send" },
] as const;

const TYPING_POPS = [
  ["🍀", "✨", "💛", "⭐"],
  ["🌈", "💚", "✨", "🌟"],
];
const EMOJI = ["🍀", "✨", "💚", "🌈", "🎉", "🙏", "😊"];
const PRAISE = [
  ["Lovely!", "How lucky!", "Wonderful!"],
  ["So kind!", "Beautiful!", "Aww!"],
];
const CONFETTI = ["🍀", "✨", "💛", "🎉", "💚", "🌟"];
// The end of a word: a space or punctuation, or a character of a script written without spaces between words.
const WORD_END = /[\s\p{P}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

type Step = 0 | 1 | 2;

export function CreateGift({
  charm,
  settings,
  replacing,
  onDone,
  onKeepCurrent,
}: {
  charm: Charm;
  settings: Settings;
  replacing: boolean;
  onDone: () => void;
  onKeepCurrent?: () => void;
}) {
  const now = useNow();
  const { address } = useWallet();
  const client = usePublicClient();
  const tx = useTx();
  const approveTx = useTx();
  const ids = useId();
  const [step, setStep] = useState<Step>(0);
  const [dir, setDir] = useState<"next" | "back">("next");
  const [parts, setParts] = useState<[string, string]>(["", ""]);
  const [mood, setMood] = useState<Mood>("idle");
  const [say, setSay] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const lastPop = useRef(0);
  const moodTimer = useRef(0);
  const pauseTimer = useRef(0);
  const cheered = useRef([false, false]);
  const fx = useFx();

  const blessing = joinBlessing(parts[0], parts[1]);
  const left = MAX_BLESSING_BYTES - blessingBytes(blessing);
  const tooLong = left < 0;
  const short = [partTooShort(parts[0]), partTooShort(parts[1])];
  const reachable = [true, !short[0], !short[0] && !short[1]];

  // With a stablecoin fee, the contract may take the fee only after the sender allows it (one extra step).
  const allowance = useQuery({
    queryKey: ["allowance", settings.feeToken, address],
    enabled: !settings.fee.native && !!address && !!client,
    queryFn: () =>
      client!.readContract({
        address: settings.feeToken,
        abi: erc20Abi,
        functionName: "allowance",
        args: [address!, contractAddress!],
      }),
  });
  const needsApproval = !settings.fee.native && (allowance.data ?? 0n) < settings.passFee;

  useEffect(
    () => () => {
      window.clearTimeout(moodTimer.current);
      window.clearTimeout(pauseTimer.current);
    },
    [],
  );
  // After moving to a writing step, the cursor goes straight into its box (not on first show: the tab may be hidden).
  useEffect(() => {
    if (!moved.current || step === 2) return;
    const el = box.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, [step]);

  function feel(m: Mood, ms = 1600) {
    setMood(m);
    window.clearTimeout(moodTimer.current);
    moodTimer.current = window.setTimeout(() => setMood("idle"), ms);
  }

  /** A point in the effects layer: the cursor in the text box, or the top of the speech bubble. */
  function spot(at: "caret" | "bubble") {
    const layer = fx.layer.current?.getBoundingClientRect();
    const el = at === "caret" ? box.current : bubble.current;
    if (!layer || !el) return null;
    const r = el.getBoundingClientRect();
    if (at === "bubble") return { x: r.left - layer.left + r.width * 0.78, y: r.top - layer.top + 8 };
    const c = caretPoint(el as HTMLTextAreaElement);
    return { x: r.left - layer.left + c.x, y: r.top - layer.top + c.y };
  }

  /** The story or wish reached "enough words": Clover is delighted (once, until it is cut short again). */
  function cheer(i: 0 | 1) {
    window.clearTimeout(pauseTimer.current);
    cheered.current[i] = true;
    feel("happy", 1900);
    setSay(i === 0 ? "Lovely! Add more if you like, then on to your wish." : "Your friend will love this! Ready when you are.");
    const p = spot("bubble");
    if (p) {
      fx.burst(p.x, p.y, TYPING_POPS[i], 10);
      fx.word(p.x, p.y - 8, pick(PRAISE[i]));
    }
  }

  function write(value: string) {
    if (step === 2) return;
    const i = step;
    const before = parts[i];
    setParts((p) => (i === 0 ? [value, p[1]] : [p[0], value]));
    setTried(false);
    const t = performance.now();
    if (t - lastPop.current > 70) {
      lastPop.current = t;
      const p = spot("caret");
      if (p && value.length > before.length) fx.pop(p.x, p.y, pick(TYPING_POPS[i]));
      else if (p && value.length < before.length && Math.random() < 0.3) fx.pop(p.x, p.y, "💨", 14);
      wobble(bubble.current, "squash");
    }
    // Cheer when a word is finished (or after a short pause), not halfway through one.
    window.clearTimeout(pauseTimer.current);
    let now = false;
    if (partTooShort(value)) cheered.current[i] = false;
    else if (!cheered.current[i]) {
      const caret = box.current?.selectionStart ?? value.length;
      now = value.length - before.length > 1 || WORD_END.test(value.slice(Math.max(0, caret - 1), caret));
      if (!now) pauseTimer.current = window.setTimeout(() => cheer(i), 1100);
    }
    if (now) cheer(i);
    else if (mood !== "happy") {
      setSay(null);
      feel("typing", 900);
    }
  }

  function addEmoji(e: string) {
    const el = box.current;
    if (!el || step === 2) return;
    const v = parts[step];
    const from = el.selectionStart ?? v.length;
    const to = el.selectionEnd ?? v.length;
    const p = spot("caret");
    if (p) fx.pop(p.x, p.y, e, 30);
    write(v.slice(0, from) + e + v.slice(to));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(from + e.length, from + e.length);
    });
  }

  function takeStarter(s: string) {
    write(s);
    requestAnimationFrame(() => {
      const el = box.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }

  function go(n: Step) {
    if (n === step) return;
    moved.current = true;
    window.clearTimeout(pauseTimer.current);
    setDir(n > step ? "next" : "back");
    setStep(n);
    setSay(null);
    setTried(false);
    setMood(n === 2 ? "happy" : "idle");
  }

  /** "Not yet": Clover shakes its head and the bubble wobbles. */
  function notYet(message: string) {
    setTried(true);
    feel("worried", 1500);
    setSay(message);
    wobble(bubble.current, "shake");
    box.current?.focus();
  }

  function next() {
    if (step === 2) return;
    if (short[step]) return notYet(step === 0 ? "Tell me a little more, just a few words 🙂" : "A few words for your friend, please 🙂");
    if (tooLong) return notYet("That's a lot of luck! Please make it a little shorter.");
    go((step + 1) as Step);
  }

  async function send() {
    if (short[0] || short[1]) return go(short[0] ? 0 : 1);
    const key = createLinkKey(); // saved in this browser before paying, so the link can always be shown again
    const ok = await tx.send({
      ...luckyContract(),
      abi: luckyAbi,
      functionName: "offerPass",
      args: [BigInt(charm.id), key.address, settings.passFee, blessing],
      value: settings.fee.native ? settings.passFee : undefined,
    });
    if (ok) onDone();
    else feel("worried", 2200);
  }

  const guide =
    say ??
    (tx.state.status === "wallet"
      ? "Confirm in your wallet, and off I go! 🎒"
      : tx.state.status === "pending"
        ? "On my way to your friend…"
        : step === 0
          ? "What lucky thing happened while you held me?"
          : step === 1
            ? "Now make a wish for the friend who holds me next!"
            : replacing
              ? "A fresh link with your words. Ready?"
              : "Here's your postcard. Ready to send the luck?");

  const need =
    step < 2 && tried && short[step]
      ? step === 0
        ? "Share the luck it brought you: a few words at least."
        : "Add a few words of wishes for your friend."
      : step < 2 && tooLong
        ? "A little too long: your story and wish share one limit of 280 (emoji and some scripts count extra)."
        : "";

  const field = `${ids}-field`;
  const needId = `${ids}-need`;

  return (
    <div className="panel gift-panel pass">
      <div className="fx-layer" ref={fx.layer} aria-hidden />
      <h3 className="sr-only">{replacing ? "Make a new gift link" : "Pass it to a friend"}</h3>
      {replacing && (
        <p className="pass-note">
          <span aria-hidden>♻️</span> A new link replaces your current one, and its fee comes back to you in the same
          step.{" "}
          {onKeepCurrent && (
            <button className="link small" onClick={onKeepCurrent}>
              Keep my current link
            </button>
          )}
        </p>
      )}

      <div className="pass-top">
        <ol className="pass-steps" aria-label="Passing it on">
          {STEPS.map((s, i) => (
            <li key={s.label} className={i < step ? "done" : i === step ? "now" : ""}>
              <button
                type="button"
                className="pass-node"
                disabled={!reachable[i] || tx.busy}
                aria-current={i === step ? "step" : undefined}
                onClick={() => go(i as Step)}
              >
                <span className="pass-icon" aria-hidden>
                  {i < step ? "✓" : s.icon}
                </span>
                <span className="pass-label">{s.label}</span>
              </button>
              {i < STEPS.length - 1 && <span className={i < step ? "pass-track full" : "pass-track"} aria-hidden />}
            </li>
          ))}
        </ol>
        <span className="pass-time" title={`You're its guardian until ${formatDate(charm.expiresAt)}`}>
          ⏳ {formatDuration(charm.expiresAt - now)} with you
        </span>
      </div>

      <div className="pass-guide">
        <Mascot mood={tx.busy ? "cheer" : mood} />
        <p className="guide-bubble" role="status">
          {guide}
        </p>
      </div>

      <div key={step} className="pass-step" data-dir={dir}>
        {step < 2 ? (
          <>
            <div ref={bubble} className={tried && short[step] ? "bubble invalid" : "bubble"}>
              <label className="sr-only" htmlFor={field}>
                {step === 0 ? "Your luck story: what luck came your way while you had the charm" : "Your wish for your friend"}
              </label>
              <textarea
                id={field}
                ref={box}
                rows={4}
                value={parts[step as 0 | 1]}
                required
                maxLength={MAX_BLESSING_BYTES}
                aria-invalid={!!need}
                aria-describedby={needId}
                placeholder={
                  step === 0 ? "While I had this charm… (good news, a calmer week, a small joy)" : "I wish you…"
                }
                onChange={(e) => write(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    next();
                  }
                }}
              />
              <div className="bubble-foot">
                <div className="emoji-row" role="group" aria-label="Add an emoji">
                  {EMOJI.map((e) => (
                    <button key={e} type="button" className="emoji-btn" aria-label={`Add ${e}`} onClick={() => addEmoji(e)}>
                      {e}
                    </button>
                  ))}
                </div>
                <Meter left={left} />
              </div>
            </div>
            <p id={needId} className={need ? "pass-need on" : "pass-need"} role="status">
              {need}
            </p>
            <p className="stickers-label">Need an idea? Tap one, then make it yours:</p>
            <div className="stickers">
              {(step === 0 ? storyStarters : wishStarters).map((s, k) => (
                <button
                  key={s}
                  type="button"
                  className={`sticker s${k % 4}`}
                  style={{ "--tilt": `${[-2, 1.5, -1, 2][k % 4]}deg` } as CSSProperties}
                  onClick={() => takeStarter(s)}
                >
                  {s}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <Postcard id={charm.id} story={cleanBlessing(parts[0])} wish={cleanBlessing(parts[1])} />
            <ul className="pass-facts">
              <li>
                <span aria-hidden>🪙</span> <b>{formatFee(settings)}</b> fee + gas, back to you if nobody accepts
              </li>
              <li>
                <span aria-hidden>🎁</span> Free for your friend to accept
              </li>
              <li>
                <span aria-hidden>⏳</span> Link works until {formatDate(charm.expiresAt)}
              </li>
              <li>
                <span aria-hidden>🌍</span> Your words are public and permanent
              </li>
            </ul>
            <p className="muted small">
              They stay on the charm&apos;s journey for everyone to read and can&apos;t be deleted. Your friend sees them
              before accepting. Leave out names and private details.
            </p>
          </>
        )}
      </div>

      <div className="pass-actions">
        {step > 0 && (
          <button type="button" className="btn-back" disabled={tx.busy} onClick={() => go((step - 1) as Step)}>
            ← Back
          </button>
        )}
        {step < 2 ? (
          <button type="button" className="btn-chunky green" onClick={next}>
            {step === 0 ? "Next: your wish →" : "Next: send it →"}
          </button>
        ) : needsApproval ? (
          <button
            type="button"
            className="btn-chunky green"
            disabled={approveTx.busy}
            onClick={() =>
              approveTx.send({
                address: settings.feeToken,
                abi: erc20Abi,
                functionName: "approve",
                args: [contractAddress!, settings.passFee],
              })
            }
          >
            {approveTx.busy ? "Allowing…" : `First, allow the ${formatFee(settings)} fee`}
          </button>
        ) : (
          <button
            type="button"
            className={tx.busy || settings.paused ? "btn-chunky gold" : "btn-chunky gold shine"}
            disabled={tx.busy || tooLong || settings.paused}
            onClick={send}
          >
            {settings.paused
              ? "Paused"
              : tx.state.status === "wallet"
                ? "Check your wallet…"
                : tx.busy
                  ? "Sending the luck…"
                  : `🎁 ${replacing ? "Make the new link" : "Send the luck"} · ${formatFee(settings)}`}
          </button>
        )}
      </div>
      <TxStatus state={approveTx.state} />
      <TxStatus state={tx.state} />
    </div>
  );
}

/** How much room is left for the story and wish together, as a small ring. */
function Meter({ left }: { left: number }) {
  const used = Math.min(1, Math.max(0, 1 - left / MAX_BLESSING_BYTES));
  const r = 15;
  const c = 2 * Math.PI * r;
  return (
    <span className={left < 0 ? "meter over" : left < 40 ? "meter low" : "meter"} title="Room left for your story and wish">
      <svg viewBox="0 0 40 40" aria-hidden>
        <circle className="meter-bg" cx="20" cy="20" r={r} />
        <circle className="meter-fill" cx="20" cy="20" r={r} strokeDasharray={`${c * used} ${c}`} />
      </svg>
      <span className="meter-num" aria-hidden>
        {left}
      </span>
      <span className="sr-only">{left} left</span>
    </span>
  );
}

/** Your words as a postcard, with the charm as its stamp. */
export function Postcard({ id, story, wish }: { id: number; story: string; wish?: string }) {
  return (
    <figure className="postcard">
      <blockquote className="postcard-words">
        <p className="postcard-story">{story}</p>
        {wish && <p className="postcard-wish">{wish}</p>}
      </blockquote>
      <div className="postcard-side" aria-hidden>
        <span className="postcard-stamp">
          <CharmImage id={id} size={54} />
        </span>
        <span className="postcard-mark">Let luck travel</span>
      </div>
    </figure>
  );
}

/** A stored blessing as a postcard: the story and the wish are split at the first blank line. */
function SentPostcard({ id, offer }: { id: number; offer: Offer }) {
  if (isBlessingHidden(offer.id)) return <Blessing offerId={offer.id} text={offer.blessing} />;
  const text = cleanBlessing(offer.blessing);
  if (!text) return null;
  const cut = text.indexOf("\n\n");
  return cut < 0 ? <Postcard id={id} story={text} /> : <Postcard id={id} story={text.slice(0, cut)} wish={text.slice(cut + 2)} />;
}

/** The gift link, ready to send. Just after it's made, it arrives with a little confetti. */
export function GiftLinkReady({
  charm,
  settings,
  offer,
  fresh,
  onReplace,
}: {
  charm: Charm;
  settings: Settings;
  offer: Offer;
  fresh: boolean;
  onReplace: () => void;
}) {
  const tx = useTx();
  const fx = useFx();
  const { burst } = fx;
  const copyBtn = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);
  const [key, setKey] = useState<Hex | null>(null);
  const [origin, setOrigin] = useState("");
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    setKey(savedLinkKey(offer.linkKey));
    setOrigin(window.location.origin);
    setCanShare(typeof navigator.share === "function");
  }, [offer.linkKey]);
  useEffect(() => {
    if (!fresh) return;
    const t = window.setTimeout(() => {
      const w = fx.layer.current?.clientWidth ?? 0;
      burst(w / 2, 60, CONFETTI, 22, 150);
    }, 150);
    return () => window.clearTimeout(t);
  }, [fresh, burst, fx.layer]);
  const url = key ? giftUrl(origin, offer.id, key) : "";

  async function copy() {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    const layer = fx.layer.current?.getBoundingClientRect();
    const b = copyBtn.current?.getBoundingClientRect();
    if (layer && b) fx.burst(b.left - layer.left + b.width / 2, b.top - layer.top, ["✨", "🍀", "💛"], 8, 50);
    setTimeout(() => setCopied(false), 2000);
  }

  async function share() {
    try {
      await navigator.share({
        title: "A lucky charm for you",
        text: `I'm passing you ${charmName(charm.id)}, a Lucky Token charm (${charmLabel(charm.id)}), with the luck it brought me and a wish for you. Open the link to accept it, it's free.`,
        url,
      });
    } catch {
      // The share sheet was closed.
    }
  }

  return (
    <div className="panel gift-panel pass ready">
      <div className="fx-layer" ref={fx.layer} aria-hidden />
      <h3 className="sr-only">Your gift link is ready</h3>
      <div className="pass-guide">
        <Mascot mood="cheer" />
        <p className="guide-bubble" role="status">
          {key ? "I'm all packed! Send this link to your friend 💌" : "Your gift link is ready, on another device."}
        </p>
      </div>
      {key ? (
        <div className="link-card">
          <label className="link-pill">
            <span aria-hidden>🔗</span>
            <span className="sr-only">Gift link</span>
            <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <div className="link-actions">
            <button ref={copyBtn} type="button" className="btn-chunky gold" onClick={copy}>
              {copied ? "✓ Copied!" : "📋 Copy link"}
            </button>
            {canShare && (
              <button type="button" className="btn-chunky green" onClick={share}>
                ↗ Share
              </button>
            )}
          </div>
          <p className="link-warn">
            <span aria-hidden>🔒</span> <b>Anyone with this link can accept the charm</b>, so send it only to your friend.
            When they accept, {charmName(charm.id)} moves to their wallet with your words.
          </p>
        </div>
      ) : (
        <p className="warn-box">
          This gift link was made in another browser or on another device, so it can&apos;t be shown here. Open this page
          there to copy it, or make a new link here.
        </p>
      )}

      <SentPostcard id={charm.id} offer={offer} />

      <p className="waiting">
        <span className="pulse" aria-hidden /> Waiting for your friend to accept. The link works until{" "}
        {formatDate(charm.expiresAt)}.
      </p>
      <div className="row">
        <button className="btn" onClick={onReplace}>
          Make a new link
        </button>
        <button
          className="btn subtle"
          disabled={tx.busy}
          onClick={() =>
            tx.send({ ...luckyContract(), abi: luckyAbi, functionName: "cancelOffer", args: [BigInt(offer.id)] })
          }
        >
          {tx.busy ? "Taking it back…" : `Take it back · refund ${formatAmount(settings, offer.fee)}`}
        </button>
      </div>
      <TxStatus state={tx.state} />
    </div>
  );
}
