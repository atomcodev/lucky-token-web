"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { usePublicClient, useSignTypedData } from "wagmi";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex, PublicClient } from "viem";
import { Avatar } from "@/components/art";
import { Coin3D } from "@/components/Coin3D";
import { Subtitle } from "@/components/Blessings";
import { Journey, blessingShows } from "@/components/Journey";
import { NoticeScene, Scene, Tabs } from "@/components/Stage";
import { Celebration, CharmStory } from "@/components/Welcome";
import { AddToWalletButton, TxStatus, WalletGate, useTx, useWallet, useWalletAuthRetry } from "@/components/wallet";
import { charmName } from "@/lib/charmNames";
import { luckyAbi } from "@/lib/abi";
import { eip712Domain, passAcceptanceTypes } from "@/lib/eip712";
import { cleanBlessing, keyFromFragment, signGiftLink } from "@/lib/gift";
import {
  OfferStatus,
  charmLabel,
  formatDate,
  formatPeriod,
  isActive,
  luckyContract,
  messageForError,
  shortAddress,
  signatureDeadline,
  useCharm,
  useFreeAccepts,
  useNow,
  useOffer,
  useSettings,
} from "@/lib/lucky";

export default function GiftPage() {
  return (
    <Suspense fallback={<NoticeScene title="Opening your gift…" />}>
      <Gift />
    </Suspense>
  );
}

