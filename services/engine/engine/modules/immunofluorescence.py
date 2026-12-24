"""Immunofluorescence: segment nuclei, measure cells per channel, CTCF, positivity, colocalization."""

from __future__ import annotations

import importlib.util
import math
from typing import Any, Literal

import numpy as np
from scipy import ndimage as ndi

from engine.core.background import subtract_background
from engine.core.coloc import colocalize, scatter_histogram
from engine.core.ij_threshold import Threshold, auto_threshold
from engine.core.measurements import ctcf, measure_labels, shape_mask
from engine.core.watershed import watershed_mask
from engine.io import ImageData

Projection = Literal["max", "sum", "mean", "slice"]

EIGHT = np.ones((3, 3), bool)


def get_plane(image: ImageData, channel: int, projection: str = "slice", z: int = 0, t: int = 0) -> np.ndarray:
    return image.plane(channel, z, t) if projection == "slice" else image.project(channel, projection, t)


# --------------------------------------------------------------------------- segmentation


def cellpose_available() -> bool:
    return importlib.util.find_spec("cellpose") is not None


def cellpose_device() -> str:
    """Best available device for the optional Cellpose adapter."""
    try:
        import torch
    except ImportError:
        return "cpu"
    if torch.cuda.is_available():
        return "cuda"
    return "mps" if torch.backends.mps.is_available() else "cpu"


def _segment_cellpose(plane: np.ndarray, diameter: float | None) -> np.ndarray:
    import torch
    from cellpose import models

    device = torch.device(cellpose_device())
    model = models.CellposeModel(gpu=device.type != "cpu", device=device)
    masks = model.eval(plane.astype(np.float32), diameter=diameter)[0]
    return np.asarray(masks, dtype=np.int32)


def segment(
    plane: np.ndarray, *, method: str = "Otsu", histogram: str = "256", manual_threshold: float | None = None,
    background_radius: float = 0.0, blur_sigma: float = 0.0, fill_holes: bool = True, use_watershed: bool = True,
    min_area_px: int = 50, max_area_px: int | None = None, exclude_edges: bool = False,
    engine: str = "threshold", diameter: float | None = None, region: np.ndarray | None = None,
) -> tuple[np.ndarray, Threshold | None, list[str]]:
    """Labels objects in a raw plane. Filtering affects the mask only, never the measured pixels."""
    notes: list[str] = []
    threshold: Threshold | None = None
    if engine == "cellpose" and not cellpose_available():
        notes.append("Cellpose is not installed, so threshold + watershed was used instead. Install it with: pip install cellpose")
        engine = "threshold"
    if engine == "cellpose":
        labels = _segment_cellpose(plane, diameter)
    else:
        work: np.ndarray = plane
        if background_radius > 0:
            work = subtract_background(work, background_radius)
        if blur_sigma > 0:
            work = ndi.gaussian_filter(work.astype(np.float64), blur_sigma, mode="nearest")
        if manual_threshold is not None:
            top = float(np.iinfo(plane.dtype).max) if np.issubdtype(plane.dtype, np.integer) else math.inf
            threshold = Threshold("Manual", "256", True, -1, float(manual_threshold), top)
        else:
            mode = "full" if histogram == "full" and work.dtype == np.uint16 else "256"
            if histogram == "full" and mode == "256":
                notes.append("The full histogram needs unfiltered 16-bit pixels, so the 256-bin histogram was used.")
            threshold = auto_threshold(work, method, histogram=mode, mask=region)  # type: ignore[arg-type]
        mask = threshold.mask(work)
        if fill_holes:
            mask = ndi.binary_fill_holes(mask)
        labels = ndi.label(watershed_mask(mask) if use_watershed else mask, structure=EIGHT)[0]
    if region is not None:
        labels = np.where(region, labels, 0)
    sizes = np.bincount(labels.ravel())
    drop = sizes < max(min_area_px, 1)
    if max_area_px:
        drop |= sizes > max_area_px
    if exclude_edges:
        border = np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]])
        drop[np.unique(border)] = True
    drop[0] = False
    labels = np.where(drop[labels], 0, labels)
    kept = np.unique(labels)
    remap = np.zeros(sizes.size, np.int32)
    remap[kept[kept > 0]] = np.arange(1, int((kept > 0).sum()) + 1)
    return remap[labels], threshold, notes


