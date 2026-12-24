import type { ThresholdResponse } from "@workspace/shared-types";
import { Check, Circle, Dot, PenLine, RectangleHorizontal, ScanSearch, Spline } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { gray, integer } from "@/lib/format";
import { LUTS } from "@/lib/luts";
import { cn } from "@/lib/utils";
import { detectAgain, loadThresholds, patchColoc, patchFluo, patchSegmentation, patchWb, renameRow, run, setBackground, setGroup, setMode, useStudio, type Mode, type Tool } from "@/state/studio";
import { Button } from "./ui/button";
import { Field, Input, NumberField, Segmented, Select, Slider, Toggle } from "./ui/controls";

export function Guide() {
  const mode = useStudio((s) => s.mode);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b p-3">
        <Segmented<Mode>
          label="Analysis" value={mode} onChange={setMode}
          options={[{ value: "western_blot", label: "Blot" }, { value: "immunofluorescence", label: "Cells" }, { value: "colocalization", label: "Colocalization" }, { value: "measurement", label: "Regions" }]}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto" key={mode}>
        {mode === "western_blot" ? <BlotSteps /> : mode === "immunofluorescence" ? <CellSteps /> : mode === "colocalization" ? <ColocSteps /> : <RegionSteps />}
      </div>
    </div>
  );
}

function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: ReactNode }) {
  return (
    <section className="grid grid-cols-[20px_1fr] gap-x-2.5 border-b px-3 py-3.5">
      <span className={cn("num grid size-5 place-items-center rounded-full border text-[11px] transition-colors", done ? "border-solid bg-solid text-ink" : "border-line-strong text-muted")}>
        {done ? <Check className="size-3" strokeWidth={3} aria-label="Done" /> : n}
      </span>
      <h3 className="leading-5 font-medium">{title}</h3>
      <div className="col-start-2 mt-2.5 flex flex-col gap-2">{children}</div>
    </section>
  );
}

const Hint = ({ children }: { children: ReactNode }) => <p className="text-xs leading-[1.5] text-faint">{children}</p>;

function RunBar({ label, again, done, disabled, onRun }: { label: string; again: string; done: boolean; disabled?: boolean; onRun: () => void }) {
  const running = useStudio((s) => s.running);
  return (
    <div className="sticky bottom-0 -mt-px border-t bg-panel p-3">
      <Button variant={done ? "outline" : "solid"} className="w-full" disabled={disabled} aria-disabled={running} onClick={onRun}>
        <ScanSearch />
        {done ? again : label}
      </Button>
      {done && <p className="mt-2 text-center text-xs text-faint">Results update as you change settings.</p>}
    </div>
  );
}

// ------------------------------------------------------------------ western blot

