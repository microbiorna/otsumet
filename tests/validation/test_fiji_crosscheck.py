"""Compares the engine with numbers recorded from a real Fiji (see fiji_reference/provenance.json).

The reference files are committed, so this runs without Fiji. ``make fiji-reference`` renews them.
"""

from __future__ import annotations

import csv
import json
from pathlib import Path

import numpy as np
import pytest
from engine.core import gel
from engine.core.background import subtract_background
from engine.core.coloc import colocalize
from engine.core.ij_threshold import auto_threshold
from engine.core.measurements import measure_labels, measure_mask
from engine.core.watershed import watershed_mask
from engine.io import load_image
from engine.modules import immunofluorescence as fluo
from generate_fiji_macros import BACKGROUND_CASES, bg_name
from scipy import ndimage as ndi

EIGHT = np.ones((3, 3))
COLUMNS = {
    "Area": "area", "Mean": "mean", "StdDev": "std", "Mode": "mode", "Min": "min", "Max": "max", "Median": "median", "IntDen": "int_den",
    "RawIntDen": "raw_int_den", "Perim.": "perimeter", "Circ.": "circularity", "Feret": "feret", "MinFeret": "min_feret",
}
SHAPE = {"Perim.", "Circ."}


def rows(path: Path) -> list[dict[str, str]]:
    with path.open(newline="") as f:
        return list(csv.DictReader(f))


def test_reference_was_made_from_these_images(fiji_dir: Path, truth: dict) -> None:
    provenance = json.loads((fiji_dir / "provenance.json").read_text())
    assert provenance["input_sha256_pixels"] == truth["sha256_pixels"], "Images changed: run `make fiji-reference`."


# --------------------------------------------------------------------------- thresholds


def threshold_cases() -> list[dict[str, str]]:
    """All recorded cases except the eight where ImageJ overflows; test_moments_full_histogram covers those."""
    cases = rows(Path(__file__).parent / "fiji_reference" / "thresholds.csv")
    return [c for c in cases if not (c["method"] == "Moments" and c["histogram"] == "16-bit")]


@pytest.mark.parametrize("case", threshold_cases(), ids=lambda c: f"{c['image'][:-4]}-{c['method']}-{c['histogram']}-{c['background']}")
def test_threshold(case: dict[str, str], tif) -> None:
    image = tif(case["image"])
    t = auto_threshold(image, case["method"], dark_background=case["background"] == "dark", histogram="full" if case["histogram"] == "16-bit" else "256")
    assert t.lower == pytest.approx(float(case["lower"]), rel=1e-7)
    assert t.upper == pytest.approx(float(case["upper"]), rel=1e-7)
    assert int(t.mask(image).sum()) == int(case["foreground"])


def test_moments_full_histogram(fiji_dir: Path, tif) -> None:
    """ImageJ 1.54 computes ``i*i*i`` in a 32-bit int. Emulating that overflow gives ImageJ's number."""
    checked = 0
    for case in rows(fiji_dir / "thresholds.csv"):
        if case["method"] != "Moments" or case["histogram"] != "16-bit" or case["background"] != "dark":
            continue
        image = tif(case["image"])
        first = int(image.min())
        h = np.bincount(image.ravel())[first:].astype(np.float64)
        p = h / h.sum()
        i32 = np.arange(p.size, dtype=np.int32)
        with np.errstate(over="ignore", invalid="ignore"):
            m1, m2, m3 = (np.cumsum(x.astype(np.float64) * p)[-1] for x in (i32, i32 * i32, i32 * i32 * i32))
            cd = m2 - m1 * m1
            c0, c1 = (-m2 * m2 + m1 * m3) / cd, (-m3 + m2 * m1) / cd
            root = np.sqrt(c1 * c1 - 4 * c0)
            p0 = (0.5 * (-c1 + root) - m1) / root
        above = np.flatnonzero(np.cumsum(p) > p0)
        imagej = (int(above[0]) if above.size else 0) + first
        assert imagej == int(float(case["lower"])), "the known ImageJ defect no longer explains the difference"
        assert auto_threshold(image, "Moments", histogram="full").lower > 2 * imagej
        checked += 1
    assert checked == 4


# --------------------------------------------------------------------------- measurements


def test_particles(fiji_dir: Path, tif) -> None:
    """All 13 descriptors of 417 irregular particles, against Analyze Particles."""
    image = tif("phantom_blobs.tif")
    labels, count = ndi.label(image >= 140, structure=EIGHT)
    reference = rows(fiji_dir / "particles.csv")
    assert count == len(reference) > 400
    ours = measure_labels(image, labels)
    for r in reference:
        m = ours[int(labels[int(float(r["YStart"])), int(float(r["XStart"]))])].to_dict()
        for column, key in COLUMNS.items():
            assert m[key] == pytest.approx(float(r[column]), rel=2e-8, abs=1e-8), (column, r["XStart"], r["YStart"])


def test_calibrated_statistics(fiji_dir: Path, tif) -> None:
    """16-bit intensity statistics in µm-calibrated images, 80 regions."""
    checked = 0
    for r in rows(fiji_dir / "measurements.csv"):
        if r["image"] == "phantom_measure.tif":
            image, labels = tif("phantom_measure.tif"), tif("phantom_measure_labels.tif")
        else:
            image, labels = tif("demo_if_zstack.tif")[3, int(r["channel"])], tif("demo_if_labels.tif")
        m = measure_mask(image, labels == int(r["label"]), 0.207).to_dict()
        for column, key in COLUMNS.items():
            if column in SHAPE:  # "Create Selection" traces differently from Analyze Particles, which we follow
                continue
            assert m[key] == pytest.approx(float(r[column]), rel=1e-8, abs=1e-8), (r["image"], r["label"], column)
        checked += 1
    assert checked == 80


