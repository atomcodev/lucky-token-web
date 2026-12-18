"use client";

// Playful touches for passing a charm on: Clover, a little cartoon friend who talks you through it and reacts to what
// you write, and small pops (clovers, sparkles, hearts) that burst from the cursor as you type. All of it is
// decoration: screen readers get the words, and visitors who prefer less motion get no pops or bounces.

import { useCallback, useEffect, useRef } from "react";

const LEAF = "M0 0C-7-9-27-17-23-34C-20-47-4-47 0-36C4-47 20-47 23-34C27-17 7-9 0 0Z";

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export type Mood = "idle" | "typing" | "happy" | "worried" | "cheer";

/** Clover: the charm as a small cartoon friend. Its face follows the mood. */
export function Mascot({ mood }: { mood: Mood }) {
  const glad = mood === "happy" || mood === "cheer";
  const eyes = useRef<SVGGElement>(null);

  // A blink every few seconds. It runs only for the blink itself: a CSS animation that never ends would make the
  // browser repaint Clover on every frame, even while its eyes stay open.
  useEffect(() => {
    if (calm()) return;
    let timer = 0;
    const next = () => {
      timer = window.setTimeout(() => {
        eyes.current?.animate([{ transform: "scaleY(1)" }, { transform: "scaleY(0.12)" }, { transform: "scaleY(1)" }], {
          duration: 220,
          easing: "ease-in-out",
        });
        next();
      }, 3200 + Math.random() * 2800);
    };
    next();
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <span className={`mascot ${mood}`} aria-hidden>
      <svg viewBox="-62 -62 124 136">
        <path className="mascot-stem" d="M4 26C10 40 10 52 2 66" />
        {[45, 135, 225, 315].map((a) => (
          <path key={a} className="mascot-leaf" d={LEAF} transform={`rotate(${a}) scale(1.15)`} />
        ))}
        <circle className="mascot-face" r="25" />
        <ellipse className="mascot-cheek" cx="-15" cy="8" rx="5.5" ry="3.5" />
        <ellipse className="mascot-cheek" cx="15" cy="8" rx="5.5" ry="3.5" />
        {glad ? (
          <g className="mascot-eyes glad">
            <path d="M-14 -2q5-7 10 0" />
            <path d="M4 -2q5-7 10 0" />
          </g>
        ) : (
          <g ref={eyes} className="mascot-eyes">
            <ellipse cx="-9" cy="-3" rx="4.6" ry="6.2" />
            <ellipse cx="9" cy="-3" rx="4.6" ry="6.2" />
            <circle className="mascot-shine" cx="-7.6" cy="-5.4" r="1.6" />
            <circle className="mascot-shine" cx="10.4" cy="-5.4" r="1.6" />
          </g>
        )}
        {mood === "worried" ? (
          <path className="mascot-mouth" d="M-6 12q6-5 12 0" />
        ) : glad ? (
          <path className="mascot-mouth open" d="M-9 6q9 13 18 0z" />
        ) : mood === "typing" ? (
          <ellipse className="mascot-mouth open" cx="0" cy="9" rx="4" ry="3.4" />
        ) : (
          <path className="mascot-mouth" d="M-7 7q7 7 14 0" />
        )}
      </svg>
    </span>
  );
}

/**
 * Pops for a layer (an absolutely placed, pointer-free element): `pop` sends one glyph flying from a point, `burst`
 * many in a ring, `word` a cartoon word that bounces in and floats away, and `rain` a shower of confetti falling
 * across the whole layer. Points are in the layer's own pixels. At most `cap` pieces are on screen at once.
 */
export function useFx(cap = 28) {
  const layer = useRef<HTMLDivElement>(null);
  const live = useRef(0);

  const add = useCallback((x: number, y: number, text: string, className: string, vars: Record<string, string>) => {
    const el = layer.current;
    if (!el || calm() || live.current >= cap) return;
    const s = document.createElement("span");
    s.className = className;
    s.textContent = text;
    s.style.left = `${x}px`;
    s.style.top = `${y}px`;
    for (const [k, v] of Object.entries(vars)) s.style.setProperty(k, v);
    live.current++;
    s.addEventListener("animationend", () => {
      s.remove();
      live.current--;
    });
    el.append(s);
  }, [cap]);

  const pop = useCallback(
    (x: number, y: number, glyph: string, size = 18) => {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.8;
      const d = 34 + Math.random() * 30;
      add(x, y, glyph, "fx", {
        "--dx": `${Math.cos(a) * d}px`,
        "--dy": `${Math.sin(a) * d}px`,
        "--r": `${(Math.random() - 0.5) * 70}deg`,
        "--s": `${size}px`,
      });
    },
    [add],
  );

  const burst = useCallback(
    (x: number, y: number, glyphs: string[], n = 10, reach = 70) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
        const d = reach * (0.6 + Math.random() * 0.6);
        add(x, y, glyphs[i % glyphs.length], "fx", {
          "--dx": `${Math.cos(a) * d}px`,
          "--dy": `${Math.sin(a) * d - 10}px`,
          "--r": `${(Math.random() - 0.5) * 180}deg`,
          "--s": `${16 + Math.random() * 10}px`,
        });
      }
    },
    [add],
  );

  const word = useCallback((x: number, y: number, text: string) => add(x, y, text, "fx-word", {}), [add]);

  const rain = useCallback(
    (width: number, height: number, glyphs: string[], n = 30) => {
      for (let i = 0; i < n; i++) {
        add(((i + Math.random()) / n) * width, -30, glyphs[i % glyphs.length], "fx-fall", {
          "--dx": `${(Math.random() - 0.5) * 140}px`,
          "--dy": `${height + 60}px`,
          "--r": `${(Math.random() - 0.5) * 720}deg`,
          "--s": `${16 + Math.random() * 14}px`,
          "--t": `${1900 + Math.random() * 1400}ms`,
          "--d": `${Math.random() * 900}ms`,
        });
      }
    },
    [add],
  );

  return { layer, pop, burst, word, rain };
}

