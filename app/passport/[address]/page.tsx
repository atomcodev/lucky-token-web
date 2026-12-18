"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { getAddress, isAddress } from "viem";
import { PassportView } from "@/components/Passport";
import { NoticeScene } from "@/components/Stage";

/** Anyone's passport, so it can be shared as a link. */
export default function PassportPage() {
  const params = useParams<{ address: string }>();
  const raw = decodeURIComponent(params.address ?? "");
  if (!isAddress(raw, { strict: false })) {
    return (
      <NoticeScene title="Passport not found">
        <p>That link doesn&apos;t point to a wallet address.</p>
        <Link href="/passport" className="btn gold">
          Open your passport
        </Link>
      </NoticeScene>
    );
  }
  return <PassportView address={getAddress(raw)} />;
}
