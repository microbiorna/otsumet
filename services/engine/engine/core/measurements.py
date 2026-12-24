"""Region statistics with ImageJ's definitions (``Analyze > Measure``, ``Analyze Particles``).

Intensity statistics always come from the raw pixels under a boolean mask. Shape
descriptors come from the outline ImageJ's wand tool would trace around that mask.
"""

from __future__ import annotations

import math
from collections.abc import Iterator
from dataclasses import asdict, dataclass
from typing import Any

import numpy as np
from scipy import ndimage as ndi

#: Units, for table headers and exports.
UNITS = {
    "area": "um2", "area_px": "px", "mean": "gray", "std": "gray", "min": "gray", "max": "gray", "median": "gray",
    "mode": "gray", "int_den": "gray*um2", "raw_int_den": "gray", "area_fraction": "%", "perimeter": "um",
    "circularity": "", "feret": "um", "min_feret": "um", "feret_angle": "deg", "x": "px", "y": "px", "ctcf": "gray",
}


@dataclass(frozen=True)
class Measurement:
    area: float
    area_px: int
    mean: float
    std: float
    min: float
    max: float
    median: float
    mode: float
    int_den: float
    raw_int_den: float
    area_fraction: float
    perimeter: float
    circularity: float
    feret: float
    min_feret: float
    feret_angle: float
    x: float
    y: float

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


# --------------------------------------------------------------------------- intensity


def intensity_stats(values: np.ndarray) -> dict[str, float]:
    """Mean, sample SD, min, max, median, mode, sum and non-zero fraction.

    Integer images: the median is the first level whose cumulative count exceeds n/2 and the
    mode is the lowest most-frequent level, both from the full-resolution histogram.
    Float images: ImageJ takes the mode from a 256-bin histogram over the region's range.
    """
    n = values.size
    if n == 0:
        nan = math.nan
        return dict(mean=nan, std=nan, min=nan, max=nan, median=nan, mode=nan, raw_int_den=0.0, area_fraction=nan)
    if np.issubdtype(values.dtype, np.integer):
        ints = values.astype(np.int64)
        lo, hi = int(ints.min()), int(ints.max())
        total = int(ints.sum())
        shifted = ints - lo
        # n*sum(x^2) - sum(x)^2 is shift-invariant; exact integers avoid cancellation.
        s1, s2 = int(shifted.sum()), int((shifted * shifted).sum())
        variance = (n * s2 - s1 * s1) / (n * (n - 1)) if n > 1 else 0.0
        hist = np.bincount(shifted)
        median = lo + int(np.searchsorted(np.cumsum(hist), n / 2.0, side="right"))
        mode = lo + int(np.argmax(hist))
    else:
        x = values.astype(np.float64)
        lo, hi = float(x.min()), float(x.max())
        total = math.fsum(x)
        variance = float(x.var(ddof=1)) if n > 1 else 0.0
        median = float(np.median(x))
        if hi > lo:
            bins = np.minimum(((x - lo) * (256.0 / (hi - lo))).astype(np.int64), 255)
            width = (hi - lo) / 256.0
            mode = lo + int(np.argmax(np.bincount(bins, minlength=256))) * width + width / 2.0
        else:
            mode = lo
    return dict(
        mean=total / n, std=math.sqrt(max(variance, 0.0)), min=float(lo), max=float(hi), median=float(median),
        mode=float(mode), raw_int_den=float(total), area_fraction=100.0 * int(np.count_nonzero(values)) / n,
    )


# --------------------------------------------------------------------------- outline