const MIRRORED = [
  "boxSizing",
  "width",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "fontStyle",
  "fontVariant",
  "fontWeight",
  "fontStretch",
  "fontSize",
  "lineHeight",
  "fontFamily",
  "textAlign",
  "textTransform",
  "textIndent",
  "letterSpacing",
  "wordSpacing",
  "tabSize",
] as const;

/** Where the cursor is inside a text box, in the box's own pixels (measured with an invisible copy of the text). */
export function caretPoint(box: HTMLTextAreaElement) {
  const cs = getComputedStyle(box);
  const copy = document.createElement("div");
  for (const p of MIRRORED) copy.style[p] = cs[p];
  Object.assign(copy.style, {
    position: "absolute",
    top: "0",
    left: "-9999px",
    visibility: "hidden",
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
  });
  const at = box.selectionEnd ?? box.value.length;
  copy.textContent = box.value.slice(0, at);
  const mark = document.createElement("span");
  mark.textContent = box.value.slice(at) || ".";
  copy.append(mark);
  document.body.append(copy);
  const line = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3;
  const x = mark.offsetLeft + parseFloat(cs.borderLeftWidth);
  const y = mark.offsetTop + parseFloat(cs.borderTopWidth) - box.scrollTop + line / 2;
  copy.remove();
  return { x: Math.min(x, box.clientWidth), y: Math.max(0, Math.min(y, box.clientHeight)) };
}

/** A quick cartoon squash, or a head-shake for "not yet". Skipped for visitors who prefer less motion. */
export function wobble(el: Element | null, kind: "squash" | "shake") {
  if (!el || calm()) return;
  el.animate(
    kind === "squash"
      ? [{ transform: "scale(1)" }, { transform: "scale(1.015, 0.985)" }, { transform: "scale(1)" }]
      : [
          { transform: "translateX(0)" },
          { transform: "translateX(-9px) rotate(-1deg)" },
          { transform: "translateX(8px) rotate(1deg)" },
          { transform: "translateX(-5px)" },
          { transform: "translateX(3px)" },
          { transform: "translateX(0)" },
        ],
    { duration: kind === "squash" ? 180 : 460, easing: "ease-out" },
  );
}
