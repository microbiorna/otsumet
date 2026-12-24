import type { ImageInfo } from "@workspace/shared-types";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });

const requests: { path: string; method: string; body: string }[] = [];
const { useStudio, setDisplay, resetDisplay, toggleChannel, run, addRegion, removeSelected, undo, redo, renameRow, setGroup, suggestMode, initialDisplay, currentProtocol, addLane } = await import("./studio");
vi.mock("@/lib/engine", async (original) => {
  const real = await original<typeof import("@/lib/engine")>();
  const record = (method: string) => (id: string, body: unknown) => {
    requests.push({ method, path: id, body: JSON.stringify(body) });
    return Promise.resolve({ analysis_id: "a", results: [], params: body, count: 0, summary: [], cells: [], rows: [], profiles: [], warnings: [] });
  };
  return { ...real, engine: { ...real.engine, measure: record("measure"), westernBlot: record("westernBlot"), immunofluorescence: record("immunofluorescence"), colocalization: record("colocalization") } };
});

const channel = (index: number, name: string, color: string) => ({ index, name, color, min: 0, max: 60000, display_min: 100, display_max: 9000 });
const image = {
  id: "img", name: "x.tif", path: null, format: "TIFF", sha256: "", width: 512, height: 512, channels: [channel(0, "DAPI", "#3b82ff"), channel(1, "GFP", "#22e36b")], z_slices: 5, time_points: 1,
  bit_depth: 16, dtype: "uint16", pixel_size_um: 0.2, z_step_um: null, series: 0, series_names: [], lossy: false, dark_background: true, warnings: [],
} satisfies ImageInfo;

beforeEach(() => {
  requests.length = 0;
  useStudio.setState({ screen: "studio", image, mode: "measurement", display: initialDisplay(image, "measurement"), z: 2, regions: [], selectedRegion: null, past: [], future: [], wb: { lanes: [], bands: [] }, selectedBand: null });
});

describe("display settings stay in the interface", () => {
  it("are absent from every analysis request", async () => {
    addRegion({ kind: "rect", points: [[1, 1], [9, 9]] });
    for (const mode of ["measurement", "western_blot", "immunofluorescence", "colocalization"] as const) {
      useStudio.setState({ mode });
      await run();
      const before = requests.pop()!;
      setDisplay(0, { min: 5000, max: 5001, gamma: 0.3, lut: "fire", visible: false });
      await run();
      expect(requests.pop()).toEqual(before);
      expect(before.body).not.toMatch(/gamma|lut|visible|display|contrast/i);
    }
  });
  it("can be reset, toggled and soloed", () => {
    setDisplay(1, { min: 1, gamma: 2 });
    resetDisplay(1);
    expect(useStudio.getState().display[1]).toMatchObject({ min: 100, max: 9000, gamma: 1 });
    toggleChannel(0);
    expect(useStudio.getState().display.map((d) => d.visible)).toEqual([false, true]);
    toggleChannel(0, true);
    expect(useStudio.getState().display.map((d) => d.visible)).toEqual([true, false]);
    toggleChannel(0, true);
    expect(useStudio.getState().display.map((d) => d.visible)).toEqual([true, true]);
  });
});

describe("editing", () => {
  it("undoes and redoes regions", () => {
    addRegion({ kind: "rect", points: [[1, 1], [9, 9]] });
    addRegion({ kind: "ellipse", points: [[1, 1], [9, 9]] });
    expect(useStudio.getState().regions.map((r) => r.name)).toEqual(["Region 1", "Region 2"]);
    removeSelected();
    expect(useStudio.getState().regions).toHaveLength(1);
    undo();
    expect(useStudio.getState().regions).toHaveLength(2);
    undo();
    undo();
    expect(useStudio.getState().regions).toHaveLength(0);
    redo();
    expect(useStudio.getState().regions).toHaveLength(1);
  });
  it("keeps the loading control when its row is renamed", () => {
    useStudio.setState({ mode: "western_blot", wb: { lanes: [{ index: 1, x: 0, width: 9 }], bands: [{ lane: 1, name: "Band 2", start: 1, end: 9, position: 5 }], reference_band: "Band 2" } });
    renameRow("Band 2", "GAPDH");
    expect(useStudio.getState().wb).toMatchObject({ reference_band: "GAPDH", bands: [{ name: "GAPDH" }] });
  });
  it("moves the control group along when its last lane is reassigned", () => {
    useStudio.setState({ mode: "western_blot", wb: { lanes: [{ index: 1, x: 0, width: 9, group: "WT" }, { index: 2, x: 20, width: 9, group: "KO" }], bands: [], control_group: "WT" } });
    setGroup([1], "KO");
    expect(useStudio.getState().wb.control_group).toBe("KO");
  });
  it("gives a hand-drawn lane the band rows of its neighbours", () => {
    useStudio.setState({ mode: "western_blot", wb: { lanes: [{ index: 1, x: 50, width: 10 }], bands: [{ lane: 1, name: "A", start: 10, end: 20, position: 15 }] } });
    addLane(5, 10);
    const { lanes, bands } = useStudio.getState().wb;
    expect(lanes!.map((l) => l.x)).toEqual([5, 50]);
    expect(bands!.map((b) => [b.lane, b.start]).sort()).toEqual([[1, 10], [2, 10]]);
  });
});

it("guesses the workflow from the image", () => {
  expect(suggestMode(image)).toBe("immunofluorescence");
  const blot = { ...image, channels: [image.channels[0]!], z_slices: 1, pixel_size_um: null };
  expect(suggestMode(blot)).toBe("western_blot");
  expect(initialDisplay(blot, "western_blot")[0]!.lut).toBe("inverted");
});

it("saves the visible plane with a protocol", () => {
  useStudio.setState({ mode: "immunofluorescence", z: 3, projection: "max" });
  expect(currentProtocol("p")).toMatchObject({ kind: "immunofluorescence", immunofluorescence: { z: 3, projection: "max" } });
  useStudio.setState({ mode: "measurement" });
  expect(currentProtocol("p")).toBeNull();
});
