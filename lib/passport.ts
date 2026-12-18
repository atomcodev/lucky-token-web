import type { Address } from "viem";
import type { JourneyStop } from "./lucky";

/**
 * The Lucky Passport: a wallet's lasting record of the luck it has received and shared. Charms travel on; the passport
 * stays. It's worked out from the charms' journeys, which the contract keeps, so there's nothing to mint or pay for.
 * Stamps are symbolic: no monetary value, no cash redemption, no rewards.
 */

/** One guardianship in a passport: when it began, who it came from, and who it went to next. */
export type PassportEntry = {
  tokenId: number;
  startedAt: number;
  from: Address | null; // who passed it to this wallet; null if it was claimed
  to: Address | null; // who this wallet passed it to; null if it didn't pass it on
  sharedOfferId: number; // the gift this wallet passed it on with (its luck story and blessing), or 0
};

export type Passport = {
  number: number | null; // this wallet's place in the order wallets joined; null before its first charm
  since: number | null; // when it received its first charm
  received: number; // charms received, claimed or accepted as a gift
  shared: number; // charms it passed on to a friend
  charms: number; // different charms it has looked after
  days: number; // days since its first charm
  wallets: number; // wallets that have joined so far
  entries: PassportEntry[]; // newest first
};

export const FOUNDING_WALLETS = 1000;

/** [startedAt, tokenId, stop index]: orders stops by time, ties broken the same way for everyone. */
type Place = [number, number, number];
const before = (a: Place, b: Place) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

export function passportFor(account: Address, journeys: JourneyStop[][], now: number): Passport {
  const me = account.toLowerCase();
  const firstStops = new Map<string, Place>(); // each wallet's first stop on any charm
  const entries: PassportEntry[] = [];
  let shared = 0;

  for (const stops of journeys) {
    stops.forEach((stop, i) => {
      const who = stop.guardian.toLowerCase();
      const place: Place = [stop.startedAt, stop.tokenId, i];
      const first = firstStops.get(who);
      if (!first || before(place, first) < 0) firstStops.set(who, place);
      if (who !== me) return;

      const next = stops[i + 1];
      const passedOn = !!next && next.offerId !== 0; // the next guardian accepted this wallet's gift
      if (passedOn) shared++;
      entries.push({
        tokenId: stop.tokenId,
        startedAt: stop.startedAt,
        from: stop.offerId !== 0 && i > 0 ? stops[i - 1].guardian : null,
        to: passedOn ? next.guardian : null,
        sharedOfferId: passedOn ? next.offerId : 0,
      });
    });
  }

  const mine = firstStops.get(me);
  const since = mine ? mine[0] : null;
  return {
    number: mine ? 1 + [...firstStops.values()].filter((p) => before(p, mine) < 0).length : null,
    since,
    received: entries.length,
    shared,
    charms: new Set(entries.map((e) => e.tokenId)).size,
    days: since === null ? 0 : Math.max(0, Math.floor((now - since) / 86400)),
    wallets: firstStops.size,
    entries: entries.sort((a, b) => b.startedAt - a.startedAt || b.tokenId - a.tokenId),
  };
}

export type Stamp = {
  id: string;
  icon: string;
  name: string;
  goal: string;
  target: number;
  progress: (p: Passport) => number;
};

export const stamps: Stamp[] = [
  { id: "first-luck", icon: "🍀", name: "First Luck", goal: "Receive your first charm", target: 1, progress: (p) => p.received },
  { id: "first-share", icon: "🎁", name: "First Share", goal: "Pass a charm on to a friend", target: 1, progress: (p) => p.shared },
  {
    id: "kindness",
    icon: "🤝",
    name: "Kindness Ambassador",
    goal: "Pass charms on 10 times",
    target: 10,
    progress: (p) => p.shared,
  },
  {
    id: "explorer",
    icon: "🌍",
    name: "Luck Explorer",
    goal: "Look after 10 different charms",
    target: 10,
    progress: (p) => p.charms,
  },
  {
    id: "guardian",
    icon: "💚",
    name: "Lucky Guardian",
    goal: "30 days since your first charm",
    target: 30,
    progress: (p) => p.days,
  },
  {
    id: "founding",
    icon: "🏆",
    name: "Founding Member",
    goal: `One of the first ${FOUNDING_WALLETS.toLocaleString("en-US")} wallets to join`,
    target: 1,
    progress: (p) => (p.number !== null && p.number <= FOUNDING_WALLETS ? 1 : 0),
  },
  {
    id: "legendary",
    icon: "⭐",
    name: "Legendary Guardian",
    goal: "Pass charms on 100 times",
    target: 100,
    progress: (p) => p.shared,
  },
];

export const isEarned = (s: Stamp, p: Passport) => s.progress(p) >= s.target;
