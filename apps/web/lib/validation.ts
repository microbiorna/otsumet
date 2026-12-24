import raw from "@/data/validation.json";

export const { provenance, table, perimeters } = raw as {
  provenance: { imagej: string; coloc2: string; generated: string; platform: string };
  table: { id: string; cases: number; unit: string; max: number; kind: string; levels?: number }[];
  perimeters: [number, number][];
};

const NAMES: Record<string, string> = {
  threshold: "Automatic thresholds, seven methods",
  particles: "Area, intensity, perimeter and Feret",
  background32: "Rolling ball and sliding paraboloid",
  background16: "Rolling ball and sliding paraboloid",
  watershed: "Watershed",
  gel: "Gel Analyzer peak areas",
  pearson: "Pearson and Manders",
  costes: "Costes thresholds, tM1 and tM2",
};

const SUPER = "⁰¹²³⁴⁵⁶⁷⁸⁹";
/** 1.8e-9 -> "2 × 10⁻⁹", always rounded up so the claim is never better than the measurement. */
export function scientific(v: number): string {
  const e = Math.floor(Math.log10(v));
  const m = Math.ceil(v / 10 ** e - 1e-9);
  const [mantissa, power] = m === 10 ? [1, e + 1] : [m, e];
  return `${mantissa} × 10⁻${[...String(-power)].map((d) => SUPER[Number(d)]).join("")}`;
}

/** How each comparison turned out, in words that say exactly what was compared. */
export function outcome(row: (typeof table)[number]): string {
  if (row.max === 0) return row.kind === "pixels" ? "None, pixel for pixel" : "None";
  if (row.kind === "relative") return `${scientific(row.max)} relative`;
  if (row.kind === "gray") return `${scientific(row.max)} gray levels`;
  if (row.kind === "rounding") return `1 gray level, in ${(Math.ceil(row.max * 1e4) / 100).toFixed(2)}% of pixels`;
  return `${scientific(row.max)}${row.levels ? `; thresholds within ${row.levels} gray level` : ""}`;
}

export const comparisons = table.map((row) => ({ id: row.id, name: NAMES[row.id] ?? row.id, compared: `${row.cases.toLocaleString("en-US")} ${row.unit}`, difference: outcome(row) }));
