"use client";

// The world behind every screen, kept quiet on purpose: a deep green sky with one soft light that slowly breathes,
// three gentle hills, and small lights drifting upward, a few of them shaped like four-leaf clovers. It is drawn in
// real depth with WebGL: near lights pass larger and softer, far ones small and calm, and the view leans a little
// with the mouse.
//
// It also follows the visitor's own day: the light sits low and rosy at dawn, higher and softer by day, low and amber
// at dusk, and becomes a pale moon at night. It always stays on the right, away from the words.
//
// It is careful with the device: no library, at most 30 frames a second, the low-power GPU when there is a choice,
// and it stops when the tab is hidden. When the visitor prefers less motion, or the device struggles, it holds
// still. Without WebGL the plain sky (CSS) shows instead.

import { useEffect, useRef } from "react";

export function World() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    let stop: (() => void) | undefined;
    // Start once the page has settled, so the world never delays the first screen.
    const begin = () => {
      stop = startWorld(cv);
    };
    const idle = typeof requestIdleCallback === "function" ? requestIdleCallback(begin, { timeout: 1200 }) : 0;
    const timer = idle ? 0 : window.setTimeout(begin, 250);
    return () => {
      if (idle) cancelIdleCallback(idle);
      window.clearTimeout(timer);
      stop?.();
    };
  }, []);
  return (
    <div className="world" aria-hidden>
      <div className="world-sky" />
      <canvas ref={canvas} className="world-canvas" />
    </div>
  );
}

type Rgb = [number, number, number];

const SKY_VS = `
attribute vec2 aXY;
varying vec2 vUv;
void main() {
  vUv = aXY * 0.5 + 0.5;
  gl_Position = vec4(aXY, 0.0, 1.0);
}`;

const SKY_FS = `
precision mediump float;
varying vec2 vUv;
uniform vec2 uRes;
uniform vec2 uCam;
uniform vec3 uSun; // x, y and strength of the light
uniform float uBreathe;
uniform vec3 uTop, uLow, uGlow, uFar, uMid, uNear;

float hill(float x, float base, float amp, float f, float ph) {
  return base + amp * (0.6 * sin(x * f + ph) + 0.28 * sin(x * f * 2.17 + ph * 1.9) + 0.12 * sin(x * f * 4.3 + ph * 0.7));
}

float rand(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  float aspect = uRes.x / uRes.y;
  vec2 uv = vUv;
  vec3 col = mix(uLow, uTop, smoothstep(0.22, 1.0, uv.y));

  // The light: sized by the screen's shorter side, so a tall phone gets a small sun, not a flooded sky.
  vec2 d = (uv - uSun.xy + uCam * vec2(0.02, 0.012)) * uRes / min(uRes.x, uRes.y);
  float r2 = dot(d, d);
  float glow = (exp(-r2 * 8.0) + 0.35 * exp(-r2 * 40.0)) * uSun.z * uBreathe;
  col = mix(col, uGlow, min(glow * 1.15, 0.9));

  // Three hills, the nearer ones moving more as the view leans. Their edges are smoothed over about a pixel.
  float x = (uv.x - 0.5) * aspect;
  float px = 1.2 / uRes.y;
  float hf = hill(x + uCam.x * 0.06, 0.34, 0.03, 1.7, 0.4);
  float hm = hill(x + uCam.x * 0.12, 0.25, 0.035, 2.3, 2.1);
  float hn = hill(x + uCam.x * 0.2, 0.13, 0.04, 1.4, 4.0);
  col = mix(col, mix(uFar, uGlow, glow * 0.3), smoothstep(hf + px, hf - px, uv.y));
  col = mix(col, mix(uMid, uGlow, glow * 0.16), smoothstep(hm + px, hm - px, uv.y));
  col = mix(col, mix(uNear, uGlow, glow * 0.07), smoothstep(hn + px, hn - px, uv.y));

  // A touch of grain, so the soft gradients never show steps.
  col += (rand(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;

// Each light: where it starts (x, y from -1 to 1), its depth, and whether it's a clover; then its phase, how fast it
// rises, its size and how far it sways. All the motion happens here on the GPU.
const LIGHT_VS = `
precision highp float;
attribute vec4 aPos;
attribute vec4 aSeed;
uniform float uTime;
uniform float uAspect;
uniform float uPx;
uniform vec2 uCam;
varying float vAlpha;
varying float vKind;
varying float vAngle;
varying float vSoft;
const float D = 6.0;