function BlotSteps() {
  const { wb, wbResult } = useStudio();
  const lanes = wb.lanes ?? [];
  const bands = wb.bands ?? [];
  const found = lanes.length > 0;
  const rows = [...new Map(bands.map((b) => [b.name, b.position])).entries()].sort((a, b) => a[1] - b[1]).map(([name]) => name);
  const groups = [...new Set(lanes.map((l) => l.group).filter((g): g is string => !!g))];
  const listId = useId();
  return (
    <>
      <Step n={1} title="Tell bands from background" done={found}>
        <Segmented
          label="Band polarity" value={wb.dark_background === null || wb.dark_background === undefined ? "auto" : wb.dark_background ? "bright" : "dark"}
          onChange={(v) => patchWb({ dark_background: v === "auto" ? null : v === "bright" })}
          options={[{ value: "auto", label: "Automatic" }, { value: "bright", label: "Bright bands" }, { value: "dark", label: "Dark bands" }]}
        />
        <Hint>This is about the stored values, not the picture. A blot shown as dark bands on white is often stored the other way round.</Hint>
      </Step>
      <Step n={2} title="Find lanes and bands" done={found}>
        <Field label="Number of lanes">{(id) => <NumberField id={id} value={wb.expected_lanes} placeholder="automatic" min={1} max={60} onChange={(expected_lanes) => patchWb({ expected_lanes })} />}</Field>
        <Field label="Ignore bands below">
          <div className="grid grid-cols-[1fr_34px] items-center gap-2">
            <Slider label="Smallest band height" value={Math.round((wb.min_band_height ?? 0.03) * 100)} min={1} max={30} onChange={(v) => patchWb({ min_band_height: v / 100 })} />
            <span className="num text-right text-xs text-muted">{Math.round((wb.min_band_height ?? 0.03) * 100)}%</span>
          </div>
        </Field>
        {found && (
          <>
            <Hint>{lanes.length} lanes and {rows.length} band rows. Drag lanes, band edges or whole bands on the image to correct them.</Hint>
            <div className="flex gap-2">
              <Button size="sm" className="flex-1" onClick={() => void detectAgain()}>Find again</Button>
              <Button size="sm" className="flex-1" onClick={() => useStudio.setState({ tool: "lane" })}>Draw a lane</Button>
            </div>
          </>
        )}
      </Step>
      {found && (
        <>
          <Step n={3} title="Name bands, pick a loading control" done={!!wb.reference_band}>
            {rows.map((name) => <RowName key={name} name={name} reference={wb.reference_band === name} />)}
            <Hint>Every band is divided by the loading control of its own lane.</Hint>
          </Step>
          <Step n={4} title="Group the lanes" done={groups.length > 1}>
            <datalist id={listId}>{groups.map((g) => <option key={g} value={g} />)}</datalist>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
              {lanes.map((l) => (
                <label key={l.index} className="grid grid-cols-[18px_1fr] items-center gap-1.5">
                  <span className="num text-right text-xs text-faint">{l.index}</span>
                  <LaneGroup lane={l.index} group={l.group ?? ""} list={listId} />
                </label>
              ))}
            </div>
            {groups.length > 1 && <Field label="Control group">{(id) => <Select id={id} value={wb.control_group ?? null} options={groups.map((g) => ({ value: g, label: g }))} onChange={(control_group) => patchWb({ control_group })} />}</Field>}
          </Step>
          <Step n={5} title="Choose how bands are integrated" done={!!wbResult}>
            <Select
              label="Integration method" value={wb.method ?? "gel_analyzer"} onChange={(method) => patchWb({ method })}
              options={[
                { value: "gel_analyzer", label: "Profile area (ImageJ Gel Analyzer)", detail: "Area above a line joining the valleys" },
                { value: "rolling_ball", label: "Rolling ball, 2D sum", detail: "Subtracts a curved background first" },
                { value: "local_edge", label: "Local edge, 2D sum", detail: "Subtracts the median just outside each band" },
              ]}
            />
            {wb.method === "rolling_ball" && <Field label="Ball radius">{(id) => <NumberField id={id} value={wb.rolling_radius ?? 50} min={1} max={1000} unit="px" onChange={(v) => v && patchWb({ rolling_radius: v })} />}</Field>}
          </Step>
        </>
      )}
      <RunBar label="Find lanes and bands" again="See results" done={!!wbResult} onRun={() => (wbResult ? useStudio.setState({ tab: "results" }) : void run())} />
    </>
  );
}

function RowName({ name, reference }: { name: string; reference: boolean }) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-2">
      <Input defaultValue={name} aria-label={`Name of band row ${name}`} onBlur={(e) => renameRow(name, e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
      <Button size="sm" variant={reference ? "solid" : "outline"} aria-pressed={reference} onClick={() => patchWb({ reference_band: reference ? null : name })}>Loading control</Button>
    </div>
  );
}

function LaneGroup({ lane, group, list }: { lane: number; group: string; list: string }) {
  const [text, setText] = useState(group);
  useEffect(() => setText(group), [group]);
  return <Input value={text} list={list} placeholder="group" aria-label={`Group of lane ${lane}`} onChange={(e) => setText(e.target.value)} onBlur={() => text !== group && setGroup([lane], text.trim())} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />;
}

// ------------------------------------------------------------------ cells

