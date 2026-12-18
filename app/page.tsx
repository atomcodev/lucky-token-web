"use client";

import { Fragment, useEffect, useRef, useState, ViewTransition, type CSSProperties } from "react";
import Link from "next/link";
import { CloverMark } from "@/components/art";
import { BlessingTicker } from "@/components/Blessings";
import { StatePill, TimeBar } from "@/components/charm";
import { Coin3D } from "@/components/Coin3D";
import { CharmBoard, CharmStrip, FindCharm, type CharmState } from "@/components/Picker";
import { useCalm } from "@/components/motion";
import { NoticeScene, Scene } from "@/components/Stage";
import { useWallet } from "@/components/wallet";
import { charmName } from "@/lib/charmNames";
import { contractAddress } from "@/lib/config";
import {
  charmLabel,
  formatDuration,
  formatPeriod,
  isActive,
  randomFreeCharm,
  useCharms,
  useFreeClaims,
  useNow,
  useSettings,
  type Charm,
} from "@/lib/lucky";

type Filter = "all" | "free" | "traveling" | "yours";

/** The home screen: choose a charm. The chosen charm turns gently in the middle of the world. */
export default function Home() {
  const settings = useSettings();
  const charms = useCharms(settings.data?.totalMinted);
  const freeClaims = useFreeClaims();
  const now = useNow(5000);
  const { address } = useWallet();
  const [filter, setFilter] = useState<Filter>("all");
  const [picked, setPicked] = useState<number | null>(null);
  const [draws, setDraws] = useState(0);
  const [board, setBoard] = useState(false);
  const play = useIntroPlay();
  // Each visit gets its own order for suggesting a free charm (see `suggested`).
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 31));

  const list = charms.data ?? [];
  const free = list.filter((c) => !isActive(c, now));
  const traveling = list.filter((c) => isActive(c, now));
  const yours = address ? traveling.filter((c) => c.guardian === address) : [];
  const shown = filter === "free" ? free : filter === "traveling" ? traveling : filter === "yours" ? yours : list;
  const stateOf = (c: Charm): CharmState => (yours.includes(c) ? "mine" : isActive(c, now) ? "traveling" : "free");
  // The free charm suggested to this visitor: a different one for each visit, so people arriving together don't all
  // reach for the same charm. It stays put while other charms come and go.
  const rank = (id: number) => Math.imul(id ^ seed, 2654435761) >>> 0;
  const suggested = free.reduce<Charm | undefined>((best, c) => (!best || rank(c.id) < rank(best.id) ? c : best), undefined);
  // Start on your own charm if you have one, otherwise on the suggested free one.
  const current =
    shown.find((c) => c.id === picked) ??
    shown.find((c) => yours.includes(c)) ??
    (suggested && shown.includes(suggested) ? suggested : undefined) ??
    shown[0];
  const at = current ? shown.indexOf(current) : -1;
  const step = (d: number) => {
    if (shown.length) setPicked(shown[(at + d + shown.length) % shown.length].id);
  };

  /** Puts a charm on the stage, showing all charms if the current filter hides it. */
  function choose(id: number) {
    const c = list.find((x) => x.id === id);
    if (!c) return;
    if (!shown.includes(c)) setFilter("all");
    setPicked(id);
  }

  /** A lucky draw: another free charm, at random. */
  function draw() {
    const next = randomFreeCharm(list, now, current?.id);
    if (!next) return;
    if (filter === "traveling" || filter === "yours") setFilter("free");
    setPicked(next.id);
    setDraws((n) => n + 1);
  }

  // ← and → move between the charms.
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  });
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      if (e.altKey || e.ctrlKey || e.metaKey || t.closest("input, textarea, select, [role=tablist]")) return;
      if (e.key === "ArrowLeft") stepRef.current(-1);
      else if (e.key === "ArrowRight") stepRef.current(1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!contractAddress) {
    return (
      <NoticeScene title="Setup needed">
        <p>Set NEXT_PUBLIC_CONTRACT_ADDRESS in web/.env.local. See the README.</p>
      </NoticeScene>
    );
  }

  const s = settings.data;
  const stops = list.reduce((sum, c) => sum + c.journeyCount, 0);
  const filters: [Filter, string, number][] = [
    ["all", "All", list.length],
    ["free", "Free", free.length],
    ["traveling", "Traveling", traveling.length],
  ];
  if (yours.length) filters.push(["yours", "Yours", yours.length]);

  return (
    <Scene name="home">
      <div className="home">
        <section className={play ? "home-intro play" : "home-intro"}>
          <h1>
            <Words text="Let luck travel" />
          </h1>
          <p className="lede">
            <Words text={LEDE} />
          </p>
          <FriendThought play={play} />
          {s && <Promises period={s.guardianPeriod} free={!!freeClaims.data} play={play} />}
          {s && list.length > 0 && (
            <Stats
              play={play}
              items={[
                [free.length, "free to claim"],
                [traveling.length, "in someone's care"],
                [stops, "stops so far"],
              ]}
            />
          )}
          {settings.error && <p className="status err">Can&apos;t reach the contract: {settings.error.message}</p>}
          {s?.paused && <p className="status warn-box">Lucky Token is paused for maintenance.</p>}
        </section>

        <section className="home-stage" aria-label="Chosen charm">
          {current ? (
            <>
              <div className="stage-coin">
                {shown.length > 1 && (
                  <button
                    type="button"
                    className="round-btn stage-arrow prev"
                    aria-label="Previous charm"
                    onClick={() => step(-1)}
                  >
                    ‹
                  </button>
                )}
                <ViewTransition name={`coin-${current.id}`} share="morph" default="none">
                  <Link
                    href={`/charm/${current.id}`}
                    className="coin-link"
                    draggable={false}
                    aria-label={`Open ${charmName(current.id)}, ${charmLabel(current.id)}`}
                  >
                    <span className="float">
                      <Coin3D id={current.id} size={300} />
                    </span>
                    <span className="charm-shadow" aria-hidden />
                  </Link>
                </ViewTransition>
                {shown.length > 1 && (
                  <button type="button" className="round-btn stage-arrow next" aria-label="Next charm" onClick={() => step(1)}>
                    ›
                  </button>
                )}
              </div>
              <StageCard
                charm={current}
                period={s?.guardianPeriod}
                now={now}
                mine={yours.includes(current)}
                free={!!freeClaims.data}
                total={list.length}
                draws={draws}
                onDraw={free.some((c) => c.id !== current.id) ? draw : undefined}
              />
            </>
          ) : (
            <div className="stage-wait">
              <CloverMark size={56} />
              <p>
                {charms.isLoading || !s
                  ? "Gathering the charms…"
                  : s.totalMinted === 0
                    ? "No charms have been minted yet."
                    : filter === "free"
                      ? "Every charm is in someone's care right now. Check back soon."
                      : "No charm is traveling right now."}
              </p>
            </div>
          )}
        </section>

        <div className="home-ticker">
          <BlessingTicker />
        </div>

        {list.length > 0 && (
          <section className="home-picker" aria-label="Choose a charm">
            <div className="filters" role="group" aria-label="Show charms">
              {filters.map(([key, label, n]) => (
                <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>
                  {label} <span className="count">{n}</span>
                </button>
              ))}
            </div>
            <CharmStrip charms={shown} currentId={current?.id} stateOf={stateOf} onPick={setPicked} />
            <div className="picker-tools">
              <FindCharm total={list.length} onFind={choose} />
              <button
                type="button"
                className="board-open"
                aria-label={`See all ${list.length} charms`}
                onClick={() => setBoard(true)}
              >
                <span aria-hidden>▦</span> <span className="board-open-label">All {list.length}</span>
              </button>
            </div>
          </section>
        )}
        <CharmBoard
          open={board}
          onClose={() => setBoard(false)}
          charms={list}
          stateOf={stateOf}
          currentId={current?.id}
          onPick={(id) => {
            choose(id);
            setBoard(false);
          }}
        />
      </div>
    </Scene>
  );
}

