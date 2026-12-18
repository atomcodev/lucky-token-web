"use client";

import { BlessingCinema } from "@/components/Blessings";
import { Scene } from "@/components/Stage";

/** The luck guardians have shared, one blessing at a time. */
export default function BlessingsPage() {
  return (
    <Scene name="blessings">
      <div className="blessings-screen">
        <header className="screen-head">
          <h1>Blessings</h1>
          <p>The luck each charm brought its guardian, and their wish for whoever holds it next.</p>
        </header>
        <BlessingCinema />
      </div>
    </Scene>
  );
}
