"use client";

// The human check before a claim (Cloudflare Turnstile). Most people never see it: it runs quietly when they press
// Claim, and Cloudflare shows a short challenge only when it isn't sure a person is there. The token it gives goes
// with the claim, and the server confirms it with Cloudflare (lib/human.ts) before spending any gas.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/** Load it from exactly here: Cloudflare says a proxied or cached copy breaks when they update it. */
const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
/** The action name lib/human.ts expects back from Cloudflare. */
const ACTION = "claim";

type Turnstile = {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  execute(el: HTMLElement | string, options?: Record<string, unknown>): void;
  reset(id?: string): void;
  remove(id?: string): void;
};

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const LOAD_FAILED = "The check that you're a person couldn't load. Check your connection, then try again.";

let loading: Promise<Turnstile> | null = null;

function loadTurnstile(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error(LOAD_FAILED)));
    script.onerror = () => {
      script.remove();
      loading = null; // let the next try load it again
      reject(new Error(LOAD_FAILED));
    };
    document.head.appendChild(script);
  });
  return loading;
}

type Waiting = { resolve(token: string): void; reject(error: Error): void };

/**
 * The human check for one claim button. `siteKey` comes from GET /api/claim; null means this site has no check.
 * Put `element` near the button: it stays empty unless Cloudflare asks the visitor to do something. `run()` resolves
 * to a fresh one-time token (or undefined with no check), and rejects with a message to show when the check fails.
 */
export function useHumanCheck(siteKey: string | null): {
  element: ReactNode;
  run(): Promise<string | undefined>;
  checking: boolean;
} {
  const wrap = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const waiting = useRef<Waiting | null>(null);
  const [asking, setAsking] = useState(false);
  const [checking, setChecking] = useState(false);

  // Set the widget up ahead of time, so pressing Claim doesn't wait for Cloudflare's script to load.
  useEffect(() => {
    if (!siteKey) return;
    let gone = false;
    const settle = (fn: (w: Waiting) => void) => {
      const w = waiting.current;
      waiting.current = null;
      setAsking(false);
      if (w) fn(w);
    };
    loadTurnstile()
      .then((t) => {
        if (gone || !box.current) return;
        widget.current = t.render(box.current, {
          sitekey: siteKey,
          action: ACTION,
          execution: "execute",
          appearance: "interaction-only",
          theme: "auto",
          size: box.current.clientWidth >= 300 ? "flexible" : "compact",
          retry: "never",
          "refresh-expired": "manual",
          "response-field": false,
          callback: (token: string) => settle((w) => w.resolve(token)),
          "error-callback": () => settle((w) => w.reject(new Error("The check that you're a person didn't work. Try again."))),
          "timeout-callback": () => settle((w) => w.reject(new Error("The check that you're a person timed out. Try again."))),
          "before-interactive-callback": () => setAsking(true),
          "after-interactive-callback": () => setAsking(false),
        });
      })
      .catch(() => undefined); // run() reports it, if the visitor tries to claim
    return () => {
      gone = true;
      if (widget.current) window.turnstile?.remove(widget.current);
      widget.current = null;
    };
  }, [siteKey]);

  // While Cloudflare is asking, keep its widget in view: on a short screen the panel scrolls to it, again as it grows.
  useEffect(() => {
    if (!asking || !box.current) return;
    const show = () => wrap.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    const watch = new ResizeObserver(show);
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [asking]);

  const run = useCallback(async () => {
    if (!siteKey) return undefined;
    setChecking(true);
    try {
      const t = await loadTurnstile();
      if (!widget.current || !box.current) throw new Error(LOAD_FAILED);
      const id = widget.current;
      const el = box.current;
      return await new Promise<string>((resolve, reject) => {
        waiting.current?.reject(new Error("Started again."));
        waiting.current = { resolve, reject };
        t.reset(id); // a token works once, so every claim gets a fresh check
        t.execute(el);
      });
    } finally {
      setChecking(false);
      setAsking(false);
    }
  }, [siteKey]);

  const element = siteKey ? (
    <div ref={wrap} className={asking ? "human-check asking" : "human-check"} aria-live="polite">
      {asking && <p>One quick check that you&apos;re a person, so charms go to people, not programs.</p>}
      <div ref={box} className="human-check-box" />
    </div>
  ) : null;

  return { element, run, checking };
}
