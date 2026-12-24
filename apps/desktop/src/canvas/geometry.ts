/** View transforms and hit testing. Pure functions; image coordinates have pixel (0,0) spanning 0..1. */

import type { BandModel, LaneModel, Region } from "@workspace/shared-types";
import { clamp } from "@/lib/utils";

export interface View { x: number; y: number; scale: number }
export interface Size { width: number; height: number }
export type Vec = [number, number];

export const MIN_SCALE = 0.02;
export const MAX_SCALE = 64;

export const toScreen = (v: View, [x, y]: Vec): Vec => [x * v.scale + v.x, y * v.scale + v.y];
export const toImage = (v: View, [x, y]: Vec): Vec => [(x - v.x) / v.scale, (y - v.y) / v.scale];

/** Zooms so that the image point under ``anchor`` stays under it. */
export function zoomAt(v: View, anchor: Vec, factor: number): View {
  const scale = clamp(v.scale * factor, MIN_SCALE, MAX_SCALE);
  const k = scale / v.scale;
  return { scale, x: anchor[0] - (anchor[0] - v.x) * k, y: anchor[1] - (anchor[1] - v.y) * k };
}

export function fitView(image: Size, stage: Size, margin = 28): View {
  const scale = clamp(Math.min((stage.width - 2 * margin) / image.width, (stage.height - 2 * margin) / image.height), MIN_SCALE, MAX_SCALE);
  return { scale, x: (stage.width - image.width * scale) / 2, y: (stage.height - image.height * scale) / 2 };
}

/** Keeps a corner of the image reachable, so it can never be lost off-screen. */
export function keepVisible(v: View, image: Size, stage: Size, reach = 60): View {
  return {
    scale: v.scale,
    x: clamp(v.x, reach - image.width * v.scale, stage.width - reach),
    y: clamp(v.y, reach - image.height * v.scale, stage.height - reach),
  };
}

export type Handle = "nw" | "ne" | "se" | "sw" | "n" | "s" | "e" | "w" | number;

export const bounds = (points: Vec[]) => {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
};

/** Drag handles of a region: box corners, or the vertices of a polygon. */
export function handles(region: Region): { id: Handle; at: Vec }[] {
  const pts = region.points as Vec[];
  if (region.kind === "polygon") return pts.map((at, id) => ({ id, at }));
  const { x0, y0, x1, y1 } = bounds(pts);
  return [{ id: "nw", at: [x0, y0] }, { id: "ne", at: [x1, y0] }, { id: "se", at: [x1, y1] }, { id: "sw", at: [x0, y1] }];
}

export function contains(region: Region, [x, y]: Vec): boolean {
  const pts = region.points as Vec[];
  const { x0, y0, x1, y1 } = bounds(pts);
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  if (region.kind === "rect") return true;
  if (region.kind === "ellipse") return ((x - (x0 + x1) / 2) / ((x1 - x0) / 2)) ** 2 + ((y - (y0 + y1) / 2) / ((y1 - y0) / 2)) ** 2 <= 1;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[i]!;
    const [bx, by] = pts[j]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

export const move = (region: Region, dx: number, dy: number): Region => ({ ...region, points: region.points.map(([x, y]) => [x + dx, y + dy]) });

export function dragHandle(region: Region, handle: Handle, to: Vec): Region {
  if (typeof handle === "number") return { ...region, points: region.points.map((p, i) => (i === handle ? to : p)) };
  const b = bounds(region.points as Vec[]);
  if (handle.includes("w")) b.x0 = to[0];
  if (handle.includes("e")) b.x1 = to[0];
  if (handle.includes("n")) b.y0 = to[1];
  if (handle.includes("s")) b.y1 = to[1];
  return { ...region, points: [[b.x0, b.y0], [b.x1, b.y1]] };
}

/** Snaps corners to pixel edges, orders them, and refuses regions too small to be intended. */
export function finishBox(a: Vec, b: Vec, image: Size): [Vec, Vec] | null {
  const x0 = clamp(Math.round(Math.min(a[0], b[0])), 0, image.width);
  const y0 = clamp(Math.round(Math.min(a[1], b[1])), 0, image.height);
  const x1 = clamp(Math.round(Math.max(a[0], b[0])), 0, image.width);
  const y1 = clamp(Math.round(Math.max(a[1], b[1])), 0, image.height);
  return x1 - x0 >= 2 && y1 - y0 >= 2 ? [[x0, y0], [x1, y1]] : null;
}

// ------------------------------------------------------------------ lanes and bands

export type LaneHit =
  | { part: "lane"; lane: number }
  | { part: "lane-left" | "lane-right"; lane: number }
  | { part: "band" | "band-start" | "band-end"; lane: number; band: number };

/** What lies under the pointer in a blot. ``slop`` is the grab distance in image pixels. */
export function hitLanes(lanes: LaneModel[], bands: BandModel[], [x, y]: Vec, slop: number): LaneHit | null {
  for (const lane of lanes) {
    if (x < lane.x - slop || x > lane.x + lane.width + slop) continue;
    const inside = x >= lane.x && x <= lane.x + lane.width;
    for (let i = 0; inside && i < bands.length; i++) {
      const b = bands[i]!;
      if (b.lane !== lane.index) continue;
      if (Math.abs(y - b.start) <= slop) return { part: "band-start", lane: lane.index, band: i };
      if (Math.abs(y - b.end - 1) <= slop) return { part: "band-end", lane: lane.index, band: i };
    }
    if (Math.abs(x - lane.x) <= slop) return { part: "lane-left", lane: lane.index };
    if (Math.abs(x - lane.x - lane.width) <= slop) return { part: "lane-right", lane: lane.index };
    if (!inside) continue;
    const band = bands.findIndex((b) => b.lane === lane.index && y > b.start && y < b.end);
    return band >= 0 ? { part: "band", lane: lane.index, band } : { part: "lane", lane: lane.index };
  }
  return null;
}

/** Renumbers lanes left to right and keeps every band attached to its lane. */
export function sortLanes(lanes: LaneModel[], bands: BandModel[]): { lanes: LaneModel[]; bands: BandModel[] } {
  const ordered = [...lanes].sort((a, b) => a.x - b.x);
  const map = new Map(ordered.map((l, i) => [l.index, i + 1]));
  return {
    lanes: ordered.map((l, i) => ({ ...l, index: i + 1 })),
    bands: bands.filter((b) => map.has(b.lane)).map((b) => ({ ...b, lane: map.get(b.lane)! })),
  };
}
