"use client";

// Small helpers for the site's 3D touches. Each one does nothing for touch screens or when the visitor has asked
// for reduced motion, so the page stays still and readable for them.

import { useCallback, useState, useSyncExternalStore } from "react";

const CALM = "(prefers-reduced-motion: reduce)";
const calm = () => matchMedia(CALM).matches;
const finePointer = () => matchMedia("(hover: hover) and (pointer: fine)").matches;

/** Whether the visitor prefers less motion, kept up to date (false while rendering on the server). */
export function useCalm() {
  return useSyncExternalStore(
    (change) => {
      const mq = matchMedia(CALM);
      mq.addEventListener("change", change);
      return () => mq.removeEventListener("change", change);
    },
    () => matchMedia(CALM).matches,
    () => false,
  );
}

/**
 * Tilts an element toward the pointer, like a card held in the hand. It sets --rx and --ry (the tilt) and --gx and
 * --gy (where the light catches it) for the CSS to use, and the class "tilting" while the pointer is over it.
 */
export function useTilt<T extends HTMLElement>(max = 8) {
  return useCallback(
    (el: T | null) => {
      if (!el || calm() || !finePointer()) return;
      let box: DOMRect | null = null;
      let frame = 0;
      let x = 0;
      let y = 0;
      const apply = () => {
        frame = 0;
        el.style.setProperty("--rx", `${(-y * max).toFixed(2)}deg`);
        el.style.setProperty("--ry", `${(x * max).toFixed(2)}deg`);
        el.style.setProperty("--gx", `${((x + 1) * 50).toFixed(1)}%`);
        el.style.setProperty("--gy", `${((y + 1) * 50).toFixed(1)}%`);
      };
      const queue = () => {
        if (!frame) frame = requestAnimationFrame(apply);
      };
      // Measured once on entry, not while tilted, so the tilt can't feed back into itself.
      const enter = () => {
        box = el.getBoundingClientRect();
      };
      const move = (e: PointerEvent) => {
        if (e.pointerType !== "mouse") return;
        box ??= el.getBoundingClientRect();
        x = Math.max(-1, Math.min(1, ((e.clientX - box.left) / box.width) * 2 - 1));
        y = Math.max(-1, Math.min(1, ((e.clientY - box.top) / box.height) * 2 - 1));
        el.classList.add("tilting");
        queue();
      };
      const leave = () => {
        box = null;
        x = 0;
        y = 0;
        el.classList.remove("tilting");
        queue();
      };
      const scrolled = () => {
        box = null;
      };
      el.addEventListener("pointerenter", enter);
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerleave", leave);
      window.addEventListener("scroll", scrolled, { passive: true, capture: true });
      return () => {
        cancelAnimationFrame(frame);
        el.removeEventListener("pointerenter", enter);
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerleave", leave);
        window.removeEventListener("scroll", scrolled, { capture: true });
        el.classList.remove("tilting");
      };
    },
    [max],
  );
}

/** True once the element has scrolled into view (and from then on). */
export function useSeen<T extends HTMLElement>(threshold = 0.25) {
  const [seen, setSeen] = useState(false);
  const ref = useCallback(
    (el: T | null) => {
      if (!el) return;
      const io = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting) {
            setSeen(true);
            io.disconnect();
          }
        },
        { threshold },
      );
      io.observe(el);
      return () => io.disconnect();
    },
    [threshold],
  );
  return [ref, seen] as const;
}