const useChannelOptions = () => {
  const channels = useStudio((s) => s.image!.channels);
  const display = useStudio((s) => s.display);
  return channels.map((c) => ({ value: String(c.index), label: c.name, swatch: LUTS[display[c.index]?.lut ?? "gray"].swatch }));
};

function CellSteps() {
  const { fluo, fluoResult, image, z, projection, thresholds, backgroundRegion, tool } = useStudio();
  const seg = fluo.segmentation ?? {};
  const options = useChannelOptions();
  const [more, setMore] = useState(false);
  useEffect(() => {
    void loadThresholds();
  }, [image?.id, z, projection, fluo.nuclear_channel, seg.histogram]);
  const positivity = fluo.positivity ?? [];
  const sixteen = image?.dtype === "uint16";
  return (
    <>
      <Step n={1} title="Choose the nuclear channel" done={!!fluoResult}>
        <Select label="Nuclear channel" value={String(fluo.nuclear_channel ?? 0)} options={options} onChange={(v) => patchFluo({ nuclear_channel: Number(v) })} />
        {image!.z_slices > 1 && <Hint>Measuring {projection === "slice" ? <>slice <span className="num">{z + 1}</span></> : { max: "the maximum projection", sum: "the sum projection", mean: "the average projection" }[projection]}. Change it under Stack on the left.</Hint>}
      </Step>
      <Step n={2} title="Set the threshold" done={!!fluoResult}>
        <ThresholdPicker thresholds={thresholds} manual={seg.manual_threshold ?? null} method={seg.method ?? "Otsu"} />
        {sixteen && (
          <Field label="Histogram">
            <Segmented label="Histogram bins" value={seg.histogram ?? "256"} onChange={(histogram) => patchSegmentation({ histogram })} options={[{ value: "256", label: "256 bins", title: "ImageJ's default" }, { value: "full", label: "16-bit", title: "ImageJ's 16-bit histogram option" }]} />
          </Field>
        )}
      </Step>
      <Step n={3} title="Separate and filter nuclei" done={!!fluoResult}>
        <Toggle label="Split touching nuclei" checked={seg.use_watershed ?? true} onChange={(use_watershed) => patchSegmentation({ use_watershed })} />
        <Toggle label="Skip nuclei on the image edge" checked={seg.exclude_edges ?? false} onChange={(exclude_edges) => patchSegmentation({ exclude_edges })} />
        <Field label="Smallest nucleus">{(id) => <NumberField id={id} value={seg.min_area_px ?? 50} min={1} step={10} unit="px" onChange={(v) => v && patchSegmentation({ min_area_px: v })} />}</Field>
        {more ? (
          <>
            <Field label="Largest nucleus">{(id) => <NumberField id={id} value={seg.max_area_px} min={1} step={100} placeholder="no limit" unit="px" onChange={(max_area_px) => patchSegmentation({ max_area_px })} />}</Field>
            <Field label="Flatten background">{(id) => <NumberField id={id} value={seg.background_radius || null} min={0} step={5} placeholder="off" unit="px" onChange={(v) => patchSegmentation({ background_radius: v ?? 0 })} />}</Field>
            <Field label="Smooth first" hint="Smoothing and flattening help to find nuclei. Intensities are still read from the raw pixels.">{(id) => <NumberField id={id} value={seg.blur_sigma || null} min={0} max={50} step={0.5} placeholder="off" unit="σ px" onChange={(v) => patchSegmentation({ blur_sigma: v ?? 0 })} />}</Field>
            <Toggle label="Fill holes" checked={seg.fill_holes ?? true} onChange={(fill_holes) => patchSegmentation({ fill_holes })} />
            <Toggle label="Use Cellpose" checked={seg.engine === "cellpose"} onChange={(on) => patchSegmentation({ engine: on ? "cellpose" : "threshold" })} hint="Needs the optional cellpose package. Falls back to the threshold if it is missing." />
          </>
        ) : (
          <button type="button" className="self-start text-xs text-muted underline decoration-line-strong underline-offset-3 hover:text-text" onClick={() => setMore(true)}>More options</button>
        )}
      </Step>
      <Step n={4} title="Set the background and cell area" done={!!backgroundRegion || !!fluoResult}>
        <div className="flex gap-2">
          <Button size="sm" className="flex-1" aria-pressed={tool === "background"} onClick={() => useStudio.setState({ tool: "background" })}><PenLine />{backgroundRegion ? "Redraw" : "Draw background"}</Button>
          {backgroundRegion && <Button size="sm" onClick={() => setBackground(null)}>Use automatic</Button>}
        </div>
        <Hint>{backgroundRegion ? "CTCF uses the mean of the dashed region." : "Without a drawn region, the background is taken from pixels far from every nucleus."}</Hint>
        <Field label="Grow nuclei by">{(id) => <NumberField id={id} value={fluo.cell_expansion_px || null} min={0} max={500} placeholder="0" unit="px" onChange={(v) => patchFluo({ cell_expansion_px: v ?? 0 })} />}</Field>
      </Step>
      <Step n={5} title="Score positive cells" done={positivity.length > 0}>
        {options.filter((o) => Number(o.value) !== (fluo.nuclear_channel ?? 0)).map((o) => {
          const channel = Number(o.value);
          const rule = positivity.find((p) => p.channel === channel);
          return (
            <div key={o.value} className="flex flex-col gap-1.5">
              <Toggle label={o.label} checked={!!rule} onChange={(on) => patchFluo({ positivity: on ? [...positivity, { channel, threshold: null }] : positivity.filter((p) => p.channel !== channel) })} />
              {rule && <Field label="Mean at least">{(id) => <NumberField id={id} value={rule.threshold} placeholder="automatic" min={0} step={50} onChange={(threshold) => patchFluo({ positivity: positivity.map((p) => (p === rule ? { ...p, threshold } : p)) })} />}</Field>}
            </div>
          );
        })}
        {options.length < 2 && <Hint>Positive cells are scored in a second channel, which this image does not have.</Hint>}
      </Step>
      <RunBar label="Find and measure cells" again="See results" done={!!fluoResult} onRun={() => (fluoResult ? useStudio.setState({ tab: "results" }) : void run())} />
    </>
  );
}

