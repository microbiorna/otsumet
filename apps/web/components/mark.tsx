/** A blot after normalization: rising target bands over equal loading controls. */
export function Mark({ className }: { className?: string }) {
  const lanes = [0.36, 0.62, 1];
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      <rect width="100" height="100" rx="22.5" fill="#101318" stroke="rgba(255,255,255,.16)" strokeWidth="2" />
      {lanes.map((level, i) => (
        <g key={level} fill="#f2f4f7">
          <rect x={17.5 + i * 25.5} y="33.5" width="19" height="10.5" rx="4.4" fillOpacity={level} />
          <rect x={17.5 + i * 25.5} y="60" width="19" height="10.5" rx="4.4" fillOpacity="0.62" />
        </g>
      ))}
    </svg>
  );
}
