"use client";

// Blessings as the site shows them: a small ticker on the home screen and a full-screen "cinema" where each blessing
// appears like a film's subtitles. Text is always shown as plain text, cleaned first (see cleanBlessing).

import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatar, CloverMark } from "./art";
import { useCalm } from "./motion";
import { charmName } from "@/lib/charmNames";
import { cleanBlessing, isBlessingHidden } from "@/lib/gift";
import { charmLabel, shortAddress, useRecentBlessings, type Offer } from "@/lib/lucky";

/** The latest blessings from accepted gifts that this site shows. */
export function useBlessingList(limit: number) {
  const recent = useRecentBlessings(limit);
  const list = (recent.data ?? []).filter((o) => !isBlessingHidden(o.id) && cleanBlessing(o.blessing) !== "");
  return { list, loading: recent.isLoading, error: recent.error };
}

/**
 * Moves through a list on its own every `ms`, while nothing holds it (a pointer or focus resting on it) and the
 * visitor hasn't paused it. For visitors who prefer less motion it starts paused, and moves only if they press Play.
 */
function useAutoAdvance(count: number, ms: number) {
  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  const [choice, setPaused] = useState<boolean | null>(null);
  const calm = useCalm();
  const paused = choice ?? calm;
  useEffect(() => {
    if (paused || held || count < 2) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % count), ms);
    return () => clearInterval(t);
  }, [paused, held, count, ms, index]);
  const go = (i: number) => setIndex(((i % count) + count) % count);
  return { index: count ? index % count : 0, go, paused, setPaused, setHeld };
}

/** Words that appear one after another, like subtitles. Screen readers get the sentence as normal text. */
export function Subtitle({ text }: { text: string }) {
  const parts = text.split(/(\s+)/);
  let w = 0;
  return (
    <span className="subtitle">
      {parts.map((p, i) =>
        /^\s+$/.test(p) || p === "" ? (
          p
        ) : (
          <span key={i} className="word" style={{ animationDelay: `${Math.min(w++ * 55, 2400)}ms` }}>
            {p}
          </span>
        ),
      )}
    </span>
  );
}

/** A small card on the home screen that turns through recent blessings. */
export function BlessingTicker() {
  const { list } = useBlessingList(6);
  const { index, go, setHeld } = useAutoAdvance(list.length, 7000);
  if (!list.length) return null;
  const o = list[index];
  return (
    <aside
      className="ticker glass"
      aria-label="Recent blessings"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <p className="ticker-head">
        <span>Recent blessings</span>
        <Link href="/blessings">See all</Link>
      </p>
      <figure className="ticker-quote" key={o.id}>
        <blockquote>
          <p>{cleanBlessing(o.blessing)}</p>
        </blockquote>
        <figcaption>
          <Avatar address={o.from} size={20} /> <span className="addr">{shortAddress(o.from)}</span> · with{" "}
          <Link href={`/charm/${o.tokenId}`} title={charmLabel(o.tokenId)}>
            {charmName(o.tokenId)}
          </Link>
        </figcaption>
      </figure>
      {list.length > 1 && <Dots count={list.length} index={index} go={go} label="Show blessing" />}
    </aside>
  );
}

function Dots({ count, index, go, label }: { count: number; index: number; go: (i: number) => void; label: string }) {
  return (
    <div className="dots">
      {Array.from({ length: count }, (_, i) => (
        <button key={i} type="button" aria-label={`${label} ${i + 1} of ${count}`} aria-current={i === index} onClick={() => go(i)} />
      ))}
    </div>
  );
}

/** The blessings screen: one blessing at a time, large, with the charm and the guardian it came from. */
export function BlessingCinema() {
  const { list, loading, error } = useBlessingList(12);
  const { index, go, paused, setPaused } = useAutoAdvance(list.length, 9000);
  if (error) return <p className="status err">Couldn&apos;t read the blessings: {error.message}</p>;
  if (loading) return <p className="cinema-wait">Gathering blessings…</p>;
  if (!list.length)
    return (
      <div className="cinema-empty">
        <CloverMark size={44} />
        <p>No blessings yet. The first one will be shared when a charm is passed to a friend.</p>
        <Link href="/" className="btn gold">
          Find a charm
        </Link>
      </div>
    );
  const o: Offer = list[index];
  return (
    <div className="cinema">
      <figure className="cinema-frame" key={o.id} aria-live="polite">
        <blockquote>
          <p>
            <Subtitle text={cleanBlessing(o.blessing)} />
          </p>
        </blockquote>
        <figcaption>
          <Avatar address={o.from} size={30} />
          <span>
            <Link href={`/passport/${o.from}`} className="addr">
              {shortAddress(o.from)}
            </Link>{" "}
            passed on{" "}
            <Link href={`/charm/${o.tokenId}`} title={charmLabel(o.tokenId)}>
              {charmName(o.tokenId)}
            </Link>
          </span>
        </figcaption>
      </figure>
      <div className="cinema-controls">
        <button type="button" className="round-btn" aria-label="Previous blessing" onClick={() => go(index - 1)}>
          ‹
        </button>
        <Dots count={list.length} index={index} go={go} label="Show blessing" />
        <button type="button" className="round-btn" aria-label="Next blessing" onClick={() => go(index + 1)}>
          ›
        </button>
        <button type="button" className="link-btn pause" onClick={() => setPaused(!paused)} aria-pressed={paused}>
          {paused ? "Play" : "Pause"}
        </button>
      </div>
    </div>
  );
}
