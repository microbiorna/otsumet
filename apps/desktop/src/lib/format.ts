/** Number formatting for a UI where digits must not jitter: fixed decimals, tabular figures. */

const group = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export const integer = (v: number) => group.format(v);

/** A raw gray level: integers as they are, floats with just enough decimals. */
export const gray = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(Math.abs(v) < 10 ? 4 : 2));

export function fixed(v: number | null | undefined, digits = 2): string {
  return v === null || v === undefined || !Number.isFinite(v) ? "–" : v.toFixed(digits);
}

/** Large sums such as RawIntDen: grouped digits, never rounded to a prefix like "8.2M". */
export function total(v: number | null | undefined): string {
  return v === null || v === undefined || !Number.isFinite(v) ? "–" : group.format(v);
}

/** Axis ticks: 0, 500, 12K, 1.5M. */
export function compact(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e6) return `${+(v / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${+(v / 1e3).toFixed(1)}K`;
  return String(+v.toFixed(a < 10 ? 2 : 0));
}

/** Three to six round steps from zero that cover ``top``. */
export function niceTicks(top: number): number[] {
  const power = 10 ** Math.floor(Math.log10(top));
  const step = [0.2, 0.5, 1, 2].map((m) => m * power).find((s) => top / s <= 5) ?? 2 * power;
  return Array.from({ length: Math.ceil(top / step - 1e-9) + 1 }, (_, i) => +(i * step).toPrecision(6));
}

export function zoomLabel(scale: number): string {
  const pct = scale * 100;
  return `${pct >= 100 ? Math.round(pct) : pct.toFixed(1)}%`;
}

export interface ScaleBar { px: number; label: string }

/** The round length (1, 2 or 5 × 10ⁿ) whose bar comes closest to ``target`` screen pixels without exceeding it. */
export function scaleBar(screenPxPerImagePx: number, umPerPx: number | null, target = 120): ScaleBar {
  const unitPx = umPerPx ? screenPxPerImagePx / umPerPx : screenPxPerImagePx; // screen px per µm (or per image px)
  const raw = target / unitPx;
  const power = 10 ** Math.floor(Math.log10(raw));
  const length = ([5, 2, 1].find((m) => m * power <= raw) ?? 1) * power;
  const px = length * unitPx;
  if (!umPerPx) return { px, label: `${+length.toPrecision(3)} px` };
  if (length >= 1000) return { px, label: `${+(length / 1000).toPrecision(3)} mm` };
  if (length < 1) return { px, label: `${+(length * 1000).toPrecision(3)} nm` };
  return { px, label: `${+length.toPrecision(3)} µm` };
}

export const fileStem = (name: string) => name.replace(/\.(ome\.)?[^.]+$/i, "");