def trace_outline(mask: np.ndarray) -> np.ndarray:
    """Outer outline of the first object in raster order, as (x, y) corner points.

    Follows pixel edges with 8-connectivity, keeping only points where the direction changes,
    in the order ImageJ's wand emits them. The order matters: the perimeter's corner rule
    looks at pairs of neighbouring corners.
    """
    h, w = mask.shape
    padded = np.zeros((h + 2, w + 2), np.uint8)
    padded[1:-1, 1:-1] = mask
    grid = padded.tobytes()
    stride = w + 2
    start = grid.find(1)
    if start < 0:
        raise ValueError("The mask is empty.")
    sy, sx = divmod(start, stride)
    while grid[sy * stride + sx]:  # the wand first walks right to the end of the starting run
        sx += 1

    # Vertex (x, y) is the top-left corner of pixel (x, y). For each direction (0 right, 1 up,
    # 2 left, 3 down): the pixel ahead on the right-hand side, and the step to the next vertex.
    # Looking up ``direction + 1`` yields the pixel ahead on the left-hand side.
    ahead = (0, -stride, -stride - 1, -1)
    move = (1, -stride, -1, stride)
    # The object stays on the right-hand side. Begin just below the end of the starting run,
    # as if we had arrived there moving down its right edge.
    pos = first_pos = (sy + 1) * stride + sx
    direction = 3
    points: list[int] = []
    while True:
        if grid[pos + ahead[(direction + 1) & 3]]:
            turn = (direction + 1) & 3
        elif grid[pos + ahead[direction]]:
            turn = direction
        else:
            turn = (direction - 1) & 3
        if turn != direction:
            points.append(pos)
        pos += move[turn]
        direction = turn
        if pos == first_pos and direction == 3:
            break
    pts = np.array(points)
    ys, xs = np.divmod(pts, stride)
    return np.stack([xs - 1, ys - 1], axis=1)


def outline_perimeter(points: np.ndarray, pixel_size: float = 1.0) -> float:
    """ImageJ's traced perimeter: edge length, minus ``2 - sqrt(2)`` per cut corner."""
    if len(points) < 3:
        return 0.0
    d = np.roll(points, -1, axis=0) - points
    side = np.abs(d).sum(axis=1)
    corners, corner = 0, False
    previous = int(side[-1])
    for s in side.tolist():
        if previous > 1 or not corner:
            corner = True
            corners += 1
        else:
            corner = False
        previous = s
    return (float(side.sum()) - corners * (2.0 - math.sqrt(2.0))) * pixel_size


def _convex_hull(points: np.ndarray) -> np.ndarray:
    pts = sorted(set(map(tuple, points.tolist())))
    if len(pts) < 3:
        return np.array(pts, dtype=np.float64)

    def half(seq: Iterator[tuple[int, int]]) -> list[tuple[int, int]]:
        out: list[tuple[int, int]] = []
        for p in seq:
            while len(out) >= 2 and (out[-1][0] - out[-2][0]) * (p[1] - out[-2][1]) <= (out[-1][1] - out[-2][1]) * (p[0] - out[-2][0]):
                out.pop()
            out.append(p)
        return out[:-1]

    return np.array(half(iter(pts)) + half(iter(reversed(pts))), dtype=np.float64)


def feret(points: np.ndarray, pixel_size: float = 1.0) -> tuple[float, float, float]:
    """Maximum caliper, minimum caliper and the angle of the maximum (0..180 degrees)."""
    hull = _convex_hull(points)
    diff = hull[:, None, :] - hull[None, :, :]
    d2 = (diff**2).sum(axis=2)
    i, j = np.unravel_index(int(np.argmax(d2)), d2.shape)
    a, b = sorted((hull[i], hull[j]), key=lambda p: (p[0], p[1]))
    angle = math.degrees(math.atan2(a[1] - b[1], b[0] - a[0])) % 180.0
    edges = np.roll(hull, -1, axis=0) - hull
    normals = np.stack([-edges[:, 1], edges[:, 0]], axis=1) / np.hypot(edges[:, 0], edges[:, 1])[:, None]
    widths = np.abs(((hull[None, :, :] - hull[:, None, :]) * normals[:, None, :]).sum(axis=2)).max(axis=1)
    return math.sqrt(d2[i, j]) * pixel_size, float(widths.min()) * pixel_size, angle


# --------------------------------------------------------------------------- regions


