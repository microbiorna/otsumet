import type {
  BandModel, ChannelHistogram, ColocalizationParams, ColocalizationResult, ImageInfo, ImmunofluorescenceParams, ImmunofluorescenceResult,
  LaneModel, MeasureResponse, Protocol, Recipe, Region, RegionInput, SegmentationParams, ThresholdResponse, WesternBlotParams, WesternBlotResult,
} from "@workspace/shared-types";
import { create } from "zustand";
import { sortLanes } from "@/canvas/geometry";
import { engine, EngineError, type Plane, type PlaneKey, type ProjectionMode } from "@/lib/engine";
import { lutForColor, type LutId } from "@/lib/luts";
import { debounce } from "@/lib/utils";
import { usePrefs } from "./prefs";

export type Mode = "western_blot" | "immunofluorescence" | "colocalization" | "measurement";
export type Tool = "select" | "pan" | "rect" | "ellipse" | "polygon" | "lane" | "background";
export type PanelTab = "guide" | "results" | "assistant" | "export";

/** How a channel looks. Lives in the interface only; no request to the engine carries it. */
export interface ChannelDisplay { visible: boolean; lut: LutId; min: number; max: number; gamma: number }

interface Snapshot { regions: RegionInput[]; lanes: LaneModel[]; bands: BandModel[] }

interface Studio {
  screen: "welcome" | "studio" | "batch";
  image: ImageInfo | null;
  opening: string | null;
  mode: Mode;
  tab: PanelTab;
  tool: Tool;
  z: number;
  t: number;
  projection: ProjectionMode;
  display: ChannelDisplay[];
  planes: (Plane | null)[];
  histograms: (ChannelHistogram | null)[];

  wb: WesternBlotParams;
  fluo: ImmunofluorescenceParams;
  coloc: ColocalizationParams;
  regions: RegionInput[];
  backgroundRegion: Region | null;

  wbResult: WesternBlotResult | null;
  fluoResult: ImmunofluorescenceResult | null;
  colocResult: ColocalizationResult | null;
  measureResult: MeasureResponse | null;
  labels: Plane | null;
  thresholds: ThresholdResponse | null;

  showMask: boolean;
  selectedCell: number | null;
  selectedRegion: string | null;
  selectedBand: number | null;
  running: boolean;
  error: string | null;
  past: Snapshot[];
  future: Snapshot[];
}

const fresh = () => ({
  tab: "guide" as PanelTab,
  tool: "select" as Tool,
  t: 0,
  planes: [] as (Plane | null)[],
  histograms: [] as (ChannelHistogram | null)[],
  wb: { band_names: [], lane_groups: [], lanes: [], bands: [] } as WesternBlotParams,
  fluo: { segmentation: {}, positivity: [] } as ImmunofluorescenceParams,
  coloc: {} as ColocalizationParams,
  regions: [] as RegionInput[],
  backgroundRegion: null as Region | null,
  wbResult: null,
  fluoResult: null,
  colocResult: null,
  measureResult: null,
  labels: null,
  thresholds: null,
  selectedCell: null,
  selectedRegion: null,
  selectedBand: null,
  running: false,
  error: null as string | null,
  past: [] as Snapshot[],
  future: [] as Snapshot[],
});

export const useStudio = create<Studio>()(() => ({
  screen: "welcome",
  image: null,
  opening: null,
  mode: "western_blot",
  projection: "slice",
  z: 0,
  display: [],
  showMask: true,
  ...fresh(),
}));

const get = useStudio.getState;
const set = useStudio.setState;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ------------------------------------------------------------------ opening images

/** What the user most likely wants to do with a file, judged from its shape. */
export function suggestMode(image: Pick<ImageInfo, "channels" | "z_slices" | "width" | "height" | "pixel_size_um">): Mode {
  if (image.channels.length > 1 || image.z_slices > 1) return "immunofluorescence";
  return image.pixel_size_um !== null && image.pixel_size_um < 5 ? "immunofluorescence" : "western_blot";
}

