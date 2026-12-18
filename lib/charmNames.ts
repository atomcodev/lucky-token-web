/**
 * Every charm's name, worked out from its number, so it needs nothing new on chain. Forty kind words and twenty-five
 * small, lovely things make exactly 1,000 names, one for each charm. Numbers are spread over the pairs in steps of 379
 * (which shares no factor with 1,000, so every pair is used once), so charms side by side don't share a word.
 * Charm #1 is Golden Sunrise. Past #1000 (if a contract ever allows more), the names come round again with II, III, ...
 *
 * Changing either list, its order, or the step renames every charm, so treat them as fixed once charms are out.
 */
const KIND = [
  "Golden", "Little", "Gentle", "Bright", "Quiet", "Brave", "Merry", "Kind", "Hopeful", "Cozy",
  "Silver", "Starry", "Velvet", "Dancing", "Wandering", "Happy", "Tender", "Warm", "Sweet", "Spring",
  "Shining", "Twinkling", "Playful", "Peaceful", "Faithful", "Whispering", "Singing", "Rosy", "Amber", "Misty",
  "Dreamy", "Cheerful", "Lively", "Patient", "Clever", "Glowing", "Humble", "Joyful", "Curious", "Daring",
];

const THINGS = [
  "Sunrise", "Sparrow", "Lantern", "Ladybug", "Willow", "Dewdrop", "Robin", "Petal", "Comet", "Acorn",
  "Firefly", "Pebble", "Rainbow", "Feather", "Wren", "Maple", "Moonbeam", "Seashell", "Dandelion", "Honeybee",
  "Snowdrop", "Kite", "Daisy", "Otter", "Bluebell",
];

const NAMES = KIND.length * THINGS.length; // 1,000
const STEP = 379;

/** "Golden Sunrise" for charm #1. */
export function charmName(id: number) {
  if (!Number.isInteger(id) || id < 1) return "";
  const k = id - 1;
  const round = Math.floor(k / NAMES);
  const p = ((k % NAMES) * STEP) % NAMES;
  const name = `${KIND[p % KIND.length]} ${THINGS[Math.floor(p / KIND.length)]}`;
  return round ? `${name} ${roman(round + 1)}` : name;
}

/** The charm with this name (any letter case, extra spaces ignored) among the first `total`, or null. */
export function charmByName(text: string, total: number) {
  const want = tidy(text);
  if (!want) return null;
  for (let id = 1; id <= total; id++) if (tidy(charmName(id)) === want) return id;
  return null;
}

/** Up to `max` charms whose names contain the text, best first: names that start with it, then the rest. */
export function charmsNamed(text: string, total: number, max = 8) {
  const want = tidy(text);
  if (!want) return [];
  const starts: number[] = [];
  const contains: number[] = [];
  for (let id = 1; id <= total; id++) {
    const name = tidy(charmName(id));
    if (name.startsWith(want)) starts.push(id);
    else if (name.includes(want)) contains.push(id);
  }
  return [...starts, ...contains].slice(0, max);
}

function tidy(text: string) {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

function roman(n: number) {
  const marks: [number, string][] = [
    [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"],
    [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
  ];
  let out = "";
  for (const [size, mark] of marks) {
    while (n >= size) {
      out += mark;
      n -= size;
    }
  }
  return out;
}
