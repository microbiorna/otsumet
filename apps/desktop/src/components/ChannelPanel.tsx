import { ChevronDown, Eye, EyeOff, Lock, RotateCcw, Trash2 } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { compact, fixed, gray } from "@/lib/format";
import { LUT_IDS, LUTS } from "@/lib/luts";
import { clamp, cn } from "@/lib/utils";
import { removeLane, removeRegion, resetDisplay, setBackground, setDisplay, setPixelSize, setPlane, toggleChannel, updateRegion, useStudio } from "@/state/studio";
import { Button } from "./ui/button";
import { Field, NumberField, Segmented, Select, Slider, Tooltip } from "./ui/controls";

export function ChannelPanel() {
  const image = useStudio((s) => s.image)!;
  return (
    <aside aria-label="Image" className="flex h-full flex-col overflow-y-auto bg-panel">
      <Section title="Channels" aside={<RawBadge bits={image.bit_depth} float={image.dtype.startsWith("float")} />}>
        <div className="-mx-1 flex flex-col gap-0.5">
          {image.channels.map((c) => <Channel key={c.index} index={c.index} />)}
        </div>
      </Section>
      {(image.z_slices > 1 || image.time_points > 1) && <Stack />}
      <Layers />
      <ImageFacts />
    </aside>
  );
}

