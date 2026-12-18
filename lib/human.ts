// Server-side only: the human check in front of claims (Cloudflare Turnstile). Most people never see it; Cloudflare
// shows a quick challenge only when it isn't sure a person is there. The browser gets a one-time token, sends it with
// the claim, and the server asks Cloudflare whether it's genuine before any gas is spent.
//
// Server settings (both from the Turnstile widget in the Cloudflare dashboard):
//   TURNSTILE_SITE_KEY    public; GET /api/claim hands it to the browser, so it can change without a rebuild
//   TURNSTILE_SECRET_KEY  secret; never prefix with NEXT_PUBLIC_
// Neither set: no check. Only one set: claims through this site are refused until both are (it fails closed).

import { NextResponse } from "next/server";

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** The widget's action name. Cloudflare echoes it back, so a token made for something else is refused. */
export const HUMAN_ACTION = "claim";
/** Cloudflare's tokens are at most 2048 characters. */
const MAX_TOKEN = 2048;
/** Cloudflare's testing secrets start like this. They answer for the dummy token only, without an action. */
const TEST_SECRET = /^[123]x0{31}AA$/;

type Config = { siteKey: string; secret: string } | "off" | "broken";

export function humanCheckConfig(): Config {
  const siteKey = process.env.TURNSTILE_SITE_KEY?.trim() ?? "";
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim() ?? "";
  if (!siteKey && !secret) return "off";
  if (!siteKey || !secret) return "broken";
  return { siteKey, secret };
}

/** What GET /api/claim tells the browser: the site key while the check is on. */
export function humanCheckStatus() {
  const config = humanCheckConfig();
  if (config === "off") return {};
  if (config === "broken") return { humanCheckBroken: true };
  return { humanCheck: config.siteKey };
}

const refused = (error: string, status = 403) => NextResponse.json({ error, humanCheck: true }, { status });

/**
 * Checks the token the browser sent with a claim. Returns null when the claim may go on (or the check is off), and
 * otherwise the response to send back. Call it after the request's cheap checks and before any on-chain lookup.
 */
export async function humanCheckFails(token: unknown, ip: string | null): Promise<NextResponse | null> {
  const config = humanCheckConfig();
  if (config === "off") return null;
  if (config === "broken") {
    return NextResponse.json({ error: "Claims are paused for a moment while this site's human check is set up." }, { status: 503 });
  }
  if (typeof token !== "string" || token === "" || token.length > MAX_TOKEN) {
    return refused("Please finish the quick check that you're a person, then try again.");
  }

  let answer: { success?: boolean; action?: string; "error-codes"?: string[] };
  try {
    const res = await fetch(VERIFY_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret: config.secret, response: token, ...(ip ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    answer = await res.json();
  } catch {
    return refused("The check that you're a person couldn't be confirmed just now. Try again in a moment.", 503);
  }

  if (!answer.success) {
    const codes = answer["error-codes"] ?? [];
    if (codes.includes("timeout-or-duplicate")) return refused("The check that you're a person expired. Try again.");
    if (codes.some((c) => c.includes("secret"))) {
      return NextResponse.json({ error: "This site's human check isn't set up right, so claims are paused." }, { status: 503 });
    }
    return refused("The check that you're a person didn't go through. Try again.");
  }
  // Real keys report the action the widget ran; Cloudflare's testing keys report none.
  if (!TEST_SECRET.test(config.secret) && answer.action !== HUMAN_ACTION) {
    return refused("The check that you're a person didn't go through. Try again.");
  }
  return null;
}