export function initialDisplay(image: ImageInfo, mode: Mode): ChannelDisplay[] {
  return image.channels.map((c) => ({
    visible: c.index < 6,
    // Blots with a dark background are shown the way they are published: dark bands on white.
    lut: image.channels.length === 1 ? (mode === "western_blot" && image.dark_background ? "inverted" : "gray") : lutForColor(c.color),
    min: c.display_min,
    max: c.display_max,
    gamma: 1,
  }));
}

function show(image: ImageInfo, mode: Mode) {
  const previous = get().image;
  if (previous && previous.id !== image.id) void engine.close(previous.id).catch(() => {});
  planeCache.clear();
  const nuclear = image.channels.find((c) => /dapi|hoechst|405/i.test(c.name))?.index ?? 0;
  const others = image.channels.map((c) => c.index).filter((i) => i !== nuclear);
  set({
    ...fresh(),
    screen: "studio",
    image,
    mode,
    projection: "slice",
    z: Math.floor(image.z_slices / 2),
    display: initialDisplay(image, mode),
    fluo: { nuclear_channel: nuclear, segmentation: {}, positivity: [] },
    coloc: { channel_a: others[0] ?? 0, channel_b: others[1] ?? nuclear },
  });
  void loadPlanes();
}

export async function openImage(path: string, mode?: Mode, series = 0): Promise<void> {
  set({ opening: path.split(/[\\/]/).pop() ?? path, error: null });
  try {
    const image = await engine.open(path, series);
    const chosen = mode ?? suggestMode(image);
    show(image, chosen);
    usePrefs.getState().addRecent({ path, name: image.name, mode: chosen });
  } catch (e) {
    set({ error: message(e) });
    if (e instanceof EngineError && e.status === 404) usePrefs.getState().removeRecent(path);
  } finally {
    set({ opening: null });
  }
}

export async function openDemo(kind: "western_blot" | "immunofluorescence"): Promise<void> {
  set({ opening: "demo image", error: null });
  try {
    show(await engine.demo(kind), kind);
    if (kind === "western_blot") {
      const groups = ["Control", "Control", "siRNA", "siRNA", "Drug 1x", "Drug 1x", "Drug 3x", "Drug 3x"];
      set({ wb: { band_names: ["Target", "GAPDH"], reference_band: "GAPDH", lane_groups: groups, control_group: "Control", lanes: [], bands: [] } });
    }
  } catch (e) {
    set({ error: message(e) });
  } finally {
    set({ opening: null });
  }
}

export const goHome = () => set({ screen: "welcome", error: null });
export const openBatch = () => set({ screen: "batch", error: null });
export const dismissError = () => set({ error: null });

export async function setPixelSize(um: number | null): Promise<void> {
  const { image } = get();
  if (!image) return;
  set({ image: await engine.calibrate(image.id, um) });
  rerun();
}

// ------------------------------------------------------------------ planes and display

const planeCache = new Map<string, Plane>();
let loading: AbortController | null = null;

export async function loadPlanes(): Promise<void> {
  const { image, z, t, projection } = get();
  if (!image) return;
  loading?.abort();
  const control = (loading = new AbortController());
  const load = async (c: number): Promise<Plane> => {
    const key: PlaneKey = { c, z: projection === "slice" ? z : 0, t, projection };
    const id = `${image.id}:${JSON.stringify(key)}`;
    const hit = planeCache.get(id);
    if (hit) return hit;
    const plane = await engine.plane(image.id, key, control.signal);
    planeCache.set(id, plane);
    if (planeCache.size > 48) planeCache.delete(planeCache.keys().next().value!);
    return plane;
  };
  try {
    const indices = image.channels.map((c) => c.index);
    const planes = await Promise.all(indices.map(load));
    if (control.signal.aborted) return;
    set({ planes });
    const histograms = await Promise.all(indices.map((c) => engine.histogram(image.id, { c, z: projection === "slice" ? z : 0, t, projection }, control.signal)));
    if (!control.signal.aborted) set({ histograms });
  } catch (e) {
    if (!control.signal.aborted) set({ error: message(e) });
  }
}