function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="border-b px-3 py-3">
      <header className="mb-2 flex h-5 items-center justify-between gap-2">
        <h2 className="font-medium">{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

function RawBadge({ bits, float }: { bits: number; float: boolean }) {
  return (
    <Tooltip label={`These controls change the picture only. Measurements read the stored ${bits}-bit values.`} side="right">
      <span tabIndex={0} className="flex items-center gap-1 rounded-sm text-xs text-faint">
        <Lock className="size-3" />
        View only, raw {float ? "float" : `${bits}-bit`} kept
      </span>
    </Tooltip>
  );
}

function Channel({ index }: { index: number }) {
  const channel = useStudio((s) => s.image!.channels[index]!);
  const count = useStudio((s) => s.image!.channels.length);
  const d = useStudio((s) => s.display[index]!);
  const [open, setOpen] = useState(count <= 3);
  return (
    <div className={cn("rounded-md transition-colors", open && "bg-raised")}>
      <div className="flex h-8 items-center gap-1 pr-1 pl-1">
        <Tooltip label={d.visible ? "Hide channel" : "Show channel"} keys={index < 5 ? String(index + 1) : undefined} side="right">
          <Button variant="ghost" size="icon-sm" aria-label={`${d.visible ? "Hide" : "Show"} ${channel.name}`} aria-pressed={d.visible} onClick={(e) => toggleChannel(index, e.altKey)}>
            {d.visible ? <Eye /> : <EyeOff className="opacity-50" />}
          </Button>
        </Tooltip>
        <i className="size-2.5 shrink-0 rounded-full" style={{ background: LUTS[d.lut].swatch }} />
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={cn("flex h-full min-w-0 flex-1 items-center justify-between gap-2 rounded-sm px-1 text-left", !d.visible && "text-faint")}>
          <span className="truncate">{channel.name}</span>
          <ChevronDown className={cn("size-3.5 text-faint transition-transform duration-200 ease-out", open && "rotate-180")} />
        </button>
      </div>
      {open && (
        <div className="px-2.5 pb-2.5">
          <Levels index={index} />
          <div className="mt-2 grid grid-cols-[1fr_auto] items-center gap-2">
            <Select label={`${channel.name} color`} value={d.lut} onChange={(lut) => setDisplay(index, { lut })} options={LUT_IDS.map((id) => ({ value: id, label: LUTS[id].name, swatch: LUTS[id].swatch }))} />
            <Tooltip label="Reset contrast">
              <Button variant="ghost" size="icon-sm" aria-label={`Reset ${channel.name} contrast`} onClick={() => resetDisplay(index)}><RotateCcw /></Button>
            </Tooltip>
          </div>
          <div className="mt-1 grid grid-cols-[52px_1fr_34px] items-center gap-2">
            <span className="text-xs text-faint">Gamma</span>
            <Slider label={`${channel.name} gamma`} value={d.gamma} min={0.2} max={3} step={0.05} onChange={(gamma) => setDisplay(index, { gamma })} />
            <span className="num text-right text-xs text-muted">{d.gamma.toFixed(2)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/** The histogram is the control: its two handles are the black and white points. */
function Levels({ index }: { index: number }) {
  const h = useStudio((s) => s.histograms[index]);
  const d = useStudio((s) => s.display[index]!);
  const box = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<"min" | "max" | null>(null);
  if (!h) return <div className="h-[74px]" />;
  const span = Math.max(h.max - h.min, 1e-9);
  // Square-root position scale: most of an image's pixels sit in the lowest few percent of its range.
  const place = (v: number) => Math.sqrt(clamp((v - h.min) / span, 0, 1)) * 100;
  const value = (pct: number) => h.min + (clamp(pct, 0, 100) / 100) ** 2 * span;
  const whole = span > 50;
  const peak = Math.log1p(Math.max(...h.bins));
  const path = h.bins.map((n, i) => `${place(h.min + (i / h.bins.length) * span).toFixed(2)},${(48 - (Math.log1p(n) / peak) * 46).toFixed(2)}`).join(" L");

  const drag = (which: "min" | "max") => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      setActive(which);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (active !== which) return;
      const r = box.current!.getBoundingClientRect();
      update(which, value(((e.clientX - r.left) / r.width) * 100));
    },
    onPointerUp: () => setActive(null),
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
      if (!dir) return;
      e.preventDefault();
      update(which, d[which] + dir * Math.max(whole ? 1 : 0, span / (e.shiftKey ? 50 : 500)));
    },
  });
  const update = (which: "min" | "max", v: number) => {
    const gap = Math.max(span / 1000, whole ? 1 : 0);
    const x = whole ? Math.round(v) : v;
    setDisplay(index, which === "min" ? { min: clamp(x, h.min, d.max - gap) } : { max: clamp(x, d.min + gap, Math.max(h.max, d.min + gap)) });
  };
  const [lo, hi] = [place(d.min), place(d.max)];
  return (
    <div>
      <div ref={box} className="relative h-12 touch-none">
        <svg viewBox="0 0 100 48" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden>
          <path d={`M0,48 L${path} L100,48 Z`} fill="var(--line-strong)" />
          <clipPath id={`levels-${index}`}><rect x={lo} width={Math.max(hi - lo, 0)} height="48" /></clipPath>
          <path d={`M0,48 L${path} L100,48 Z`} fill={LUTS[d.lut].swatch} opacity="0.75" clipPath={`url(#levels-${index})`} />
          <line x1="0" x2="100" y1="48" y2="48" stroke="var(--line-strong)" vectorEffect="non-scaling-stroke" />
        </svg>
        {(["min", "max"] as const).map((which) => (
          <div
            key={which} role="slider" tabIndex={0} aria-label={which === "min" ? "Black point" : "White point"} aria-valuemin={h.min} aria-valuemax={h.max} aria-valuenow={d[which]}
            {...drag(which)} style={{ left: `${which === "min" ? lo : hi}%` }}
            className="group absolute inset-y-0 z-10 w-4 -translate-x-1/2 cursor-ew-resize outline-none"
          >
            <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-text" />
            <span className="absolute -bottom-1 left-1/2 size-2 -translate-x-1/2 rotate-45 rounded-[1px] bg-text transition-transform group-hover:scale-125 group-focus-visible:scale-150" />
          </div>
        ))}
      </div>
      <div className="num mt-2 flex justify-between text-xs text-muted">
        <span>{whole ? Math.round(d.min) : gray(d.min)}</span>
        <span>{whole ? Math.round(d.max) : gray(d.max)}</span>
      </div>
    </div>
  );
}

function Stack() {
  const image = useStudio((s) => s.image)!;
  const { z, t, projection } = useStudio();
  return (
    <Section title="Stack" aside={image.z_step_um ? <span className="num text-xs text-faint">{+image.z_step_um.toPrecision(3)} µm step</span> : null}>
      {image.z_slices > 1 && (
        <>
          <Segmented
            label="Projection" value={projection} onChange={(v) => setPlane({ projection: v })}
            options={[{ value: "slice", label: "Slice" }, { value: "max", label: "Max", title: "Maximum intensity projection" }, { value: "sum", label: "Sum", title: "Sum of slices" }, { value: "mean", label: "Mean", title: "Average of slices" }]}
          />
          <div className={cn("mt-2 grid grid-cols-[1fr_auto] items-center gap-3 transition-opacity", projection !== "slice" && "pointer-events-none opacity-40")}>
            <Slider label="Z slice" value={z + 1} min={1} max={image.z_slices} onChange={(v) => setPlane({ z: v - 1 })} format={(v) => `Slice ${v} of ${image.z_slices}`} />
            <span className="num w-12 text-right text-xs text-muted">{z + 1} / {image.z_slices}</span>
          </div>
        </>
      )}
      {image.time_points > 1 && (
        <div className="mt-1 grid grid-cols-[36px_1fr_auto] items-center gap-2">
          <span className="text-xs text-faint">Time</span>
          <Slider label="Time point" value={t + 1} min={1} max={image.time_points} onChange={(v) => setPlane({ t: v - 1 })} />
          <span className="num w-12 text-right text-xs text-muted">{t + 1} / {image.time_points}</span>
        </div>
      )}
    </Section>
  );
}

function Layers() {
  const { mode, showMask, regions, selectedRegion, backgroundRegion, wb, fluoResult } = useStudio();
  const lanes = wb.lanes ?? [];
  const maskLabel = mode === "western_blot" ? "Lanes and bands" : "Cell outlines";
  const hasMask = (mode === "western_blot" && lanes.length > 0) || (mode === "immunofluorescence" && !!fluoResult);
  if (!hasMask && !regions.length && !backgroundRegion) return null;
  return (
    <Section title="Layers">
      <ul className="-mx-1">
        {hasMask && (
          <Row
            name={maskLabel} detail={mode === "western_blot" ? `${lanes.length} lanes` : `${fluoResult!.count} cells`}
            action={
              <Button variant="ghost" size="icon-sm" aria-label={showMask ? `Hide ${maskLabel.toLowerCase()}` : `Show ${maskLabel.toLowerCase()}`} onClick={() => useStudio.setState({ showMask: !showMask })}>
                {showMask ? <Eye /> : <EyeOff />}
              </Button>
            }
          />
        )}
        {mode === "western_blot" && lanes.length > 0 && (
          <li>
          <details className="group">
            <summary className="flex h-7 list-none items-center gap-1 rounded-sm px-1 text-xs text-faint hover:text-text"><ChevronDown className="size-3 -rotate-90 transition-transform group-open:rotate-0" />Edit lanes</summary>
            <ul>{lanes.map((l) => <Row key={l.index} name={`Lane ${l.index}`} detail={l.group || "no group"} action={<Button variant="ghost" size="icon-sm" aria-label={`Delete lane ${l.index}`} onClick={() => removeLane(l.index)}><Trash2 /></Button>} />)}</ul>
          </details>
          </li>
        )}
        {backgroundRegion && <Row name="Background" detail="dashed" action={<Button variant="ghost" size="icon-sm" aria-label="Delete background region" onClick={() => setBackground(null)}><Trash2 /></Button>} />}
        {regions.map((r) => (
          <Row
            key={r.id} name={r.name ?? ""} active={r.id === selectedRegion} detail={r.kind === "rect" ? "rectangle" : r.kind} onSelect={() => useStudio.setState({ selectedRegion: r.id })}
            onRename={(name) => updateRegion(r.id, { name })} action={<Button variant="ghost" size="icon-sm" aria-label={`Delete ${r.name}`} onClick={() => removeRegion(r.id)}><Trash2 /></Button>}
          />
        ))}
      </ul>
    </Section>
  );
}

function Row({ name, detail, active, action, onSelect, onRename }: { name: string; detail?: string; active?: boolean; action?: React.ReactNode; onSelect?: () => void; onRename?: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  return (
    <li className={cn("flex h-7 items-center gap-2 rounded-sm pr-0.5 pl-2", active ? "bg-hover" : onSelect && "hover:bg-raised")}>
      {editing ? (
        <input autoFocus defaultValue={name} aria-label="Name" className="selectable h-6 min-w-0 flex-1 rounded-sm bg-bg px-1 outline-none" onBlur={(e) => { onRename?.(e.target.value.trim() || name); setEditing(false); }} onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && e.currentTarget.blur()} />
      ) : (
        <button type="button" disabled={!onSelect} onClick={onSelect} onDoubleClick={() => onRename && setEditing(true)} className="min-w-0 flex-1 truncate text-left">{name}</button>
      )}
      <span className="text-xs text-faint">{detail}</span>
      {action}
    </li>
  );
}

function ImageFacts() {
  const image = useStudio((s) => s.image)!;
  const facts: [string, string][] = [
    ["Size", `${image.width} × ${image.height} px`],
    ["Type", `${image.dtype.startsWith("float") ? "32-bit float" : `${image.bit_depth}-bit`}, ${image.format}`],
    ["Range", image.channels.length === 1 ? `${gray(image.channels[0]!.min)} to ${compact(image.channels[0]!.max)}` : `${image.channels.length} channels`],
  ];
  return (
    <Section title="Image">
      <dl className="mb-2 grid grid-cols-[1fr_auto] gap-y-1">
        {facts.map(([k, v]) => (
          <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="num text-right text-xs">{v}</dd></div>
        ))}
        <dt className="text-muted">SHA-256</dt>
        <dd className="num selectable text-right text-xs" title={image.sha256}>{image.sha256.slice(0, 12)}…</dd>
      </dl>
      <Field label="Pixel size">
        {(id) => <NumberField id={id} value={image.pixel_size_um ? +image.pixel_size_um.toPrecision(5) : null} placeholder="unknown" unit="µm" min={1e-5} step={0.01} onChange={(v) => void setPixelSize(v)} />}
      </Field>
      {image.pixel_size_um && image.width > 1 && <p className="mt-1 text-xs text-faint">Field width <span className="num">{fixed((image.width * image.pixel_size_um) / (image.pixel_size_um > 5 ? 1000 : 1), 1)}</span> {image.pixel_size_um > 5 ? "mm" : "µm"}</p>}
      {image.warnings.map((w) => <p key={w} className="mt-2 border-l-2 border-notice pl-2 text-xs text-muted">{w}</p>)}
    </Section>
  );
}
