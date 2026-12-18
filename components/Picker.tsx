"use client";

// Choosing one charm among many (a thousand or more): a row of coins that only draws the ones in view, a box to
// jump to a charm by its name or number, and a board that shows every charm at once as a small dot.

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type UIEvent } from "react";
import { charmByName, charmName, charmsNamed } from "@/lib/charmNames";
import { charmLabel, type Charm } from "@/lib/lucky";
import { CharmImage } from "./charm";

export type CharmState = "free" | "traveling" | "mine";

const STATE_WORDS: Record<CharmState, string> = { free: "free to claim", traveling: "traveling", mine: "in your care" };

/* ------------------------------------------------------------------ the row of coins */

const STEP = 68; // one coin and the gap after it, in pixels (.thumb is 58 wide; the gap is 10)
const PAD = 24; // room at each end of the row
const EXTRA = 4; // coins drawn beyond each edge, so a quick scroll doesn't show gaps

/**
 * The coins in a row. Only those in view (and a few either side) are drawn, so it stays light with any number of
 * charms. The chosen one is kept in the middle; a mouse wheel scrolls the row sideways.
 */
export function CharmStrip({
  charms,
  currentId,
  stateOf,
  onPick,
}: {
  charms: Charm[];
  currentId: number | undefined;
  stateOf: (c: Charm) => CharmState;
  onPick: (id: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef(0);
  const [view, setView] = useState({ left: 0, width: 0 });
  const at = charms.findIndex((c) => c.id === currentId);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setView({ left: el.scrollLeft, width: el.clientWidth });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame.current);
    };
  }, []);

  // Keep the chosen coin in the middle of the row.
  useEffect(() => {
    const el = box.current;
    if (!el || at < 0) return;
    const left = PAD + at * STEP + STEP / 2 - el.clientWidth / 2;
    const far = Math.abs(el.scrollLeft - left) > el.clientWidth * 3;
    el.scrollTo({ left, behavior: far ? "instant" : "smooth" });
  }, [at, charms]);

  function onScroll(e: UIEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => setView({ left: el.scrollLeft, width: el.clientWidth }));
  }

  const first = Math.max(0, Math.floor((view.left - PAD) / STEP) - EXTRA);
  const last = Math.min(charms.length, Math.ceil((view.left + (view.width || 1200) - PAD) / STEP) + EXTRA);

  return (
    <div
      className="strip"
      ref={box}
      onScroll={onScroll}
      onWheel={(e) => {
        const el = e.currentTarget;
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollWidth > el.clientWidth) el.scrollLeft += e.deltaY;
      }}
    >
      <div className="strip-track" style={{ width: PAD * 2 + charms.length * STEP - 10 }}>
        {charms.slice(first, last).map((c, k) => {
          const state = stateOf(c);
          return (
            <button
              key={c.id}
              type="button"
              className={`thumb ${state}`}
              style={{ left: PAD + (first + k) * STEP }}
              aria-pressed={c.id === currentId}
              aria-label={`${charmName(c.id)}, ${charmLabel(c.id)}, ${STATE_WORDS[state]}`}
              title={`${charmName(c.id)} ${charmLabel(c.id)}`}
              onClick={() => onPick(c.id)}
            >
              <CharmImage id={c.id} size={56} />
              <span className="thumb-dot" aria-hidden />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------- jump to a charm by name or number */

/**
 * A small box to go straight to a charm by its name or its number. Typing a name suggests matching charms (the
 * browser's own list), and picking one goes there at once.
 */
export function FindCharm({ total, onFind }: { total: number; onFind: (id: number) => void }) {
  const [value, setValue] = useState("");
  const [miss, setMiss] = useState<string | null>(null);
  const id = useId();
  const typed = value.trim();
  const byNumber = /^#?\s*\d+$/.test(typed);
  const hints = !byNumber && typed.length >= 2 ? charmsNamed(typed, total) : [];

  function go(text: string) {
    const raw = text.trim();
    if (!raw) return;
    let found: number | null = null;
    if (/^#?\s*\d+$/.test(raw)) {
      const n = Number(raw.replace(/\D/g, ""));
      if (n >= 1 && n <= total) found = n;
      else setMiss(`There's no #${raw.replace(/\D/g, "")}. Charms are numbered 1 to ${total}.`);
    } else {
      // A whole name, or a piece of one that only one charm has.
      const some = charmsNamed(raw, total, 2);
      found = charmByName(raw, total) ?? (some.length === 1 ? some[0] : null);
      if (!found) {
        setMiss(
          some.length
            ? `More than one charm has "${raw}" in its name. Pick one from the list, or type the whole name.`
            : `No charm is called "${raw}". Try a name like ${charmName(1)}, or a number from 1 to ${total}.`,
        );
      }
    }
    if (!found) return;
    setMiss(null);
    setValue("");
    onFind(found);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    go(value);
  }

  return (
    <form className="find" onSubmit={submit} role="search" aria-label="Find a charm by its name or number">
      <label htmlFor={id} className="find-hash" title="Find a charm by its name or number">
        #
      </label>
      <input
        id={id}
        autoComplete="off"
        enterKeyHint="go"
        placeholder="Name or number"
        maxLength={40}
        list={hints.length ? `${id}-names` : undefined}
        value={value}
        aria-invalid={!!miss}
        aria-describedby={miss ? `${id}-miss` : undefined}
        onChange={(e) => {
          const next = e.target.value;
          setValue(next);
          setMiss(null);
          // Picking a name from the list (not typing it) goes straight there.
          const picked = (e.nativeEvent as InputEvent).inputType;
          if (picked !== "insertText" && !picked?.startsWith("delete") && charmByName(next, total)) go(next);
        }}
      />
      {hints.length > 0 && (
        <datalist id={`${id}-names`}>
          {hints.map((n) => (
            <option key={n} value={charmName(n)} label={charmLabel(n)} />
          ))}
        </datalist>
      )}
      <button type="submit">Go</button>
      {miss && (
        <p className="find-miss" id={`${id}-miss`} role="status">
          {miss}
        </p>
      )}
    </form>
  );
}

/* ------------------------------------------------------------------ every charm at once */

type Show = "all" | CharmState;

/**
 * Every charm at once, as a board of small dots: gold for free, green for traveling, ringed for yours. Hover or
 * focus one to see its name and number; choose one to put it on the stage. Arrow keys move around the board.
 */
export function CharmBoard({
  open,
  onClose,
  charms,
  stateOf,
  currentId,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  charms: Charm[];
  stateOf: (c: Charm) => CharmState;
  currentId: number | undefined;
  onPick: (id: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState<Show>("all");
  const [focusId, setFocusId] = useState<number | undefined>(currentId);
  const [hover, setHover] = useState<number | null>(null);
  const title = useId();

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      setFocusId(currentId);
      // Start on the chosen charm, so the arrow keys move from there.
      requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>(`[data-id="${currentId}"]`)?.focus());
    } else if (!open && d.open) d.close();
  }, [open, currentId]);

  const states = charms.map(stateOf);
  const count = (s: CharmState) => states.filter((x) => x === s).length;
  const shownId = hover ?? focusId ?? currentId;
  const shownAt = charms.findIndex((c) => c.id === shownId);

  function move(e: KeyboardEvent<HTMLDivElement>) {
    const g = grid.current;
    const i = charms.findIndex((c) => c.id === focusId);
    if (!g || i < 0) return;
    const cols = getComputedStyle(g).gridTemplateColumns.split(" ").length;
    const j =
      e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "ArrowDown" ? i + cols : e.key === "ArrowUp" ? i - cols : e.key === "Home" ? 0 : e.key === "End" ? charms.length - 1 : -1;
    if (j < 0 || j >= charms.length || j === i) return;
    e.preventDefault();
    setFocusId(charms[j].id);
    g.querySelector<HTMLButtonElement>(`[data-id="${charms[j].id}"]`)?.focus();
  }

  const filters: [Show, string, number][] = [
    ["all", "All", charms.length],
    ["free", "Free", count("free")],
    ["traveling", "Traveling", count("traveling")],
  ];
  if (count("mine")) filters.push(["mine", "Yours", count("mine")]);

  return (
    <dialog
      ref={dialog}
      className="board glass"
      aria-labelledby={title}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && onClose()}
    >
      {open && (
        <div className="board-inner">
          <header className="board-head">
            <h2 id={title}>All {charms.length} charms</h2>
            <div className="board-filters" role="group" aria-label="Light up">
              {filters.map(([key, label, n]) => (
                <button key={key} type="button" className={`legend ${key}`} aria-pressed={show === key} onClick={() => setShow(key)}>
                  <span className="legend-dot" aria-hidden /> {label} <span className="count">{n}</span>
                </button>
              ))}
            </div>
            <button type="button" className="board-close" aria-label="Close" onClick={onClose}>
              ×
            </button>
          </header>

          <div className="board-bar">
            <p className="board-readout" aria-live="polite">
              {shownAt >= 0 ? (
                <>
                  <b>{charmName(charms[shownAt].id)}</b>{" "}
                  <span className="charm-no">{charmLabel(charms[shownAt].id)}</span> · {STATE_WORDS[states[shownAt]]}
                  {charms[shownAt].journeyCount > 0 && (
                    <>
                      {" "}
                      · {charms[shownAt].journeyCount} {charms[shownAt].journeyCount === 1 ? "stop" : "stops"}
                    </>
                  )}
                </>
              ) : (
                "Hover or tap a charm to see it."
              )}
            </p>
            <FindCharm total={charms.length} onFind={onPick} />
          </div>

          <div
            ref={grid}
            className="board-grid"
            role="group"
            aria-label="Charms, in number order"
            onKeyDown={move}
            onPointerOver={(e) => {
              const id = Number((e.target as HTMLElement).dataset.id);
              if (id) setHover(id);
            }}
            onPointerLeave={() => setHover(null)}
            onFocus={(e) => {
              const id = Number((e.target as HTMLElement).dataset.id);
              if (id) setFocusId(id);
            }}
          >
            {charms.map((c, i) => (
              <button
                key={c.id}
                type="button"
                data-id={c.id}
                className={`dot ${states[i]}${c.id === currentId ? " chosen" : ""}${show !== "all" && states[i] !== show ? " dim" : ""}`}
                tabIndex={c.id === (focusId ?? currentId) ? 0 : -1}
                aria-label={`${charmName(c.id)}, ${charmLabel(c.id)}, ${STATE_WORDS[states[i]]}`}
                onClick={() => onPick(c.id)}
              />
            ))}
          </div>
          <p className="board-hint">Numbered left to right, from #0001. Choose one to see it up close.</p>
        </div>
      )}
    </dialog>
  );
}
