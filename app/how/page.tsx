"use client";

import Link from "next/link";
import { StepArt } from "@/components/art";
import { Scene } from "@/components/Stage";
import { chain, contractAddress } from "@/lib/chain";
import { formatFee, formatPeriod, useFreeAccepts, useFreeClaims, useSettings } from "@/lib/lucky";

/** How it works: the three steps, and what Lucky Token is and isn't. */
export default function HowPage() {
  const settings = useSettings();
  const freeClaims = useFreeClaims();
  const freeAccepts = useFreeAccepts();
  const s = settings.data;
  const period = s ? formatPeriod(s.guardianPeriod) : "seven days";
  const explorer = chain.blockExplorers?.default.url;

  return (
    <Scene name="how">
      <div className="how-screen">
        <header className="screen-head">
          <h1>How it works</h1>
          <p>Three gentle steps. Nothing to win, nothing to lose: just luck, shared from friend to friend.</p>
        </header>
        <ol className="steps">
          <li className="glass">
            <span className="step-no">1</span>
            <StepArt step={1} />
            <h2>Claim a charm</h2>
            <p>
              Pick one that&apos;s free.{" "}
              {freeClaims.data ? "You sign a message in your wallet, and it costs nothing." : "There's no fee, just the network gas."}
            </p>
          </li>
          <li className="glass">
            <span className="step-no">2</span>
            <StepArt step={2} />
            <h2>Keep it close</h2>
            <p>It&apos;s yours to care for {period}. It sits in your wallet, with its picture.</p>
          </li>
          <li className="glass">
            <span className="step-no">3</span>
            <StepArt step={3} />
            <h2>Pass it on with your luck</h2>
            <p>
              Tell the luck it brought you, add a wish, and send a gift link{s ? ` (${formatFee(s)})` : ""}. Your friend
              accepts{freeAccepts.data ? " for free" : ""}, and your words travel with the charm.
            </p>
          </li>
        </ol>
        <section className="how-foot glass" aria-label="Good to know">
          <p>
            Lucky Token is symbolic entertainment. It promises no luck, carries no financial value and pays no rewards.
            Guardianship is temporary, and every claim, handoff and blessing is public on-chain
            {contractAddress && (
              <>
                {" "}
                (on {chain.name}
                {explorer ? (
                  <>
                    ,{" "}
                    <a href={`${explorer}/address/${contractAddress}`} target="_blank" rel="noreferrer">
                      see the contract
                    </a>
                  </>
                ) : null}
                )
              </>
            )}
            .
          </p>
          <Link href="/" className="btn gold big">
            Find your charm
          </Link>
        </section>
      </div>
    </Scene>
  );
}
