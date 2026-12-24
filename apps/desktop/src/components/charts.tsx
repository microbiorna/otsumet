import type { ColocalizationResult, GroupSummary, LaneProfile } from "@workspace/shared-types";
import { useMemo, useState } from "react";
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, usePlotArea, useXAxisScale, useYAxisScale, XAxis, YAxis } from "recharts";
import { compact, fixed, integer, niceTicks } from "@/lib/format";
import { usePrefs } from "@/state/prefs";

const tick = { fill: "var(--faint)", fontSize: 11, fontFamily: "var(--font-mono)" };
const words = { fill: "var(--muted)", fontSize: 12 };
const axis = { stroke: "var(--line-strong)" };

function TipBox({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <div className="rounded-md border border-line-strong bg-raised px-2.5 py-1.5 text-xs">
      <p className="mb-0.5 font-medium">{title}</p>
      <dl className="grid grid-cols-[auto_auto] gap-x-3">
        {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="num text-right">{v}</dd></div>)}
      </dl>
    </div>
  );
}

// ------------------------------------------------------------------ fold change

/** Group means with SD whiskers, and every replicate as a dot: a bar alone would hide n. */
export function FoldChart({ data, label, control }: { data: GroupSummary[]; label: string; control: string | null }) {
  const ticks = niceTicks(Math.max(...data.flatMap((d) => [...d.values, d.mean + (d.sd ?? 0)]), 1));
  return (
    <figure aria-label={`Fold change of ${label} by group`}>
      <ResponsiveContainer width="100%" height={210}>
        <BarChart data={data} margin={{ top: 14, right: 58, bottom: 0, left: -14 }} barCategoryGap="30%">
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="group" tick={words} axisLine={axis} tickLine={false} interval={0} />
          <YAxis tick={tick} axisLine={false} tickLine={false} width={48} domain={[0, ticks.at(-1)!]} ticks={ticks} tickFormatter={compact} />
          <Tooltip
            cursor={{ fill: "var(--line)" }} isAnimationActive={false}
            content={({ active, payload }) => {
              const d = payload?.[0]?.payload as GroupSummary | undefined;
              return active && d ? <TipBox title={d.group} rows={[["Mean", fixed(d.mean, 3)], ["SD", fixed(d.sd, 3)], ["SEM", fixed(d.sem, 3)], ["n", String(d.n)]]} /> : null;
            }}
          />
          <Bar dataKey="mean" fill="var(--data-1)" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <ReferenceLine y={1} stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="6 4" label={{ value: control ?? "Reference", position: "right", fill: "var(--muted)", fontSize: 11 }} />
          <Replicates data={data} />
        </BarChart>
      </ResponsiveContainer>
    </figure>
  );
}

function Replicates({ data }: { data: GroupSummary[] }) {
  const x = useXAxisScale();
  const y = useYAxisScale();
  const plot = usePlotArea();
  if (!x || !y || !plot) return null;
  const slot = plot.width / data.length;
  return (
    <g pointerEvents="none">
      {data.map((d, i) => {
        const cx = plot.x + slot * (i + 0.5);
        const spread = Math.min(16, 40 / d.values.length);
        return (
          <g key={d.group}>
            {d.sd !== null && d.sd > 0 && (
              <path d={`M${cx - 4},${y(d.mean + d.sd)} h8 m-4,0 V${y(d.mean - d.sd)} m-4,0 h8`} stroke="var(--text)" strokeWidth="1.25" fill="none" />
            )}
            {d.values.map((v, k) => <circle key={k} cx={cx + (k - (d.values.length - 1) / 2) * spread} cy={y(v)} r="4" fill="var(--text)" stroke="var(--panel)" strokeWidth="2" />)}
          </g>
        );
      })}
    </g>
  );
}

// ------------------------------------------------------------------ lane profile