def measure_mask(image: np.ndarray, mask: np.ndarray, pixel_size: float = 1.0) -> Measurement:
    """Measures the raw pixels under ``mask``. ``pixel_size`` is in µm per pixel."""
    if image.shape != mask.shape:
        raise ValueError(f"Mask {mask.shape} and image {image.shape} differ in size.")
    n = int(np.count_nonzero(mask))
    if n == 0:
        raise ValueError("The region contains no pixels.")
    ys, xs = np.nonzero(mask)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    crop = mask[y0:y1, x0:x1]
    stats = intensity_stats(image[mask])
    outline = trace_outline(crop)
    perimeter_px = outline_perimeter(outline)
    circularity = min(4.0 * math.pi * n / (perimeter_px * perimeter_px), 1.0) if perimeter_px else 0.0
    max_feret, min_feret, angle = feret(outline, pixel_size)
    area = n * pixel_size * pixel_size
    return Measurement(
        area=area, area_px=n, int_den=area * stats["mean"], perimeter=perimeter_px * pixel_size, circularity=circularity,
        feret=max_feret, min_feret=min_feret, feret_angle=angle, x=float(xs.mean() + 0.5), y=float(ys.mean() + 0.5), **stats,
    )


def measure_labels(image: np.ndarray, labels: np.ndarray, pixel_size: float = 1.0) -> dict[int, Measurement]:
    """``measure_mask`` for every positive label, cropped to each object for speed."""
    out: dict[int, Measurement] = {}
    for i, sl in enumerate(ndi.find_objects(labels), start=1):
        if sl is None:
            continue
        m = measure_mask(image[sl], labels[sl] == i, pixel_size)
        out[i] = Measurement(**{**m.to_dict(), "x": m.x + sl[1].start, "y": m.y + sl[0].start})
    return out


def ctcf(raw_int_den: float, area_px: float, background_mean: float) -> float:
    """Corrected total cell fluorescence: ``RawIntDen - area_px * mean background``."""
    return raw_int_den - area_px * background_mean


def shape_mask(shape: tuple[int, int], kind: str, points: list[list[float]]) -> np.ndarray:
    """Rasterises a drawn region. A pixel belongs to it when its centre lies inside.

    ``rect`` and ``ellipse`` take two opposite corners; ``polygon`` takes its vertices.
    """
    h, w = shape
    p = np.asarray(points, dtype=np.float64)
    if p.ndim != 2 or p.shape[1] != 2:
        raise ValueError("A region needs a list of [x, y] points.")
    if kind in ("rect", "ellipse"):
        if len(p) != 2:
            raise ValueError(f"A {kind} needs exactly two corner points.")
        (x0, y0), (x1, y1) = p.min(axis=0), p.max(axis=0)
        yy, xx = np.mgrid[0:h, 0:w] + 0.5
        if kind == "rect":
            return (xx > x0) & (xx < x1) & (yy > y0) & (yy < y1)
        rx, ry = max((x1 - x0) / 2, 1e-9), max((y1 - y0) / 2, 1e-9)
        return ((xx - (x0 + x1) / 2) / rx) ** 2 + ((yy - (y0 + y1) / 2) / ry) ** 2 <= 1.0
    if kind == "polygon":
        if len(p) < 3:
            raise ValueError("A polygon needs at least three points.")
        out = np.zeros((h, w), bool)
        y_lo, y_hi = max(int(p[:, 1].min()), 0), min(math.ceil(p[:, 1].max()), h)
        cx = np.arange(w) + 0.5
        a, b = p, np.roll(p, -1, axis=0)
        for y in range(y_lo, y_hi):  # even-odd scanline fill at pixel centres
            yc = y + 0.5
            crosses = (a[:, 1] > yc) != (b[:, 1] > yc)
            if crosses.any():
                aa, bb = a[crosses], b[crosses]
                x_hit = aa[:, 0] + (yc - aa[:, 1]) * (bb[:, 0] - aa[:, 0]) / (bb[:, 1] - aa[:, 1])
                out[y] = (np.searchsorted(np.sort(x_hit), cx) % 2) == 1
        return out
    raise ValueError(f"Unknown region type {kind!r}.")
