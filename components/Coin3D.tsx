"use client";

// A charm as a real 3D coin: its artwork on the front, a gold clover on the back, a ridged gold edge and a few
// sparkles. The scene (coinScene.ts, with three.js) loads after the page, in its own chunk; until then, or without
// WebGL, the flat picture shows.

import { useEffect, useRef, useState } from "react";
import { CharmImage } from "./charm";
import type { CoinApi } from "./coinScene";

type Props = {
  id: number;
  size?: number;
  /** Change it to make the coin spin, e.g. when the charm becomes yours. */
  spinKey?: unknown;
};

export function Coin3D({ id, size = 220, spinKey }: Props) {
  const wrap = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const api = useRef<CoinApi | null>(null);
  const [ready, setReady] = useState(false);
  // The charm to show. Changing it turns the coin over to the new charm rather than building a new scene.
  const want = useRef(id);
  useEffect(() => {
    want.current = id;
  }, [id]);

  useEffect(() => {
    const el = wrap.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (conn?.saveData) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    (async () => {
      const { startCoin } = await import("./coinScene");
      const first = want.current;
      if (!cancelled) stop = await startCoin(first, el, cv, api, setReady, () => cancelled);
      if (cancelled) stop?.();
      else if (want.current !== first) api.current?.show(want.current);
    })().catch(() => setReady(false));
    return () => {
      cancelled = true;
      stop?.();
      api.current = null;
      setReady(false);
    };
  }, []);

  const firstId = useRef(true);
  useEffect(() => {
    if (firstId.current) {
      firstId.current = false;
      return;
    }
    api.current?.show(id);
  }, [id]);

  const firstSpin = useRef(true);
  useEffect(() => {
    if (firstSpin.current) {
      firstSpin.current = false;
      return;
    }
    if (spinKey) api.current?.spin(2);
  }, [spinKey]);

  return (
    <span ref={wrap} className={ready ? "coin3d is-3d" : "coin3d"}>
      <CharmImage id={id} size={size} />
      <canvas ref={canvas} aria-hidden />
    </span>
  );
}