/** One lane's intensity profile. The shaded area is exactly what is integrated for each band. */
export function ProfileChart({ profile, reference }: { profile: LaneProfile; reference: string | null }) {
  const rows = useMemo(() => profile.values.map((value, row) => {
    const band = profile.baselines.find((b) => row >= b.start && row <= b.end);
    const base = band && band.y0 + ((band.y1 - band.y0) * (row - band.start)) / (band.end - band.start);
    return { row, value, signal: base === undefined ? null : [base, value], base: base ?? null, band: band?.band };
  }), [profile]);
  return (
    <figure aria-label={`Intensity profile of lane ${profile.lane}`}>
      <ResponsiveContainer width="100%" height={190}>
        <ComposedChart data={rows} margin={{ top: 18, right: 16, bottom: 0, left: -10 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="row" type="number" domain={[0, "dataMax"]} tick={tick} axisLine={axis} tickLine={false} />
          <YAxis tick={tick} axisLine={false} tickLine={false} width={48} tickFormatter={compact} domain={["auto", "auto"]} />
          <Tooltip
            isAnimationActive={false} cursor={{ stroke: "var(--faint)" }}
            content={({ active, payload }) => {
              const d = payload?.[0]?.payload as (typeof rows)[number] | undefined;
              return active && d ? <TipBox title={d.band ?? `Row ${d.row}`} rows={[...(d.band ? [["Row", String(d.row)] as [string, string]] : []), ["Mean gray", fixed(d.value, 1)], ...(d.base !== null ? [["Baseline", fixed(d.base, 1)] as [string, string]] : [])]} /> : null;
            }}
          />
          <Area dataKey="signal" stroke="none" fill="var(--data-1)" fillOpacity={0.22} isAnimationActive={false} connectNulls={false} activeDot={false} />
          <Line dataKey="base" stroke="var(--muted)" strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls={false} activeDot={false} />
          <Line dataKey="value" stroke="var(--data-1)" strokeWidth={2} strokeLinejoin="round" dot={false} isAnimationActive={false} activeDot={{ r: 4, fill: "var(--data-1)", stroke: "var(--panel)", strokeWidth: 2 }} />
          <BandNames profile={profile} reference={reference} />
        </ComposedChart>
      </ResponsiveContainer>
    </figure>
  );
}

function BandNames({ profile, reference }: { profile: LaneProfile; reference: string | null }) {
  const x = useXAxisScale();
  const plot = usePlotArea();
  if (!x || !plot) return null;
  return (
    <g pointerEvents="none">
      {profile.baselines.map((b) => <text key={b.band} x={x((b.start + b.end) / 2)} y={plot.y - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">{b.band}{b.band === reference ? " (loading)" : ""}</text>)}
    </g>
  );
}

// ------------------------------------------------------------------ colocalization

const RAMP = { dark: ["#16325f", "#2459ad", "#4c8dff", "#a5c6ff", "#f2f7ff"], light: ["#d6e4ff", "#9dbfff", "#4c8dff", "#1f55b8", "#0b2a63"] };

/** Joint histogram of both channels on a log scale, with the Costes line and its two thresholds. */
export function ColocChart({ result, names }: { result: ColocalizationResult; names: [string, string] }) {
  const { scatter: s, costes } = result;
  const round = (lo: number, hi: number) => niceTicks(hi).filter((t) => t >= lo && t <= hi);
  const theme = usePrefs((p) => p.theme); // repaint the density image when the theme changes
  const [hover, setHover] = useState<{ a: number; b: number; n: number; x: number; y: number } | null>(null);
  return (
    <figure aria-label={`Joint intensity histogram of ${names[0]} and ${names[1]}`} className="relative">
      <ResponsiveContainer width="100%" height={270}>
        <ScatterChart margin={{ top: 10, right: 12, bottom: 18, left: 8 }}>
          <XAxis dataKey="a" type="number" domain={[s.x_min, s.x_max]} ticks={round(s.x_min, s.x_max)} allowDataOverflow tick={tick} axisLine={axis} tickLine={false} tickFormatter={compact} label={{ value: names[0], position: "bottom", offset: 2, ...words }} />
          <YAxis dataKey="b" type="number" domain={[s.y_min, s.y_max]} ticks={round(s.y_min, s.y_max)} allowDataOverflow tick={tick} axisLine={axis} tickLine={false} width={58} tickFormatter={compact} label={{ value: names[1], angle: -90, position: "insideLeft", offset: 2, style: { textAnchor: "middle" }, ...words }} />
          <Density key={theme} result={result} onHover={setHover} />
          <Scatter data={[]} isAnimationActive={false} />
          {costes && <CostesLines result={result} />}
        </ScatterChart>
      </ResponsiveContainer>
      {hover && (
        <div className="pointer-events-none absolute" style={{ left: Math.min(hover.x + 12, 190), top: Math.max(hover.y - 70, 0) }}>
          <TipBox title={`${integer(hover.n)} pixels`} rows={[[names[0], integer(hover.a)], [names[1], integer(hover.b)]]} />
        </div>
      )}
    </figure>
  );
}

function Density({ result, onHover }: { result: ColocalizationResult; onHover: (h: { a: number; b: number; n: number; x: number; y: number } | null) => void }) {
  const plot = usePlotArea();
  const { counts, x_min, x_max, y_min, y_max } = result.scatter;
  const size = counts.length;
  const url = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    const image = ctx.createImageData(size, size);
    const stops = RAMP[document.documentElement.dataset.theme === "light" ? "light" : "dark"].map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
    const top = Math.log1p(Math.max(...counts.flat()));
    counts.forEach((row, y) => row.forEach((n, x) => {
      if (!n) return;
      const t = (Math.log1p(n) / top) * (stops.length - 1);
      const i = Math.min(Math.floor(t), stops.length - 2);
      const at = ((size - 1 - y) * size + x) * 4;
      for (let k = 0; k < 3; k++) image.data[at + k] = stops[i]![k]! + (stops[i + 1]![k]! - stops[i]![k]!) * (t - i);
      image.data[at + 3] = 255;
    }));
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL();
  }, [counts, size]);
  if (!plot) return null;
  return (
    <>
      <image href={url} x={plot.x} y={plot.y} width={plot.width} height={plot.height} preserveAspectRatio="none" style={{ imageRendering: "pixelated" }} />
      <rect
        x={plot.x} y={plot.y} width={plot.width} height={plot.height} fill="transparent" onPointerLeave={() => onHover(null)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const u = (e.clientX - r.left) / r.width;
          const v = 1 - (e.clientY - r.top) / r.height;
          const n = counts[Math.min(size - 1, Math.floor(v * size))]?.[Math.min(size - 1, Math.floor(u * size))] ?? 0;
          onHover({ a: x_min + u * (x_max - x_min), b: y_min + v * (y_max - y_min), n, x: plot.x + e.clientX - r.left, y: plot.y + e.clientY - r.top });
        }}
      />
    </>
  );
}

function CostesLines({ result }: { result: ColocalizationResult }) {
  const x = useXAxisScale();
  const y = useYAxisScale();
  const plot = usePlotArea();
  const { costes: c, scatter: s } = result;
  if (!x || !y || !plot || !c) return null;
  const at = (a: number) => y(c.slope * a + c.intercept)!;
  const [ta, tb] = [x(c.threshold_a)!, y(c.threshold_b)!];
  return (
    <g pointerEvents="none">
      <clipPath id="coloc-plot"><rect x={plot.x} y={plot.y} width={plot.width} height={plot.height} /></clipPath>
      <g clipPath="url(#coloc-plot)">
        <line x1={x(s.x_min)} y1={at(s.x_min)} x2={x(s.x_max)} y2={at(s.x_max)} stroke="var(--data-3)" strokeWidth="2" />
        <line x1={ta} x2={ta} y1={plot.y} y2={plot.y + plot.height} stroke="var(--muted)" strokeWidth="1.5" strokeDasharray="6 4" />
        <line y1={tb} y2={tb} x1={plot.x} x2={plot.x + plot.width} stroke="var(--muted)" strokeWidth="1.5" strokeDasharray="6 4" />
      </g>
      <text x={ta + 6} y={plot.y + 12} fontSize="11" fill="var(--muted)" className="num">{integer(c.threshold_a)}</text>
      <text x={plot.x + plot.width - 4} y={tb - 6} fontSize="11" textAnchor="end" fill="var(--muted)" className="num">{integer(c.threshold_b)}</text>
    </g>
  );
}
