import { describe, expect, it } from "vitest";
import { contains, dragHandle, finishBox, fitView, handles, hitLanes, keepVisible, MAX_SCALE, move, sortLanes, toImage, toScreen, zoomAt } from "./geometry";
import { decimate } from "./renderer";

const lanes = [{ index: 1, x: 10, width: 20 }, { index: 2, x: 50, width: 20 }];
const bands = [{ lane: 1, name: "A", start: 100, end: 120, position: 110 }, { lane: 2, name: "A", start: 101, end: 121, position: 111 }];

describe("view", () => {
  const view = { x: 13, y: -7, scale: 1.7 };
  it("maps back and forth exactly", () => {
    const [x, y] = toImage(view, toScreen(view, [123.5, 77.25]));
    expect(x).toBeCloseTo(123.5, 10);
    expect(y).toBeCloseTo(77.25, 10);
  });
  it("keeps the point under the cursor while zooming", () => {
    const anchor: [number, number] = [400, 220];
    const before = toImage(view, anchor);
    const after = toImage(zoomAt(view, anchor, 3.1), anchor);
    expect(after[0]).toBeCloseTo(before[0], 9);
    expect(after[1]).toBeCloseTo(before[1], 9);
    expect(zoomAt(view, anchor, 1e9).scale).toBe(MAX_SCALE);
  });
  it("fits and centres", () => {
    const v = fitView({ width: 1000, height: 500 }, { width: 1056, height: 900 });
    expect(v.scale).toBe(1);
    expect(v.y).toBe(200);
  });
  it("never lets the image leave the stage", () => {
    const v = keepVisible({ x: 9999, y: -9999, scale: 1 }, { width: 100, height: 100 }, { width: 800, height: 600 });
    expect(v).toEqual({ x: 740, y: -40, scale: 1 });
  });
});

describe("regions", () => {
  const rect = { kind: "rect" as const, points: [[10, 10], [30, 20]] as [number, number][] };
  it("tests containment by shape", () => {
    expect(contains(rect, [11, 11])).toBe(true);
    expect(contains({ ...rect, kind: "ellipse" }, [11, 11])).toBe(false);
    const l = { kind: "polygon" as const, points: [[0, 0], [10, 0], [10, 2], [2, 2], [2, 10], [0, 10]] as [number, number][] };
    expect(contains(l, [1, 9])).toBe(true);
    expect(contains(l, [8, 8])).toBe(false);
  });
  it("moves and resizes", () => {
    expect(move(rect, 5, -1).points).toEqual([[15, 9], [35, 19]]);
    expect(dragHandle(rect, "se", [50, 60]).points).toEqual([[10, 10], [50, 60]]);
    expect(handles(rect)).toHaveLength(4);
  });
  it("snaps to whole pixels and rejects slips of the hand", () => {
    expect(finishBox([30.4, 20.6], [9.8, 10.2], { width: 100, height: 15 })).toEqual([[10, 10], [30, 15]]);
    expect(finishBox([5, 5], [5.6, 40], { width: 100, height: 100 })).toBeNull();
  });
});

describe("lanes", () => {
  it("prefers band edges over the lane behind them", () => {
    expect(hitLanes(lanes, bands, [20, 101], 3)).toEqual({ part: "band-start", lane: 1, band: 0 });
    expect(hitLanes(lanes, bands, [20, 110], 3)).toEqual({ part: "band", lane: 1, band: 0 });
    expect(hitLanes(lanes, bands, [20, 30], 3)).toEqual({ part: "lane", lane: 1 });
    expect(hitLanes(lanes, bands, [71, 30], 3)).toEqual({ part: "lane-right", lane: 2 });
    expect(hitLanes(lanes, bands, [40, 30], 3)).toBeNull();
  });
  it("renumbers left to right without losing bands", () => {
    const out = sortLanes([{ index: 1, x: 90, width: 20 }, { index: 2, x: 50, width: 20 }], bands);
    expect(out.lanes.map((l) => [l.index, l.x])).toEqual([[1, 50], [2, 90]]);
    expect(out.bands.map((b) => [b.lane, b.start])).toEqual([[2, 100], [1, 101]]);
  });
});

it("decimates only for display, by picking stored pixels", () => {
  const src = Float32Array.from({ length: 36 }, (_, i) => i);
  expect(decimate(src, 6, 6, 1).data).toBe(src);
  expect([...decimate(src, 6, 6, 3).data]).toEqual([0, 3, 18, 21]);
});
