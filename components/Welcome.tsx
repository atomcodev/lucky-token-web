"use client";

// Welcoming a charm's new guardian. When they accept a gift, confetti flies, and the charm's story so far is told
// as a little storybook: a cover, then one chapter for each guardian, with the luck they shared and their wish for
// whoever came next. It ends on the new guardian's own chapter, where a button takes them to pass the charm on when
// they're ready. Visitors who prefer less motion get no confetti, and the pages turn only when they ask.

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import Link from "next/link";
import type { Address } from "viem";
import { charmName } from "@/lib/charmNames";
import { cleanBlessing, isBlessingHidden } from "@/lib/gift";
import { charmLabel, formatDate, formatDay, formatSpan, shortAddress, useCharmHistory, type Offer, type Stop } from "@/lib/lucky";
import { Avatar } from "./art";
import { Subtitle } from "./Blessings";
import { CharmImage } from "./charm";
import { Mascot, useFx, type Mood } from "./fun";
import { useCalm } from "./motion";

const CONFETTI = ["🍀", "✨", "💛", "🎉", "💚", "🌟", "🌈"];

/** Confetti over the whole screen, once: two bursts from the coin, then a shower from the top. */
export function Celebration({ from }: { from: RefObject<HTMLElement | null> }) {
  const { layer, burst, rain } = useFx(90);
  useEffect(() => {
    const box = layer.current?.getBoundingClientRect();
    if (!box) return;
    const coin = from.current?.getBoundingClientRect();
    const x = coin ? coin.left - box.left + coin.width / 2 : box.width / 2;
    const y = coin ? coin.top - box.top + coin.height * 0.45 : box.height / 3;
    const timers = [
      window.setTimeout(() => burst(x, y, CONFETTI, 24, 170), 150),
      window.setTimeout(() => burst(x, y, CONFETTI, 18, 270), 520),
      window.setTimeout(() => rain(box.width, box.height, CONFETTI, 40), 800),
    ];
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [layer, burst, rain, from]);
  return <div className="fx-layer confetti-layer" ref={layer} aria-hidden />;
}

/* ------------------------------------------------------------------ the story */

type Chapter = {
  kind: "chapter";
  n: number;
  guardian: Address;
  /** Who passed it to them, or null if they claimed it. */
  cameFrom: Address | null;
  startedAt: number;
  /** How long they kept it, once known. */
  kept: number | null;
  /** The words they sent on with it, if they passed it on. */
  words: Offer | null;
  /** Who they passed it to; null if their time ran out and it went on to someone new. */
  passedTo: Address | null;
};
type Page = { kind: "cover" } | Chapter | { kind: "gap"; count: number } | { kind: "you"; n: number };

const FIRST = 1; // chapters always told from the start of a long journey
const LAST = 6; // and from its end

/**
 * The pages of the story: a cover, each earlier guardian's chapter, and the new guardian's own chapter last.
 * Just after accepting, the journey read from the chain may not include the new guardian yet; `gift` (the gift they
 * accepted) fills in how the last chapter ended.
 */
function storyPages(stops: Stop[], gift: Offer, you: Address | undefined): Page[] {
  const mineAt = stops.findIndex((s) => s.offer?.id === gift.id);
  const past = mineAt < 0 ? stops : stops.slice(0, mineAt);
  const mine = mineAt < 0 ? undefined : stops[mineAt];
  const chapters: Chapter[] = past.map((s, i) => {
    const next = past[i + 1] ?? mine;
    const last = i === past.length - 1;
    const passed = last ? s.guardian === gift.from : next?.offer?.from === s.guardian;
    return {
      kind: "chapter",
      n: i + 1,
      guardian: s.guardian,
      cameFrom: s.offer?.from ?? null,
      startedAt: s.startedAt,
      kept: next ? next.startedAt - s.startedAt : null,
      words: passed ? (last ? gift : next!.offer) : null,
      passedTo: passed ? (last ? (you ?? null) : next!.guardian) : null,
    };
  });
  const folded = chapters.length > FIRST + LAST + 1 ? chapters.length - FIRST - LAST : 0;
  const told: Page[] = folded
    ? [...chapters.slice(0, FIRST), { kind: "gap", count: folded }, ...chapters.slice(FIRST + folded)]
    : chapters;
  return [{ kind: "cover" }, ...told, { kind: "you", n: chapters.length + 1 }];
}

/** The text of a gift's words as shown, split into the luck story and the wish (at the first blank line). */
function wordsOf(offer: Offer | null) {
  if (!offer) return null;
  if (isBlessingHidden(offer.id)) return { hidden: true, story: "", wish: "" };
  const text = cleanBlessing(offer.blessing);
  if (!text) return null;
  const cut = text.indexOf("\n\n");
  return { hidden: false, story: cut < 0 ? text : text.slice(0, cut), wish: cut < 0 ? "" : text.slice(cut + 2) };
}

/** How long a page stays before turning by itself: longer when there's more to read. */
function pageTime(page: Page) {
  if (page.kind === "chapter") {
    const w = wordsOf(page.words);
    return w && !w.hidden ? Math.min(11_000, 4_500 + (w.story.length + w.wish.length) * 40) : 4_000;
  }
  return 3_800;
}

/** What Clover says on each page. */
function cloverLine(page: Page, fresh: boolean, name: (a: Address) => string, me: string): [Mood, string] {
  switch (page.kind) {
    case "cover":
      return fresh
        ? ["cheer", `Hooray, I'm yours now! 🎉 I'm ${me}. Want to hear where I've been?`]
        : ["happy", `Welcome back! It's me, ${me}. Here's my story so far.`];
    case "gap":
      return ["happy", "I met so many kind people along the way…"];
    case "you":
      return ["cheer", "And now I'm with you! ✨ Your chapter starts today."];
    case "chapter": {
      if (page.n === 1) return ["idle", "This is where my journey began."];
      if (page.cameFrom) return ["idle", `Then ${name(page.cameFrom)} sent me on to a new friend.`];
      return ["idle", "I waited a while, until someone new found me."];
    }
  }
}

export function CharmStory({
  id,
  journeyCount,
  expiresAt,
  gift,
  you,
  fresh,
}: {
  id: number;
  journeyCount: number;
  expiresAt: number;
  /** The gift that was just accepted. */
  gift: Offer;
  you: Address | undefined;
  /** Accepted just now, in this visit (rather than coming back to the page later). */
  fresh: boolean;
}) {
  const history = useCharmHistory(id, journeyCount);
  // Keep the last journey read while a newer one loads (right after accepting, it's read again), so the story
  // doesn't jump to its end and back.
  const [stops, setStops] = useState<Stop[] | null>(history.data ?? null);
  if (history.data && history.data !== stops) setStops(history.data);
  const loading = !stops && !history.error;

  const calm = useCalm();
  const [index, setIndex] = useState(0);
  const [dir, setDir] = useState<"next" | "back">("next");
  const [choice, setChoice] = useState<boolean | null>(null);
  const [held, setHeld] = useState(false);
  const paused = choice ?? calm;
  const { layer, burst } = useFx();
  const passBtn = useRef<HTMLAnchorElement>(null);

  const pages = storyPages(stops ?? [], gift, you);
  const last = pages.length - 1;
  const at = Math.min(index, last);
  const page = pages[at];
  const ending = page.kind === "you";
  const name = (a: Address) => (a === you ? "you" : shortAddress(a));
  const [mood, line] = cloverLine(page, fresh, name, charmName(id));
  const guardians = (stops ?? []).filter((s) => s.offer?.id !== gift.id).length + 1;
  const blessings = (stops ?? []).filter((s) => wordsOf(s.offer)).length + (stops?.some((s) => s.offer?.id === gift.id) ? 0 : wordsOf(gift) ? 1 : 0);

  function go(n: number) {
    const to = Math.max(0, Math.min(last, n));
    if (to === at) return;
    setDir(to > at ? "next" : "back");
    setIndex(to);
  }

  // Reaching your own chapter: a little burst around the button that takes you on.
  useEffect(() => {
    if (!ending) return;
    const t = window.setTimeout(() => {
      const box = layer.current?.getBoundingClientRect();
      const b = passBtn.current?.getBoundingClientRect();
      if (box && b) burst(b.left - box.left + b.width / 2, b.top - box.top + b.height / 2, CONFETTI, 16, 110);
    }, 650);
    return () => window.clearTimeout(t);
  }, [ending, layer, burst]);

  return (
    <div className="story">
      <div className="fx-layer" ref={layer} aria-hidden />
      <h3 className="sr-only">The story of {charmName(id)}</h3>
      <div className="pass-guide">
        <Mascot mood={mood} />
        <p className="guide-bubble">{line}</p>
      </div>

      <div
        className="story-book"
        onPointerEnter={(e) => e.pointerType === "mouse" && setHeld(true)}
        onPointerLeave={() => setHeld(false)}
        onFocus={() => setHeld(true)}
        onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setHeld(false)}
      >
        <div className="story-bars" aria-hidden>
          {pages.map((_, k) => (
            <span key={k} className={k < at || (ending && k === at) ? "done" : undefined}>
              {k === at && !ending && (
                <i
                  key={at}
                  className={paused || held || loading ? "paused" : undefined}
                  style={{ "--t": `${pageTime(page)}ms` } as CSSProperties}
                  onAnimationEnd={() => go(at + 1)}
                />
              )}
            </span>
          ))}
        </div>

        <article key={at} className={`story-page ${page.kind}`} data-dir={dir}>
          {page.kind === "cover" && (
            <div className="story-cover">
              <p className="cover-kicker">The story of</p>
              <h4 className="cover-title">
                {charmName(id)}
                <span className="sr-only">,</span>
                <span className="charm-no">Lucky Token {charmLabel(id)}</span>
              </h4>
              <span className="cover-stamp" aria-hidden>
                <CharmImage id={id} size={78} />
              </span>
              {loading ? (
                <p className="muted small">Opening the storybook…</p>
              ) : history.error && !stops ? (
                <p className="muted small">Its earlier chapters can&apos;t be read right now. Yours starts today.</p>
              ) : (
                <p className="cover-stats">
                  <span>
                    👥 <b>{guardians}</b> {guardians === 1 ? "guardian" : "guardians"}
                  </span>
                  <span>
                    💌 <b>{blessings}</b> {blessings === 1 ? "blessing" : "blessings"}
                  </span>
                  {stops?.[0] && <span>🗓️ since {formatDay(stops[0].startedAt)}</span>}
                </p>
              )}
            </div>
          )}

          {page.kind === "chapter" && <ChapterPage page={page} name={name} />}

          {page.kind === "gap" && (
            <div className="story-gap">
              <p className="gap-art" aria-hidden>
                🍀 ✨ 🍀
              </p>
              <h4 className="chapter-title">…and {page.count} more guardians</h4>
              <p className="chapter-quiet">Each of them kept it for a while, and let the luck travel on.</p>
            </div>
          )}

          {page.kind === "you" && (
            <div className="story-you">
              <header className="chapter-head">
                <span className="chapter-avatar">
                  {you ? <Avatar address={you} size={46} /> : <CharmImage id={id} size={46} />}
                  <b className="chapter-num">{page.n}</b>
                </span>
                <div>
                  <p className="chapter-kicker">Chapter {page.n}</p>
                  <h4 className="chapter-title">You ✨</h4>
                  <p className="chapter-meta">Yours until {formatDate(expiresAt)}</p>
                </div>
              </header>
              <p className="story-you-text">
                Keep it close and notice the good things, big and small. When you&apos;re ready, pass it on to a friend
                with the luck it brought you and a wish of your own.
              </p>
              <Link ref={passBtn} href={`/charm/${id}`} className="btn-chunky shine story-pass">
                🍀 Pass it on
              </Link>
              <p className="muted small story-no-rush">There&apos;s no rush: take the time you need.</p>
            </div>
          )}
        </article>
      </div>

      <div className="story-controls">
        <button type="button" className="story-nav" onClick={() => go(at - 1)} disabled={at === 0} aria-label="Previous page">
          ‹
        </button>
        {ending ? (
          <button type="button" className="story-play" onClick={() => go(0)}>
            ↺ Read again
          </button>
        ) : (
          <button type="button" className="story-play" onClick={() => setChoice(!paused)}>
            {paused ? "▶ Play" : "⏸ Pause"}
          </button>
        )}
        <button type="button" className="story-nav" onClick={() => go(at + 1)} disabled={ending} aria-label="Next page">
          ›
        </button>
        <span className="story-count" aria-live="polite">
          {at + 1} / {pages.length}
        </span>
        {!ending && (
          <button type="button" className="story-skip" onClick={() => go(last)}>
            Skip to your chapter »
          </button>
        )}
      </div>
    </div>
  );
}

