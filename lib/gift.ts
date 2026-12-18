import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { isHex, type Address, type Hex } from "viem";
import { chain, contractAddress } from "./chain";
import { eip712Domain, passLinkTypes } from "./eip712";

/**
 * Gift links. The guardian makes an offer on-chain and pays the fee; the offer names the address of a
 * one-time key, and the key itself travels only inside the link, after the "#", so it never reaches any
 * server. Whoever opens the link signs with that key to show they have it. A link is like cash in an
 * envelope: anyone who has it can accept the charm, so it should only go to the friend it's meant for.
 *
 * The sender's browser also keeps the key, so they can copy the link again later.
 */

export const MAX_BLESSING_BYTES = 280;

/**
 * Sharing luck is the heart of Lucky Token, so this site asks every gift for two things: the luck the charm brought
 * (the story) and a wish for the friend (the blessing). Each needs a few words: at least MIN_PART_BYTES counted in
 * UTF-8 bytes without spaces and punctuation, like the 280-byte limit, so two Chinese characters count the same as six
 * English letters. Together they're sent as one text, the story then the wish, with a blank line between. The
 * contract itself doesn't require either.
 */
export const MIN_PART_BYTES = 6;
export const MIN_BLESSING_BYTES = 2 * MIN_PART_BYTES;

/** Starters for the story: the luck that came while the charm was with you. */
export const storyStarters = [
  "It brought me a calm, happy week.",
  "Good news found me while I had it!",
  "I made a new friend while I had it.",
  "这个幸运符陪我度过了美好的一周。",
];

/** Starters for the wish: what you hope for the friend who holds it next. */
export const wishStarters = [
  "May it do the same for you. 🍀",
  "Your turn now, good luck!",
  "Wishing you health, joy and a little magic. ✨",
  "祝你好运连连，万事如意！",
];

/** The story and the wish as the one text that's sent (cleaned, so what's previewed is what's stored). */
export function joinBlessing(story: string, wish: string) {
  return cleanBlessing([story.trim(), wish.trim()].filter(Boolean).join("\n\n"));
}

/** True when a story or wish is empty or too short to share any luck. */
export function partTooShort(text: string) {
  return blessingBytes(text.replace(/[\s\p{P}]/gu, "")) < MIN_PART_BYTES;
}

export function blessingBytes(text: string) {
  return new TextEncoder().encode(text).length;
}

/** True when a blessing is empty or too short to share any luck. */
export function blessingTooShort(text: string) {
  return blessingBytes(text.replace(/[\s\p{P}]/gu, "")) < MIN_BLESSING_BYTES;
}

const MAX_BLESSING_LINES = 8;

/**
 * Makes a blessing safe to show, and is applied before one is sent too. It removes what could disguise
 * text or spill over the page: control characters, invisible and direction-changing characters (every
 * Unicode "format" character, except the joiner inside emoji like 👨‍👩‍👧), blank-looking fillers and
 * piled-up accent marks. It also evens out spaces and line breaks. What's on-chain never changes.
 */
export function cleanBlessing(text: string) {
  const lines = text
    .replace(/\r\n?|[\u0085\u2028\u2029]/g, "\n")
    .replace(/[\t\u00A0\u1680\u2000-\u200A\u202F\u205F]/g, " ")
    .replace(/[^\P{Cc}\n]|[^\P{Cf}\u200D]|[\u115F\u1160\u17B4\u17B5\u2800\u3164\uFFA0]/gu, "")
    .replace(/(?<!\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]?)\u200D|\u200D(?!\p{Extended_Pictographic})/gu, "")
    .replace(/(\p{M}{4})\p{M}+/gu, "$1")
    .replace(/ {2,}/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .split("\n");
  const kept = lines.slice(0, MAX_BLESSING_LINES).join("\n");
  const rest = lines.slice(MAX_BLESSING_LINES).filter(Boolean).join(" ");
  return rest ? `${kept} ${rest}` : kept;
}

/** Offers whose blessings this site has hidden (comma-separated ids in NEXT_PUBLIC_HIDDEN_OFFERS). */
const hidden = new Set(
  (process.env.NEXT_PUBLIC_HIDDEN_OFFERS ?? "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0),
);
export const isBlessingHidden = (offerId: number) => hidden.has(offerId);

const storageKey = (linkKey: Address) => `lucky:gift:${chain.id}:${contractAddress}:${linkKey.toLowerCase()}`;

/** A new one-time key, saved in this browser before the offer is sent so the link can't be lost mid-way. */
export function createLinkKey(): { privateKey: Hex; address: Address } {
  const privateKey = generatePrivateKey();
  const address = privateKeyToAccount(privateKey).address;
  try {
    localStorage.setItem(storageKey(address), privateKey);
  } catch {
    // Private browsing or storage disabled: the link still works, it just can't be shown again later.
  }
  return { privateKey, address };
}

/** The saved key for an offer's link, if this browser made it. */
export function savedLinkKey(linkKey: Address): Hex | null {
  try {
    const value = localStorage.getItem(storageKey(linkKey));
    return value && isHex(value) && value.length === 66 ? value : null;
  } catch {
    return null;
  }
}

export function giftUrl(origin: string, offerId: number, privateKey: Hex) {
  return `${origin}/gift/${offerId}#${privateKey.slice(2)}`;
}

/** Reads the key from a gift link's fragment ("#..."). */
export function keyFromFragment(fragment: string): Hex | null {
  const raw = fragment.replace(/^#/, "").trim();
  const key = `0x${raw}`;
  return /^0x[0-9a-fA-F]{64}$/.test(key) ? (key as Hex) : null;
}

/** The link key's signature naming the recipient (PassLink). */
export function signGiftLink(privateKey: Hex, offerId: number, to: Address) {
  return privateKeyToAccount(privateKey).signTypedData({
    domain: eip712Domain(),
    types: passLinkTypes,
    primaryType: "PassLink",
    message: { offerId: BigInt(offerId), to },
  });
}
