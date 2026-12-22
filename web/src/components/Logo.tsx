/** A floodlight over a pitch. */
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#131d33" />
      <path d="M16 9 L4 26 H28 Z" fill="url(#beam)" />
      <path d="M4 26.5 H28" stroke="#43d69b" strokeWidth="2" strokeLinecap="round" />
      <rect x="10" y="5" width="12" height="6" rx="1.6" fill="#ffc94d" />
      <path d="M13 5v6M16 5v6M19 5v6M10 8h12" stroke="#131d33" strokeWidth="0.8" />
      <defs>
        <linearGradient id="beam" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd97a" stopOpacity="0.75" />
          <stop offset="1" stopColor="#ffd97a" stopOpacity="0.05" />
        </linearGradient>
      </defs>
    </svg>
  );
}