function ChapterPage({ page, name }: { page: Chapter; name: (a: Address) => string }) {
  const words = wordsOf(page.words);
  // The wish appears after the story has finished appearing, word by word.
  const storyWords = words ? words.story.split(/\s+/).length : 0;
  const wait = `${Math.min(storyWords * 55, 2400) + 350}ms`;
  return (
    <>
      <header className="chapter-head">
        <span className="chapter-avatar">
          <Avatar address={page.guardian} size={46} />
          <b className="chapter-num">{page.n}</b>
        </span>
        <div>
          <p className="chapter-kicker">Chapter {page.n}</p>
          <h4 className="chapter-title" title={page.guardian}>
            {name(page.guardian) === "you" ? "You" : name(page.guardian)}
            {page.cameFrom ? ` got it from ${name(page.cameFrom)}` : page.n === 1 ? " found it first" : " found it waiting"}
          </h4>
          <p className="chapter-meta">
            {formatDay(page.startedAt)}
            {page.kept !== null && <> · kept it {formatSpan(page.kept)}</>}
          </p>
        </div>
      </header>

      {words?.hidden ? (
        <p className="chapter-quiet">These words have been hidden by the site.</p>
      ) : words ? (
        <div className="chapter-words">
          <p className="chapter-label">{words.wish ? "🍀 The luck it brought them" : "💌 Their words"}</p>
          <p className="chapter-story">
            <Subtitle text={words.story} />
          </p>
          {words.wish && (
            <div className="chapter-wish-wrap" style={{ "--wait": wait } as CSSProperties}>
              <p className="chapter-label">🌈 Their wish for the next guardian</p>
              <p className="chapter-wish">{words.wish}</p>
            </div>
          )}
        </div>
      ) : page.passedTo ? (
        <p className="chapter-quiet">They passed it on quietly, without words.</p>
      ) : page.kept !== null ? (
        <p className="chapter-quiet">When their time was up, the charm went on its way to someone new.</p>
      ) : null}

      {page.passedTo && (
        <p className="chapter-next">
          🎁 Passed it on to <b>{name(page.passedTo)}</b>
        </p>
      )}
    </>
  );
}