/** People a visitor might think of, shown one at a time, once through. */
const FRIENDS = [
  "a friend starting a new job",
  "someone waiting on big news",
  "a parent who lives far away",
  "a friend having a hard week",
  "someone moving to a new city",
  "a friend getting well again",
  "someone trying something brave",
  "an old friend you miss",
];
const LAST_THOUGHT = "the one who just came to mind";

/**
 * "Who could use a little luck right now?" The answer changes every few seconds, writing itself letter by letter while
 * the last one floats away, then rests on whoever the visitor thought of. Every line sits in the same spot, so the box
 * is as tall as the longest and never jumps. Hovering holds a line.
 * On phones the question is left out and each answer carries on from the heading: "Let luck travel… to a friend
 * starting a new job" (the hidden "to" shows there, and the line is lowercased).
 */
function FriendThought({ play }: { play: boolean }) {
  const calm = useCalm();
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  // With motion turned down, only the last thought shows, and it stands on its own.
  const lines = calm ? [LAST_THOUGHT] : [...FRIENDS, `or ${LAST_THOUGHT}`];
  const shown = calm ? 0 : at;
  useEffect(() => {
    if (calm || held || at >= FRIENDS.length) return;
    // The first answer waits for the opening words to finish when they play.
    const t = window.setTimeout(() => setAt(at + 1), at === 0 ? (play ? 5600 : 3600) : 2800);
    return () => window.clearTimeout(t);
  }, [at, calm, held, play]);
  return (
    <div className="friend-thought" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
      <p className="friend-ask">Who could use a little luck right now?</p>
      <p
        className="friend-line"
        aria-hidden
        style={{ "--line-wait": play && at === 0 ? "1900ms" : "0ms" } as CSSProperties}
      >
        {lines.map((line, i) => {
          const or = line.startsWith("or ");
          const rest = or ? line.slice(3) : line;
          const body = or ? rest : rest[0].toUpperCase() + rest.slice(1);
          const state = i === shown ? "on" : i === shown - 1 ? "off" : "";
          return (
            <span key={line} className={`${state}${i === lines.length - 1 ? " last" : ""}`}>
              {or && "Or "}
              <span className="to">to </span>
              {i === shown ? <Letters text={body} /> : body}
            </span>
          );
        })}
      </p>
      <p className="sr-only">
        Maybe {FRIENDS.join(", ")}, or {LAST_THOUGHT}.
      </p>
    </div>
  );
}

