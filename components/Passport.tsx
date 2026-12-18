"use client";

import Link from "next/link";
import { useState, type CSSProperties } from "react";
import type { Address } from "viem";
import { Avatar, CloverMark } from "./art";
import { CharmImage } from "./charm";
import { Blessing } from "./Journey";
import { useSeen, useTilt } from "./motion";
import { NoticeScene, Scene, Tabs } from "./Stage";
import { useWallet } from "./wallet";
import { charmName } from "@/lib/charmNames";
import { chain } from "@/lib/chain";
import { charmLabel, formatDate, formatDay, shortAddress, useAllJourneys, useNow, useOffers, useSettings } from "@/lib/lucky";
import { FOUNDING_WALLETS, isEarned, passportFor, stamps } from "@/lib/passport";

/** A wallet's Lucky Passport: its cover, its stamps, and every charm it has looked after. */
export function PassportView({ address }: { address: Address }) {
  const { address: me } = useWallet();
  const settings = useSettings();
  const journeys = useAllJourneys();
  const now = useNow(60_000);
  const passport = journeys.data ? passportFor(address, journeys.data, now) : null;
  const offers = useOffers(passport ? passport.entries.filter((e) => e.sharedOfferId).map((e) => e.sharedOfferId) : []);
  const tilt = useTilt<HTMLElement>(5);
  const [stampsRef, stampsSeen] = useSeen<HTMLUListElement>(0.05);

  const error = settings.error ?? journeys.error;
  if (error)
    return (
      <NoticeScene title="Couldn't read the passport">
        <p>{error.message}</p>
      </NoticeScene>
    );
  if (!passport) return <NoticeScene title="Opening the passport…" />;

  const p = passport;
  const own = !!me && me.toLowerCase() === address.toLowerCase();
  const earned = stamps.filter((s) => isEarned(s, p)).length;
  const who = (a: Address) => (
    <Link href={`/passport/${a}`} className={a === me ? "you-tag" : "addr"} title={a}>
      {a === me ? "you" : shortAddress(a)}
    </Link>
  );

  return (
    <Scene name="passport">
      <div className="passport-screen">
        <div className="passport-cover">
          <section className="passport tilt" ref={tilt} aria-labelledby="passport-title">
            <div className="passport-top">
              <span className="passport-kicker">
                <CloverMark size={20} /> Lucky Passport
              </span>
              <span className="passport-no">
                Passport no. <b>{p.number ? String(p.number).padStart(6, "0") : "––––––"}</b>
              </span>
            </div>
            <div className="passport-holder">
              <Avatar address={address} size={72} />
              <div>
                <h1 id="passport-title">{own ? "Your passport" : shortAddress(address)}</h1>
                <p>{p.since ? `Sharing luck since ${formatDay(p.since)}` : "Waiting for its first charm"}</p>
              </div>
            </div>
            <dl className="passport-stats">
              <div>
                <dt>Charms received</dt>
                <dd>{p.received}</dd>
              </div>
              <div>
                <dt>Luck shared</dt>
                <dd>{p.shared}</dd>
              </div>
              <div>
                <dt>Stamps earned</dt>
                <dd>{earned}</dd>
              </div>
            </dl>
            <div className="passport-foot">
              <span>Permanent record of shared luck</span>
              <span className="passport-motto">Let Luck Travel.</span>
            </div>
          </section>
          <div className="passport-actions">
            <code title="Wallet address">{address}</code>
            <CopyLink address={address} />
          </div>
        </div>
        <section className="side-panel glass" aria-label="Passport pages">
          <Tabs
            label="Passport pages"
            tabs={[
              {
                id: "stamps",
                label: (
                  <>
                    Stamps <span className="count">{earned}/{stamps.length}</span>
                  </>
                ),
                content: (
                  <>
                    <p className="tab-intro muted">
                      Stamps for taking part. They&apos;re symbolic: no monetary value, nothing to redeem.
                    </p>
                    <ul className={stampsSeen ? "stamps inked" : "stamps"} ref={stampsRef}>
                      {stamps.map((s) => {
                        const done = isEarned(s, p);
                        const value = Math.min(s.progress(p), s.target);
                        // Earned stamps are pressed in one after another when the list comes into view.
                        const order = stamps.slice(0, stamps.indexOf(s)).filter((x) => isEarned(x, p)).length;
                        return (
                          <li
                            key={s.id}
                            className={done ? "stamp earned" : "stamp"}
                            style={done ? ({ "--i": order } as CSSProperties) : undefined}
                          >
                            <span className="stamp-seal" aria-hidden>
                              {s.icon}
                            </span>
                            <strong>{s.name}</strong>
                            <span className="stamp-goal">{s.goal}</span>
                            {done ? (
                              <span className="stamp-state">Earned</span>
                            ) : s.id === "founding" ? (
                              <span className="stamp-state">
                                {p.wallets < FOUNDING_WALLETS ? `${FOUNDING_WALLETS - p.wallets} places left` : "All places taken"}
                              </span>
                            ) : s.target > 1 ? (
                              <span className="stamp-progress">
                                <span className="stamp-bar" aria-hidden>
                                  <i style={{ width: `${(value / s.target) * 100}%` }} />
                                </span>
                                {value} / {s.target}
                              </span>
                            ) : (
                              <span className="stamp-state">Not yet</span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </>
                ),
              },
              {
                id: "entries",
                label: (
                  <>
                    <span className="tab-long">Where the luck has been</span>
                    <span className="tab-short">Journeys</span> <span className="count">{p.entries.length}</span>
                  </>
                ),
                content: (
                  <>
                    <p className="tab-intro muted">Every charm this passport has looked after, newest first.</p>
                    {p.entries.length === 0 ? (
                      <div className="passport-empty">
                        <CloverMark size={40} />
                        <p>
                          {own
                            ? "Your first stamp is one charm away. Claim a free one, or ask a friend to pass you theirs."
                            : "This wallet hasn't looked after a charm yet."}
                        </p>
                        {own && (
                          <Link href="/#charms" className="btn primary">
                            Find a free charm
                          </Link>
                        )}
                      </div>
                    ) : (
                      <ol className="entries">
                        {p.entries.map((e) => {
                          const offer = e.sharedOfferId ? offers.data?.get(e.sharedOfferId) : undefined;
                          return (
                            <li key={`${e.tokenId}-${e.startedAt}`}>
                              <Link href={`/charm/${e.tokenId}`} className="entry-art" aria-label={`Open ${charmName(e.tokenId)}`}>
                                <CharmImage id={e.tokenId} size={56} />
                              </Link>
                              <div className="entry-body">
                                <p className="entry-title">
                                  <Link href={`/charm/${e.tokenId}`}>{charmName(e.tokenId)}</Link>
                                  <span className="charm-no">{charmLabel(e.tokenId)}</span>
                                  <time dateTime={new Date(e.startedAt * 1000).toISOString()} title={formatDate(e.startedAt)}>
                                    {formatDay(e.startedAt)}
                                  </time>
                                </p>
                                <p className="entry-line">
                                  {e.from ? <>Received from {who(e.from)}</> : "Claimed"}
                                  {e.to && <> · passed on to {who(e.to)}</>}
                                </p>
                                {offer && <Blessing offerId={offer.id} text={offer.blessing} />}
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    )}
                    <p className="passport-note muted small">
                      This passport is read from the charms&apos; public history on {chain.name}. There&apos;s nothing to mint or pay
                      for, and nobody can edit it.
                    </p>
                  </>
                ),
              },
            ]}
          />
        </section>
      </div>
    </Scene>
  );
}

function CopyLink({ address }: { address: Address }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/passport/${address}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the address is shown right next to the button.
    }
  }
  return (
    <button className="btn" onClick={copy}>
      {copied ? "Link copied" : "Copy passport link"}
    </button>
  );
}