void main() {
  float depth = D - aPos.z;
  float span = depth / D * 1.15;
  float ph = aSeed.x * 6.2832;
  float y = mod(aPos.y * span + uTime * aSeed.y + span, 2.0 * span) - span;
  float x = aPos.x * span * uAspect + sin(uTime * 0.11 * (0.7 + aSeed.x) + ph) * aSeed.w;
  vec2 p = (vec2(x, y) - uCam) * D / depth;
  gl_Position = vec4(p.x / uAspect, p.y, 0.0, 1.0);

  vKind = aPos.w;
  vSoft = smoothstep(3.6, 1.8, depth);
  float size = aSeed.z * (1.0 + vKind * 0.9) * (1.0 + vSoft * 1.5);
  gl_PointSize = clamp(size * D / depth * uPx * 0.5, 1.0, 96.0);
  // A clover needs a few pixels to read as one.
  if (vKind > 0.5) gl_PointSize = max(gl_PointSize, 14.0);

  float edge = 1.0 - smoothstep(0.72, 1.0, abs(y) / span);
  float twinkle = 0.62 + 0.38 * sin(uTime * (0.45 + aSeed.x * 0.6) + ph * 3.0);
  float far = mix(1.0, 0.5, smoothstep(6.0, 12.0, depth));
  vAlpha = edge * twinkle * far * mix(1.0, 0.4, vSoft);
  vAngle = ph + uTime * 0.12 * (aSeed.x - 0.5);
}`;

const LIGHT_FS = `
precision mediump float;
uniform vec3 uLight;
uniform vec3 uLeaf;
varying float vAlpha;
varying float vKind;
varying float vAngle;
varying float vSoft;

