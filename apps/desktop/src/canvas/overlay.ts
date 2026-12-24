/** Everything drawn above the image: lanes, bands, regions, handles and the region being drawn. */

import type { BandModel, LaneModel, Region, RegionInput } from "@workspace/shared-types";
import { bounds, handles, toScreen, type Vec, type View } from "./geometry";

export interface OverlayScene {
  view: View;
  height: number;
  lanes: LaneModel[];
  bands: BandModel[];
  showLanes: boolean;
  selectedBand: number | null;
  reference: string | null;
  regions: RegionInput[];
  selectedRegion: string | null;
  background: Region | null;
  draft: { kind: Region["kind"] | "lane" | "background"; points: Vec[] } | null;
  /** Light line work for dark pictures, dark line work for inverted blots. */
  ink: "light" | "dark";
  /** Text colour for labels that sit beside the image, on the empty stage. */
  stageInk: string;
}

const FONT = '500 11px "Geist Variable", system-ui, sans-serif';
const MONO = '500 11px "Geist Mono Variable", ui-monospace, monospace';

export function paint(ctx: CanvasRenderingContext2D, dpr: number, s: OverlayScene) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width / dpr, ctx.canvas.height / dpr);
  const line = s.ink === "light" ? "#ffffff" : "#0b0d10";
  const halo = s.ink === "light" ? "rgba(0,0,0,.65)" : "rgba(255,255,255,.75)";
  const soft = s.ink === "light" ? "rgba(255,255,255,.34)" : "rgba(11,13,16,.34)";
  if (s.showLanes) paintLanes(ctx, s, line, soft, halo);
  if (s.background) paintRegion(ctx, s.view, s.background, { line, halo, dash: [4, 3], label: "Background", active: false });
  for (const r of s.regions) paintRegion(ctx, s.view, r, { line, halo, dash: [], label: r.name ?? "", active: r.id === s.selectedRegion });
  if (s.draft) paintDraft(ctx, s, line, halo);
}

function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, color: string, halo: string, font = FONT, align: CanvasTextAlign = "left") {
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  ctx.lineWidth = 3;
  ctx.strokeStyle = halo;
  ctx.strokeText(value, x, y);
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
}

function plain(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, color: string, font: string, align: CanvasTextAlign) {
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
}

/** Two strokes, so an outline stays visible over both bright and dark pixels. */
function outline(ctx: CanvasRenderingContext2D, line: string, halo: string, width: number) {
  ctx.lineWidth = width + 1.5;
  ctx.strokeStyle = halo;
  ctx.stroke();
  ctx.lineWidth = width;
  ctx.strokeStyle = line;
  ctx.stroke();
}

function paintLanes(ctx: CanvasRenderingContext2D, s: OverlayScene, line: string, soft: string, halo: string) {
  const { view } = s;
  for (const lane of s.lanes) {
    const [x, top] = toScreen(view, [lane.x, 0]);
    const w = lane.width * view.scale;
    const h = s.height * view.scale;
    ctx.strokeStyle = soft;
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(x) + 0.5, Math.round(top) + 0.5, Math.round(w), Math.round(h));
    if (w > 14) plain(ctx, String(lane.index), x + w / 2, top - 8, s.stageInk, MONO, "center");
    if (lane.group && w > 34) plain(ctx, lane.group, x + w / 2, top + h + 17, s.stageInk, FONT, "center");
  }
  const byIndex = new Map(s.lanes.map((l) => [l.index, l]));
  s.bands.forEach((band, i) => {
    const lane = byIndex.get(band.lane);
    if (!lane) return;
    const [x, y] = toScreen(view, [lane.x, band.start]);
    const w = lane.width * view.scale;
    const h = (band.end - band.start + 1) * view.scale;
    ctx.beginPath();
    ctx.rect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
    // A band that was not detected is still measured; the dashes say it is a position, not a finding.
    ctx.setLineDash(band.detected === false ? [3, 3] : []);
    const active = i === s.selectedBand;
    outline(ctx, line, halo, active ? 2 : 1);
    ctx.setLineDash([]);
    if (active) for (const yy of [y, y + h]) dot(ctx, x + w / 2, yy, line, halo);
  });
  const first = s.lanes[0];
  if (!first) return;
  const rows = new Map(s.bands.filter((b) => b.lane === first.index).map((b) => [b.name, (b.start + b.end) / 2]));
  for (const [name, y] of rows) {
    const [edge, yy] = toScreen(view, [0, y]);
    ctx.font = FONT;
    if (edge > ctx.measureText(name).width + 16) plain(ctx, name, edge - 10, yy + 4, s.stageInk, FONT, "right");
    else text(ctx, name, toScreen(view, [first.x, 0])[0] + 5, yy - ((s.bands.find((b) => b.name === name)!.end - s.bands.find((b) => b.name === name)!.start) * view.scale) / 2 - 6, line, halo);
  }
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, line: string, halo: string) {
  ctx.beginPath();
  ctx.arc(x, y, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = line;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = halo;
  ctx.stroke();
}

function path(ctx: CanvasRenderingContext2D, view: View, region: Region) {
  const pts = (region.points as Vec[]).map((p) => toScreen(view, p));
  ctx.beginPath();
  if (region.kind === "polygon") {
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    return;
  }
  const { x0, y0, x1, y1 } = bounds(pts);
  if (region.kind === "rect") ctx.rect(x0, y0, x1 - x0, y1 - y0);
  else ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, 0, 0, Math.PI * 2);
}

function paintRegion(ctx: CanvasRenderingContext2D, view: View, region: Region, o: { line: string; halo: string; dash: number[]; label: string; active: boolean }) {
  path(ctx, view, region);
  ctx.setLineDash(o.dash);
  outline(ctx, o.line, o.halo, o.active ? 2 : 1.25);
  ctx.setLineDash([]);
  const [x, y] = toScreen(view, [bounds(region.points as Vec[]).x0, bounds(region.points as Vec[]).y0]);
  if (o.label) text(ctx, o.label, x, y - 6, o.line, o.halo);
  if (o.active) for (const h of handles(region)) dot(ctx, ...toScreen(view, h.at), o.line, o.halo);
}

function paintDraft(ctx: CanvasRenderingContext2D, s: OverlayScene, line: string, halo: string) {
  const { kind, points } = s.draft!;
  if (!points.length) return;
  if (kind === "polygon") {
    ctx.beginPath();
    points.map((p) => toScreen(s.view, p)).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    outline(ctx, line, halo, 1.25);
    for (const p of points.slice(0, -1)) dot(ctx, ...toScreen(s.view, p), line, halo);
    return;
  }
  if (points.length < 2) return;
  if (kind === "lane") {
    const [a, b] = [Math.min(points[0]![0], points[1]![0]), Math.max(points[0]![0], points[1]![0])];
    path(ctx, s.view, { kind: "rect", points: [[a, 0], [b, s.height]] });
  } else path(ctx, s.view, { kind: kind === "background" ? "rect" : kind, points: points.slice(0, 2) as [Vec, Vec] });
  ctx.setLineDash(kind === "background" ? [4, 3] : []);
  outline(ctx, line, halo, 1.25);
  ctx.setLineDash([]);
}
