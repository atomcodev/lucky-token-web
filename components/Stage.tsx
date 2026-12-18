"use client";

// The frame every screen sits in: the living landscape behind everything (World), the top bar (brand and wallet),
// the bottom dock (the main menu), and the scenes in between. The window itself never scrolls; a scene that holds more than
// fits scrolls inside its own panel.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ViewTransition, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { CloverMark } from "./art";
import { ConnectButton } from "./wallet";
import { World } from "./World";

export function StageShell({ children }: { children: ReactNode }) {
  return (
    <div className="stage">
      <World />
      <header className="topbar">
        <Link href="/" className="brand">
          <CloverMark size={24} /> Lucky Token
        </Link>
        <ConnectButton />
      </header>
      <main className="scene-area">{children}</main>
      <Dock />
    </div>
  );
}

const MENU = [
  { href: "/", label: "Charms", icon: "charms", on: (p: string) => p === "/" || p.startsWith("/charm") || p.startsWith("/gift") },
  { href: "/how", label: "How it works", icon: "how", on: (p: string) => p === "/how" },
  { href: "/blessings", label: "Blessings", icon: "blessings", on: (p: string) => p === "/blessings" },
  { href: "/passport", label: "Passport", icon: "passport", on: (p: string) => p.startsWith("/passport") },
] as const;

function Dock() {
  const path = usePathname();
  return (
    <nav className="dock" aria-label="Main">
      {MENU.map((m) => {
        const on = m.on(path);
        return (
          <Link key={m.href} href={m.href} className={on ? "dock-item on" : "dock-item"} aria-current={on ? "page" : undefined}>
            <DockIcon name={m.icon} />
            <span>{m.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function DockIcon({ name }: { name: (typeof MENU)[number]["icon"] }) {
  const common = { viewBox: "0 0 24 24", "aria-hidden": true, fill: "none", stroke: "currentColor", strokeWidth: 1.8 } as const;
  if (name === "charms")
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9.2" />
        <g fill="currentColor" stroke="none">
          <circle cx="12" cy="9.3" r="2.3" />
          <circle cx="14.7" cy="12" r="2.3" />
          <circle cx="12" cy="14.7" r="2.3" />
          <circle cx="9.3" cy="12" r="2.3" />
        </g>
      </svg>
    );
  if (name === "how")
    return (
      <svg {...common} strokeLinejoin="round">
        <path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4Z" />
        <path d="M9 4v14M15 6v14" />
      </svg>
    );
  if (name === "blessings")
    return (
      <svg {...common} strokeLinejoin="round">
        <path d="M4 5h16v11H10l-5 4v-4H4V5Z" />
        <path d="M12 13.4s-3-1.8-3-3.7a1.6 1.6 0 0 1 3-.8 1.6 1.6 0 0 1 3 .8c0 1.9-3 3.7-3 3.7Z" fill="currentColor" stroke="none" />
      </svg>
    );
  return (
    <svg {...common} strokeLinejoin="round">
      <rect x="5" y="3" width="14" height="18" rx="2.5" />
      <circle cx="12" cy="10.5" r="3" />
      <path d="M9 16.5h6" />
    </svg>
  );
}

/**
 * One screen of the site. Moving between screens is a short camera move: the old scene pulls back and fades, the new
 * one comes forward (React's <ViewTransition>; browsers without view transitions just switch).
 */
export function Scene({ name, children }: { name: string; children: ReactNode }) {
  return (
    <ViewTransition enter="scene-in" exit="scene-out" default="none">
      <div className={`scene scene-${name}`}>{children}</div>
    </ViewTransition>
  );
}

/** A short message screen: not found, not connected, loading. */
export function NoticeScene({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Scene name="notice">
      <section className="notice glass">
        <CloverMark size={52} />
        <h1>{title}</h1>
        {children}
      </section>
    </Scene>
  );
}

export type Tab = { id: string; label: ReactNode; content: ReactNode };

/**
 * Tabs for a side panel, so a screen shows one thing at a time instead of a long page. Every tab stays mounted
 * (hidden when not chosen), so a half-written blessing survives a look at the journey.
 */
export function Tabs({ tabs, label }: { tabs: Tab[]; label: string }) {
  const [chosen, setChosen] = useState(tabs[0]?.id);
  const base = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const current = tabs.some((t) => t.id === chosen) ? chosen : tabs[0]?.id;

  function onKey(e: KeyboardEvent, i: number) {
    const n = tabs.length;
    const j =
      e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (j < 0) return;
    e.preventDefault();
    setChosen(tabs[j].id);
    buttons.current[j]?.focus();
  }

  return (
    <div className="panel-tabs">
      <div className="tabs" role="tablist" aria-label={label}>
        {tabs.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              buttons.current[i] = el;
            }}
            role="tab"
            id={`${base}-${t.id}-tab`}
            aria-controls={`${base}-${t.id}`}
            aria-selected={t.id === current}
            tabIndex={t.id === current ? 0 : -1}
            className={t.id === current ? "tab on" : "tab"}
            onClick={() => setChosen(t.id)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div
          key={t.id}
          role="tabpanel"
          id={`${base}-${t.id}`}
          aria-labelledby={`${base}-${t.id}-tab`}
          className="tab-body"
          tabIndex={0}
          hidden={t.id !== current}
        >
          {t.content}
        </div>
      ))}
    </div>
  );
}