export function setPlane(next: Partial<Pick<Studio, "z" | "t" | "projection">>) {
  const s = get();
  if (!s.image) return;
  const z = Math.min(Math.max(next.z ?? s.z, 0), s.image.z_slices - 1);
  const t = Math.min(Math.max(next.t ?? s.t, 0), s.image.time_points - 1);
  const projection = next.projection ?? s.projection;
  if (z === s.z && t === s.t && projection === s.projection) return;
  const rescale = projection !== s.projection && (projection === "sum" || s.projection === "sum");
  // A sum projection has a different value range, so its contrast has to be found again.
  set({ z, t, projection, ...(rescale ? { display: s.display.map((d, i) => ({ ...d, ...autoRange(s, i, projection) })) } : {}) });
  void loadPlanes();
  rerun();
}

function autoRange(s: Studio, i: number, projection: ProjectionMode) {
  const c = s.image!.channels[i]!;
  const k = projection === "sum" ? s.image!.z_slices : 1;
  return { min: c.display_min * k, max: c.display_max * k * (projection === "sum" ? 0.6 : 1) };
}

export const setDisplay = (i: number, patch: Partial<ChannelDisplay>) => set((s) => ({ display: s.display.map((d, k) => (k === i ? { ...d, ...patch } : d)) }));
export const resetDisplay = (i: number) => set((s) => ({ display: s.display.map((d, k) => (k === i ? { ...d, ...autoRange(s, i, s.projection), gamma: 1 } : d)) }));

export function toggleChannel(i: number, solo = false) {
  set((s) => {
    if (!s.display[i]) return s;
    if (!solo) return { display: s.display.map((d, k) => (k === i ? { ...d, visible: !d.visible } : d)) };
    const alone = s.display.every((d, k) => d.visible === (k === i));
    return { display: s.display.map((d, k) => ({ ...d, visible: alone || k === i })) };
  });
}

// ------------------------------------------------------------------ running analyses

let ticket = 0;

/** Runs the current mode. Only the newest request may write results, so fast edits never show stale numbers. */
export async function run(): Promise<void> {
  const { image, mode, z, t, projection, wb, fluo, coloc, regions, backgroundRegion } = get();
  if (!image) return;
  const mine = ++ticket;
  set({ running: true, error: null });
  const plane = { z, t, projection };
  try {
    if (mode === "western_blot") {
      const wbResult = await engine.westernBlot(image.id, wb);
      if (mine !== ticket) return;
      set({ wbResult, wb: wbResult.params });
    } else if (mode === "immunofluorescence") {
      const fluoResult = await engine.immunofluorescence(image.id, { ...fluo, ...plane, background_roi: backgroundRegion });
      if (mine !== ticket) return;
      const labels = fluoResult.count ? await engine.labels(fluoResult.analysis_id) : null;
      if (mine !== ticket) return;
      set((s) => ({ fluoResult, labels, selectedCell: s.selectedCell && s.selectedCell <= fluoResult.count ? s.selectedCell : null }));
    } else if (mode === "colocalization") {
      const roi = regions.find((r) => r.id === get().selectedRegion) ?? null;
      const colocResult = await engine.colocalization(image.id, { ...coloc, ...plane, roi: roi && { kind: roi.kind, points: roi.points } });
      if (mine !== ticket) return;
      set({ colocResult });
    } else if (regions.length) {
      const measureResult = await engine.measure(image.id, { regions, ...plane, background_region: backgroundRegion });
      if (mine !== ticket) return;
      set({ measureResult });
    } else set({ measureResult: null });
  } catch (e) {
    if (mine === ticket) set({ error: message(e) });
  } finally {
    if (mine === ticket) set({ running: false });
  }
}

const later = debounce(() => void run(), 160);

/** Repeats the analysis after an edit, but only once the user has asked for it the first time. */
export function rerun() {
  const s = get();
  const started = { western_blot: s.wbResult, immunofluorescence: s.fluoResult, colocalization: s.colocResult, measurement: s.regions.length || s.measureResult }[s.mode];
  if (started) later();
}

export function setMode(mode: Mode) {
  ticket++;
  set({ mode, tool: "select", running: false, error: null, tab: get().tab === "results" ? "results" : "guide" });
  if (mode === "measurement") rerun();
}

