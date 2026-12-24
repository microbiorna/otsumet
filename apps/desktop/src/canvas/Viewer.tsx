import type { Region } from "@workspace/shared-types";
import { useEffect, useRef, useState } from "react";
import { gray, scaleBar, zoomLabel } from "@/lib/format";
import { LUTS } from "@/lib/luts";
import { hasCommand } from "@/lib/platform";
import { cn } from "@/lib/utils";
import { addLane, addRegion, remember, setBackground, setLanes, updateRegion, useStudio, type Tool } from "@/state/studio";
import { contains, dragHandle, finishBox, handles, hitLanes, move, sortLanes, toImage, toScreen, type Handle, type LaneHit, type Vec } from "./geometry";
import { paint, type OverlayScene } from "./overlay";
import { MAX_CHANNELS, Renderer } from "./renderer";
import { camera } from "./view-store";

type Drag =
  | { kind: "pan"; last: Vec; moved: boolean }
  | { kind: "draw"; tool: Exclude<Tool, "select" | "pan" | "polygon">; from: Vec }
  | { kind: "region"; id: string; from: Vec; start: Region; handle: Handle | null; saved: boolean }
  | { kind: "lane"; hit: LaneHit; from: Vec; lanes: OverlayScene["lanes"]; bands: OverlayScene["bands"]; saved: boolean };

const CURSORS: Record<Tool, string> = { select: "default", pan: "grab", rect: "crosshair", ellipse: "crosshair", polygon: "crosshair", lane: "crosshair", background: "crosshair" };

/** ``rgb()`` or hex from a CSS variable, as 0..1 components. */
function cssColor(name: string): [number, number, number] {
  const probe = document.createElement("canvas").getContext("2d")!;
  probe.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#000";
  const hex = probe.fillStyle as string;
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
}

