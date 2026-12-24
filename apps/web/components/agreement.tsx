import { perimeters } from "@/lib/validation";
import { brand } from "@/lib/site";

/** Every one of the recorded particles. Points on the diagonal are identical in both programs. */
export function Agreement() {
  const S = 420;
  const m = { left: 44, bottom: 40, top: 8, right: 18 };
  const lo = Math.log10(2);
  const hi = Math.log10(500);
  const x = (v: number) => m.left + ((Math.log10(v) - lo) / (hi - lo)) * (S - m.left - m.right);
  const y = (v: number) => S - m.bottom - ((Math.log10(v) - lo) / (hi - lo)) * (S - m.bottom - m.top);
  const ticks = [5, 10, 50, 100, 500];
  return (
    <figure>
      <svg viewBox={`0 0 ${S} ${S}`} className="w-full" role="img" aria-label={`Perimeter of ${perimeters.length} particles measured by Fiji and by ${brand.name}. All points lie on the line of identity.`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={m.top} y2={S - m.bottom} stroke="var(--line)" />
            <line x1={m.left} x2={S - m.right} y1={y(t)} y2={y(t)} stroke="var(--line)" />
            <text x={x(t)} y={S - m.bottom + 18} textAnchor="middle" fontSize="12" fill="var(--faint)" className="num">{t}</text>
            <text x={m.left - 8} y={y(t) + 4} textAnchor="end" fontSize="12" fill="var(--faint)" className="num">{t}</text>
          </g>
        ))}
        <line x1={x(2)} y1={y(2)} x2={x(500)} y2={y(500)} stroke="var(--muted)" strokeWidth="1.5" strokeDasharray="6 4" />
        {perimeters.map(([a, b], i) => <circle key={i} cx={x(a)} cy={y(b)} r="4" fill="var(--data-1)" fillOpacity="0.55" />)}
        <text x={(S + m.left) / 2} y={S - 4} textAnchor="middle" fontSize="13" fill="var(--muted)">Fiji, perimeter in pixels</text>
        <text transform={`translate(12 ${(S - m.bottom) / 2}) rotate(-90)`} textAnchor="middle" fontSize="13" fill="var(--muted)">{brand.name}</text>
      </svg>
      <figcaption className="mt-2 text-sm text-faint">{perimeters.length} irregular particles, both programs, log scale. The dashed line is perfect agreement.</figcaption>
    </figure>
  );
}
