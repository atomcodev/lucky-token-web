// The 3D coin's scene, loaded on demand by Coin3D.tsx. It imports only the parts of three.js it uses, so the rest
// of the library never reaches the browser.

import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  PMREMGenerator,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Scene,
  TorusGeometry,
  WebGLRenderer,
  type Texture,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { charmDataUri, charmLabelFor } from "@/lib/charmSvg.mjs";

export type CoinApi = {
  spin(turns: number): void;
  /** Turns the coin over to show another charm: the new face arrives as the coin comes round. */
  show(id: number): void;
};

const TAU = Math.PI * 2;
const TEX = 1024;
const LEAF = "M0 0C-7-9-27-17-23-34C-20-47-4-47 0-36C4-47 20-47 23-34C27-17 7-9 0 0Z";
const THICK = 0.13;
// The canvas is bigger than the picture it replaces, so the coin can turn and sparkle without being cut off.
// Keep in step with .coin3d canvas in globals.css.
const OVERSCAN = 1.44;

/** Draws charm `id` as a 3D coin on `cv`. Resolves to a function that stops it and frees the GPU, or to undefined
 *  if `cancelled()` became true while the artwork was loading. */
export async function startCoin(
  id: number,
  el: HTMLElement,
  cv: HTMLCanvasElement,
  api: { current: CoinApi | null },
  setReady: (ready: boolean) => void,
  cancelled: () => boolean,
) {
  const front = await frontArt(id);
  if (cancelled()) return undefined;
  return start(el, cv, front, backArt(id), api, setReady);
}

/* ------------------------------------------------------------------ artwork */

function makeCanvas(w: number, h = w) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** The charm's own artwork, drawn edge to edge so it fills the coin's face. */
async function frontArt(id: number) {
  const img = new Image();
  img.src = charmDataUri(id);
  await img.decode();
  const c = makeCanvas(TEX);
  const s = TEX * (120 / 116); // the artwork's coin is a 116-unit circle in a 240-unit box
  const g = c.getContext("2d")!;
  g.drawImage(img, (TEX - s) / 2, (TEX - s) / 2, s, s);
  g.getImageData(0, 0, 1, 1); // throws if the browser won't let WebGL read the picture: keep the flat one then
  return c;
}

