"use client";

import { Tabs } from "radix-ui";
import blot from "@/assets/app/blot-results.webp";
import cells from "@/assets/app/cells-results.webp";
import coloc from "@/assets/app/coloc-results.webp";
import exported from "@/assets/app/export.webp";

const VIEWS = [
  { id: "blot", label: "Western blot", image: blot, alt: "Western blot with eight lanes, detected bands, a fold change chart and a lane profile", text: "Lanes and bands are found for you and stay editable. Drag a band edge and the chart follows." },
  { id: "cells", label: "Cells", image: cells, alt: "Cell image with outlined nuclei, 24 cells counted, 62.5 percent marker positive, and a table of measurements", text: "Touching nuclei are split, every cell is measured in every channel, and clicking a row finds the cell." },
  { id: "coloc", label: "Colocalization", image: coloc, alt: "Joint histogram of two channels with the Costes regression line and a list of coefficients", text: "Pearson, Manders and Costes' thresholds, with the scatter that shows whether to trust them." },
  { id: "export", label: "Export", image: exported, alt: "Export panel with file formats and a Materials and Methods paragraph", text: "Tables, 300 dpi figures, an audit record, and a methods paragraph written from the settings you used." },
];

export function Showcase() {
  return (
    <Tabs.Root defaultValue="blot" className="mt-10">
      <Tabs.List aria-label="Product views" className="flex gap-1 overflow-x-auto border-b">
        {VIEWS.map((v) => (
          <Tabs.Trigger key={v.id} value={v.id} className="relative -mb-px shrink-0 border-b border-transparent px-4 py-3 text-[15px] text-muted transition-colors hover:text-text data-[state=active]:border-text data-[state=active]:text-text">{v.label}</Tabs.Trigger>
        ))}
      </Tabs.List>
      {VIEWS.map((v) => (
        <Tabs.Content key={v.id} value={v.id} className="data-[state=active]:animate-[fade-in_.3s_var(--ease-out)]">
          <p className="max-w-[62ch] py-6 text-muted">{v.text}</p>
          <img src={v.image.src} alt={v.alt} width={v.image.width} height={v.image.height} loading="lazy" decoding="async" className="h-auto w-full rounded-xl border border-line-strong" />
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}
