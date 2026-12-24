"""Checks results against answers that are known by construction, independent of ImageJ."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
from engine import demo
from engine.core.coloc import colocalize, costes_threshold, pearson
from engine.core.measurements import ctcf, measure_mask, shape_mask
from engine.io import load_image
from engine.modules import immunofluorescence as fluo
from engine.modules import western_blot as wb

PIXEL = 0.207


# --------------------------------------------------------------------------- region statistics: 99.9 %+


@pytest.mark.parametrize("name", ["rectangle", "disk", "ellipse", "l_shape", "ring", "pixel", "square_2x2", "ramp"])
def test_phantom_statistics(name: str, truth: dict, tif) -> None:
    expected = truth["measure"]["objects"][name]
    m = measure_mask(tif("phantom_measure.tif"), tif("phantom_measure_labels.tif") == expected["label"], PIXEL)
    assert m.area_px == expected["area_px"]
    assert m.raw_int_den == expected["raw_int_den"]
    assert m.mean == pytest.approx(expected["mean"], rel=1e-14)
    assert m.std == pytest.approx(expected["std"], rel=1e-12, abs=1e-12)
    assert (m.min, m.max) == (expected["min"], expected["max"])
    assert m.area == pytest.approx(expected["area_px"] * PIXEL**2, rel=1e-14)
    assert m.int_den == pytest.approx(expected["area_px"] * PIXEL**2 * expected["mean"], rel=1e-14)
    assert ctcf(m.raw_int_den, m.area_px, truth["measure"]["background"]) == expected["ctcf_raw"]


def test_nucleus_measurements(truth: dict, tif) -> None:
    """RawIntDen is exact; CTCF recovers the noise-free signal to within 0.1 %."""
    t = truth["if_zstack"]
    planes, labels = tif("demo_if_zstack.tif")[t["measure_slice"]], tif("demo_if_labels.tif")
    x, y, w, h = t["background_roi"]
    for c in (0, 1):
        background = planes[c][y : y + h, x : x + w].astype(np.float64).mean()
        for n in t["nuclei"]:
            m = measure_mask(planes[c], labels == n["label"])
            assert m.raw_int_den == n["raw_int_den"][c]
            if c == 0 or n["marker_positive"]:
                assert ctcf(m.raw_int_den, m.area_px, background) == pytest.approx(n["ctcf"][c], rel=1e-3)


def test_full_if_workflow(truth: dict, data_dir: Path) -> None:
    t = truth["if_zstack"]
    result, labels = fluo.analyze(load_image(data_dir / "demo_if_zstack.tif"), z=t["measure_slice"], positivity={1: None})
    assert result["count"] == t["nucleus_count"] == labels.max()
    marker = result["summary"][1]
    assert marker["positive_count"] == t["marker_positive_count"]
    assert marker["positive_percent"] == t["marker_positive_percent"] == 62.5
    for s, offset in zip(result["summary"], t["offsets"], strict=True):
        assert s["background"] == pytest.approx(offset, abs=1.5)


# --------------------------------------------------------------------------- western blot: 99 %+


@pytest.mark.parametrize("method", ["gel_analyzer", "rolling_ball", "local_edge"])
@pytest.mark.parametrize("inverted", [False, True], ids=["bright-bands", "dark-bands"])
def test_fold_change(method: str, inverted: bool, truth: dict, tif) -> None:
    t = truth["western_blot"]
    image = 65535 - tif("demo_wb.tif") if inverted else tif("demo_wb.tif")
    found = wb.detect(image)
    assert found.dark_background is not inverted
    assert len(found.lanes) == 8
    assert len(found.bands) == 16
    for lane, expected in zip(found.lanes, t["lanes"], strict=True):
        assert abs(lane.x + lane.width / 2 - (expected["x"] + expected["width"] / 2)) <= 2
        lane.group = expected["group"]
    for band in found.bands:
        band.name = {"Band 1": "Target", "Band 2": "GAPDH"}[band.name]
    result = wb.quantify(image, found.lanes, found.bands, dark_background=found.dark_background, method=method, reference_band="GAPDH", control_group="Control")
    measured = {s["group"]: s["mean"] for s in result["summary"]}
    for group, ratio in t["expected_fold_change"].items():
        assert measured[group] == pytest.approx(ratio, rel=0.01), group


def test_band_volume(truth: dict, tif) -> None:
    """Absolute signal, not only ratios: the profile integral recovers the designed volume within 1 %."""
    t = truth["western_blot"]
    found = wb.detect(tif("demo_wb.tif"))
    result = wb.quantify(tif("demo_wb.tif"), found.lanes, found.bands, dark_background=True)
    for r in result["rows"]:
        design = t["lanes"][r["lane"] - 1]["bands"][{"Band 1": "target", "Band 2": "GAPDH"}[r["band"]]]
        assert r["volume"] == pytest.approx(design["volume"], rel=0.01)


def test_missing_band_is_measured_as_nothing(tif) -> None:
    """An empty lane keeps its place, and its missing band reads as (almost) zero."""
    image = tif("demo_wb.tif").copy()
    image[:, 288:384] = image[:, 273:277].mean(axis=1, keepdims=True).astype(np.uint16)
    found = wb.detect(image)
    assert len(found.lanes) == 8
    lost = [b for b in found.bands if b.lane == 3]
    assert len(lost) == 2 and not any(b.detected for b in lost)
    rows = wb.quantify(image, found.lanes, found.bands, dark_background=True)["rows"]
    typical = np.median([r["volume"] for r in rows if r["lane"] != 3])
    assert all(abs(r["volume"]) < 0.02 * typical for r in rows if r["lane"] == 3)


def test_saturated_bands_are_reported(tif) -> None:
    image = np.minimum(tif("demo_wb.tif").astype(np.int64) * 8, 65535).astype(np.uint16)
    found = wb.detect(image)
    assert any("saturated" in w for w in wb.quantify(image, found.lanes, found.bands, dark_background=True)["warnings"])


def test_blank_blot_says_so() -> None:
    blank = np.random.default_rng(1).normal(2000, 15, (300, 400)).astype(np.uint16)
    found = wb.detect(blank)
    assert not found.bands and found.warnings


# --------------------------------------------------------------------------- colocalization: 99.5 %+


def test_pearson_by_design(truth: dict, tif) -> None:
    a, b = tif("phantom_pearson.tif")
    r = pearson(a, b)
    assert r == pytest.approx(truth["pearson"]["pearson_exact"], abs=1e-12)
    assert r == pytest.approx(0.6, rel=1e-5)


@pytest.mark.parametrize("r", [-0.8, 0.0, 0.3, 0.95])
def test_pearson_range(r: float) -> None:
    a, b = demo.make_pearson_phantom(r, seed=3).image
    assert pearson(a, b) == pytest.approx(r, abs=1e-4)


def test_manders_by_design(truth: dict, tif) -> None:
    a, b = tif("phantom_manders.tif")
    c = colocalize(a, b)
    assert c.m1 == pytest.approx(truth["manders"]["m1"], abs=1e-14) == 0.25
    assert c.m2 == pytest.approx(truth["manders"]["m2"], abs=1e-14)
    assert c.pearson == pytest.approx(truth["manders"]["pearson_exact"], abs=1e-12)


def test_costes_matches_a_brute_force_search(tif) -> None:
    """The sort-based search must find the same level as recomputing r at every threshold."""
    a, b = tif("phantom_pearson.tif")[:, :96, :96]
    found = costes_threshold(a, b)
    assert found is not None
    x, y = a.ravel().astype(float), b.ravel().astype(float)
    step_x = found.slope <= 1
    lead = x if step_x else y
    for level in np.arange(lead.max(), lead.min(), -1):
        t1, t2 = (level, np.floor(level * found.slope + found.intercept + 0.5)) if step_x else (np.floor((level - found.intercept) / found.slope + 0.5), level)
        below = (x < t1) | (y < t2)
        if pearson(x[below], y[below]) < 1e-4:
            break
    assert (found.ch1, found.ch2) == (t1, t2)


def test_unreached_costes_threshold_is_flagged(tif) -> None:
    """In this crop the pixels below every threshold stay correlated; the result must say so."""
    a, b = (x[180:300, 180:300] for x in (tif("coloc_a.tif"), tif("coloc_b.tif")))
    found = costes_threshold(a, b)
    assert found is not None and found.r_below > 1e-4
    assert any("best effort" in w for w in found.warnings)


def test_anticorrelated_channels_have_no_costes_threshold() -> None:
    a, b = demo.make_pearson_phantom(-0.5, seed=5).image
    c = colocalize(a, b)
    assert c.costes is None and np.isnan(c.tm1) and c.warnings


# --------------------------------------------------------------------------- drawn regions


def test_shape_masks() -> None:
    assert shape_mask((50, 60), "rect", [[10, 5], [20, 25]]).sum() == 200
    assert shape_mask((50, 60), "polygon", [[10, 5], [20, 5], [20, 25], [10, 25]]).sum() == 200
    assert shape_mask((200, 200), "ellipse", [[50, 50], [150, 130]]).sum() == pytest.approx(np.pi * 50 * 40, rel=2e-3)
    triangle = shape_mask((100, 100), "polygon", [[0, 0], [100, 0], [0, 100]])
    assert triangle.sum() == pytest.approx(5000, rel=0.01)
    with pytest.raises(ValueError):
        shape_mask((10, 10), "polygon", [[0, 0], [1, 1]])