/** The back of every charm: "Let luck travel" around a gold clover, and the charm's number. */
function backArt(id: number) {
  const c = makeCanvas(TEX);
  const g = c.getContext("2d")!;
  const R = TEX / 2;
  g.translate(R, R);

  const gold = g.createLinearGradient(-R, -R, R, R);
  gold.addColorStop(0, "#f0d58a");
  gold.addColorStop(0.5, "#b8893a");
  gold.addColorStop(1, "#e6c56f");
  g.fillStyle = gold;
  g.fillRect(-R, -R, TEX, TEX);
  disc(g, R * (108 / 116), "#0d3a2b");
  const field = g.createRadialGradient(0, -R * 0.2, 0, 0, 0, R * 0.82);
  field.addColorStop(0, "#2a7d5f");
  field.addColorStop(1, "#0d3a2b");
  disc(g, R * (94 / 116), field);

  ringText(g, "LUCKY TOKEN · LET LUCK TRAVEL · ".repeat(2), R * 0.87, Math.round(R * 0.072), "#f0d58a");

  g.save();
  g.translate(0, -R * 0.07);
  g.scale(R / 125, R / 125);
  g.lineCap = "round";
  g.strokeStyle = "#c99a45";
  g.lineWidth = 6;
  g.stroke(new Path2D("M2 4C8 20 14 30 24 40"));
  const leaf = new Path2D(LEAF);
  const leafGold = g.createLinearGradient(-40, -40, 40, 40);
  leafGold.addColorStop(0, "#f6e0a0");
  leafGold.addColorStop(0.55, "#d4a64e");
  leafGold.addColorStop(1, "#f0d58a");
  for (const a of [0, 90, 180, 270]) {
    g.save();
    g.rotate(((a + 15) * Math.PI) / 180);
    g.fillStyle = leafGold;
    g.fill(leaf);
    g.strokeStyle = "#8a6420";
    g.lineWidth = 1.5;
    g.stroke(leaf);
    g.strokeStyle = "rgb(255 246 214 / 0.7)";
    g.lineWidth = 1.6;
    g.stroke(new Path2D("M0-4L0-30"));
    g.restore();
  }
  disc(g, 4, "#8a6420");
  g.restore();

  g.font = `700 ${Math.round(R * 0.085)}px Helvetica, Arial, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#f0d58a";
  g.fillText(charmLabelFor(id), 0, R * 0.6);
  return c;
}

function disc(g: CanvasRenderingContext2D, r: number, fill: string | CanvasGradient) {
  g.beginPath();
  g.arc(0, 0, r, 0, TAU);
  g.fillStyle = fill;
  g.fill();
}

/** Letters spaced evenly around a circle, reading clockwise from the top. */
function ringText(g: CanvasRenderingContext2D, text: string, radius: number, px: number, color: string) {
  g.save();
  g.font = `700 ${px}px Helvetica, Arial, sans-serif`;
  g.fillStyle = color;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const chars = [...text];
  const widths = chars.map((ch) => g.measureText(ch).width);
  const gap = (TAU * radius - widths.reduce((a, b) => a + b, 0)) / chars.length;
  let angle = -Math.PI / 2;
  chars.forEach((ch, i) => {
    const half = (widths[i] + gap) / 2 / radius;
    angle += half;
    g.save();
    g.rotate(angle + Math.PI / 2);
    g.fillText(ch, 0, -radius);
    g.restore();
    angle += half;
  });
  g.restore();
}

/** Fine vertical ridges for the coin's edge, used as a bump map. */
function reeds() {
  const w = 2048;
  const c = makeCanvas(w, 4);
  const g = c.getContext("2d")!;
  const img = g.createImageData(w, 4);
  for (let x = 0; x < w; x++) {
    const v = Math.round(128 + 127 * Math.cos((x / w) * TAU * 240));
    for (let y = 0; y < 4; y++) img.data.set([v, v, v, 255], (y * w + x) * 4);
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** A soft four-pointed glint. */
function glint() {
  const c = makeCanvas(64);
  const g = c.getContext("2d")!;
  const glow = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  glow.addColorStop(0, "rgb(255 255 255 / 1)");
  glow.addColorStop(0.18, "rgb(255 255 255 / 0.55)");
  glow.addColorStop(1, "rgb(255 255 255 / 0)");
  g.fillStyle = glow;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = "rgb(255 255 255 / 0.85)";
  g.beginPath();
  g.moveTo(32, 2);
  g.quadraticCurveTo(34, 30, 62, 32);
  g.quadraticCurveTo(34, 34, 32, 62);
  g.quadraticCurveTo(30, 34, 2, 32);
  g.quadraticCurveTo(30, 30, 32, 2);
  g.fill();
  return c;
}

/* ------------------------------------------------------------------ scene */

const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const easeOut = (x: number) => 1 - (1 - x) ** 3;
const clamp = (x: number, lo = -1, hi = 1) => Math.min(hi, Math.max(lo, x));

function start(
  el: HTMLElement,
  cv: HTMLCanvasElement,
  front: HTMLCanvasElement,
  back: HTMLCanvasElement,
  api: { current: CoinApi | null },
  setReady: (ready: boolean) => void,
) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;

  // Ask for the context here first: on a device that can't give one (some virtual machines and old drivers), the
  // flat picture simply stays, without three.js reporting an error in the console.
  const attributes = { antialias: true, alpha: true, powerPreference: "low-power" } as const;
  const gl = cv.getContext("webgl2", attributes);
  if (!gl) return undefined;
  // (three.js needs WebGL 2, though its types still name the WebGL 1 context.)
  const renderer = new WebGLRenderer({ canvas: cv, context: gl as unknown as WebGLRenderingContext, ...attributes });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = NeutralToneMapping;

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04);
  room.dispose();
  pmrem.dispose();
  scene.environment = env.texture;

  const camera = new PerspectiveCamera(30, 1, 0.1, 50);
  // Puts the coin at the same size as the flat picture it replaces (whose coin is 116/120 of its width).
  camera.position.z = (2 * OVERSCAN) / ((116 / 120) * 2 * Math.tan(Math.PI / 12));

  const key = new DirectionalLight("#fff1d0", 1.5);
  key.position.set(-2.5, 3, 4);
  const fill = new DirectionalLight("#cdeedd", 0.45);
  fill.position.set(3, -2, 2);
  scene.add(key, fill);

  const aniso = renderer.capabilities.getMaxAnisotropy();
  const art = (c: HTMLCanvasElement) => {
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = aniso;
    return t;
  };
  let frontTex = art(front);
  let backTex = art(back);
  const reedTex = new CanvasTexture(reeds());
  reedTex.wrapS = RepeatWrapping;
  const glintTex = new CanvasTexture(glint());

  const gold = new MeshStandardMaterial({ color: "#f1c15a", metalness: 1, roughness: 0.26 });
  const edgeGold = new MeshStandardMaterial({
    color: "#e7b752",
    metalness: 1,
    roughness: 0.3,
    bumpMap: reedTex,
    bumpScale: 3,
  });
  // The painted face is matte enamel: only a soft sheen, so a flat face never washes out under the light.
  const face = (map: Texture) =>
    new MeshPhysicalMaterial({
      map,
      bumpMap: map,
      bumpScale: 1.5,
      roughness: 0.55,
      metalness: 0,
      specularIntensity: 0.3,
      envMapIntensity: 0.5,
      emissive: "#ffffff",
      emissiveMap: map,
      emissiveIntensity: 0.12,
    });
  const frontMat = face(frontTex);
  const backMat = face(backTex);

  const edgeGeo = new CylinderGeometry(1, 1, THICK, 180, 1, true);
  const faceGeo = new CircleGeometry(1, 180);
  const rimGeo = new TorusGeometry(0.965, 0.042, 20, 220);

  const coin = new Group();
  const edge = new Mesh(edgeGeo, edgeGold);
  edge.rotation.x = Math.PI / 2;
  const frontFace = new Mesh(faceGeo, frontMat);
  frontFace.position.z = THICK / 2;
  const backFace = new Mesh(faceGeo, backMat);
  backFace.position.z = -THICK / 2;
  backFace.rotation.y = Math.PI;
  coin.add(edge, frontFace, backFace);
  for (const z of [THICK / 2, -THICK / 2]) {
    const rim = new Mesh(rimGeo, gold);
    rim.position.z = z;
    rim.scale.z = 0.75;
    coin.add(rim);
  }
  scene.add(coin);

  // Sparkles drifting around the coin, each twinkling at its own pace.
  const N = 26;
  const positions = new Float32Array(N * 3);
  const colors = new Float32Array(N * 4); // rgba: each sparkle twinkles through its own alpha
  const twinkle = Array.from({ length: N }, () => ({ phase: Math.random() * TAU, speed: 0.7 + Math.random() * 1.4 }));
  for (let i = 0; i < N; i++) {
    const a = Math.random() * TAU;
    const r = 1.12 + Math.random() * 0.24;
    positions.set([Math.cos(a) * r, Math.sin(a) * r, (Math.random() - 0.5) * 1.1], i * 3);
  }
  const sparkGeo = new BufferGeometry();
  sparkGeo.setAttribute("position", new BufferAttribute(positions, 3));
  const colorAttr = new BufferAttribute(colors, 4);
  sparkGeo.setAttribute("color", colorAttr);
  const sparkMat = new PointsMaterial({
    size: 0.12,
    map: glintTex,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
  });
  const sparkles = new Points(sparkGeo, sparkMat);
  scene.add(sparkles);
  const sparkColor = new Color("#ffe3a3");

  /* ---------------------------------------------------------------- motion */

  const t0 = performance.now() / 1000;
  let last = t0;
  let spin = 0; // where drags have left the coin, in radians around its upright axis
  let velocity = 0;
  let flip: { from: number; dur: number; turns: number; ease: (x: number) => number } | null = reduce
    ? null
    : { from: t0, dur: 1.8, turns: 1, ease: easeOut };
  let nextFlip = t0 + 9;
  let pointer: { x: number; y: number } | null = null;
  let look = { x: 0, y: 0 };
  let drag: { id: number; startX: number; lastX: number; lastT: number; moved: boolean } | null = null;
  let suppressClick = false;
  let visible = true;
  let frame = 0;

  const flipAngle = (t: number) => {
    if (!flip) return 0;
    const p = Math.min(1, (t - flip.from) / flip.dur);
    return flip.turns * TAU * flip.ease(p);
  };
  // A new charm's front, waiting for the old front to turn away before it's swapped in.
  let nextFront: CanvasTexture | null = null;
  const setFace = (mat: MeshPhysicalMaterial, tex: CanvasTexture) => {
    mat.map = tex;
    mat.bumpMap = tex;
    mat.emissiveMap = tex;
  };
  const swapFront = () => {
    if (!nextFront) return;
    frontTex.dispose();
    frontTex = nextFront;
    nextFront = null;
    setFace(frontMat, frontTex);
  };
  const endFlip = (t: number) => {
    if (!flip) return;
    spin += flipAngle(t);
    flip = null;
    swapFront();
  };

  function render(now: number) {
    const t = now / 1000;
    const dt = Math.min(0.05, t - last);
    last = t;

    if (flip && t - flip.from >= flip.dur) endFlip(t);
    if (nextFront && flipAngle(t) >= Math.PI) swapFront(); // the old front faces away now
    if (!drag) {
      if (Math.abs(velocity) > 0.15) {
        spin += velocity * dt;
        velocity *= Math.exp(-2.4 * dt);
      } else {
        velocity = 0;
        // Settle face up, to the nearest whole turn.
        const target = Math.round(spin / TAU) * TAU;
        spin += (target - spin) * Math.min(1, dt * 3.2);
        if (Math.abs(target - spin) < 1e-4) spin = target;
      }
    }
    if (!reduce && !drag && !flip && velocity === 0 && t > nextFlip) {
      flip = { from: t, dur: 2, turns: 1, ease: easeInOut };
      nextFlip = t + 10 + Math.random() * 4;
    }

    // Lean toward the pointer, wherever it is on the page.
    let lx = 0;
    let ly = 0;
    if (pointer && !reduce) {
      const r = el.getBoundingClientRect();
      lx = clamp((pointer.x - (r.left + r.width / 2)) / (window.innerWidth * 0.45));
      ly = clamp((pointer.y - (r.top + r.height / 2)) / (window.innerHeight * 0.45));
    }
    const k = Math.min(1, dt * 4);
    look = { x: look.x + (lx - look.x) * k, y: look.y + (ly - look.y) * k };

    const idle = reduce ? 0 : 1;
    const sway = idle * 0.3 * Math.sin((t - t0) * 0.55);
    coin.rotation.set(
      look.y * 0.38 + idle * 0.07 * Math.sin((t - t0) * 0.43 + 1),
      spin + flipAngle(t) + sway + look.x * 0.6,
      idle * 0.04 * Math.sin((t - t0) * 0.3),
    );
    if (!reduce && t - t0 < 1.2) coin.scale.setScalar(0.82 + 0.18 * easeOut((t - t0) / 1.2));
    else coin.scale.setScalar(1);

    sparkles.rotation.z = reduce ? 0 : (t - t0) * 0.07;
    for (let i = 0; i < N; i++) {
      const w = reduce ? 0.6 : Math.max(0, Math.sin((t - t0) * twinkle[i].speed + twinkle[i].phase)) ** 3;
      colors.set([sparkColor.r, sparkColor.g, sparkColor.b, w], i * 4);
    }
    colorAttr.needsUpdate = true;

    renderer.render(scene, camera);
  }

  const moving = () => !reduce || !!drag || velocity !== 0 || !!flip || spin !== Math.round(spin / TAU) * TAU;

  function loop(now: number) {
    frame = 0;
    render(now);
    if (visible && !document.hidden && moving()) frame = requestAnimationFrame(loop);
  }
  const wake = () => {
    if (!frame && visible && !document.hidden) {
      last = performance.now() / 1000;
      frame = requestAnimationFrame(loop);
    }
  };

  /* ---------------------------------------------------------------- input */

  function onDown(e: PointerEvent) {
    suppressClick = false;
    if (e.button !== 0) return;
    drag = { id: e.pointerId, startX: e.clientX, lastX: e.clientX, lastT: e.timeStamp, moved: false };
  }
  function onMove(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.abs(e.clientX - drag.startX) > 6) {
      drag.moved = true;
      endFlip(performance.now() / 1000);
      velocity = 0;
      el.setPointerCapture(e.pointerId);
      el.classList.add("dragging");
    }
    if (!drag.moved) return;
    const dx = e.clientX - drag.lastX;
    const dtMs = Math.max(1, e.timeStamp - drag.lastT);
    const delta = (dx / el.clientWidth) * Math.PI; // dragging across the coin turns it half way
    spin += delta;
    velocity = clamp(0.6 * velocity + 0.4 * ((delta / dtMs) * 1000), -14, 14);
    drag.lastX = e.clientX;
    drag.lastT = e.timeStamp;
    wake();
  }
  function onUp(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.moved) {
      suppressClick = true;
      if (e.timeStamp - drag.lastT > 90) velocity = 0; // held still before letting go
      el.classList.remove("dragging");
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    }
    drag = null;
    wake();
  }
  function onClick(e: MouseEvent) {
    // A drag isn't a click: don't follow the link the coin sits in.
    if (suppressClick) {
      e.preventDefault();
      e.stopPropagation();
      suppressClick = false;
    }
  }
  function onDragStart(e: Event) {
    e.preventDefault(); // the browser's own picture drag would cancel ours
  }
  function onPagePointer(e: PointerEvent) {
    if (e.pointerType === "mouse") pointer = { x: e.clientX, y: e.clientY };
  }
  function onPageLeave() {
    pointer = null;
  }
  function onVisibility() {
    if (!document.hidden) wake();
  }
  function onLost(e: Event) {
    e.preventDefault();
    cancelAnimationFrame(frame);
    frame = 0;
    setReady(false);
  }

  el.addEventListener("pointerdown", onDown);
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointercancel", onUp);
  el.addEventListener("click", onClick, true);
  el.addEventListener("dragstart", onDragStart);
  if (finePointer && !reduce) {
    window.addEventListener("pointermove", onPagePointer, { passive: true });
    document.documentElement.addEventListener("pointerleave", onPageLeave);
  }
  document.addEventListener("visibilitychange", onVisibility);
  cv.addEventListener("webglcontextlost", onLost);

  const sizer = new ResizeObserver(() => {
    const w = cv.clientWidth;
    if (!w) return;
    renderer.setSize(w, w, false);
    if (!frame) render(performance.now());
  });
  sizer.observe(cv);

  const seen = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) wake();
  });
  seen.observe(el);

  api.current = {
    spin(turns) {
      if (reduce) return;
      const t = performance.now() / 1000;
      endFlip(t);
      flip = { from: t, dur: 1.4 + turns * 0.5, turns, ease: easeInOut };
      nextFlip = t + 12;
      wake();
    },
    show(id) {
      const token = ++showing;
      frontArt(id)
        .then((c) => {
          if (!alive || token !== showing) return;
          // The back is hidden as the turn begins, so it changes at once; the front changes once it has turned away.
          backTex.dispose();
          backTex = art(backArt(id));
          setFace(backMat, backTex);
          nextFront?.dispose();
          nextFront = art(c);
          const t = performance.now() / 1000;
          endFlip(t);
          if (reduce) swapFront();
          else {
            flip = { from: t, dur: 1.1, turns: 1, ease: easeInOut };
            nextFlip = t + 12;
          }
          wake();
        })
        .catch(() => {});
    },
  };
  let showing = 0;

  let alive = true;
  const stop = () => {
    alive = false;
    cancelAnimationFrame(frame);
    frame = 0;
    sizer.disconnect();
    seen.disconnect();
    el.removeEventListener("pointerdown", onDown);
    el.removeEventListener("pointermove", onMove);
    el.removeEventListener("pointerup", onUp);
    el.removeEventListener("pointercancel", onUp);
    el.removeEventListener("click", onClick, true);
    el.removeEventListener("dragstart", onDragStart);
    el.classList.remove("dragging");
    window.removeEventListener("pointermove", onPagePointer);
    document.documentElement.removeEventListener("pointerleave", onPageLeave);
    document.removeEventListener("visibilitychange", onVisibility);
    cv.removeEventListener("webglcontextlost", onLost);
    for (const d of [edgeGeo, faceGeo, rimGeo, sparkGeo, gold, edgeGold, frontMat, backMat, sparkMat]) d.dispose();
    for (const t of [frontTex, backTex, reedTex, glintTex]) t.dispose();
    nextFront?.dispose();
    env.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  };

  try {
    renderer.setSize(cv.clientWidth || 300, cv.clientWidth || 300, false);
    render(performance.now());
  } catch (e) {
    stop();
    throw e;
  }
  // Swap the flat picture for the coin once the first frame is on screen.
  requestAnimationFrame(() => alive && setReady(true));
  wake();
  return stop;
}
