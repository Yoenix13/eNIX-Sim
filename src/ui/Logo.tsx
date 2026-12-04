/**
 * eNIX Sim mark: an attitude indicator (sky over ground, wings level) in the
 * SkyBrief / YOENIX colours.
 */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden>
      <defs>
        <linearGradient id="enix-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8ff8e6" />
          <stop offset="1" stopColor="#2a8fe0" />
        </linearGradient>
        <clipPath id="enix-dial">
          <circle cx="32" cy="32" r="22" />
        </clipPath>
      </defs>
      <circle cx="32" cy="32" r="27" fill="none" stroke="#36e3c4" strokeWidth="3" opacity="0.9" />
      <g clipPath="url(#enix-dial)">
        <rect x="0" y="0" width="64" height="64" fill="url(#enix-sky)" />
        <path d="M0 35 L64 29 L64 64 L0 64 Z" fill="#0b1220" />
        <path d="M0 35 L64 29" stroke="#ffffff" strokeWidth="1.6" />
      </g>
      <path d="M14 33 H26 L29 37 L32 33 L35 37 L38 33 H50" fill="none" stroke="#ffb547" strokeWidth="3.2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx="32" cy="33" r="2.2" fill="#ffb547" />
    </svg>
  );
}
