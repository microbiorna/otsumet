"use client";

import { Eye, EyeOff } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import poster from "@/assets/field.webp";
import field from "@/data/field.json";
import { cn } from "@/lib/utils";

/**
 * A working piece of the product. The browser downloads the stored 16-bit pixels of three
 * channels and the engine's cell mask. Moving a slider repaints the picture and sums the raw
 * pixels of the selected cell again, so the visitor can try to change the measurement.
 */

const { width: W, height: H, channels, pixelSizeUm } = field;
const MARKER = 1;
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const COLORS = channels.map((c) => hex(c.color));
const count = new Intl.NumberFormat("en-US");

interface Data { planes: Uint16Array[]; labels: Uint8Array }
interface Reading { area: number; sum: number; mean: number; ctcf: number }

function measure(d: Data, cell: number, channel: number): Reading {
  const plane = d.planes[channel]!;
  let n = 0;
  let sum = 0;
  for (let i = 0; i < d.labels.length; i++) if (d.labels[i] === cell) {
    n++;
    sum += plane[i]!;
  }
  return { area: n, sum, mean: sum / n, ctcf: sum - n * channels[channel]!.background };
}

export function Instrument() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [white, setWhite] = useState(channels.map((c) => c.max));
  const [shown, setShown] = useState(channels.map(() => true));
  const [cell, setCell] = useState(field.first);
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  const history = useRef({ cell: -1, first: 0, worst: 0, times: 0 });

  useEffect(() => {
    const stop = new AbortController();
    fetch(`/demo/field.bin?v=${field.version}`, { signal: stop.signal })
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((buffer) => {
        const n = W * H;
        setData({ planes: channels.map((_, c) => new Uint16Array(buffer, c * n * 2, n)), labels: new Uint8Array(buffer, channels.length * n * 2, n) });
      })
      .catch((e: unknown) => !(e instanceof DOMException) && setFailed(true));
    return () => stop.abort();
  }, []);

  // Deliberately recomputed whenever a slider moves, although no slider value goes in.
  const reading = useMemo(() => (data ? measure(data, cell, MARKER) : null), [data, cell, white, shown]); // eslint-disable-line react-hooks/exhaustive-deps
  if (reading) {
    const h = history.current;
    if (h.cell !== cell) history.current = { cell, first: reading.sum, worst: 0, times: 1 };
    else history.current = { ...h, worst: Math.max(h.worst, Math.abs(reading.sum - h.first)), times: h.times + 1 };
  }

  const paint = useCallback(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || !data) return;
    const image = ctx.createImageData(W, H);
    const out = image.data;
    const gain = channels.map((c, i) => (shown[i] ? 1 / Math.max(white[i]! - c.min, 1) : 0));
    for (let i = 0; i < W * H; i++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let c = 0; c < channels.length; c++) {
        const v = Math.min(Math.max((data.planes[c]![i]! - channels[c]!.min) * gain[c]!, 0), 1);
        r += v * COLORS[c]![0];
        g += v * COLORS[c]![1];
        b += v * COLORS[c]![2];
      }
      if (data.labels[i] === cell) {
        const x = i % W;
        const edge = data.labels[i - 1] !== cell || data.labels[i + 1] !== cell || data.labels[i - W] !== cell || data.labels[i + W] !== cell || x === 0;
        if (edge) r = g = b = 255;
      }
      out[i * 4] = r;
      out[i * 4 + 1] = g;
      out[i * 4 + 2] = b;
      out[i * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }, [data, white, shown, cell]);
  useEffect(() => {
    const frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [paint]);

  const locate = (e: React.PointerEvent | React.MouseEvent): [number, number] => {
    // The canvas is shown with object-fit: cover, so it is centered and may be cropped on one axis.
    const r = canvas.current!.getBoundingClientRect();
    const scale = Math.max(r.width / W, r.height / H);
    const x = (e.clientX - r.left - (r.width - W * scale) / 2) / scale;
    const y = (e.clientY - r.top - (r.height - H * scale) / 2) / scale;
    return [Math.min(W - 1, Math.max(0, Math.floor(x))), Math.min(H - 1, Math.max(0, Math.floor(y)))];
  };
  const at = cursor && data ? data.planes.map((p) => p[cursor[1] * W + cursor[0]]!) : null;
  const um2 = pixelSizeUm * pixelSizeUm;

  return (
    <figure className="overflow-hidden rounded-xl border border-line-strong bg-panel lg:grid lg:grid-cols-[minmax(0,1fr)_340px]" aria-label="Interactive demonstration: contrast does not change measurements">
      <div className="relative bg-black">
        <canvas
          ref={canvas} width={W} height={H} style={{ backgroundImage: `url(${poster.src})` }} className="block aspect-[416/234] w-full bg-cover bg-center object-cover lg:aspect-auto lg:h-full lg:min-h-full" aria-label="Fluorescence image of cells. Click a cell to measure it." role="img"
          onPointerMove={(e) => setCursor(locate(e))} onPointerLeave={() => setCursor(null)}
          onClick={(e) => {
            const [x, y] = locate(e);
            const hit = data?.labels[y * W + x];
            if (hit) setCell(hit);
          }}
        />
        <div className="pointer-events-none absolute bottom-3 left-3 hidden items-center gap-3.5 rounded-md border border-white/10 bg-[#101318] px-3 py-1.5 text-xs text-[#a2abb8] sm:flex">
          <span className="num whitespace-pre">{cursor ? `${String(cursor[0]).padStart(3)}, ${String(cursor[1]).padStart(3)}` : "  –,   –"}</span>
          {channels.map((c, i) => <span key={c.name} className="flex items-center gap-1.5"><i className="size-2 rounded-full" style={{ background: c.color }} /><span className="num whitespace-pre text-[#e9ecf1]">{at ? String(at[i]).padStart(5) : "    –"}</span></span>)}
        </div>
      </div>
      <div className="flex flex-col border-t lg:border-t-0 lg:border-l">
        <fieldset className="border-b p-5">
          <legend className="float-left mb-2 font-medium">What you see</legend>
          <div className="clear-both flex flex-col gap-1">
            {channels.map((c, i) => (
              <div key={c.name} className="grid grid-cols-[28px_64px_1fr] items-center gap-2">
                <button type="button" aria-pressed={shown[i]} aria-label={`${shown[i] ? "Hide" : "Show"} ${c.name}`} onClick={() => setShown(shown.map((s, k) => (k === i ? !s : s)))} className="grid size-7 place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-text">{shown[i] ? <Eye className="size-4" /> : <EyeOff className="size-4 opacity-60" />}</button>
                <span className={cn("flex items-center gap-2 text-sm", !shown[i] && "text-faint")}><i className="size-2.5 shrink-0 rounded-full" style={{ background: c.color }} />{c.name}</span>
                {/* Square-root scale: small white points are where the picture changes most. */}
                <input type="range" min={1} max={100} value={101 - Math.round(Math.sqrt((white[i]! - c.min) / (c.top - c.min)) * 100)} aria-label={`${c.name} brightness`} onChange={(e) => setWhite(white.map((w, k) => (k === i ? c.min + ((101 - Number(e.target.value)) / 100) ** 2 * (c.top - c.min) : w)))} />
              </div>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-1 flex-col p-5" aria-live="off">
          <h2 className="text-base tracking-normal">What is measured</h2>
          <p className="text-sm text-muted">Marker channel, cell <span className="num">{cell}</span>. Click another cell to switch.</p>
          <dl className="mt-4 grid grid-cols-[1fr_auto] items-baseline gap-y-2">
            <dt className="text-sm text-muted">Area</dt><dd className="num text-right text-sm">{reading ? `${(reading.area * um2).toFixed(2)} µm²` : "–"}</dd>
            <dt className="text-sm text-muted">Mean</dt><dd className="num text-right text-sm">{reading ? reading.mean.toFixed(3) : "–"}</dd>
            <dt className="text-sm text-muted">CTCF</dt><dd className="num text-right text-sm">{reading ? count.format(Math.round(reading.ctcf)) : "–"}</dd>
            <dt className="text-muted">RawIntDen</dt><dd className="num text-right text-[22px] leading-7 font-medium">{reading ? count.format(reading.sum) : "–"}</dd>
          </dl>
          <p className="mt-auto pt-5 text-sm text-muted">
            {failed ? "The raw pixels could not be loaded. Reload the page to try again." : reading ? <>Summed <span className="num text-text">{history.current.times}</span> {history.current.times === 1 ? "time" : "times"} from the 16-bit pixels. Largest change: <span className="num text-text">{history.current.worst}</span>.</> : "Loading the raw 16-bit pixels…"}
          </p>
        </div>
      </div>
    </figure>
  );
}