export function patchWb(patch: Partial<WesternBlotParams>) {
  set((s) => ({ wb: { ...s.wb, ...patch } }));
  rerun();
}
export function patchFluo(patch: Partial<ImmunofluorescenceParams>) {
  set((s) => ({ fluo: { ...s.fluo, ...patch } }));
  rerun();
}
export const patchSegmentation = (patch: Partial<SegmentationParams>) => patchFluo({ segmentation: { ...get().fluo.segmentation, ...patch } });
export function patchColoc(patch: Partial<ColocalizationParams>) {
  set((s) => ({ coloc: { ...s.coloc, ...patch } }));
  rerun();
}

/** Forgets the current lanes and bands and detects them again with the current settings. */
export async function detectAgain(): Promise<void> {
  const { wb } = get();
  const names = [...new Map((wb.bands ?? []).map((b) => [b.name, b.position] as const))].sort((a, b) => a[1] - b[1]).map(([n]) => n);
  const groups = (wb.lanes ?? []).map((l) => l.group ?? "");
  remember();
  set({ wb: { ...wb, lanes: [], bands: [], band_names: names.length ? names : (wb.band_names ?? []), lane_groups: groups.some(Boolean) ? groups : (wb.lane_groups ?? []) }, selectedBand: null });
  await run();
}

export async function loadThresholds(): Promise<void> {
  const { image, fluo, z, t, projection } = get();
  if (!image) return;
  const seg = fluo.segmentation ?? {};
  try {
    set({ thresholds: await engine.threshold(image.id, { channel: fluo.nuclear_channel ?? 0, z, t, projection, method: seg.method ?? "Otsu", histogram: seg.histogram ?? "256" }) });
  } catch {
    set({ thresholds: null });
  }
}

// ------------------------------------------------------------------ editing, with undo

const snapshot = (): Snapshot => {
  const s = get();
  return { regions: s.regions, lanes: s.wb.lanes ?? [], bands: s.wb.bands ?? [] };
};
const restore = (shot: Snapshot) => {
  set((s) => ({ regions: shot.regions, wb: { ...s.wb, lanes: shot.lanes, bands: shot.bands }, selectedRegion: null, selectedBand: null }));
  rerun();
};

/** Call once before an edit, or at the start of a drag. */
export const remember = () => set((s) => ({ past: [...s.past.slice(-49), snapshot()], future: [] }));

export function undo() {
  const { past, future } = get();
  const last = past.at(-1);
  if (!last) return;
  const now = snapshot();
  restore(last);
  set({ past: past.slice(0, -1), future: [now, ...future] });
}
export function redo() {
  const { past, future } = get();
  const next = future[0];
  if (!next) return;
  const now = snapshot();
  restore(next);
  set({ past: [...past, now], future: future.slice(1) });
}

export function addRegion(region: Region): string {
  remember();
  const { regions } = get();
  const used = new Set(regions.map((r) => r.name));
  let n = regions.length + 1;
  while (used.has(`Region ${n}`)) n++;
  const id = crypto.randomUUID();
  set({ regions: [...regions, { ...region, id, name: `Region ${n}` }], selectedRegion: id, tool: "select" });
  rerun();
  return id;
}
export function updateRegion(id: string, region: Partial<RegionInput>) {
  set((s) => ({ regions: s.regions.map((r) => (r.id === id ? { ...r, ...region } : r)) }));
  rerun();
}
export function removeRegion(id: string) {
  remember();
  set((s) => ({ regions: s.regions.filter((r) => r.id !== id), selectedRegion: null, measureResult: s.regions.length > 1 ? s.measureResult : null }));
  rerun();
}
export function setBackground(region: Region | null) {
  set({ backgroundRegion: region, tool: "select" });
  rerun();
}

export function setLanes(lanes: LaneModel[], bands: BandModel[]) {
  set((s) => ({ wb: { ...s.wb, lanes, bands } }));
  rerun();
}