/** Three small reassurances before claiming. Each arrives in turn, its clover popping in. */
function Promises({ period, free, play }: { period: number; free: boolean; play: boolean }) {
  const wait = useIntroWait(2300);
  const items = [
    free ? "Free to claim, nothing to buy" : "No fee to claim, nothing to buy",
    `Yours to keep close for ${formatPeriod(period)}`,
    "It can't be sold, only given",
  ];
  return (
    <ul className="promises" style={play ? ({ "--wait": wait } as CSSProperties) : undefined}>
      {items.map((text, i) => (
        <li key={i} style={{ "--i": i } as CSSProperties}>
          <CloverMark size={15} />
          {text}
        </li>
      ))}
    </ul>
  );
}

/** The counts under the intro. On the first visit they count up from 0 as they arrive. */
function Stats({ items, play }: { items: [number, string][]; play: boolean }) {
  const wait = useIntroWait(2800);
  return (
    <dl className="home-stats" style={play ? ({ "--wait": wait } as CSSProperties) : undefined}>
      {items.map(([n, label], i) => (
        <div key={label} style={{ "--i": i } as CSSProperties}>
          <dt>{label}</dt>
          <dd>
            <CountUp to={n} play={play} wait={parseInt(wait) + i * 120} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

const LEDE =
  "Each Lucky Token is a one-of-a-kind charm. Keep one close for a while and notice the good things that come your " +
  "way. Then pass it to someone you care about, with the luck it brought you and a wish of your own.";

/**
 * The intro's words rise in the first time the home screen shows after the page opens. Coming back to it later,
 * they're simply there. With motion turned down they never move (see "intro words" in globals.css).
 */
let introPlayed = false;
function useIntroPlay() {
  const [play] = useState(() => !introPlayed);
  useEffect(() => {
    introPlayed = true;
  }, []);
  return play;
}

/**
 * How long a part that arrives with the data should wait before rising in: its place in the sequence (ms after the
 * page opened), less the time already gone, so it never lands ahead of the words above it or long after them.
 */
function useIntroWait(at: number) {
  const [wait] = useState(() => (typeof window === "undefined" ? at : Math.max(0, at - elapsed())));
  return `${Math.round(wait)}ms`;
}

function elapsed() {
  return performance.now();
}

/** Text in words, each in its own span, so they can rise in one after another. The spaces stay plain text. */
function Words({ text }: { text: string }) {
  return text.split(" ").map((word, i) => (
    <Fragment key={i}>
      {i > 0 && " "}
      <span className="w" style={{ "--i": i } as CSSProperties}>
        {word}
      </span>
    </Fragment>
  ));
}

/** Text in letters, for writing itself out. Each word holds together, so a line never breaks inside one. */
function Letters({ text }: { text: string }) {
  let n = 0;
  return text.split(" ").map((word, w) => (
    <Fragment key={w}>
      {w > 0 && " "}
      <span className="lw">
        {[...word].map((ch) => (
          <span key={n} className="l" style={{ "--i": n++ } as CSSProperties}>
            {ch}
          </span>
        ))}
      </span>
    </Fragment>
  ));
}

/** A number that counts up from 0 once it's shown, easing as it nears the end (not with less motion). */
function CountUp({ to, play, wait }: { to: number; play: boolean; wait: number }) {
  const calm = useCalm();
  const [k, setK] = useState(play ? 0 : 1);
  const counting = play && !calm && k < 1;
  useEffect(() => {
    if (!counting) return;
    const start = performance.now() + wait;
    let raf = requestAnimationFrame(function tick(t) {
      const p = Math.min(1, Math.max(0, (t - start) / 1100));
      setK(p);
      if (p < 1) raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [counting, wait]);
  return calm ? to : Math.round(to * (1 - (1 - k) ** 3));
}

/** What you can do with the chosen charm, shown under it on the stage. */
function StageCard({
  charm,
  period,
  now,
  mine,
  free,
  total,
  draws,
  onDraw,
}: {
  charm: Charm;
  period?: number;
  now: number;
  mine: boolean;
  free: boolean;
  total: number;
  draws: number;
  onDraw?: () => void;
}) {
  const active = isActive(charm, now);
  const stops = charm.journeyCount;
  const rolling = useRoll(draws, total);
  return (
    <div className="stage-card glass">
      <div className="stage-title">
        <h2 className={rolling ? "rolling" : undefined} aria-live={rolling ? "off" : "polite"}>
          {charmName(rolling ?? charm.id)}
        </h2>
        <p className="stage-id">
          <span className="charm-no">{charmLabel(rolling ?? charm.id)}</span>
          <StatePill charm={charm} />
          {active && <span className="stage-left">{formatDuration(charm.expiresAt - now)} left</span>}
        </p>
      </div>
      <p className="stage-meta">
        {stops === 0 ? "A fresh charm, ready for its first guardian" : `${stops} ${stops === 1 ? "stop" : "stops"} on its journey`}
      </p>
      {active && period ? (
        <TimeBar
          left={charm.expiresAt - now}
          total={period}
          label={`${formatDuration(charm.expiresAt - now)} left with its guardian`}
        />
      ) : null}
      <Link href={`/charm/${charm.id}`} className={`btn big wide ${active && !mine ? "primary" : "gold"}`}>
        {mine ? "Pass it on with your luck" : active ? "Follow its journey" : free ? "Claim it for free" : "Claim it"}
      </Link>
      {onDraw && (
        <button type="button" className="draw-btn" onClick={onDraw}>
          <span key={draws} className={draws ? "dice roll" : "dice"} aria-hidden>
            🎲
          </span>{" "}
          {active ? "Draw a free charm" : "Draw another free charm"}
        </button>
      )}
    </div>
  );
}

/**
 * For a moment after a lucky draw, the number rolls like a slot machine before it settles (not with less motion).
 * The roll starts in the same moment as the draw, so the new number isn't seen before it.
 */
function useRoll(draws: number, total: number) {
  const calm = useCalm();
  const [seen, setSeen] = useState(draws);
  const [tick, setTick] = useState(0);
  if (draws !== seen) {
    setSeen(draws);
    setTick(draws && total > 1 && !calm ? 1 : 0);
  }
  useEffect(() => {
    if (!tick) return;
    const t = window.setTimeout(() => setTick(tick >= 9 ? 0 : tick + 1), 55);
    return () => window.clearTimeout(t);
  }, [tick]);
  return tick ? 1 + ((draws * 7919 + tick * 104729) % total) : null;
}
