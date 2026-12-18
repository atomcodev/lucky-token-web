"use client";

import { useState } from "react";
import { luckyAbi } from "@/lib/abi";
import { charmName } from "@/lib/charmNames";
import {
  OfferStatus,
  formatAmount,
  formatDate,
  luckyContract,
  shortAddress,
  useCharmHistory,
  useOffer,
  useRefund,
  type Charm,
  type Settings,
} from "@/lib/lucky";
import { CloverMark } from "./art";
import { CreateGift, GiftLinkReady } from "./PassItOn";
import { TxStatus, useTx, useWallet } from "./wallet";

/**
 * Passing a charm on, for its guardian: tell the luck it brought, add a wish, pay the fee once, share one link
 * (components/PassItOn.tsx). While a link is open, shows it again (from this browser) with ways to share, replace or
 * cancel it.
 */
export function GiftPanel({ charm, settings }: { charm: Charm; settings: Settings }) {
  const offer = useOffer(charm.offerId);
  const [replacing, setReplacing] = useState(false);
  const [fresh, setFresh] = useState(false);
  const open = charm.offerId > 0 && offer.data?.status === OfferStatus.Open;

  if (charm.offerId > 0 && !offer.data) {
    return (
      <div className="panel">
        <p className="muted">Loading your gift link…</p>
      </div>
    );
  }
  if (open && !replacing) {
    return (
      <GiftLinkReady
        charm={charm}
        settings={settings}
        offer={offer.data!}
        fresh={fresh}
        onReplace={() => setReplacing(true)}
      />
    );
  }
  return (
    <CreateGift
      charm={charm}
      settings={settings}
      replacing={open}
      onDone={() => {
        setReplacing(false);
        setFresh(true);
      }}
      onKeepCurrent={open ? () => setReplacing(false) : undefined}
    />
  );
}

/** For a former guardian whose gift link was never accepted: get the fee back. */
export function LapsedGift({ charm, settings }: { charm: Charm; settings: Settings }) {
  const offer = useOffer(charm.offerId);
  const tx = useTx();
  if (!offer.data || offer.data.status !== OfferStatus.Open) return null;
  return (
    <div className="panel refund">
      <p>
        Your gift link wasn&apos;t accepted before your time with {charmName(charm.id)} ran out. Take it back to get your{" "}
        {formatAmount(settings, offer.data.fee)} fee back.
      </p>
      <button
        className="btn primary"
        disabled={tx.busy}
        onClick={() =>
          tx.send({ ...luckyContract(), abi: luckyAbi, functionName: "cancelOffer", args: [BigInt(charm.offerId)] })
        }
      >
        {tx.busy ? "Refunding…" : "Get my fee back"}
      </button>
      <TxStatus state={tx.state} />
    </div>
  );
}

/** Fees refunded from gift links nobody accepted (the charm moved on without them), ready to collect. */
export function RefundNotice({ settings }: { settings: Settings }) {
  const { address } = useWallet();
  const refund = useRefund(address);
  const tx = useTx();
  if (!refund.data) return null;
  return (
    <div className="panel refund">
      <p>
        You have <b>{formatAmount(settings, refund.data)}</b> to collect: the fee from a gift link nobody accepted.
      </p>
      <button
        className="btn primary"
        disabled={tx.busy}
        onClick={() =>
          address && tx.send({ ...luckyContract(), abi: luckyAbi, functionName: "withdrawRefund", args: [address] })
        }
      >
        {tx.busy ? "Collecting…" : "Collect it"}
      </button>
      <TxStatus state={tx.state} />
    </div>
  );
}

/** Shown to the sender after their friend accepts. */
export function PassedNotice({ charm }: { charm: Charm }) {
  const { address } = useWallet();
  const history = useCharmHistory(charm.id, charm.journeyCount);
  const last = history.data?.[history.data.length - 1];
  if (!address || !last?.offer || last.offer.from !== address) return null;
  return (
    <p className="celebrate">
      <CloverMark size={26} />
      <span>
        <b>{shortAddress(last.guardian)} accepted your gift</b> on {formatDate(last.startedAt)}. Thank you for letting
        luck travel.
      </span>
    </p>
  );
}