def expand_labels(labels: np.ndarray, distance: float) -> np.ndarray:
    """Grows each nucleus by ``distance`` pixels without crossing into its neighbour."""
    if distance <= 0:
        return labels
    dist, (iy, ix) = ndi.distance_transform_edt(labels == 0, return_indices=True)
    return np.where(dist <= distance, labels[iy, ix], 0).astype(np.int32)


# --------------------------------------------------------------------------- background


def background_level(plane: np.ndarray, labels: np.ndarray, *, roi: np.ndarray | None = None) -> tuple[float, int]:
    """Mean raw background and the number of pixels behind it.

    A drawn region is averaged as is, which is the textbook CTCF procedure. Otherwise the
    background is the mean of pixels far from every nucleus, so that cytoplasm is not counted:
    at least two nuclear radii, relaxed only when the field is too crowded. Pixels more than
    3 SD from the median (debris, out-of-focus signal) are dropped.
    """
    if roi is not None:
        values = plane[roi].astype(np.float64)
        if not values.size:
            raise ValueError("The background region contains no pixels.")
        return float(values.mean()), int(values.size)
    sizes = np.bincount(labels.ravel())[1:]
    sizes = sizes[sizes > 0]
    clearance = max(12.0, 2.0 * math.sqrt(float(np.median(sizes)) / math.pi)) if sizes.size else 0.0
    distance = ndi.distance_transform_edt(labels == 0) if sizes.size else np.ones(labels.shape)
    away = distance > clearance
    while away.sum() < max(200, 0.005 * plane.size) and clearance > 1:
        clearance *= 0.75
        away = distance > clearance
    if not away.any():
        raise ValueError("Cells cover the whole image. Draw a background region by hand.")
    values = plane[away].astype(np.float64)
    for _ in range(12):
        med = float(np.median(values))
        sd = 1.4826 * float(np.median(np.abs(values - med)))
        kept = values[np.abs(values - med) <= 3 * max(sd, 0.5)]
        if kept.size == values.size:
            break
        values = kept
    return float(values.mean()), int(values.size)


# --------------------------------------------------------------------------- full analysis


def analyze(
    image: ImageData, *, nuclear_channel: int = 0, measure_channels: list[int] | None = None, projection: str = "slice",
    z: int = 0, t: int = 0, segmentation: dict[str, Any] | None = None, cell_expansion_px: float = 0.0,
    background_roi: dict[str, Any] | None = None, positivity: dict[int, float | None] | None = None,
) -> tuple[dict[str, Any], np.ndarray]:
    """Segments on one channel, then measures every channel on raw pixels under those labels.

    ``positivity`` maps a channel to a threshold on mean intensity per cell; ``None`` picks
    Otsu's threshold over the cells' own background-corrected means.
    """
    n_channels = image.data.shape[2]
    channels = measure_channels if measure_channels is not None else list(range(n_channels))
    planes = {c: get_plane(image, c, projection, z, t) for c in dict.fromkeys([nuclear_channel, *channels])}
    labels, threshold, notes = segment(planes[nuclear_channel], **(segmentation or {}))
    count = int(labels.max())
    regions = expand_labels(labels, cell_expansion_px)
    roi = shape_mask(labels.shape, background_roi["kind"], background_roi["points"]) if background_roi else None
    um = image.pixel_size_um or 1.0
    if image.pixel_size_um is None:
        notes.append("The file has no pixel size, so areas and lengths are in pixels.")
    if image.lossy:
        notes.append("The source file uses lossy compression; treat intensities as approximate.")

    cells: list[dict[str, Any]] = [{"label": i, "channels": {}} for i in range(1, count + 1)]
    summary: list[dict[str, Any]] = []
    for c in channels:
        plane = planes[c]
        bg, bg_n = background_level(plane, regions, roi=roi)
        measured = measure_labels(plane, regions, um)
        means = np.array([measured[i].mean for i in range(1, count + 1)])
        cutoff: float | None = None
        if positivity is not None and c in positivity:
            given = positivity[c]
            cutoff = float(given) if given is not None else _split_cells(means, bg)
        for cell in cells:
            m = measured[cell["label"]]
            row = m.to_dict()
            row["ctcf"] = ctcf(m.raw_int_den, m.area_px, bg)
            row["positive"] = bool(m.mean >= cutoff) if cutoff is not None else None
            cell["channels"][str(c)] = row
        values = [cell["channels"][str(c)]["ctcf"] for cell in cells]
        positives = sum(bool(cell["channels"][str(c)]["positive"]) for cell in cells)
        summary.append({
            "channel": c, "name": image.channel_names[c], "background": bg, "background_px": bg_n,
            "mean_ctcf": float(np.mean(values)) if values else None,
            "sd_ctcf": float(np.std(values, ddof=1)) if len(values) > 1 else None,
            "mean_intensity": float(means.mean()) if count else None, "positivity_cutoff": cutoff,
            "positive_count": positives if cutoff is not None else None,
            "positive_percent": 100.0 * positives / count if cutoff is not None and count else None,
        })
    if count == 0:
        notes.append("No objects were found. Try another threshold method or a smaller minimum area.")
    for cell in cells:
        first = cell["channels"][str(channels[0])] if channels else None
        cell["x"], cell["y"] = (first["x"], first["y"]) if first else (0.0, 0.0)
    result = {
        "count": count, "cells": cells, "summary": summary, "warnings": notes,
        "threshold": {"method": threshold.method, "histogram": threshold.histogram, "lower": threshold.lower, "upper": min(threshold.upper, 1e30)} if threshold else None,
        "segmentation_engine": "cellpose" if threshold is None else "threshold",
    }
    return result, regions


