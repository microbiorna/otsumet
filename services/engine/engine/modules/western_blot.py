"""Western blot densitometry: find lanes and bands, integrate, normalize, compare groups."""

from __future__ import annotations

import math
from collections import defaultdict
from dataclasses import dataclass, field

import numpy as np
from scipy import ndimage as ndi

from engine.core import gel
from engine.core.background import subtract_background

#: Rows either side of the band used for local-edge background.
EDGE_ROWS = 4


@dataclass
class Lane:
    index: int
    x: int
    width: int
    group: str = ""
    label: str = ""


@dataclass
class Band:
    lane: int
    name: str
    start: int
    end: int
    position: int
    detected: bool = True


@dataclass
class Detection:
    lanes: list[Lane]
    bands: list[Band]
    dark_background: bool
    warnings: list[str] = field(default_factory=list)


def guess_dark_background(image: np.ndarray) -> bool:
    """Bands cover a minority of a blot, so the median sits near the background end of the range."""
    lo, mid, hi = np.percentile(image, [0.5, 50, 99.5])
    return bool(mid - lo <= hi - mid)


def _signal(image: np.ndarray, dark_background: bool) -> np.ndarray:
    """Coarse background-free signal, for detection only. Never used for quantification."""
    img = image.astype(np.float64)
    img = img if dark_background else -img
    return np.clip(subtract_background(ndi.gaussian_filter(img, 1.5), 50.0), 0, None)