/** All methods with the level each one gives on this image, so the choice is informed rather than guessed. */
function ThresholdPicker({ thresholds, manual, method }: { thresholds: ThresholdResponse | null; manual: number | null; method: string }) {
  const image = useStudio((s) => s.image)!;
  const names = ["Default", "Otsu", "Li", "Triangle", "Yen", "IsoData", "Moments"] as const;
  const level = manual ?? thresholds?.all_methods[method] ?? null;
  const channel = useStudio((s) => s.fluo.nuclear_channel ?? 0);
  const top = image.channels[channel]?.max ?? 65535;
  return (
    <>
      <div role="radiogroup" aria-label="Threshold method" className="grid grid-cols-2 gap-1">
        {names.map((n) => {
          const on = manual === null && method === n;
          return (
            <button
              key={n} type="button" role="radio" aria-checked={on} onClick={() => patchSegmentation({ method: n, manual_threshold: null })}
              className={cn("flex h-7 items-center justify-between rounded-md border px-2 text-xs transition-colors", on ? "border-text bg-hover text-text" : "border-line text-muted hover:border-line-strong hover:text-text")}
            >
              {n}
              <span className="num text-[11px] text-faint">{thresholds ? gray(Math.round(thresholds.all_methods[n] ?? 0)) : "–"}</span>
            </button>
          );
        })}
      </div>
      {level !== null && (
        <Field label="By hand">
          <div className="grid grid-cols-[1fr_46px] items-center gap-2">
            {/* Square-root scale, for the same reason as the histogram: thresholds sit low in the range. */}
            <Slider label="Manual threshold" value={Math.sqrt(level / top) * 1000} min={1} max={1000} onChange={(v) => patchSegmentation({ manual_threshold: Math.round((v / 1000) ** 2 * top) })} />
            <span className="num text-right text-xs text-text">{gray(Math.round(level))}</span>
          </div>
        </Field>
      )}
    </>
  );
}

// ------------------------------------------------------------------ colocalization and regions

