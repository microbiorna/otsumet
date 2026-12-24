/** Lookup tables. They colour the preview only; the engine never sees them. */

export type LutId = "gray" | "inverted" | "blue" | "green" | "red" | "magenta" | "yellow" | "cyan" | "viridis" | "fire";

const ramp = (stops: [number, number, number][]) => (t: number): [number, number, number] => {
  const x = t * (stops.length - 1);
  const i = Math.min(Math.floor(x), stops.length - 2);
  const f = x - i;
  const [a, b] = [stops[i]!, stops[i + 1]!];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
};
const hex = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const tint = (h: string) => ramp([[0, 0, 0], hex(h)]);

export const LUTS: Record<LutId, { name: string; swatch: string; at: (t: number) => [number, number, number] }> = {
  gray: { name: "Gray", swatch: "#d7dbe0", at: ramp([[0, 0, 0], [255, 255, 255]]) },
  inverted: { name: "Inverted gray", swatch: "#6b7280", at: ramp([[255, 255, 255], [0, 0, 0]]) },
  blue: { name: "Blue", swatch: "#3b82ff", at: tint("#3b82ff") },
  green: { name: "Green", swatch: "#22e36b", at: tint("#22e36b") },
  red: { name: "Red", swatch: "#ff4d3d", at: tint("#ff4d3d") },
  magenta: { name: "Magenta", swatch: "#ff3df0", at: tint("#ff3df0") },
  yellow: { name: "Yellow", swatch: "#ffd23d", at: tint("#ffd23d") },
  cyan: { name: "Cyan", swatch: "#29e6ff", at: tint("#29e6ff") },
  viridis: { name: "Viridis", swatch: "#35b779", at: ramp(["#440154", "#472d7b", "#3b528b", "#2c728e", "#21918c", "#28ae80", "#5ec962", "#addc30", "#fde725"].map(hex)) },
  fire: { name: "Fire", swatch: "#ff8a1f", at: ramp(["#000000", "#3b0a8f", "#a01a7d", "#e8432e", "#ff9a0a", "#ffe34d", "#ffffff"].map(hex)) },
};

export const LUT_IDS = Object.keys(LUTS) as LutId[];

/** The engine suggests a colour per channel; pick the matching table. */
export const lutForColor = (color: string): LutId => LUT_IDS.find((id) => id !== "gray" && LUTS[id].swatch === color.toLowerCase()) ?? "gray";

/** RGBA rows of 256 entries, one per table, for upload as a texture. */
export function lutTexture(): Uint8Array {
  const out = new Uint8Array(LUT_IDS.length * 256 * 4);
  LUT_IDS.forEach((id, row) => {
    for (let i = 0; i < 256; i++) {
      const [r, g, b] = LUTS[id].at(i / 255);
      out.set([Math.round(r), Math.round(g), Math.round(b), 255], (row * 256 + i) * 4);
    }
  });
  return out;
}