def detect_lanes(image: np.ndarray, dark_background: bool, expected: int | None = None) -> list[Lane]:
    """Equal-width lanes from the horizontal signal projection; empty lanes are filled in by pitch."""
    signal = _signal(image, dark_background)
    rows = np.sort(signal, axis=0)[-max(image.shape[0] // 12, 8) :].mean(axis=0)
    rows = ndi.gaussian_filter1d(rows, 2.0)
    base = float(np.percentile(rows, 10))
    scale = float(np.percentile(rows, 98)) - base
    if scale <= 6 * max(float(np.std(np.diff(rows))), 1e-9) and scale < 1e-6:
        return []
    # Compress the range so a faint lane next to a saturated one still counts.
    level = np.sqrt(np.clip((rows - base) / scale, 0, 1)) if scale > 0 else np.zeros_like(rows)
    runs = ndi.find_objects(ndi.label(level > 0.32)[0])
    segments = [(s[0].start, s[0].stop) for s in runs if s[0].stop - s[0].start >= max(6, image.shape[1] // 120)]
    if not segments:
        return []
    widths = np.array([b - a for a, b in segments])
    typical = float(np.median(widths))
    segments = [s for s, n in zip(segments, widths, strict=True) if n >= 0.4 * typical]
    centers = [(a + b) / 2 for a, b in segments]
    if len(centers) >= 3:  # fill gaps that are a whole number of lane pitches wide
        pitch = float(np.median(np.diff(centers)))
        filled = [centers[0]]
        for c in centers[1:]:
            missing = round((c - filled[-1]) / pitch) - 1
            step = (c - filled[-1]) / (missing + 1)
            filled += [filled[-1] + step * (k + 1) for k in range(max(missing, 0))]
            filled.append(c)
        centers = filled
        width = min(1.12 * typical, 0.94 * pitch)
    else:
        width = 1.12 * typical
    if expected and expected != len(centers) and expected > 1:
        pitch = (centers[-1] - centers[0]) / (expected - 1) if len(centers) > 1 else image.shape[1] / expected
        first = centers[0] if len(centers) > 1 else pitch / 2
        centers = [first + i * pitch for i in range(expected)]
        width = min(width, 0.94 * pitch)
    w = max(round(width), 4)
    out = []
    for i, c in enumerate(centers, start=1):
        x = int(np.clip(round(c - w / 2), 0, image.shape[1] - w))
        out.append(Lane(i, x, w))
    return out


def detect_bands(image: np.ndarray, lanes: list[Lane], dark_background: bool, min_height: float = 0.03) -> list[Band]:
    """Bands per lane, grouped into rows so the same protein shares one name across lanes.

    A lane where the row's band was not found still gets an entry (``detected=False``) at the
    row's position, because a missing band is a measurement of zero, not a missing value.
    """
    found: list[tuple[int, gel.Peak]] = []
    for lane in lanes:
        profile = gel.orient(gel.lane_profile(image, lane.x, lane.width), dark_background)
        found += [(lane.index, p) for p in gel.detect_peaks(profile, min_height=min_height)]
    if not found:
        return []
    found.sort(key=lambda t: t[1].position)
    typical = float(np.median([p.end - p.start for _, p in found]))
    rows: list[list[tuple[int, gel.Peak]]] = [[found[0]]]
    for item in found[1:]:
        row = rows[-1]
        center = float(np.mean([p.position for _, p in row]))
        if item[1].position - center <= 0.45 * typical and item[0] not in {i for i, _ in row}:
            row.append(item)
        else:
            rows.append([item])
    rows = [r for r in rows if len(r) >= max(1, math.ceil(0.34 * len(lanes)))] or rows
    bands: list[Band] = []
    for k, row in enumerate(rows, start=1):
        by_lane = dict(row)
        start, end, position = (
            round(float(np.median([getattr(p, attr) for _, p in row]))) for attr in ("start", "end", "position")
        )
        for lane in lanes:
            p = by_lane.get(lane.index)
            name = f"Band {k}"
            if p:
                bands.append(Band(lane.index, name, p.start, p.end, p.position))
            else:
                bands.append(Band(lane.index, name, start, end, position, detected=False))
    return bands


def detect(image: np.ndarray, *, dark_background: bool | None = None, expected_lanes: int | None = None, min_height: float = 0.03) -> Detection:
    dark = guess_dark_background(image) if dark_background is None else dark_background
    lanes = detect_lanes(image, dark, expected_lanes)
    warnings = [] if lanes else ["No lanes were found. Draw them by hand, or check whether bands are dark or bright."]
    bands = detect_bands(image, lanes, dark, min_height) if lanes else []
    if lanes and not bands:
        warnings.append("Lanes were found but no bands stood out from the noise. Lower the minimum band height.")
    return Detection(lanes, bands, dark, warnings)


# --------------------------------------------------------------------------- quantification


def _local_edge(image: np.ndarray, lane: Lane, band: Band) -> float:
    """Median of a few rows just above and just below the band box."""
    h = image.shape[0]
    x = slice(lane.x, lane.x + lane.width)
    top = image[max(band.start - EDGE_ROWS, 0) : band.start, x]
    bottom = image[band.end + 1 : min(band.end + 1 + EDGE_ROWS, h), x]
    parts = [float(np.median(p)) for p in (top, bottom) if p.size]
    if not parts:
        raise ValueError("There is no room above or below the band to sample the background.")
    return float(np.mean(parts))


def quantify(
    image: np.ndarray, lanes: list[Lane], bands: list[Band], *, dark_background: bool, method: str = "gel_analyzer",
    rolling_radius: float = 50.0, reference_band: str | None = None, control_group: str | None = None,
) -> dict:
    """Integrates every band and derives normalized values and fold changes.

    ``method``
        ``gel_analyzer``  profile area above the valley-to-valley line (ImageJ's Gel Analyzer);
        ``rolling_ball``  2D sum after subtracting a rolling-ball background. The ball rides on
                          the lowest pixels, so noise leaves a small positive floor everywhere;
                          that floor is measured just outside the band and removed;
        ``local_edge``    2D sum minus the median of the rows just outside the band.

    All three report ``volume`` in gray levels summed over pixels, so they are comparable:
    a profile area times the lane width is a 2D volume.
    """
    if method not in ("gel_analyzer", "rolling_ball", "local_edge"):
        raise ValueError(f"Unknown band integration method {method!r}.")
    by_index = {lane.index: lane for lane in lanes}
    warnings: list[str] = []
    profiles = {
        lane.index: gel.orient(gel.lane_profile(image, lane.x, lane.width), dark_background) for lane in lanes
    }
    raw = image.astype(np.float64)
    corrected = None
    if method == "rolling_ball":
        corrected = subtract_background(raw if dark_background else -raw, rolling_radius)
    saturation = float(np.iinfo(image.dtype).max) if np.issubdtype(image.dtype, np.integer) else math.inf

    rows = []
    for band in bands:
        lane = by_index.get(band.lane)
        if lane is None:
            raise ValueError(f"Band {band.name!r} refers to lane {band.lane}, which does not exist.")
        start, end = max(min(band.start, band.end), 0), min(max(band.start, band.end), image.shape[0] - 1)
        band = Band(band.lane, band.name, start, end, band.position, band.detected)
        box = raw[start : end + 1, lane.x : lane.x + lane.width]
        area = gel.peak_area(profiles[lane.index], start, end)
        if method == "gel_analyzer":
            volume = area * lane.width
        elif method == "rolling_ball":
            assert corrected is not None
            floor = _local_edge(corrected, lane, band)
            volume = float((corrected[start : end + 1, lane.x : lane.x + lane.width] - floor).sum())
        else:
            bg = _local_edge(raw, lane, band)
            volume = float((box - bg).sum()) * (1 if dark_background else -1)
        clipped = int((box >= saturation).sum() if dark_background else (box <= 0).sum())
        if clipped:
            warnings.append(f"{band.name}, lane {lane.index}: {clipped} saturated pixels. The true signal is higher than reported.")
        rows.append({
            "lane": lane.index, "lane_label": lane.label or f"Lane {lane.index}", "group": lane.group, "band": band.name,
            "start": start, "end": end, "position": band.position, "detected": band.detected, "profile_area": area,
            "volume": volume, "area_px": int(box.size), "raw_int_den": float(box.sum()), "mean": float(box.mean()),
            "saturated_px": clipped, "normalized": None, "fold_change": None,
        })

    names = list(dict.fromkeys(b.name for b in bands))
    if reference_band is not None and reference_band not in names:
        raise ValueError(f"The loading control {reference_band!r} is not one of the bands: {', '.join(names)}.")
    if reference_band:
        reference = {r["lane"]: r["volume"] for r in rows if r["band"] == reference_band}
        for r in rows:
            ref = reference.get(r["lane"], 0.0)
            if ref <= 0:
                warnings.append(f"Lane {r['lane']}: the loading control has no signal, so the lane cannot be normalized.")
            else:
                r["normalized"] = r["volume"] / ref

    groups = list(dict.fromkeys(lane.group for lane in lanes if lane.group))
    control = control_group or (groups[0] if groups else None)
    if control_group and control_group not in groups:
        raise ValueError(f"The control group {control_group!r} is not assigned to any lane.")
    summary = []
    for name in names:
        if name == reference_band:
            continue
        band_rows = [r for r in rows if r["band"] == name]
        value = (lambda r: r["normalized"]) if reference_band else (lambda r: r["volume"])
        baseline = [value(r) for r in band_rows if control and r["group"] == control and value(r) is not None]
        if not baseline and band_rows and value(band_rows[0]) is not None:
            baseline = [value(band_rows[0])]  # without groups the first lane is the reference
        denom = float(np.mean(baseline)) if baseline else math.nan
        if not denom > 0:
            warnings.append(f"{name}: the control has no signal, so fold changes are undefined.")
            continue
        per_group: dict[str, list[float]] = defaultdict(list)
        for r in band_rows:
            if value(r) is not None:
                r["fold_change"] = value(r) / denom
                per_group[r["group"] or r["lane_label"]].append(r["fold_change"])
        for g, v in per_group.items():
            sd = float(np.std(v, ddof=1)) if len(v) > 1 else None
            summary.append({
                "band": name, "group": g, "n": len(v), "mean": float(np.mean(v)), "sd": sd,
                "sem": sd / math.sqrt(len(v)) if sd is not None else None, "values": v,
            })
    sign = 1.0 if dark_background else -1.0  # back to the image's own gray levels for plotting
    return {
        "rows": rows, "summary": summary, "control_group": control, "reference_band": reference_band, "method": method,
        "profiles": [
            {
                "lane": lane.index,
                "values": (sign * profiles[lane.index]).tolist(),
                "baselines": [
                    {
                        "band": r["band"], "start": r["start"], "end": r["end"],
                        "y0": sign * float(profiles[lane.index][r["start"]]), "y1": sign * float(profiles[lane.index][r["end"]]),
                    }
                    for r in rows if r["lane"] == lane.index
                ],
            }
            for lane in lanes
        ],
        "warnings": list(dict.fromkeys(warnings)),
    }
