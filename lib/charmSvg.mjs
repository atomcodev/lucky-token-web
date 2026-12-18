// Deterministic artwork for each charm. Must stay byte-for-byte identical to
// contracts/src/CharmArt.sol, which wallets read through tokenURI; the smoke test compares them.

const LEAF =
  "M0 0C-7-9-27-17-23-34C-20-47-4-47 0-36C4-47 20-47 23-34C27-17 7-9 0 0Z";

function hash(n) {
  // Small integer hash so neighbouring ids look different (32-bit, as in CharmArt.hash).
  let x = (n ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

/** 2769 -> "27.69" */
function decimal2(hundredths) {
  const frac = hundredths % 100;
  return `${Math.floor(hundredths / 100)}.${frac < 10 ? "0" : ""}${frac}`;
}

/** @param {number} id */
export function charmLabelFor(id) {
  return `#${String(id).padStart(4, "0")}`;
}

/** @param {number} id @returns {string} */
export function charmSvg(id) {
  const h = hash(id);
  const hue = 118 + (h % 46); // greens
  const twist = (h >>> 8) % 45;
  const dots = 8 + ((h >>> 16) % 9);

  const leaves = [0, 90, 180, 270]
    .map(
      (a) =>
        `<g transform="rotate(${a + twist})"><path d="${LEAF}" fill="hsl(${hue} 52% 44%)" stroke="hsl(${hue} 60% 22%)" stroke-width="1.5"/>` +
        `<path d="M0-4L0-30" stroke="hsl(${hue} 55% 70%)" stroke-width="1.6" stroke-linecap="round" opacity=".7"/></g>`,
    )
    .join("");

  // Dots around the rim, placed by rotating one dot, so no trigonometry is needed on-chain.
  const ring = Array.from(
    { length: dots },
    (_, i) =>
      `<circle cx="221" cy="120" r="2.6" fill="#f3dc9b" transform="rotate(${decimal2(Math.floor((i * 36000) / dots))} 120 120)"/>`,
  ).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240">
<defs>
<radialGradient id="bg" cx="50%" cy="40%" r="65%"><stop offset="0" stop-color="#2a7d5f"/><stop offset="1" stop-color="#0d3a2b"/></radialGradient>
<linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f0d58a"/><stop offset=".5" stop-color="#b8893a"/><stop offset="1" stop-color="#e6c56f"/></linearGradient>
</defs>
<circle cx="120" cy="120" r="116" fill="url(#gold)"/>
<circle cx="120" cy="120" r="108" fill="#0d3a2b"/>
<circle cx="120" cy="120" r="94" fill="url(#bg)"/>
${ring}
<path d="M120 118C126 140 136 156 150 168" fill="none" stroke="hsl(${hue} 50% 30%)" stroke-width="5" stroke-linecap="round"/>
<g transform="translate(120 112)">${leaves}<circle r="4" fill="hsl(${hue} 60% 25%)"/></g>
<text x="120" y="196" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="17" font-weight="700" letter-spacing="1.5" fill="#f0d58a">${charmLabelFor(id)}</text>
</svg>`;
}

/** @param {number} id */
// Each picture is built once and reused: the home screen redraws its coins often.
const uris = new Map();

export function charmDataUri(id) {
  let uri = uris.get(id);
  if (!uri) {
    uri = `data:image/svg+xml;utf8,${encodeURIComponent(charmSvg(id))}`;
    uris.set(id, uri);
  }
  return uri;
}