void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float a;
  vec3 c;
  if (vKind > 0.5) {
    // A tiny four-leaf clover, turning slowly.
    float cs = cos(vAngle);
    float sn = sin(vAngle);
    q = vec2(cs * q.x - sn * q.y, sn * q.x + cs * q.y);
    float d = min(min(length(q - vec2(0.4, 0.0)), length(q + vec2(0.4, 0.0))),
                  min(length(q - vec2(0.0, 0.4)), length(q + vec2(0.0, 0.4))));
    a = smoothstep(0.36, 0.24, d) * 0.8;
    c = uLeaf;
  } else {
    // A small glow; a near one is a soft, out-of-focus disc.
    float r = length(q);
    a = mix(pow(max(1.0 - r, 0.0), 2.2), smoothstep(1.0, 0.78, r) * 0.45, vSoft);
    c = uLight;
  }
  gl_FragColor = vec4(c * a * vAlpha, 1.0);
}`;

// Where the light sits (height) and how strong and warm it is through the day, by local hour.
const MOON: Rgb = [0.78, 0.88, 0.84];
const DAY: [number, number, number, Rgb][] = [
  [0, 0.64, 0.3, MOON],
  [5, 0.64, 0.3, MOON],
  [6.5, 0.4, 0.62, [1, 0.78, 0.64]],
  [9, 0.52, 0.55, [0.98, 0.88, 0.62]],
  [16, 0.52, 0.55, [0.98, 0.88, 0.62]],
  [18.5, 0.4, 0.66, [1, 0.72, 0.48]],
  [20.5, 0.64, 0.3, MOON],
  [24, 0.64, 0.3, MOON],
];

function daylight(date: Date): { y: number; strength: number; tint: Rgb } {
  const h = date.getHours() + date.getMinutes() / 60;
  let i = 0;
  while (i < DAY.length - 2 && DAY[i + 1][0] <= h) i++;
  const [h0, y0, s0, c0] = DAY[i];
  const [h1, y1, s1, c1] = DAY[i + 1];
  const k = h1 > h0 ? (h - h0) / (h1 - h0) : 0;
  const mix = (a: number, b: number) => a + (b - a) * k;
  return { y: mix(y0, y1), strength: mix(s0, s1), tint: [mix(c0[0], c1[0]), mix(c0[1], c1[1]), mix(c0[2], c1[2])] };
}

/** The site's colours, read from its CSS so the world matches light and dark mode. */
function readColors(probe: HTMLElement) {
  const get = (name: string): Rgb => {
    probe.style.color = `var(${name})`;
    const m = getComputedStyle(probe).color.match(/[\d.]+/g) ?? ["0", "0", "0"];
    return [+m[0] / 255, +m[1] / 255, +m[2] / 255];
  };
  return {
    top: get("--sky-top"),
    low: get("--sky-low"),
    glow: get("--sun-glow"),
    far: get("--hill-far"),
    mid: get("--hill-mid"),
    near: get("--hill-near"),
    light: get("--firefly"),
  };
}

function makeLights(n: number) {
  const pos = new Float32Array(n * 4);
  const seed = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const clover = i % 11 === 5;
    const near = !clover && Math.random() < 0.12;
    const z = near ? 2.3 + Math.random() * 1.4 : clover ? -3 + Math.random() * 4 : -7 + Math.random() * 8;
    pos.set([Math.random() * 2 - 1, Math.random() * 2 - 1, z, clover ? 1 : 0], i * 4);
    seed.set([Math.random(), 0.016 + Math.random() * 0.036, 0.012 + Math.random() * 0.016, 0.05 + Math.random() * 0.15], i * 4);
  }
  return { pos, seed };
}

function program(gl: WebGLRenderingContext, vs: string, fs: string) {
  const p = gl.createProgram();
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const s = gl.createShader(type);
    if (!s || !p) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
    gl.deleteShader(s);
  }
  if (!p) return null;
  gl.linkProgram(p);
  return gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null;
}

function startWorld(cv: HTMLCanvasElement): (() => void) | undefined {
  const gl = cv.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (!gl) return;
  const sky = program(gl, SKY_VS, SKY_FS);
  const lights = program(gl, LIGHT_VS, LIGHT_FS);
  if (!sky || !lights) return;

  const probe = document.createElement("span");
  probe.hidden = true;
  cv.parentElement?.append(probe);
  let colors = readColors(probe);

  const triangle = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, triangle);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  // Fewer lights on a small screen; never a crowd.
  const count = Math.round(Math.min(96, Math.max(36, (innerWidth * innerHeight) / 15000)));
  const { pos, seed } = makeLights(count);
  const posBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
  gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
  const seedBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, seedBuf);
  gl.bufferData(gl.ARRAY_BUFFER, seed, gl.STATIC_DRAW);

  const u = (p: WebGLProgram, name: string) => gl.getUniformLocation(p, name);
  const su = {
    res: u(sky, "uRes"),
    cam: u(sky, "uCam"),
    sun: u(sky, "uSun"),
    breathe: u(sky, "uBreathe"),
    top: u(sky, "uTop"),
    low: u(sky, "uLow"),
    glow: u(sky, "uGlow"),
    far: u(sky, "uFar"),
    mid: u(sky, "uMid"),
    near: u(sky, "uNear"),
  };
  const lu = {
    time: u(lights, "uTime"),
    aspect: u(lights, "uAspect"),
    px: u(lights, "uPx"),
    cam: u(lights, "uCam"),
    light: u(lights, "uLight"),
    leaf: u(lights, "uLeaf"),
  };
  const skyXY = gl.getAttribLocation(sky, "aXY");
  const aPos = gl.getAttribLocation(lights, "aPos");
  const aSeed = gl.getAttribLocation(lights, "aSeed");

  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const dpr = Math.min(devicePixelRatio || 1, 1.25);
  const begun = performance.now();
  let cam = [0, 0];
  let target = [0, 0];

  function resize() {
    const w = Math.max(1, Math.round(cv.clientWidth * dpr));
    const h = Math.max(1, Math.round(cv.clientHeight * dpr));
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    gl!.viewport(0, 0, w, h);
  }

  function draw(seconds: number) {
    const g = gl!;
    const c = colors;
    const day = daylight(new Date());
    // The light: the site's own glow colour, warmed or cooled by the time of day.
    const glow = c.glow.map((v, i) => v * 0.45 + day.tint[i] * 0.55);
    const leaf = c.light.map((v, i) => v * 0.45 + [0.55, 0.86, 0.55][i] * 0.55);

    g.useProgram(sky);
    g.disable(g.BLEND);
    g.uniform2f(su.res, cv.width, cv.height);
    g.uniform2f(su.cam, cam[0], cam[1]);
    g.uniform3f(su.sun, 0.74, day.y, day.strength);
    g.uniform1f(su.breathe, 0.93 + 0.07 * Math.sin(seconds * 0.45));
    g.uniform3fv(su.top, c.top);
    g.uniform3fv(su.low, c.low);
    g.uniform3fv(su.glow, glow);
    g.uniform3fv(su.far, c.far);
    g.uniform3fv(su.mid, c.mid);
    g.uniform3fv(su.near, c.near);
    g.bindBuffer(g.ARRAY_BUFFER, triangle);
    g.enableVertexAttribArray(skyXY);
    g.vertexAttribPointer(skyXY, 2, g.FLOAT, false, 0, 0);
    g.drawArrays(g.TRIANGLES, 0, 3);
    g.disableVertexAttribArray(skyXY);

    g.useProgram(lights);
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE);
    g.uniform1f(lu.time, seconds);
    g.uniform1f(lu.aspect, cv.width / cv.height);
    g.uniform1f(lu.px, cv.height);
    g.uniform2f(lu.cam, cam[0], cam[1]);
    g.uniform3fv(lu.light, c.light.map((v) => v * 0.9));
    g.uniform3fv(lu.leaf, leaf);
    g.bindBuffer(g.ARRAY_BUFFER, posBuf);
    g.enableVertexAttribArray(aPos);
    g.vertexAttribPointer(aPos, 4, g.FLOAT, false, 0, 0);
    g.bindBuffer(g.ARRAY_BUFFER, seedBuf);
    g.enableVertexAttribArray(aSeed);
    g.vertexAttribPointer(aSeed, 4, g.FLOAT, false, 0, 0);
    g.drawArrays(g.POINTS, 0, count);
    g.disableVertexAttribArray(aPos);
    g.disableVertexAttribArray(aSeed);
  }

  // A still picture: for visitors who prefer less motion, and after a resize or theme change while still.
  const STILL_AT = 40;
  const drawStill = () => draw(STILL_AT);

  let raf = 0;
  let last = 0;
  let frames = 0;
  let windowStart = 0;
  let slowWindows = 0;
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    if (now - last < 31) return; // about 30 frames a second is plenty for something this slow
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const t = (now - begun) / 1000 + STILL_AT;
    // The view drifts very slowly on its own, and leans toward the mouse.
    const drift = [Math.sin(t * 0.05) * 0.06, Math.sin(t * 0.037) * 0.03];
    const k = 1 - Math.exp(-dt * 1.6);
    cam = [cam[0] + (target[0] + drift[0] - cam[0]) * k, cam[1] + (target[1] + drift[1] - cam[1]) * k];
    draw(t);
    // A device that can't keep up gets a still picture instead of a stutter. It's judged over two windows of 90
    // frames in a row, so the busy moment while a page loads doesn't count against it.
    if (frames++ % 90 === 0) {
      if (frames > 1) slowWindows = (now - windowStart) / 90 > 70 ? slowWindows + 1 : 0;
      windowStart = now;
      if (slowWindows >= 2) pause();
    }
  }
  function play() {
    if (raf || calm.matches) return;
    last = 0;
    frames = 0;
    slowWindows = 0;
    raf = requestAnimationFrame(frame);
  }
  function pause() {
    cancelAnimationFrame(raf);
    raf = 0;
  }

  const onPointer = (e: PointerEvent) => {
    target = [(e.clientX / innerWidth - 0.5) * 0.3, -(e.clientY / innerHeight - 0.5) * 0.16];
  };
  const onCalm = () => {
    if (calm.matches) {
      pause();
      drawStill();
    } else play();
  };
  const onTheme = () => {
    colors = readColors(probe);
    if (!raf) drawStill();
  };
  const onLost = (e: Event) => {
    e.preventDefault();
    pause();
    cv.classList.remove("on");
  };
  const ro = new ResizeObserver(() => {
    resize();
    if (!raf) drawStill();
  });
  // The light follows the clock; a still picture is redrawn now and then to keep up.
  const clock = window.setInterval(() => {
    if (!raf) drawStill();
  }, 300000);

  resize();
  drawStill();
  cv.classList.add("on");
  ro.observe(cv);
  if (finePointer) addEventListener("pointermove", onPointer, { passive: true });
  calm.addEventListener("change", onCalm);
  dark.addEventListener("change", onTheme);
  cv.addEventListener("webglcontextlost", onLost);
  play();

  return () => {
    pause();
    ro.disconnect();
    window.clearInterval(clock);
    removeEventListener("pointermove", onPointer);
    calm.removeEventListener("change", onCalm);
    dark.removeEventListener("change", onTheme);
    cv.removeEventListener("webglcontextlost", onLost);
    probe.remove();
    gl.deleteBuffer(triangle);
    gl.deleteBuffer(posBuf);
    gl.deleteBuffer(seedBuf);
    gl.deleteProgram(sky);
    gl.deleteProgram(lights);
    cv.classList.remove("on");
  };
}
