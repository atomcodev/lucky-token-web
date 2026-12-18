"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ViewTransition } from "react";
import { Avatar, CloverMark } from "@/components/art";
import { ClaimPanel, FindFreeCharm, TimeBar } from "@/components/charm";
import { Coin3D } from "@/components/Coin3D";
import { GiftPanel, LapsedGift, PassedNotice, RefundNotice } from "@/components/GiftPanel";
import { Blessing, Journey, hasBlessing } from "@/components/Journey";
import { NoticeScene, Scene, Tabs } from "@/components/Stage";
import { AddToWalletButton, useWallet } from "@/components/wallet";
import { charmName } from "@/lib/charmNames";
import {
  charmLabel,
  formatDate,
  formatFee,
  formatPeriod,
  isActive,
  shortAddress,
  useCharm,
  useCharmHistory,
  useNow,
  useSettings,
} from "@/lib/lucky";

export default function CharmPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const settings = useSettings();
  const charm = useCharm(id);
  const history = useCharmHistory(id, charm.data?.journeyCount);
  const now = useNow();
  const { address } = useWallet();

  if (!Number.isInteger(id) || id < 1 || (settings.data && id > settings.data.totalMinted)) {
    return (
      <NoticeScene title="Charm not found">
        <p>There&apos;s no charm with that number.</p>
        <Link href="/" className="btn gold">
          See all charms
        </Link>
      </NoticeScene>
    );
  }
  if (!charm.data || !settings.data) {
    return (
      <NoticeScene title={charm.error || settings.error ? "Can't reach the contract" : "Finding the charm…"}>
        {(charm.error || settings.error) && <p>Please try again in a moment.</p>}
      </NoticeScene>
    );
  }

  const c = charm.data;
  const s = settings.data;
  const active = isActive(c, now);
  const youGuard = active && !!address && c.guardian === address;
  const youGuarded = !active && !!address && c.guardian === address;
  const stops = history.data ?? [];
  const started = stops.length ? stops[stops.length - 1].startedAt : c.expiresAt - s.guardianPeriod;
  const blessings = stops.filter(hasBlessing).length;
  // The words that came with the charm most recently: the luck it carries now.
  const carried = stops.findLast(hasBlessing)?.offer;

  // What you can do here comes first; the journey is one tab away.
  const action = (
    <>
      <RefundNotice settings={s} />
      {active && !youGuard && <PassedNotice charm={c} />}
      {youGuarded && c.offerId > 0 && <LapsedGift charm={c} settings={s} />}
      {youGuard && <GiftPanel charm={c} settings={s} />}
      {!active && <ClaimPanel charm={c} settings={s} />}
      {youGuard && (
        <div className="panel in-wallet">
          <h3>It&apos;s in your wallet</h3>
          <p className="muted">
            {charmName(id)} sits in your wallet until {formatDate(c.expiresAt)}. Your wallet&apos;s <b>Send</b> button
            won&apos;t work for it: to give it to a friend, use <b>Pass it on</b> above. When your time is up it
            stays in your wallet until someone else claims it.
          </p>
          <AddToWalletButton tokenId={id} />
        </div>
      )}
      {youGuarded && (
        <p className="panel soft small">
          Your guardianship has ended. The charm still shows in your wallet until someone claims it; then it moves to
          them.
        </p>
      )}
      {active && !youGuard && (
        <div className="panel">
          <h3>Traveling with its guardian</h3>
          <p className="muted">
            When this guardianship ends, anyone can claim the charm. The guardian may also pass it to a friend before
            then. Passing it on costs the sender {formatFee(s)}; the friend who accepts pays nothing.
          </p>
          <FindFreeCharm settings={s} except={id} />
        </div>
      )}
      {!youGuard && carried && (
        <div className="panel carried">
          <h3>The luck it carries</h3>
          <p className="muted small">The most recent luck story and blessing shared along its journey.</p>
          <Blessing offerId={carried.id} text={carried.blessing} from={carried.from} />
        </div>
      )}
    </>
  );

  return (
    <Scene name="charm">
      <div className="charm-screen">
        <Link href="/" className="screen-back" transitionTypes={["nav-back"]}>
          ← All charms
        </Link>
        <section className="charm-stage">
          <ViewTransition name={`coin-${id}`} share="morph" default="none">
            <div className="stage-coin">
              <span className="halo" aria-hidden />
              <span className="float">
                <Coin3D id={id} size={260} spinKey={youGuard} />
              </span>
              <span className="charm-shadow" aria-hidden />
            </div>
          </ViewTransition>
          <h1 className="charm-name">
            {charmName(id)}
            <span className="sr-only">,</span>
            <span className="charm-no">Lucky Token {charmLabel(id)}</span>
          </h1>
          <div className="stage-card glass">
            {active ? (
              <div className="guardian-line">
                <Avatar address={c.guardian} size={40} />
                <div>
                  <span className="label">{youGuard ? "In your care" : "In the care of"}</span>
                  <strong>
                    {youGuard ? (
                      "You"
                    ) : (
                      <Link href={`/passport/${c.guardian}`} className="addr" title={c.guardian}>
                        {shortAddress(c.guardian)}
                      </Link>
                    )}
                  </strong>
                </div>
              </div>
            ) : (
              <div className="guardian-line">
                <span className="avatar empty" style={{ width: 40, height: 40 }}>
                  <CloverMark size={20} />
                </span>
                <div>
                  <span className="label">Guardian</span>
                  <strong>Waiting for someone new</strong>
                </div>
              </div>
            )}
            {active && (
              <TimeBar
                left={c.expiresAt - now}
                total={c.expiresAt - started}
                label={`${formatPeriod(c.expiresAt - now)} left · until ${formatDate(c.expiresAt)}`}
              />
            )}
            <dl className="mini-stats">
              <div>
                <dt>Guardians</dt>
                <dd>{c.journeyCount}</dd>
              </div>
              <div>
                <dt>Blessings</dt>
                <dd>{blessings}</dd>
              </div>
              <div>
                <dt>Care period</dt>
                <dd>{formatPeriod(s.guardianPeriod)}</dd>
              </div>
            </dl>
          </div>
        </section>
        <section className="side-panel glass" aria-label={`What you can do with ${charmName(id)}`}>
          <Tabs
            label={charmName(id)}
            tabs={[
              {
                id: "action",
                label: youGuard ? "Pass it on" : !active ? "Claim" : "Status",
                content: action,
              },
              {
                id: "journey",
                label: (
                  <>
                    Journey <span className="count">{c.journeyCount}</span>
                  </>
                ),
                content: (
                  <Journey id={id} journeyCount={c.journeyCount} expiresAt={c.expiresAt} title={`The journey of ${charmName(id)}`} />
                ),
              },
            ]}
          />
        </section>
      </div>
    </Scene>
  );
}
