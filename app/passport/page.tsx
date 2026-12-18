"use client";

import { PassportView } from "@/components/Passport";
import { NoticeScene } from "@/components/Stage";
import { WalletGate, useWallet } from "@/components/wallet";

/** The connected wallet's passport. Anyone's passport is at /passport/<address>. */
export default function MyPassportPage() {
  const { address } = useWallet();
  if (address) return <PassportView address={address} />;
  return (
    <NoticeScene title="Lucky Passport">
      <p>
        Charms travel on, but your passport stays: every charm you look after and every bit of luck you share, with
        stamps along the way.
      </p>
      <WalletGate action="open your passport">{null}</WalletGate>
    </NoticeScene>
  );
}
