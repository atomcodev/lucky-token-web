"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import type { Address } from "viem";
import { cleanBlessing, isBlessingHidden } from "@/lib/gift";
import { formatDate, formatDay, formatSpan, shortAddress, timeAgo, useCharmHistory, useNow, type Stop } from "@/lib/lucky";
import { Avatar, CloverMark } from "./art";
import { useWallet } from "./wallet";

/** A blessing as stored on-chain, shown as plain text (never as HTML), with disguising characters removed. */
export function Blessing({ offerId, text, from }: { offerId: number; text: string; from?: Address }) {
  if (isBlessingHidden(offerId)) return <p className="blessing hidden">This blessing has been hidden by the site.</p>;
  const clean = cleanBlessing(text);
  if (!clean) return null;
  // Who it's from goes above the box, outside the quoted text, so a blessing can't imitate it.
  return (
    <figure className="blessing">
      {from && (
        <figcaption>
          <Avatar address={from} size={20} /> Blessing from <span className="addr" title={from}>{shortAddress(from)}</span>
        </figcaption>
      )}
      <blockquote>
        <p>{clean}</p>
      </blockquote>
    </figure>
  );
}

/** Whether an offer's blessing shows (it isn't empty or hidden). */
export function blessingShows(offer: { id: number; blessing: string }) {
  return !isBlessingHidden(offer.id) && cleanBlessing(offer.blessing) !== "";
}

/** Whether a stop carries a blessing worth counting (one that shows). */
export function hasBlessing(stop: Stop) {
  return !!stop.offer && blessingShows(stop.offer);
}

const HEAD = 1; // stops always shown from the start of a long journey
const TAIL = 5; // and from its end

/** A charm's journey, oldest first, with the blessing each guardian left for the next. */
export function Journey({
  id,
  journeyCount,
  expiresAt,
  title = "Journey so far",
}: {
  id: number;
  journeyCount: number;
  expiresAt?: number;
  title?: string;
}) {
  const history = useCharmHistory(id, journeyCount);
  const { address } = useWallet();
  const now = useNow(30_000);
  const [showAll, setShowAll] = useState(false);
  const stops = history.data ?? [];
  const active = expiresAt !== undefined && now < expiresAt;
  const blessings = stops.filter(hasBlessing).length;

  const folded = !showAll && stops.length > HEAD + TAIL + 1 ? stops.length - HEAD - TAIL : 0;
  const shown = stops.map((stop, i) => ({ stop, i })).filter(({ i }) => !folded || i < HEAD || i >= HEAD + folded);

  // Each guardian links to their Lucky Passport.
  const who = (a: Address) =>
    a === address ? (
      <Link href={`/passport/${a}`} className="you-tag" title="Your passport">
        you
      </Link>
    ) : (
      <Link href={`/passport/${a}`} className="addr" title={`${a}: open their passport`}>
        {shortAddress(a)}
      </Link>
    );

  function kept(i: number) {
    const stop = stops[i];
    const next = stops[i + 1];
    if (next) return `kept it ${formatSpan(next.startedAt - stop.startedAt)}`;
    if (active) return stop.guardian === address ? `yours until ${formatDate(expiresAt!)}` : `has it now, until ${formatDate(expiresAt!)}`;
    if (expiresAt) return `kept it ${formatSpan(expiresAt - stop.startedAt)}`;
    return "";
  }

  return (
    <section className="journey" aria-labelledby={`journey-${id}`}>
      <header className="journey-head">
        <h2 id={`journey-${id}`}>{title}</h2>
        {stops.length > 0 && (
          <p className="journey-sum">
            <span>
              <b>{journeyCount}</b> {journeyCount === 1 ? "guardian" : "guardians"}
            </span>
            <span>
              <b>{blessings}</b> {blessings === 1 ? "blessing" : "blessings"}
            </span>
            <span>traveling since {formatDay(stops[0].startedAt)}</span>
          </p>
        )}
        {blessings > 0 && (
          <p className="journey-note">
            When guardians pass the charm on, they share the luck it brought them and a blessing for whoever holds it
            next.
          </p>
        )}
      </header>

      {history.isLoading && journeyCount > 0 && <p className="muted">Reading the journey from the chain…</p>}
      {history.error && <p className="status err">Couldn&apos;t load the journey: {history.error.message}</p>}
      {journeyCount === 0 && (
        <div className="journey-empty">
          <CloverMark size={44} />
          <p>No one has held this charm yet. Its journey could start with you.</p>
        </div>
      )}

      {stops.length > 0 && (
        <ol className="path">
          {shown.map(({ stop, i }) => {
            const current = active && i === stops.length - 1;
            return (
              <Fragment key={i}>
              {folded > 0 && i === HEAD + folded && (
                <li className="stop gap">
                  <span className="node" aria-hidden>
                    <span className="gap-dots" />
                  </span>
                  <button className="fold" onClick={() => setShowAll(true)}>
                    Show {folded} more {folded === 1 ? "stop" : "stops"}
                  </button>
                </li>
              )}
              <li className={`stop${current ? " current" : ""}${stop.guardian === address ? " mine" : ""}`}>
                <span className="node">
                  <Avatar address={stop.guardian} size={36} />
                </span>
                <div className="stop-card">
                  {current && <span className="now-tag">Now</span>}
                  <p className="stop-title">
                    {stop.offer ? (
                      <>
                        {who(stop.offer.from)} passed it to {who(stop.guardian)}
                      </>
                    ) : (
                      <>{who(stop.guardian)} claimed it</>
                    )}
                  </p>
                  <p className="stop-meta">
                    <time dateTime={new Date(stop.startedAt * 1000).toISOString()} title={formatDate(stop.startedAt)}>
                      {timeAgo(stop.startedAt, now)}
                    </time>
                    {kept(i) && <> · {kept(i)}</>}
                  </p>
                  {stop.offer && <Blessing offerId={stop.offer.id} text={stop.offer.blessing} />}
                </div>
              </li>
              </Fragment>
            );
          })}
          {!active && expiresAt !== undefined && (
            <li className="stop next">
              <span className="node">
                <span className="avatar empty">
                  <CloverMark size={18} />
                </span>
              </span>
              <div className="stop-card">
                <p className="stop-title">Waiting for its next guardian</p>
                <p className="stop-meta">Anyone can claim it now.</p>
              </div>
            </li>
          )}
        </ol>
      )}
    </section>
  );
}