# --------------------------------------------------------------------------- background


@pytest.mark.parametrize("case", BACKGROUND_CASES, ids=bg_name)
def test_background(case, tif, fiji_image) -> None:
    name, radius, sliding, light, smooth = case
    image, reference = tif(f"{name}.tif"), fiji_image(bg_name(case)).astype(np.float64)
    ours = subtract_background(
        image, radius, method="sliding_paraboloid" if sliding else "rolling_ball", light_background=light, smooth=smooth, round_like_imagej=True,
    )
    diff = np.abs(ours - reference)
    if image.dtype == np.float32:
        assert diff.max() < 2e-4  # ImageJ computes in single precision
    else:
        assert diff.max() <= 1  # a gray level, where float32 rounding falls on the other side of .5
        assert (diff > 0).mean() < 0.0025


# --------------------------------------------------------------------------- watershed, gels, projections


@pytest.mark.parametrize("reference", ["mask_after_watershed", "blobs_watershed_110", "blobs_watershed_125", "blobs_watershed_140"])
def test_watershed_is_pixel_exact(reference: str, tif, fiji_image) -> None:
    mask = fiji_image("mask_before_watershed") > 0 if reference.startswith("mask") else tif("phantom_blobs.tif") >= int(reference[-3:])
    np.testing.assert_array_equal(watershed_mask(mask), fiji_image(reference) > 0)


def test_nucleus_mask_and_count(data_dir: Path, fiji_dir: Path, fiji_image) -> None:
    image = load_image(data_dir / "demo_if_zstack.tif")
    unsplit, _, _ = fluo.segment(image.plane(0, 3), use_watershed=False, min_area_px=1)
    np.testing.assert_array_equal(unsplit > 0, fiji_image("mask_before_watershed") > 0)
    split, _, _ = fluo.segment(image.plane(0, 3))
    assert split.max() == int(rows(fiji_dir / "watershed.csv")[0]["count"]) == 24


def test_gel_profiles_and_areas(fiji_dir: Path, truth: dict, tif) -> None:
    image, lanes = tif("demo_wb.tif"), truth["western_blot"]["lanes"]
    ours = {lane["index"]: gel.lane_profile(image, lane["x"], lane["width"]) for lane in lanes}
    for r in rows(fiji_dir / "gel_profiles.csv"):
        assert ours[int(r["lane"])][int(r["y"])] == pytest.approx(float(r["value"]), abs=1e-6)
    for r in rows(fiji_dir / "gel_areas.csv"):
        assert gel.peak_area(ours[int(r["lane"])], int(r["start"]), int(r["end"])) == pytest.approx(float(r["area"]), rel=1e-9)


def test_projections(data_dir: Path, fiji_dir: Path) -> None:
    image = load_image(data_dir / "demo_if_zstack.tif")
    names = {"Max Intensity": "max", "Sum Slices": "sum", "Average Intensity": "mean"}
    for r in rows(fiji_dir / "projections.csv"):
        p = image.project(int(r["channel"]), names[r["projection"]]).astype(np.float64)
        assert p.mean() == pytest.approx(float(r["Mean"]), rel=1e-6)
        # ImageJ lists the maximum of an averaged composite as a whole gray level.
        assert (np.rint(p.max()) if r["projection"].startswith("Average") else p.max()) == pytest.approx(float(r["Max"]), rel=1e-6)
        assert p.sum() == pytest.approx(float(r["RawIntDen"]), rel=1e-6)


# --------------------------------------------------------------------------- colocalization


@pytest.mark.parametrize("dataset", ["demo", "pearson"])
def test_coloc2(dataset: str, fiji_dir: Path, tif) -> None:
    reference = {(r["regression"], r["quantity"]): float(r["value"]) for r in rows(fiji_dir / "coloc2.csv") if r["dataset"] == dataset}
    a, b = (tif("coloc_a.tif"), tif("coloc_b.tif")) if dataset == "demo" else tif("phantom_pearson.tif")
    c = colocalize(a, b)
    assert c.costes is not None

    def ref(quantity: str) -> float:
        return reference["Costes", quantity]

    assert c.pearson == pytest.approx(ref("Pearson's R value (no threshold)"), abs=1e-12)
    assert c.m1 == pytest.approx(ref("Manders' M1 (Above zero intensity of Ch2)"), abs=1e-12)
    assert c.m2 == pytest.approx(ref("Manders' M2 (Above zero intensity of Ch1)"), abs=1e-12)
    assert c.costes.slope == pytest.approx(ref("slope"), rel=3e-5)
    # Coloc 2's own Costes and Bisection searches differ by one gray level on these images.
    assert abs(c.costes.ch1 - ref("ch1max")) <= 1
    assert abs(c.costes.ch2 - ref("ch2max")) <= 1
    assert c.tm1 == pytest.approx(ref("Manders' tM1 (Above autothreshold of Ch2)"), abs=1e-4)
    assert c.tm2 == pytest.approx(ref("Manders' tM2 (Above autothreshold of Ch1)"), abs=1e-4)
    assert c.pearson_above == pytest.approx(ref("Pearson's R value (above threshold)"), abs=1e-4)
