import { describe, expect, it } from "vitest";
import { compact, fileStem, fixed, gray, niceTicks, scaleBar, total, zoomLabel } from "./format";
import { LUT_IDS, LUTS, lutForColor, lutTexture } from "./luts";

describe("numbers", () => {
  it("shows raw levels as stored", () => {
    expect(gray(9340)).toBe("9340");
    expect(gray(0.12345)).toBe("0.1235");
    expect(total(14901227)).toBe("14,901,227");
    expect(fixed(null)).toBe("–");
    expect(fixed(Number.NaN)).toBe("–");
  });
  it("labels axes with round numbers", () => {
    expect(niceTicks(3.02)).toEqual([0, 1, 2, 3, 4]);
    expect(niceTicks(1)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    expect(compact(12500)).toBe("12.5K");
    expect(zoomLabel(1.428)).toBe("143%");
  });
  it("strips extensions, including double ones", () => {
    expect(fileStem("a.b.ome.tif")).toBe("a.b");
    expect(fileStem("scan.tif")).toBe("scan");
  });
});

describe("scale bar", () => {
  it.each([[1.428, 0.207, "10 µm"], [0.706, 65, "10 mm"], [20, 0.1, "500 nm"], [1, null, "100 px"]])("at zoom %s with %s µm/px reads %s", (zoom, um, label) => {
    const bar = scaleBar(zoom, um);
    expect(bar.label).toBe(label);
    expect(bar.px).toBeLessThanOrEqual(120);
    expect(bar.px).toBeGreaterThan(120 / 2.6);
  });
  it("is the right physical length", () => {
    const { px } = scaleBar(1.428, 0.207); // 10 µm at 0.207 µm per pixel
    expect(px).toBeCloseTo((10 / 0.207) * 1.428, 6);
  });
});

describe("lookup tables", () => {
  it("run from black to the channel colour", () => {
    expect(LUTS.green.at(0)).toEqual([0, 0, 0]);
    expect(LUTS.green.at(1)).toEqual([0x22, 0xe3, 0x6b]);
    expect(LUTS.inverted.at(0)).toEqual([255, 255, 255]);
    expect(lutTexture()).toHaveLength(LUT_IDS.length * 1024);
  });
  it("match the engine's suggested colours", () => {
    expect(lutForColor("#3B82FF")).toBe("blue");
    expect(lutForColor("#123456")).toBe("gray");
  });
});