function Gift() {
  const params = useParams<{ id: string }>();
  const offerId = Number(params.id);
  const valid = Number.isInteger(offerId) && offerId > 0;
  // The link's key is after the "#", which only the browser sees.
  const [key, setKey] = useState<Hex | null | undefined>(undefined);
  useEffect(() => setKey(keyFromFragment(window.location.hash)), []);

  const offer = useOffer(valid ? offerId : 0);
  const charm = useCharm(offer.data?.tokenId ?? 0);
  const settings = useSettings();
  const freeAccepts = useFreeAccepts();
  const now = useNow();
  const { address } = useWallet();
  const sign = useSignTypedData();
  const withAuth = useWalletAuthRetry();
  const tx = useTx();
  const client = usePublicClient();
  // Set when the site can't sponsor this wallet (e.g. a smart-contract wallet): it can still pay its own gas.
  const [selfPay, setSelfPay] = useState(false);
  const coin = useRef<HTMLDivElement>(null);

  if (!valid) return <Problem title="This gift link isn't valid" text="Ask your friend to copy the whole link again." />;
  if (offer.error || charm.error || settings.error)
    return (
      <NoticeScene title="Can't reach the contract">
        <p>Please try again in a moment.</p>
      </NoticeScene>
    );
  if (!offer.data || key === undefined) return <NoticeScene title="Opening your gift…" />;
  const o = offer.data;
  if (o.status === OfferStatus.None) return <Problem title="This gift link doesn't exist" text="Check that you have the whole link." />;
  if (!charm.data || !settings.data) return <NoticeScene title="Opening your gift…" />;

  const c = charm.data;
  const id = o.tokenId;
  const linkMatches = !!key && privateKeyToAccount(key).address === o.linkKey;
  const accepted = o.status === OfferStatus.Accepted;
  const yours = accepted && !!address && c.guardian === address && isActive(c, now);

  // What happened to the gift comes first: an accepted or closed gift says so even when the link is cut short.
  const problem = accepted
    ? yours
      ? null
      : "This gift has already been accepted."
    : o.status === OfferStatus.Cancelled
      ? `${shortAddress(o.from)} took this gift link back. Ask them for a new one if you'd still like the charm.`
      : !isActive(c, now) || c.offerId !== o.id
        ? `This gift link expired: ${shortAddress(o.from)}'s time with the charm ended before it was accepted.`
        : !linkMatches
          ? "This gift link is incomplete or has been changed. Ask your friend to copy the whole link again."
          : address === o.from
            ? "This is your own gift link. Send it to the friend you'd like to have the charm."
            : null;

  /** The recipient signs (free); the link's key signs too; then the site's relayer, or the recipient, submits it. */
  async function accept(payGas = false) {
    if (!address || !key) return;
    await tx.track(async () => {
      const deadline = await signatureDeadline(client! as PublicClient);
      const signature = await withAuth(() =>
        sign.mutateAsync({
          domain: eip712Domain(),
          types: passAcceptanceTypes,
          primaryType: "PassAcceptance",
          message: {
            tokenId: BigInt(id),
            offerId: BigInt(o.id),
            from: o.from,
            to: address,
            blessing: o.blessing,
            deadline: BigInt(deadline),
          },
        }),
      );
      const linkSignature = await signGiftLink(key, o.id, address);
      if (!freeAccepts.data || payGas) {
        // No relayer on this site, or it can't sponsor this wallet: send it yourself and pay the gas.
        return tx.submit({
          ...luckyContract(),
          abi: luckyAbi,
          functionName: "acceptPass",
          args: [BigInt(o.id), address, BigInt(deadline), signature, linkSignature],
        });
      }
      const res = await fetch("/api/accept", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ offerId: o.id, to: address, deadline, signature, linkSignature }),
      });
      const body = (await res.json()) as { hash?: Hex; error?: string; errorName?: string; selfPay?: boolean };
      if (!res.ok || !body.hash) {
        if (body.selfPay) setSelfPay(true);
        throw new Error(messageForError(body.errorName) ?? body.error ?? "Accepting didn't go through.");
      }
      return body.hash;
    });
  }

  // Just accepted, in this visit: time to celebrate. (Coming back to the page later shows the story without confetti.)
  const fresh = tx.state.status === "done";
  const done = yours || fresh;
  const walletTab = (
    <div className="panel in-wallet">
      <h3>See it in your wallet</h3>
      <AddToWalletButton tokenId={id} />
      <p className="muted small">
        It sits in your wallet, but your wallet&apos;s Send button won&apos;t move it: to give it to a friend, use{" "}
        <Link href={`/charm/${id}`}>Pass it on</Link> on its page.
      </p>
    </div>
  );
  const acceptTab = done ? (
    <CharmStory id={id} journeyCount={c.journeyCount} expiresAt={c.expiresAt} gift={o} you={address} fresh={fresh} />
  ) : problem ? (
    <p className="status err">{problem}</p>
  ) : (
    <div className="panel accept-panel">
      <h3>
        Accept {charmName(id)} <span className="charm-no">{charmLabel(id)}</span>
      </h3>
      <WalletGate action="accept your charm">
        <button className="btn gold big wide" disabled={tx.busy || settings.data.paused} onClick={() => accept()}>
          {settings.data.paused
            ? "Paused"
            : tx.state.status === "wallet"
              ? "Check your wallet…"
              : tx.busy
                ? "Accepting…"
                : freeAccepts.data
                  ? "Accept for free"
                  : "Accept"}
        </button>
      </WalletGate>
      <TxStatus state={tx.state} />
      {selfPay && !tx.busy && (
        <button className="btn subtle" onClick={() => accept(true)}>
          Accept and pay the network fee myself
        </button>
      )}
      <ul className="checks">
        <li>
          Accepting is <b>free</b>: you sign a message in your wallet
          {freeAccepts.data ? ", with no fee and no gas." : ". You pay only the network gas."} {shortAddress(o.from)}{" "}
          already paid the service fee.
        </li>
        <li>
          You&apos;ll be its guardian for {formatPeriod(settings.data.guardianPeriod)}, and it sits in your wallet. You
          never have to pass it on; if you don&apos;t, it becomes available to others.
        </li>
        <li>It can&apos;t be sold or sent. It promises no luck and has no financial value.</li>
        <li>
          Your wallet address and {shortAddress(o.from)}&apos;s words are recorded publicly and permanently on the
          charm&apos;s journey.
        </li>
      </ul>
      <p className="muted small">
        Accept until {formatDate(c.expiresAt)}, when {shortAddress(o.from)}&apos;s time with the charm ends. Sender&apos;s
        wallet: <code className="wrap">{o.from}</code>
      </p>
    </div>
  );

  return (
    <Scene name="gift">
      <div className="gift-screen">
        <section className={done ? "gift-stage done" : "gift-stage"}>
          <div className="stage-coin" ref={coin}>
            {done && <span className="rays" aria-hidden />}
            <span className="halo" aria-hidden />
            <span className="float">
              <Coin3D id={id} size={240} spinKey={done} />
            </span>
            <span className="charm-shadow" aria-hidden />
          </div>
          {done ? (
            <>
              <p className="new-badge">🎉 You&apos;re its new guardian</p>
              <h1 className="pop-in">It&apos;s yours!</h1>
              <p className="gift-lede">
                {charmName(id)} is in your wallet. You&apos;re its guardian until {formatDate(c.expiresAt)}.
              </p>
            </>
          ) : (
            <>
              <p className="eyebrow">
                <Avatar address={o.from} size={22} /> A gift from {shortAddress(o.from)}
              </p>
              <h1>A lucky charm for you</h1>
              {blessingShows(o) && (
                <p className="gift-lede">
                  {shortAddress(o.from)} shares the luck <b>{charmName(id)}</b> brought them, and a wish for you:
                </p>
              )}
            </>
          )}
          {blessingShows(o) && (
            <blockquote className="gift-words">
              <p>
                <Subtitle text={cleanBlessing(o.blessing)} />
              </p>
            </blockquote>
          )}
        </section>
        <section className="side-panel glass" aria-label="Your gift">
          <Tabs
            label="Your gift"
            tabs={[
              {
                id: "accept",
                label: done ? (
                  <>
                    <span className="tab-long">Its story</span>
                    <span className="tab-short">Story</span>
                  </>
                ) : (
                  "Accept"
                ),
                content: acceptTab,
              },
              ...(done
                ? [
                    {
                      id: "wallet",
                      label: (
                        <>
                          <span className="tab-long">In your wallet</span>
                          <span className="tab-short">Wallet</span>
                        </>
                      ),
                      content: walletTab,
                    },
                  ]
                : []),
              {
                id: "journey",
                label: (
                  <>
                    Journey <span className="count">{c.journeyCount}</span>
                  </>
                ),
                content: <Journey id={id} journeyCount={c.journeyCount} expiresAt={c.expiresAt} title="Where this charm has been" />,
              },
            ]}
          />
        </section>
        {fresh && <Celebration from={coin} />}
      </div>
    </Scene>
  );
}

function Problem({ title, text }: { title: string; text: string }) {
  return (
    <NoticeScene title={title}>
      <p>{text}</p>
      <Link href="/" className="btn gold">
        See all charms
      </Link>
    </NoticeScene>
  );
}