function ColocSteps() {
  const { coloc, colocResult, regions, selectedRegion, image } = useStudio();
  const options = useChannelOptions();
  const roi = regions.find((r) => r.id === selectedRegion);
  if (options.length < 2) return <div className="p-4 text-muted">Colocalization compares two channels, and this image has one. Open a multi-channel image to use it.</div>;
  return (
    <>
      <Step n={1} title="Choose two channels" done={!!colocResult}>
        <Field label="Channel A">{(id) => <Select id={id} value={String(coloc.channel_a ?? 0)} options={options.filter((o) => o.value !== String(coloc.channel_b))} onChange={(v) => patchColoc({ channel_a: Number(v) })} />}</Field>
        <Field label="Channel B">{(id) => <Select id={id} value={String(coloc.channel_b ?? 1)} options={options.filter((o) => o.value !== String(coloc.channel_a))} onChange={(v) => patchColoc({ channel_b: Number(v) })} />}</Field>
        {image!.z_slices > 1 && <Hint>Use a single slice. A projection stacks signals from different depths and can suggest overlap that is not there.</Hint>}
      </Step>
      <Step n={2} title="Limit it to a region (optional)" done={!!roi}>
        <Hint>{roi ? `Only pixels inside ${roi.name} are compared.` : "The whole image is compared. Draw or select a region to limit it to one cell."}</Hint>
        <DrawButtons />
      </Step>
      <Step n={3} title="Remove background" done={!!colocResult}>
        <Field label="Rolling ball" hint="Background raises every coefficient. Subtract it when the regression line misses the origin.">{(id) => <NumberField id={id} value={coloc.subtract_radius || null} placeholder="off" min={0} step={5} unit="px" onChange={(v) => patchColoc({ subtract_radius: v ?? 0 })} />}</Field>
      </Step>
      <RunBar label="Compare channels" again="See results" done={!!colocResult} onRun={() => (colocResult ? useStudio.setState({ tab: "results" }) : void run())} />
    </>
  );
}

function DrawButtons() {
  const tool = useStudio((s) => s.tool);
  const items: { tool: Tool; label: string; icon: ReactNode }[] = [
    { tool: "rect", label: "Rectangle", icon: <RectangleHorizontal /> },
    { tool: "ellipse", label: "Ellipse", icon: <Circle /> },
    { tool: "polygon", label: "Polygon", icon: <Spline /> },
  ];
  return (
    <div className="flex gap-1.5">
      {items.map((i) => <Button key={i.tool} size="sm" className={cn("flex-1 px-1", tool === i.tool && "bg-hover")} aria-pressed={tool === i.tool} onClick={() => useStudio.setState({ tool: i.tool })}>{i.icon}{i.label}</Button>)}
    </div>
  );
}

function RegionSteps() {
  const { regions, measureResult, backgroundRegion } = useStudio();
  return (
    <>
      <Step n={1} title="Draw regions" done={regions.length > 0}>
        <DrawButtons />
        <Hint>{regions.length ? `${integer(regions.length)} drawn. Drag to move, pull the dots to resize.` : "Click to place polygon corners; click the first one to close it."}</Hint>
      </Step>
      <Step n={2} title="Mark the background for CTCF (optional)" done={!!backgroundRegion}>
        <div className="flex gap-2">
          <Button size="sm" className="flex-1" onClick={() => useStudio.setState({ tool: "background" })}><PenLine />{backgroundRegion ? "Redraw" : "Draw background"}</Button>
          {backgroundRegion && <Button size="sm" onClick={() => setBackground(null)}>Remove</Button>}
        </div>
        <Hint>CTCF is raw integrated density minus area times this region's mean.</Hint>
      </Step>
      <RunBar label="Measure regions" again="See results" done={!!measureResult} disabled={!regions.length} onRun={() => { if (!measureResult) void run(); useStudio.setState({ tab: "results" }); }} />
      {!regions.length && <p className="flex items-center justify-center gap-1 pb-3 text-xs text-faint"><Dot className="size-4" />Draw at least one region first.</p>}
    </>
  );
}