def _split_cells(means: np.ndarray, background: float) -> float | None:
    """Otsu over per-cell means. ``None`` if the cells do not fall into two groups."""
    if means.size < 4 or means.max() <= means.min():
        return None
    values = np.sort(means)
    n = values.size
    k = np.arange(1, n)
    left, total = np.cumsum(values)[:-1], values.sum()
    between = k * (n - k) * (left / k - (total - left) / (n - k)) ** 2
    i = int(np.argmax(between))
    explained = between[i] / n / max(float(((values - values.mean()) ** 2).sum()), 1e-12)
    if explained < 0.6 or values[i + 1] - background < 2 * max(values[i] - background, 0.0) * 0.6:
        return None
    return float((values[i] + values[i + 1]) / 2)


def analyze_colocalization(
    image: ImageData, channel_a: int, channel_b: int, *, projection: str = "slice", z: int = 0, t: int = 0,
    roi: dict[str, Any] | None = None, subtract_radius: float = 0.0,
) -> dict[str, Any]:
    if channel_a == channel_b:
        raise ValueError("Choose two different channels.")
    a, b = (get_plane(image, c, projection, z, t) for c in (channel_a, channel_b))
    if subtract_radius > 0:
        a, b = (np.clip(np.rint(subtract_background(p, subtract_radius)), 0, None).astype(p.dtype) if p.dtype.kind == "u" else subtract_background(p, subtract_radius) for p in (a, b))
    mask = shape_mask(a.shape, roi["kind"], roi["points"]) if roi else None
    c = colocalize(a, b, mask)

    def num(v: float) -> float | None:
        return v if math.isfinite(v) else None

    warnings = list(c.warnings)
    if projection != "slice" and image.data.shape[1] > 1:
        warnings.append("Projections stack signals from different depths, which can create false overlap. Prefer a single slice.")
    return {
        "channel_a": channel_a, "channel_b": channel_b, "n_pixels": c.n_pixels, "pearson": c.pearson,
        "pearson_above": num(c.pearson_above), "pearson_below": num(c.pearson_below), "m1": num(c.m1), "m2": num(c.m2),
        "tm1": num(c.tm1), "tm2": num(c.tm2),
        "costes": {"slope": c.costes.slope, "intercept": c.costes.intercept, "threshold_a": c.costes.ch1, "threshold_b": c.costes.ch2} if c.costes else None,
        "scatter": scatter_histogram(a, b, mask=mask), "warnings": warnings,
    }