/** A lane drawn by hand gets a band in every row that already exists, at that row's usual place. */
export function addLane(x: number, width: number) {
  remember();
  const { lanes = [], bands = [], ...wb } = get().wb;
  const index = Math.max(0, ...lanes.map((l) => l.index)) + 1;
  const rows = [...new Set(bands.map((b) => b.name))].map((name) => {
    const row = bands.filter((b) => b.name === name).sort((a, b) => a.position - b.position);
    const middle = row[Math.floor(row.length / 2)]!;
    return { ...middle, lane: index };
  });
  set({ wb: { ...wb, ...sortLanes([...lanes, { index, x: Math.round(x), width: Math.max(4, Math.round(width)), group: "", label: "" }], [...bands, ...rows]) }, tool: "select" });
  rerun();
}

export function removeSelected() {
  const s = get();
  if (s.mode === "western_blot" && s.selectedBand !== null) {
    remember();
    set({ wb: { ...s.wb, bands: (s.wb.bands ?? []).filter((_, i) => i !== s.selectedBand) }, selectedBand: null });
    rerun();
  } else if (s.selectedRegion) removeRegion(s.selectedRegion);
}

export function removeLane(index: number) {
  remember();
  const { lanes = [], bands = [], ...wb } = get().wb;
  set({ wb: { ...wb, ...sortLanes(lanes.filter((l) => l.index !== index), bands.filter((b) => b.lane !== index)) }, selectedBand: null });
  rerun();
}

export function renameRow(from: string, to: string) {
  const { wb } = get();
  const name = to.trim();
  const bands = wb.bands ?? [];
  if (!name || name === from || bands.some((b) => b.name === name)) return;
  patchWb({ bands: bands.map((b) => (b.name === from ? { ...b, name } : b)), reference_band: wb.reference_band === from ? name : wb.reference_band });
}

export function setGroup(lanes: number[], group: string) {
  const { wb } = get();
  const next = (wb.lanes ?? []).map((l) => (lanes.includes(l.index) ? { ...l, group } : l));
  const groups = new Set(next.map((l) => l.group).filter(Boolean));
  const control = wb.control_group && groups.has(wb.control_group) ? wb.control_group : ([...groups][0] ?? null);
  patchWb({ lanes: next, lane_groups: next.map((l) => l.group ?? ""), control_group: control });
}

// ------------------------------------------------------------------ recipes and protocols

/** Applies an approved assistant recipe or a loaded protocol, then runs it. */
export async function applyRecipe(recipe: Recipe | Protocol): Promise<void> {
  const kind = recipe.kind;
  if (!kind) return;
  setMode(kind);
  if (kind === "western_blot") set({ wb: { ...recipe.western_blot, lanes: recipe.western_blot?.lanes ?? [], bands: recipe.western_blot?.bands ?? [] }, selectedBand: null });
  else {
    const p = kind === "immunofluorescence" ? recipe.immunofluorescence : recipe.colocalization;
    if (kind === "immunofluorescence") set({ fluo: { ...recipe.immunofluorescence } });
    else set({ coloc: { ...recipe.colocalization } });
    set({ z: p?.projection === "slice" || !p?.projection ? (p?.z ?? get().z) : get().z, projection: p?.projection ?? "slice" });
    await loadPlanes();
  }
  set({ tab: "results" });
  await run();
}

/** The current settings as a protocol that can be saved and run on other images. */
export function currentProtocol(name: string): Protocol | null {
  const { mode, wb, fluo, coloc, z, t, projection } = get();
  const plane = { z, t, projection };
  if (mode === "western_blot") return { schema_version: 1, name, kind: mode, western_blot: wb };
  if (mode === "immunofluorescence") return { schema_version: 1, name, kind: mode, immunofluorescence: { ...fluo, ...plane } };
  if (mode === "colocalization") return { schema_version: 1, name, kind: mode, colocalization: { ...coloc, ...plane } };
  return null;
}

export const currentAnalysisId = (s: Studio) =>
  ({ western_blot: s.wbResult, immunofluorescence: s.fluoResult, colocalization: s.colocResult, measurement: s.measureResult })[s.mode]?.analysis_id ?? null;
