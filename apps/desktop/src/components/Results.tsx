import type { RegionStats } from "@workspace/shared-types";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { fixed, gray, integer, total } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useStudio } from "@/state/studio";
import { ColocChart, FoldChart, ProfileChart } from "./charts";
import { Segmented, Select } from "./ui/controls";
import { Empty } from "./ui/empty";

export function Results() {
  const s = useStudio();
  const body = {
    western_blot: s.wbResult && <BlotResults />,
    immunofluorescence: s.fluoResult && <CellResults />,
    colocalization: s.colocResult && <ColocResults />,
    measurement: s.measureResult && <RegionResults />,
  }[s.mode];
  return (
    <div className={cn("min-h-0 flex-1 overflow-y-auto transition-opacity duration-150", s.running && "opacity-60")} aria-busy={s.running}>
      {body ?? <Empty title="No results yet" text="Follow the steps under Guide. Numbers and charts appear here, and update as you adjust the settings." />}
    </div>
  );
}

const Block = ({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) => (
  <section className="border-b px-3 py-3.5">
    <header className="mb-2 flex min-h-7 items-center justify-between gap-3"><h3 className="font-medium">{title}</h3>{aside}</header>
    {children}
  </section>
);

const Warnings = ({ items }: { items: string[] }) => items.length ? (
  <ul className="flex flex-col gap-1.5 border-b px-3 py-3">
    {items.map((w) => <li key={w} className="border-l-2 border-notice pl-2 text-muted">{w}</li>)}
  </ul>
) : null;

interface Column<R> { key: string; label: string; unit?: string; value: (r: R) => string; text?: boolean }

/** A table that stays fast with thousands of cells: fixed row height, and only visible rows exist. */
function DataTable<R>({ rows, columns, id, selected, onSelect, height = 320, label }: { rows: R[]; columns: Column<R>[]; id: (r: R) => string | number; selected?: string | number | null; onSelect?: (r: R) => void; height?: number; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const H = 26;
  const first = Math.max(0, Math.floor(top / H) - 6);
  const last = Math.min(rows.length, first + Math.ceil(height / H) + 14);
  useEffect(() => {
    if (selected === null || selected === undefined || !box.current) return;
    const i = rows.findIndex((r) => id(r) === selected);
    const y = i * H;
    if (i >= 0 && (y < box.current.scrollTop || y > box.current.scrollTop + height - 3 * H)) box.current.scrollTop = y - height / 2;
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={box} onScroll={(e) => setTop(e.currentTarget.scrollTop)} style={{ maxHeight: height }} className="-mx-3 overflow-auto" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full border-separate border-spacing-0 text-xs" aria-rowcount={rows.length + 1}>
        <thead>
          <tr>{columns.map((c) => <th key={c.key} scope="col" className={cn("sticky top-0 z-10 h-7 border-b bg-panel px-3 font-medium whitespace-nowrap text-muted", c.text ? "text-left" : "text-right")}>{c.label}{c.unit && <span className="ml-1 font-normal text-faint">{c.unit}</span>}</th>)}</tr>
        </thead>
        <tbody>
          {first > 0 && <tr aria-hidden style={{ height: first * H }}><td /></tr>}
          {rows.slice(first, last).map((r, i) => {
            const on = selected !== null && selected !== undefined && id(r) === selected;
            return (
              <tr key={id(r)} aria-rowindex={first + i + 2} aria-selected={on} onClick={() => onSelect?.(r)} style={{ height: H }} className={cn(on ? "bg-hover" : onSelect && "hover:bg-raised")}>
                {columns.map((c) => <td key={c.key} className={cn("px-3 whitespace-nowrap selectable", c.text ? "text-left" : "num text-right")}>{c.value(r)}</td>)}
              </tr>
            );
          })}
          {last < rows.length && <tr aria-hidden style={{ height: (rows.length - last) * H }}><td /></tr>}
        </tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------ western blot

function BlotResults() {
  const r = useStudio((s) => s.wbResult)!;
  const selected = useStudio((s) => s.selectedBand);
  const bands = useStudio((s) => s.wb.bands ?? []);
  const targets = [...new Set(r.summary.map((s) => s.band))];
  const [target, setTarget] = useState(targets[0] ?? "");
  const [lane, setLane] = useState(1);
  const shown = targets.includes(target) ? target : (targets[0] ?? "");
  const active = selected !== null ? bands[selected] : undefined;
  useEffect(() => {
    if (active) setLane(active.lane);
  }, [active?.lane]); // eslint-disable-line react-hooks/exhaustive-deps
  const profile = r.profiles.find((p) => p.lane === lane) ?? r.profiles[0];
  const data = r.summary.filter((s) => s.band === shown);
  return (
    <>
      <Warnings items={r.warnings} />
      <Block title={`${shown || "Bands"}, fold change`} aside={targets.length > 1 && <Select label="Band" className="w-32" value={shown} options={targets.map((t) => ({ value: t, label: t }))} onChange={setTarget} />}>
        <FoldChart data={data} label={shown} control={r.control_group} />
        <p className="mt-1 text-xs text-faint">{r.reference_band ? `Divided by ${r.reference_band} in the same lane. ` : "Not normalized: choose a loading control under Guide. "}Dots are lanes; whiskers are one SD.</p>
      </Block>
      <Block title="Lane profile" aside={<Select label="Lane" className="w-32" value={String(profile?.lane ?? 1)} options={r.profiles.map((p) => ({ value: String(p.lane), label: `Lane ${p.lane}` }))} onChange={(v) => setLane(Number(v))} />}>
        {profile && <ProfileChart profile={profile} reference={r.reference_band} />}
        <p className="mt-1 text-xs text-faint">{r.method === "gel_analyzer" ? "The shaded area is the band signal: profile minus the line joining its valleys." : "Signal is summed in 2D. The shaded area shows each band's position."}</p>
      </Block>
      <Block title="Bands">
        <DataTable
          label="Band measurements" rows={r.rows} id={(x) => `${x.lane}/${x.band}`} selected={active ? `${active.lane}/${active.name}` : null}
          onSelect={(x) => useStudio.setState({ selectedBand: bands.findIndex((b) => b.lane === x.lane && b.name === x.band) })}
          columns={[
            { key: "lane", label: "Lane", value: (x) => String(x.lane) },
            { key: "group", label: "Group", value: (x) => x.group || "–", text: true },
            { key: "band", label: "Band", value: (x) => x.band, text: true },
            { key: "fold", label: "Fold", value: (x) => fixed(x.fold_change, 3) },
            { key: "norm", label: "Normalized", value: (x) => fixed(x.normalized, 4) },
            { key: "volume", label: "Volume", value: (x) => total(x.volume) },
            { key: "area", label: "Profile area", value: (x) => fixed(x.profile_area, 1) },
            { key: "raw", label: "RawIntDen", value: (x) => total(x.raw_int_den) },
          ]}
        />
      </Block>
    </>
  );
}

// ------------------------------------------------------------------ cells

function CellResults() {
  const r = useStudio((s) => s.fluoResult)!;
  const image = useStudio((s) => s.image)!;
  const selected = useStudio((s) => s.selectedCell);
  const scored = r.summary.find((s) => s.positivity_cutoff !== null);
  const [channel, setChannel] = useState(String(scored?.channel ?? r.summary[0]?.channel ?? 0));
  const index = r.summary.some((s) => String(s.channel) === channel) ? channel : String(r.summary[0]?.channel ?? 0);
  const summary = r.summary.find((s) => String(s.channel) === index);
  const wanted = r.summary.filter((s) => s.positive_percent !== null);
  const unit = image.pixel_size_um ? "µm²" : "px²";
  const get = (c: (typeof r.cells)[number]) => c.channels[index]!;
  return (
    <>
      <Warnings items={r.warnings} />
      <div className="grid grid-cols-2 border-b">
        <Figure label="Cells" value={integer(r.count)} />
        {wanted.length ? wanted.map((s) => <Figure key={s.channel} label={`${s.name} positive`} value={`${fixed(s.positive_percent, 1)}%`} note={`${s.positive_count} of ${r.count}`} />) : <Figure label="Threshold" value={r.threshold ? gray(Math.round(r.threshold.lower)) : "Cellpose"} note={r.threshold?.method} />}
      </div>
      <Block title="Intensity per cell" aside={<Select label="Channel" className="w-32" value={index} options={r.summary.map((s) => ({ value: String(s.channel), label: s.name }))} onChange={setChannel} />}>
        <CellStrip values={r.cells.map((c) => ({ id: c.label, v: get(c).ctcf ?? 0, positive: get(c).positive ?? null }))} />
        {summary && (
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-y-1">
            {([["Mean CTCF", total(summary.mean_ctcf)], ["SD of CTCF", total(summary.sd_ctcf)], ["Background mean", fixed(summary.background, 2)], ["Positive from", fixed(summary.positivity_cutoff, 1)]] as const).map(([k, v]) => (
              <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="num selectable text-right">{v}</dd></div>
            ))}
          </dl>
        )}
      </Block>
      <Block title="Cells">
        <DataTable
          label="Cell measurements" rows={r.cells} id={(c) => c.label} selected={selected} onSelect={(c) => useStudio.setState({ selectedCell: c.label })}
          columns={[
            { key: "id", label: "Cell", value: (c) => String(c.label) },
            ...(summary?.positivity_cutoff !== null ? [{ key: "pos", label: "Score", value: (c: (typeof r.cells)[number]) => (get(c).positive ? "positive" : "negative"), text: true }] : []),
            { key: "area", label: "Area", unit, value: (c) => fixed(get(c).area, 2) },
            { key: "mean", label: "Mean", value: (c) => fixed(get(c).mean, 1) },
            { key: "ctcf", label: "CTCF", value: (c) => total(get(c).ctcf) },
            { key: "raw", label: "RawIntDen", value: (c) => total(get(c).raw_int_den) },
            { key: "int", label: "IntDen", value: (c) => total(get(c).int_den) },
            { key: "std", label: "StdDev", value: (c) => fixed(get(c).std, 1) },
            { key: "median", label: "Median", value: (c) => gray(get(c).median) },
            { key: "circ", label: "Circularity", value: (c) => fixed(get(c).circularity, 3) },
            { key: "feret", label: "Feret", unit: image.pixel_size_um ? "µm" : "px", value: (c) => fixed(get(c).feret, 2) },
          ]}
        />
      </Block>
    </>
  );
}

const Figure = ({ label, value, note }: { label: string; value: string; note?: string }) => (
  <div className="border-r px-3 py-3 last:border-r-0">
    <p className="text-muted">{label}</p>
    <p className="mt-0.5 text-[26px] leading-8 font-semibold tracking-[-0.02em]">{value}</p>
    {note && <p className="num text-xs text-faint">{note}</p>}
  </div>
);

/** Every cell as one mark on a shared axis. Filled is positive, hollow is negative; the line is the median. */
function CellStrip({ values }: { values: { id: number; v: number; positive: boolean | null }[] }) {
  const selected = useStudio((s) => s.selectedCell);
  const [hover, setHover] = useState<number | null>(null);
  const layout = useMemo(() => {
    const top = Math.max(...values.map((d) => d.v), 1);
    const low = Math.min(0, ...values.map((d) => d.v));
    const x = (v: number) => 6 + ((v - low) / (top - low)) * 328;
    // Beeswarm: the nearest free offset from the axis for each value, in order.
    const placed: { x: number; y: number }[] = [];
    const r = values.length > 400 ? 1.75 : values.length > 120 ? 2.5 : 4;
    const marks = [...values].sort((a, b) => a.v - b.v).map((d) => {
      const px = x(d.v);
      let y = 0;
      const near = placed.filter((p) => px - p.x < 2 * r + 1);
      for (let k = 1; near.some((p) => Math.hypot(p.x - px, p.y - y) < 2 * r + 0.5) && k < 24; k++) y = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (r + 0.75);
      placed.push({ x: px, y });
      return { ...d, x: px, y };
    });
    const sorted = values.map((d) => d.v).sort((a, b) => a - b);
    const median = sorted.length ? (sorted[(sorted.length - 1) >> 1]! + sorted[sorted.length >> 1]!) / 2 : 0;
    return { marks, r, median: x(median), top, zero: x(0) };
  }, [values]);
  const active = values.find((d) => d.id === (hover ?? selected));
  return (
    <figure aria-label="CTCF of every cell">
      <svg viewBox="0 0 340 92" className="w-full overflow-visible" onPointerLeave={() => setHover(null)}>
        <line x1={layout.zero} x2={layout.zero} y1="6" y2="78" stroke="var(--line-strong)" />
        <line x1="0" x2="340" y1="78" y2="78" stroke="var(--line-strong)" />
        <line x1={layout.median} x2={layout.median} y1="6" y2="78" stroke="var(--muted)" strokeWidth="1.5" strokeDasharray="6 4" />
        {layout.marks.map((d) => (
          <circle
            key={d.id} cx={d.x} cy={42 + d.y} r={d.id === selected ? layout.r + 1.5 : layout.r} fill={d.positive === false ? "var(--panel)" : "var(--data-2)"} stroke={d.id === selected ? "var(--text)" : d.positive === false ? "var(--faint)" : "var(--panel)"} strokeWidth={d.positive === false ? 1.5 : 1}
            onPointerEnter={() => setHover(d.id)} onClick={() => useStudio.setState({ selectedCell: d.id })}
          />
        ))}
        <text x={layout.zero} y="90" fontSize="10" fill="var(--faint)" className="num">0</text>
        <text x="340" y="90" fontSize="10" textAnchor="end" fill="var(--faint)" className="num">{total(layout.top)}</text>
      </svg>
      <figcaption className="num h-4 text-xs text-muted">{active ? `Cell ${active.id}  ${total(active.v)}${active.positive === null ? "" : active.positive ? "  positive" : "  negative"}` : <span className="font-sans text-faint">{values.some((d) => d.positive !== null) ? "Filled dots are positive. The dashed line is the median." : "Each dot is a cell. The dashed line is the median."}</span>}</figcaption>
    </figure>
  );
}

// ------------------------------------------------------------------ colocalization

function ColocResults() {
  const r = useStudio((s) => s.colocResult)!;
  const image = useStudio((s) => s.image)!;
  const [a, b] = [image.channels[r.channel_a]!.name, image.channels[r.channel_b]!.name];
  const rows: [string, string, string][] = [
    ["Pearson's r", fixed(r.pearson, 4), "All pixels"],
    ["tM1", fixed(r.tm1, 4), `Share of ${a} where ${b} is above its threshold`],
    ["tM2", fixed(r.tm2, 4), `Share of ${b} where ${a} is above its threshold`],
    ["M1", fixed(r.m1, 4), `Share of ${a} where ${b} is above zero`],
    ["M2", fixed(r.m2, 4), `Share of ${b} where ${a} is above zero`],
    ["r above threshold", fixed(r.pearson_above, 4), "Pixels where either channel exceeds its threshold"],
  ];
  return (
    <>
      <Warnings items={r.warnings} />
      <Block title={`${a} against ${b}`}>
        <ColocChart result={r} names={[a, b]} />
        <p className="text-xs text-faint">Brighter means more pixels, on a log scale.{r.costes ? " The solid line is the regression, the dashed lines are Costes' thresholds." : ""}</p>
      </Block>
      <Block title="Coefficients">
        <table className="w-full">
          <tbody>
            {rows.map(([k, v, note]) => (
              <tr key={k}>
                <th scope="row" className="py-1 pr-3 text-left align-top font-normal"><span>{k}</span><span className="block text-xs text-faint">{note}</span></th>
                <td className="num selectable py-1 text-right align-top text-[15px]">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="num mt-2 text-xs text-faint">{integer(r.n_pixels)} pixels</p>
      </Block>
    </>
  );
}

// ------------------------------------------------------------------ regions

function RegionResults() {
  const r = useStudio((s) => s.measureResult)!;
  const image = useStudio((s) => s.image)!;
  const selected = useStudio((s) => s.selectedRegion);
  const [channel, setChannel] = useState("0");
  const rows = r.results.filter((x) => String(x.channel) === channel);
  const [um, um2] = image.pixel_size_um ? ["µm", "µm²"] : ["px", "px²"];
  const stat = (key: keyof RegionStats, digits: number) => (x: (typeof rows)[number]) => fixed(x.stats[key] as number, digits);
  const one = rows.find((x) => x.id === selected) ?? (rows.length === 1 ? rows[0] : undefined);
  return (
    <>
    <Block title="Regions" aside={image.channels.length > 1 && <Segmented label="Channel" value={channel} onChange={setChannel} options={image.channels.map((c) => ({ value: String(c.index), label: c.name }))} />}>
      <DataTable
        label="Region measurements" height={520} rows={rows} id={(x) => x.id} selected={selected} onSelect={(x) => useStudio.setState({ selectedRegion: x.id })}
        columns={[
          { key: "name", label: "Region", value: (x) => x.name, text: true },
          { key: "area", label: "Area", unit: um2, value: stat("area", 2) },
          { key: "mean", label: "Mean", value: stat("mean", 2) },
          { key: "int", label: "IntDen", value: (x) => total(x.stats.int_den) },
          { key: "raw", label: "RawIntDen", value: (x) => total(x.stats.raw_int_den) },
          ...(r.background ? [{ key: "ctcf", label: "CTCF", value: (x: (typeof rows)[number]) => total(x.stats.ctcf) }] : []),
          { key: "std", label: "StdDev", value: stat("std", 2) },
          { key: "min", label: "Min", value: (x) => gray(x.stats.min) },
          { key: "max", label: "Max", value: (x) => gray(x.stats.max) },
          { key: "median", label: "Median", value: (x) => gray(x.stats.median) },
          { key: "mode", label: "Mode", value: (x) => gray(x.stats.mode) },
          { key: "pct", label: "%Area", value: stat("area_fraction", 1) },
          { key: "per", label: "Perimeter", unit: um, value: stat("perimeter", 2) },
          { key: "circ", label: "Circularity", value: stat("circularity", 3) },
          { key: "feret", label: "Feret", unit: um, value: stat("feret", 2) },
        ]}
      />
    </Block>
    {one && <RegionCard name={one.name} s={one.stats} um={um!} um2={um2!} />}
    </>
  );
}

/** Every value of one region at a glance, without scrolling the table sideways. */
function RegionCard({ name, s, um, um2 }: { name: string; s: RegionStats; um: string; um2: string }) {
  const rows: [string, string, string?][] = [
    ["Area", fixed(s.area, 3), um2], ["Pixels", integer(s.area_px)], ["Mean", fixed(s.mean, 3)], ["StdDev", fixed(s.std, 3)], ["Min", gray(s.min)], ["Max", gray(s.max)],
    ["Median", gray(s.median)], ["Mode", gray(s.mode)], ["IntDen", fixed(s.int_den, 1)], ["RawIntDen", total(s.raw_int_den)], ...(s.ctcf !== null && s.ctcf !== undefined ? [["CTCF", total(s.ctcf)] as [string, string]] : []),
    ["%Area", fixed(s.area_fraction, 2)], ["Perimeter", fixed(s.perimeter, 3), um], ["Circularity", fixed(s.circularity, 4)], ["Feret", fixed(s.feret, 3), um], ["MinFeret", fixed(s.min_feret, 3), um], ["FeretAngle", fixed(s.feret_angle, 1), "°"],
  ];
  return (
    <Block title={name}>
      <dl className="grid grid-cols-[1fr_auto_auto] gap-x-1.5 gap-y-1">
        {rows.map(([k, v, unit]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="num selectable text-right">{v}</dd><span className="text-xs leading-[19px] text-faint">{unit}</span></div>)}
      </dl>
    </Block>
  );
}