export function Viewer() {
  const root = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const hud = { position: useRef<HTMLSpanElement>(null), values: useRef<HTMLDivElement>(null), zoom: useRef<HTMLButtonElement>(null), bar: useRef<HTMLDivElement>(null), barLabel: useRef<HTMLSpanElement>(null) };
  const [failure, setFailure] = useState<string | null>(null);
  const image = useStudio((s) => s.image);
  const channels = image?.channels;
  const visible = useStudio((s) => s.display.map((d, i) => (d.visible ? i : -1)).filter((i) => i >= 0).join(","));

  useEffect(() => {
    const host = root.current!;
    const lines = overlay.current!;
    const ctx = lines.getContext("2d")!;
    // Created here rather than in JSX: a context lost on unmount must not be handed to the next mount.
    const surface = document.createElement("canvas");
    surface.className = "absolute inset-0 size-full";
    surface.setAttribute("aria-hidden", "true");
    host.prepend(surface);
    let renderer: Renderer;
    try {
      renderer = new Renderer(surface);
    } catch (e) {
      setFailure(e instanceof Error ? e.message : String(e));
      surface.remove();
      return;
    }

    let dpr = 1;
    let queued = 0;
    const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    let stage = cssColor("--stage");
    let stageInk = css("--text");
    let drag: Drag | null = null;
    let draft: OverlayScene["draft"] = null;
    let space = false;
    let pointer: Vec | null = null;

    const effectiveTool = (): Tool => (space ? "pan" : useStudio.getState().tool);

    const draw = () => {
      queued = 0;
      const s = useStudio.getState();
      if (!s.image) return;
      const shown = s.display.map((d, i) => ({ d, i, plane: s.planes[i] })).filter((x) => x.d.visible && x.plane).slice(0, MAX_CHANNELS);
      renderer.setPlanes(shown.map((x) => x.plane!));
      const cells = s.mode === "immunofluorescence" && s.showMask;
      renderer.setLabels(cells ? s.labels : null);
      renderer.draw(camera.view, dpr, shown.map((x) => x.d), { show: cells, selected: s.selectedCell }, stage);
      const inverted = shown.length === 1 && shown[0]!.d.lut === "inverted";
      paint(ctx, dpr, {
        view: camera.view, height: s.image.height, lanes: s.wb.lanes ?? [], bands: s.wb.bands ?? [], showLanes: s.mode === "western_blot" && s.showMask,
        selectedBand: s.selectedBand, reference: s.wb.reference_band ?? null, regions: s.regions, selectedRegion: s.selectedRegion,
        background: s.backgroundRegion, draft, ink: inverted ? "dark" : "light", stageInk,
      });
      const { scale } = camera.view;
      const bar = scaleBar(scale, s.image.pixel_size_um);
      hud.zoom.current!.textContent = zoomLabel(scale);
      hud.bar.current!.style.width = `${bar.px}px`;
      hud.barLabel.current!.textContent = bar.label;
    };
    const invalidate = () => {
      queued ||= requestAnimationFrame(draw);
    };

    const readout = () => {
      const s = useStudio.getState();
      const at = pointer && toImage(camera.view, pointer);
      const x = at ? Math.floor(at[0]) : -1;
      const y = at ? Math.floor(at[1]) : -1;
      const inside = !!s.image && x >= 0 && y >= 0 && x < s.image.width && y < s.image.height;
      hud.position.current!.textContent = inside ? `${String(x).padStart(4)}, ${String(y).padStart(4)}` : "   –,    –";
      hud.values.current!.querySelectorAll<HTMLElement>("[data-channel]").forEach((el) => {
        const plane = s.planes[Number(el.dataset.channel)];
        // The stored value, straight from the array the engine sent. No display setting is involved.
        el.textContent = inside && plane ? gray(plane.data[y * plane.width + x]!).padStart(5) : "    –";
      });
    };

    const resize = new ResizeObserver(() => {
      const r = host.getBoundingClientRect();
      dpr = window.devicePixelRatio || 1;
      for (const c of [surface, lines]) {
        c.width = Math.max(1, Math.round(r.width * dpr));
        c.height = Math.max(1, Math.round(r.height * dpr));
      }
      camera.setStage({ width: r.width, height: r.height });
      draw();
    });
    resize.observe(host);
    // Moving the window between a Retina and a standard screen changes the ratio without resizing the element.
    let ratio = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    const onRatio = () => {
      ratio.removeEventListener("change", onRatio);
      ratio = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      ratio.addEventListener("change", onRatio);
      resize.unobserve(host);
      resize.observe(host);
    };
    ratio.addEventListener("change", onRatio);
    const theme = new MutationObserver(() => {
      stage = cssColor("--stage");
      stageInk = css("--text");
      invalidate();
    });
    theme.observe(document.documentElement, { attributeFilter: ["data-theme"] });

    camera.onChange = () => {
      invalidate();
      readout();
    };
    const unsubscribe = useStudio.subscribe((s, old) => {
      if (s.image && s.image.id !== old.image?.id) camera.setImage(s.image);
      if (s.fluoResult !== old.fluoResult) {
        const summary = s.fluoResult?.summary.find((c) => c.positivity_cutoff !== null);
        renderer.setClasses([0, ...(s.fluoResult?.cells ?? []).map((c) => (summary ? (c.channels[String(summary.channel)]?.positive ? 2 : 1) : 0))]);
      }
      host.style.cursor = CURSORS[space ? "pan" : s.tool];
      invalidate();
      if (s.planes !== old.planes) readout();
    });
    const first = useStudio.getState().image;
    if (first) camera.setImage(first);

    // ---------------------------------------------------------------- pointer

    const local = (e: PointerEvent | WheelEvent | MouseEvent): Vec => {
      const r = host.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const slop = () => 6 / camera.view.scale;

    const pick = (at: Vec): Drag | null => {
      const s = useStudio.getState();
      const point = toImage(camera.view, at);
      const active = s.regions.find((r) => r.id === s.selectedRegion);
      if (active) {
        const near = handles(active).find((h) => Math.hypot(...(toScreen(camera.view, h.at).map((v, i) => v - at[i]!) as Vec)) < 9);
        if (near) return { kind: "region", id: active.id, from: point, start: active, handle: near.id, saved: false };
      }
      const region = [...s.regions].reverse().find((r) => contains(r, point));
      if (region) return { kind: "region", id: region.id, from: point, start: region, handle: null, saved: false };
      if (s.mode === "western_blot" && s.showMask) {
        const hit = hitLanes(s.wb.lanes ?? [], s.wb.bands ?? [], point, slop());
        if (hit) return { kind: "lane", hit, from: point, lanes: s.wb.lanes ?? [], bands: s.wb.bands ?? [], saved: false };
      }
      return null;
    };

    const down = (e: PointerEvent) => {
      if (e.button === 2) return;
      host.focus({ preventScroll: true });
      host.setPointerCapture(e.pointerId);
      const at = local(e);
      const point = toImage(camera.view, at);
      const tool = e.button === 1 ? "pan" : effectiveTool();
      if (tool === "pan") {
        drag = { kind: "pan", last: at, moved: false };
        host.style.cursor = "grabbing";
      } else if (tool === "polygon") {
        const pts = draft?.points ?? [];
        const start = pts[0];
        const closes = start && pts.length > 3 && Math.hypot(...(toScreen(camera.view, start).map((v, i) => v - at[i]!) as Vec)) < 10;
        if (closes || (e.detail > 1 && pts.length > 3)) finishPolygon(pts.slice(0, -1));
        else draft = { kind: "polygon", points: [...pts.slice(0, -1), point, point] };
      } else if (tool === "select") {
        drag = pick(at);
        const s = useStudio.getState();
        if (drag?.kind === "region") useStudio.setState({ selectedRegion: drag.id, selectedBand: null });
        else if (drag?.kind === "lane") useStudio.setState({ selectedBand: "band" in drag.hit ? drag.hit.band : null, selectedRegion: null });
        else {
          const [x, y] = [Math.floor(point[0]), Math.floor(point[1])];
          const cell = s.mode === "immunofluorescence" && s.labels && x >= 0 && y >= 0 && x < s.labels.width && y < s.labels.height ? s.labels.data[y * s.labels.width + x]! : 0;
          useStudio.setState({ selectedRegion: null, selectedBand: null, selectedCell: cell || null });
          drag = { kind: "pan", last: at, moved: false };
        }
      } else {
        drag = { kind: "draw", tool, from: point };
        draft = { kind: tool, points: [point, point] };
      }
      invalidate();
    };

    const drags = (e: PointerEvent) => {
      const at = local(e);
      pointer = at;
      readout();
      const point = toImage(camera.view, at);
      const image = useStudio.getState().image;
      if (!image) return;
      if (!drag) {
        if (draft?.kind === "polygon") {
          draft = { ...draft, points: [...draft.points.slice(0, -1), point] };
          invalidate();
        } else if (effectiveTool() === "select") host.style.cursor = cursorFor(pick(at));
        return;
      }
      if (drag.kind === "pan") {
        camera.panBy(at[0] - drag.last[0], at[1] - drag.last[1]);
        drag = { kind: "pan", last: at, moved: true };
        host.style.cursor = "grabbing";
      } else if (drag.kind === "draw") {
        let to = point;
        if (e.shiftKey && drag.tool !== "lane") {
          const side = Math.max(Math.abs(point[0] - drag.from[0]), Math.abs(point[1] - drag.from[1]));
          to = [drag.from[0] + Math.sign(point[0] - drag.from[0]) * side, drag.from[1] + Math.sign(point[1] - drag.from[1]) * side];
        }
        draft = { kind: drag.tool, points: [drag.from, to] };
        invalidate();
      } else if (Math.hypot(point[0] - drag.from[0], point[1] - drag.from[1]) * camera.view.scale > 2 || drag.saved) {
        if (!drag.saved) remember();
        drag.saved = true;
        if (drag.kind === "region") {
          const next = drag.handle === null ? move(drag.start, Math.round(point[0] - drag.from[0]), Math.round(point[1] - drag.from[1])) : dragHandle(drag.start, drag.handle, [Math.round(point[0]), Math.round(point[1])]);
          updateRegion(drag.id, { points: next.points });
        } else dragLane(drag, point, image);
      }
    };

    const dragLane = (d: Extract<Drag, { kind: "lane" }>, point: Vec, image: { width: number; height: number }) => {
      const dx = Math.round(point[0] - d.from[0]);
      const dy = Math.round(point[1] - d.from[1]);
      const within = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
      const lane = d.lanes.find((l) => l.index === d.hit.lane)!;
      if (d.hit.part === "lane") {
        const x = within(lane.x + dx, 0, image.width - lane.width);
        setLanes(d.lanes.map((l) => (l === lane ? { ...l, x } : l)), d.bands);
      } else if (d.hit.part === "lane-left" || d.hit.part === "lane-right") {
        // ImageJ's gel analyzer keeps all lanes the same width, and so does this.
        const width = within(lane.width + (d.hit.part === "lane-right" ? dx : -dx) * 2, 6, image.width);
        setLanes(d.lanes.map((l) => ({ ...l, width, x: within(Math.round(l.x + (l.width - width) / 2), 0, Math.max(0, image.width - width)) })), d.bands);
      } else {
        const index = (d.hit as { band: number }).band;
        const b = d.bands[index]!;
        const next =
          d.hit.part === "band-start" ? { ...b, start: within(b.start + dy, 0, b.end - 4) }
          : d.hit.part === "band-end" ? { ...b, end: within(b.end + dy, b.start + 4, image.height - 1) }
          : { ...b, start: within(b.start + dy, 0, image.height - 1 - (b.end - b.start)), end: within(b.end + dy, b.end - b.start, image.height - 1), position: b.position + dy };
        setLanes(d.lanes, d.bands.map((x, i) => (i === index ? { ...next, detected: true } : x)));
      }
    };

    const up = (e: PointerEvent) => {
      if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
      const done = drag;
      drag = null;
      host.style.cursor = CURSORS[effectiveTool()];
      const { image } = useStudio.getState();
      if (!done || !image) return;
      if (done.kind === "lane" && done.saved && done.hit.part === "lane") {
        const { lanes = [], bands = [] } = useStudio.getState().wb;
        const sorted = sortLanes(lanes, bands);
        setLanes(sorted.lanes, sorted.bands);
      }
      if (done.kind !== "draw") return;
      const [a, b] = draft!.points as [Vec, Vec];
      draft = null;
      if (done.tool === "lane") {
        const box = finishBox([a[0], 0], [b[0], image.height], image);
        if (box && box[1][0] - box[0][0] >= 4) addLane(box[0][0], box[1][0] - box[0][0]);
      } else {
        const box = finishBox(a, b, image);
        if (box && done.tool === "background") setBackground({ kind: "rect", points: box });
        else if (box) addRegion({ kind: done.tool as "rect" | "ellipse", points: box });
      }
      invalidate();
    };

    const finishPolygon = (points: Vec[]) => {
      draft = null;
      if (points.length >= 3) addRegion({ kind: "polygon", points: points.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]) });
      invalidate();
    };

    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const at = local(e);
      // Pinching arrives as ctrl+wheel. A mouse wheel moves in large vertical steps and zooms;
      // two-finger scrolling moves in small ones and pans.
      const pinch = e.ctrlKey || hasCommand(e);
      const notched = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 60 && Number.isInteger(e.deltaY));
      if (pinch) camera.zoomBy(Math.exp(-e.deltaY * (Math.abs(e.deltaY) >= 40 ? 0.003 : 0.011)), at, Math.abs(e.deltaY) >= 40);
      else if (notched) camera.zoomBy(Math.exp(-Math.sign(e.deltaY) * 0.22), at);
      else camera.panBy(-e.deltaX, -e.deltaY);
      pointer = at;
    };

    const keydown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, [contenteditable]")) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!space) {
          space = true;
          host.style.cursor = "grab";
        }
      } else if (e.key === "Escape" && draft) {
        draft = null;
        invalidate();
      } else if (e.key === "Enter" && draft?.kind === "polygon") finishPolygon(draft.points.slice(0, -1));
    };
    const keyup = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      space = false;
      host.style.cursor = CURSORS[useStudio.getState().tool];
    };
    const leave = () => {
      pointer = null;
      readout();
    };
    const blur = () => {
      space = false;
    };

    host.addEventListener("pointerdown", down);
    host.addEventListener("pointermove", drags);
    host.addEventListener("pointerup", up);
    host.addEventListener("pointercancel", up);
    host.addEventListener("pointerleave", leave);
    host.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup);
    window.addEventListener("blur", blur);
    readout();
    return () => {
      cancelAnimationFrame(queued);
      unsubscribe();
      resize.disconnect();
      theme.disconnect();
      ratio.removeEventListener("change", onRatio);
      camera.dispose();
      host.removeEventListener("pointerdown", down);
      host.removeEventListener("pointermove", drags);
      host.removeEventListener("pointerup", up);
      host.removeEventListener("pointercancel", up);
      host.removeEventListener("pointerleave", leave);
      host.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
      window.removeEventListener("blur", blur);
      renderer.dispose();
      surface.remove();
    };
    // Refs are stable; everything else is read from the store at event time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={root} tabIndex={0} role="application" aria-label={image ? `Image viewer, ${image.name}` : "Image viewer"} className="relative size-full touch-none overflow-hidden bg-stage outline-none" data-testid="viewer">
      <canvas ref={overlay} aria-hidden className="pointer-events-none absolute inset-0 size-full" />
      {failure && <p className="absolute inset-0 m-auto h-fit max-w-sm text-center text-muted">{failure}</p>}
      <div className={cn("pointer-events-none absolute inset-x-3 bottom-3 flex items-end justify-between gap-3", failure && "hidden")}>
        <Plate className="flex h-7 items-center gap-3 px-2.5">
          <span ref={hud.position} className="num whitespace-pre text-[11px] text-muted" />
          <div ref={hud.values} className="flex items-center gap-3">
            {visible.split(",").filter(Boolean).map((i) => (
              <Value key={i} index={Number(i)} name={channels?.[Number(i)]?.name ?? ""} />
            ))}
          </div>
        </Plate>
        <div className="flex items-end gap-2">
          <Plate className="px-2.5 pt-1 pb-1.5 text-center">
            <span ref={hud.barLabel} className="num block text-[11px] leading-4 text-text" />
            <div ref={hud.bar} className="mx-auto h-[3px] bg-text" />
          </Plate>
          <Plate className="pointer-events-auto">
            <button ref={hud.zoom} type="button" onClick={() => camera.fit()} title="Zoom to fit" className="num h-7 w-16 rounded-md text-[11px] text-text transition-colors hover:bg-hover" />
          </Plate>
        </div>
      </div>
    </div>
  );
}

function Value({ index, name }: { index: number; name: string }) {
  const lut = useStudio((s) => s.display[index]?.lut ?? "gray");
  return (
    <span className="flex items-center gap-1.5">
      <i className="size-2 rounded-full" style={{ background: LUTS[lut].swatch }} />
      <span className="sr-only">{name}</span>
      <span data-channel={index} className="num whitespace-pre text-[11px] text-text" />
    </span>
  );
}

const Plate = ({ className, children }: { className?: string; children: React.ReactNode }) => <div className={cn("rounded-md border border-line bg-panel", className)}>{children}</div>;

function cursorFor(d: Drag | null): string {
  if (!d) return "default";
  if (d.kind === "region") return d.handle === null ? "move" : typeof d.handle === "number" ? "pointer" : d.handle === "nw" || d.handle === "se" ? "nwse-resize" : "nesw-resize";
  if (d.kind === "lane") return { lane: "ew-resize", "lane-left": "col-resize", "lane-right": "col-resize", band: "move", "band-start": "row-resize", "band-end": "row-resize" }[d.hit.part];
  return "default";
}
