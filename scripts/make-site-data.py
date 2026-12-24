"""Produces every number and image the website shows, by running the engine.

    python scripts/make-site-data.py

Nothing on the site is typed in by hand: the validation table comes from comparing the engine
with the recorded Fiji output, and the examples are real recipes, results and audit records.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import zipfile
from pathlib import Path

import numpy as np
import tifffile
from engine import demo
from engine.core import gel
from engine.core.background import subtract_background
from engine.core.coloc import colocalize
from engine.core.ij_threshold import auto_threshold
from engine.core.measurements import measure_labels
from engine.core.watershed import watershed_mask
from engine.io import load_image
from engine.modules import ai_orchestrator, export, runner
from engine.schemas import WesternBlotParams
from engine.session import Store
from PIL import Image
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parent.parent
V = ROOT / "tests/validation"
WEB = ROOT / "apps/web"
EIGHT = np.ones((3, 3))


def rows(name: str) -> list[dict[str, str]]:
    with (V / "fiji_reference" / name).open(newline="") as f:
        return list(csv.DictReader(f))


def tif(name: str) -> np.ndarray:
    return tifffile.imread(V / "data" / name)


def fiji(name: str) -> np.ndarray:
    with zipfile.ZipFile(V / "fiji_reference" / f"{name}.zip") as z:
        return tifffile.imread(io.BytesIO(z.read(z.namelist()[0])))


def validation() -> dict:
    """Measured agreement with Fiji. ``kind`` decides how the site words the difference."""
    table = []
    cases = [c for c in rows("thresholds.csv") if not (c["method"] == "Moments" and c["histogram"] == "16-bit")]
    off = 0
    for c in cases:
        image = tif(c["image"])
        t = auto_threshold(image, c["method"], dark_background=c["background"] == "dark", histogram="full" if c["histogram"] == "16-bit" else "256")
        off += int(t.mask(image).sum()) != int(c["foreground"])
    table.append({"id": "threshold", "cases": len(cases), "unit": "thresholds", "max": off, "kind": "mismatches"})

    blobs = tif("phantom_blobs.tif")
    labels, _ = ndi.label(blobs >= 140, structure=EIGHT)
    ours = measure_labels(blobs, labels)
    keys = {"Area": "area", "Mean": "mean", "StdDev": "std", "Mode": "mode", "Min": "min", "Max": "max", "Median": "median", "IntDen": "int_den", "RawIntDen": "raw_int_den", "Perim.": "perimeter", "Circ.": "circularity", "Feret": "feret", "MinFeret": "min_feret"}
    worst, points = 0.0, []
    for r in rows("particles.csv"):
        m = ours[int(labels[int(float(r["YStart"])), int(float(r["XStart"]))])].to_dict()
        worst = max(worst, *(abs(m[k] - float(r[c])) / max(abs(float(r[c])), 1e-9) for c, k in keys.items()))
        points.append([round(float(r["Perim."]), 3), round(m["perimeter"], 3)])
    table.append({"id": "particles", "cases": len(points), "unit": "particles, 13 values each", "max": worst, "kind": "relative"})

    import sys

    sys.path.insert(0, str(V))
    from generate_fiji_macros import BACKGROUND_CASES, bg_name

    worst32, share, n32, n16 = 0.0, 0.0, 0, 0
    for case in BACKGROUND_CASES:
        name, radius, sliding, light, smooth = case
        image = tif(f"{name}.tif")
        out = subtract_background(image, radius, method="sliding_paraboloid" if sliding else "rolling_ball", light_background=light, smooth=smooth, round_like_imagej=True)
        diff = np.abs(out - fiji(bg_name(case)).astype(np.float64))
        if image.dtype == np.float32:
            worst32, n32 = max(worst32, float(diff.max())), n32 + 1
        else:
            assert diff.max() <= 1
            share, n16 = max(share, float((diff > 0).mean())), n16 + 1
    table.append({"id": "background32", "cases": n32, "unit": "images, 32-bit", "max": worst32, "kind": "gray"})
    table.append({"id": "background16", "cases": n16, "unit": "images, 16-bit", "max": share, "kind": "rounding"})

    differing, objects = 0, 0
    for name, mask in [("mask_after_watershed", fiji("mask_before_watershed") > 0), *((f"blobs_watershed_{t}", blobs >= t) for t in (110, 125, 140))]:
        reference = fiji(name) > 0
        differing += int((watershed_mask(mask) != reference).sum())
        objects += ndi.label(reference, structure=EIGHT)[1]
    table.append({"id": "watershed", "cases": objects, "unit": "separated objects", "max": differing, "kind": "pixels"})

    blot, truth = tif("demo_wb.tif"), json.loads((V / "data/ground_truth.json").read_text())
    lanes = truth["western_blot"]["lanes"]
    worst = max(abs(gel.peak_area(gel.lane_profile(blot, lanes[int(r["lane"]) - 1]["x"], 96), int(r["start"]), int(r["end"])) / float(r["area"]) - 1) for r in rows("gel_areas.csv"))
    table.append({"id": "gel", "cases": len(rows("gel_areas.csv")), "unit": "band areas", "max": worst, "kind": "relative"})

    pearson, tm, level = 0.0, 0.0, 0.0
    for dataset, (a, b) in {"demo": (tif("coloc_a.tif"), tif("coloc_b.tif")), "pearson": tuple(tif("phantom_pearson.tif"))}.items():
        ref = {r["quantity"]: float(r["value"]) for r in rows("coloc2.csv") if r["dataset"] == dataset and r["regression"] == "Costes"}
        c = colocalize(a, b)
        assert c.costes is not None
        pearson = max(pearson, abs(c.pearson - ref["Pearson's R value (no threshold)"]))
        tm = max(tm, abs(c.tm1 - ref["Manders' tM1 (Above autothreshold of Ch2)"]), abs(c.tm2 - ref["Manders' tM2 (Above autothreshold of Ch1)"]))
        level = max(level, abs(c.costes.ch1 - ref["ch1max"]), abs(c.costes.ch2 - ref["ch2max"]))
    table.append({"id": "pearson", "cases": 2, "unit": "image pairs", "max": pearson, "kind": "absolute"})
    table.append({"id": "costes", "cases": 2, "unit": "image pairs", "max": tm, "kind": "absolute", "levels": level})
    return {"provenance": {k: v for k, v in json.loads((V / "fiji_reference/provenance.json").read_text()).items() if k != "input_sha256_pixels"}, "table": table, "perimeters": points}


def field() -> None:
    """A crop of the demo stack for the home page: raw 16-bit planes plus the engine's own cell mask."""
    store = Store()
    image = load_image(V / "data/demo_if_zstack.tif")
    info = store.add_image(image)
    from engine.schemas import ImmunofluorescenceParams

    params = ImmunofluorescenceParams.model_validate({"z": 3, "positivity": [{"channel": 1}]})
    _, result, labels = runner.run(image, params)
    assert labels is not None
    y, x, h, w = 100, 0, 234, 416
    planes = image.data[0, 3, :, y : y + h, x : x + w]
    crop = labels[y : y + h, x : x + w].copy()
    border = np.unique(np.concatenate([crop[0], crop[-1], crop[:, 0], crop[:, -1]]))
    crop[np.isin(crop, border)] = 0  # only whole cells can be measured
    ids = [int(i) for i in np.unique(crop) if i]
    out = WEB / "public/demo"
    raw = planes.astype("<u2").tobytes() + crop.astype(np.uint8).tobytes()
    (out / "field.bin").write_bytes(raw)
    meta = {
        "version": hashlib.sha256(raw).hexdigest()[:12],  # part of the address, so browsers may cache it for good
        "width": w, "height": h, "pixelSizeUm": image.pixel_size_um, "cells": ids, "first": int(crop[crop > 0][len(crop[crop > 0]) // 2]),
        "channels": [
            {"name": c.name, "color": c.color, "min": round(c.display_min), "max": round(c.display_max), "top": int(planes[c.index].max()), "background": result["summary"][c.index]["background"]}
            for c in info.channels
        ],
    }
    (WEB / "data/field.json").write_text(json.dumps(meta, indent=1) + "\n")
    rgb = np.zeros((h, w, 3))
    for plane, c in zip(planes, meta["channels"], strict=True):
        rgb += np.clip((plane.astype(float) - c["min"]) / (c["max"] - c["min"]), 0, 1)[..., None] * [int(c["color"][i : i + 2], 16) for i in (1, 3, 5)]
    poster = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
    poster.save(WEB / "assets/field.webp", quality=82, method=6)
    full = image.data[0, 3]
    wide = np.zeros((512, 512, 3))
    for plane, c in zip(full, meta["channels"], strict=True):
        wide += np.clip((plane.astype(float) - c["min"]) / (c["max"] - c["min"]), 0, 1)[..., None] * [int(c["color"][i : i + 2], 16) for i in (1, 3, 5)]
    Image.fromarray(np.clip(wide, 0, 255).astype(np.uint8)[96:365]).resize((1200, 630), Image.Resampling.LANCZOS).save(WEB / "app/opengraph-image.png", optimize=True)


def example() -> dict:
    """One request, the recipe it becomes, and what the engine then measured."""
    store = Store()
    image = load_image(V / "data/demo_if_zstack.tif")
    info = store.add_image(image)
    text = "Count nuclei in slice 4 and tell me what share is positive in the green channel. Skip anything under 100 pixels."
    answer = ai_orchestrator.interpret(text, info)
    params = answer.recipe.immunofluorescence
    assert params is not None
    _, result, _ = runner.run(image, params)
    marker = next(s for s in result["summary"] if s["positive_percent"] is not None)

    blot = load_image(V / "data/demo_wb.tif")
    wb = WesternBlotParams(band_names=["Target", "GAPDH"], reference_band="GAPDH", control_group="Control", lane_groups=["Control", "Control", "siRNA", "siRNA", "Drug 1x", "Drug 1x", "Drug 3x", "Drug 3x"])
    wb_params, wb_result, _ = runner.run(blot, wb)
    wb_run = store.add_analysis("western_blot", wb_params.model_dump(), wb_result, blot)
    record = export.audit(wb_run)

    b = export.brand()
    generic = lambda s: s.replace(b["name"], "{{name}}").replace(b["url"], "{{url}}").replace(b["copyrightHolder"], "{{holder}}").replace(f"v{b['version']}", "v{{version}}")  # noqa: E731
    return {
        "request": text, "steps": answer.steps,
        "recipe": params.model_dump(exclude_defaults=True) | {"segmentation": params.segmentation.model_dump(include={"method", "min_area_px", "use_watershed"})},
        "result": {"cells": result["count"], "positive": marker["positive_count"], "percent": marker["positive_percent"], "threshold": result["threshold"]["lower"]},
        "methods": generic(export.methods(wb_run)),
        "audit": {"sha256": record["input"]["sha256"], "dtype": record["input"]["dtype"], "results_sha256": record["results_sha256"], "file": record["input"]["file"]},
        "fold": [{"group": s["group"], "mean": s["mean"], "sd": s["sd"], "design": d} for s, d in zip(wb_result["summary"], (g[1] for g in demo.WB_GROUPS), strict=True)],
    }


(WEB / "data").mkdir(parents=True, exist_ok=True)
(WEB / "public/demo").mkdir(parents=True, exist_ok=True)
field()
(WEB / "data/example.json").write_text(json.dumps(example(), indent=1) + "\n")
(WEB / "data/validation.json").write_text(json.dumps(validation(), separators=(",", ":")) + "\n")
print(json.dumps(json.loads((WEB / "data/validation.json").read_text())["table"], indent=0))
print(json.dumps(json.loads((WEB / "data/example.json").read_text()), indent=1)[:2600])
