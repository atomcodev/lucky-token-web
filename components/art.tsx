// Drawings used across the site. Colours come from CSS variables, so they follow the light and dark themes.

const LEAF = "M0 0C-7-9-27-17-23-34C-20-47-4-47 0-36C4-47 20-47 23-34C27-17 7-9 0 0Z";

/** The four-leaf clover used as the site's mark. */
export function CloverMark({ size = 22, className = "" }: { size?: number; className?: string }) {
  return (
    <svg className={`clover-mark ${className}`} width={size} height={size} viewBox="-50 -50 100 100" aria-hidden>
      <path d="M2 4C8 20 14 30 24 40" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round" opacity=".8" />
      {[0, 90, 180, 270].map((a) => (
        <path key={a} d={LEAF} transform={`rotate(${a + 12}) translate(0 -3) scale(.9)`} fill="currentColor" />
      ))}
    </svg>
  );
}

/** A soft colour disc made from an address, so the same wallet always looks the same in a journey. */
export function Avatar({ address, size = 32 }: { address: string; size?: number }) {
  const n = parseInt(address.slice(2, 10), 16) || 0;
  const a = n % 360;
  const b = (a + 50 + ((n >>> 9) % 90)) % 360;
  return (
    <span
      className="avatar"
      aria-hidden
      style={{
        width: size,
        height: size,
        background: `radial-gradient(circle at 32% 28%, hsl(${a} 80% 88% / .9), transparent 46%), linear-gradient(140deg, hsl(${a} 52% 62%), hsl(${b} 46% 40%))`,
      }}
    />
  );
}

/** Small drawings for the three steps of How it works. */
export function StepArt({ step }: { step: 1 | 2 | 3 }) {
  if (step === 1) {
    // A charm, freshly found, with a little sparkle.
    return (
      <svg viewBox="0 0 96 96" className="step-art" aria-hidden>
        <circle cx="48" cy="52" r="30" fill="var(--gold)" />
        <circle cx="48" cy="52" r="25" fill="var(--art-deep)" />
        <g transform="translate(48 50) scale(.32)">
          {[0, 90, 180, 270].map((a) => (
            <path key={a} d={LEAF} transform={`rotate(${a + 15})`} fill="var(--art-leaf)" />
          ))}
        </g>
        <path d="M76 14l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="var(--gold)" />
        <path d="M18 22l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="var(--gold)" opacity=".7" />
      </svg>
    );
  }
  if (step === 2) {
    // Days passing gently: a sun over a small hill.
    return (
      <svg viewBox="0 0 96 96" className="step-art" aria-hidden>
        <circle cx="48" cy="50" r="18" fill="var(--gold)" />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
          <rect key={a} x="46.5" y="18" width="3" height="8" rx="1.5" fill="var(--gold)" opacity=".7" transform={`rotate(${a} 48 50)`} />
        ))}
        <path d="M6 80C24 62 40 60 54 66S80 62 90 70V90H6Z" fill="var(--art-leaf)" />
        <path d="M6 86C30 74 56 76 90 82V90H6Z" fill="var(--art-deep)" />
      </svg>
    );
  }
  // A letter sealed with a clover: the gift link and its blessing.
  return (
    <svg viewBox="0 0 96 96" className="step-art" aria-hidden>
      <rect x="12" y="26" width="72" height="50" rx="8" fill="var(--paper-art)" stroke="var(--art-deep)" strokeWidth="3" />
      <path d="M14 30l34 26 34-26" fill="none" stroke="var(--art-deep)" strokeWidth="3" strokeLinejoin="round" />
      <circle cx="48" cy="56" r="11" fill="var(--gold)" />
      <g transform="translate(48 56) scale(.16)">
        {[0, 90, 180, 270].map((a) => (
          <path key={a} d={LEAF} transform={`rotate(${a + 15})`} fill="var(--art-deep)" />
        ))}
      </g>
    </svg>
  );
}
