"""Background estimation matching ImageJ's ``Process > Subtract Background...``.

Both algorithms follow the public-domain ImageJ 1.x ``BackgroundSubtracter`` (S. Sternberg
1983; M. Castle and M. Schmid), re-expressed as array operations in float64:

* **Rolling ball** is a gray-scale opening of the (shrunken) image with a ball.
* **Sliding paraboloid** replaces the ball with parabolas slid along rows, columns and
  both diagonals. A parabola ``-c*x**2`` sliding under a line touches exactly the vertices
  of the lower convex hull of ``v + c*x**2``, so each pass is a hull computation.

ImageJ does this in float32 and rounds the result back to the image type. Here the result
stays float64; ``subtract_background(..., round_like_imagej=True)`` applies ImageJ's rounding.
"""

from __future__ import annotations

import math
from typing import Literal

import numpy as np

Method = Literal["rolling_ball", "sliding_paraboloid"]


def _smooth3(img: np.ndarray, kind: Literal["max", "mean"]) -> tuple[np.ndarray, float]:
    """3x3 maximum or mean with replicated edges; also returns the mean upward shift."""
    shift = 0.0
    out = img
    for axis in (1, 0):
        p = np.pad(out, [(1, 1) if a == axis else (0, 0) for a in (0, 1)], mode="edge")
        lo, mid, hi = (np.take(p, range(k, k + out.shape[axis]), axis=axis) for k in range(3))
        if kind == "max":
            new = np.maximum(np.maximum(lo, mid), hi)
        else:
            new = (lo + mid + hi) * (np.float32(0.33333333) if img.dtype == np.float32 else 1.0 / 3.0)
        shift += float((new - out).sum())
        out = new
    return out, shift / img.size


# --------------------------------------------------------------------------- rolling ball


def _ball(radius: float) -> tuple[np.ndarray, int]:
    """Ball height map and the shrink factor ImageJ picks for this radius."""
    if radius <= 10:
        shrink, trim = 1, 24
    elif radius <= 30:
        shrink, trim = 2, 24
    elif radius <= 100:
        shrink, trim = 4, 32
    else:
        shrink, trim = 8, 40
    small = max(radius / shrink, 1.0)
    half = math.floor(small - int(trim * small) // 100 + 0.5)
    d = np.arange(-half, half + 1, dtype=np.float64)
    z2 = small * small - d[None, :] ** 2 - d[:, None] ** 2
    return np.sqrt(np.clip(z2, 0, None)), shrink


def _shrink(img: np.ndarray, f: int) -> np.ndarray:
    h, w = img.shape
    sh, sw = -(-h // f), -(-w // f)
    padded = np.pad(img, ((0, sh * f - h), (0, sw * f - w)), constant_values=np.inf)
    return padded.reshape(sh, f, sw, f).min(axis=(1, 3))


def _opening(img: np.ndarray, ball: np.ndarray) -> np.ndarray:
    """Gray opening with a non-flat structuring element; outside pixels never constrain the ball."""
    r = ball.shape[0] // 2
    h, w = img.shape
    padded = np.pad(img, 2 * r, constant_values=np.inf)
    ph, pw = h + 2 * r, w + 2 * r
    height = np.full((ph, pw), np.inf)
    for dy in range(2 * r + 1):
        for dx in range(2 * r + 1):
            np.minimum(height, padded[dy : dy + ph, dx : dx + pw] - ball[dy, dx], out=height)
    out = np.full((h, w), -np.inf)
    for dy in range(2 * r + 1):
        for dx in range(2 * r + 1):
            np.maximum(out, height[dy : dy + h, dx : dx + w] + ball[2 * r - dy, 2 * r - dx], out=out)
    return out


def _interp_axis(length: int, small: int, f: int) -> tuple[np.ndarray, np.ndarray]:
    i = np.arange(length)
    idx = np.minimum(np.trunc((i - f // 2) / f).astype(int), small - 2)
    return idx, 1.0 - ((i + 0.5) / f - (idx + 0.5))


def _enlarge(small: np.ndarray, shape: tuple[int, int], f: int) -> np.ndarray:
    for axis in (0, 1):  # ImageJ needs two samples to interpolate; tile a single one
        if small.shape[axis] == 1:
            small = np.repeat(small, 2, axis=axis)
    yi, yw = _interp_axis(shape[0], small.shape[0], f)
    xi, xw = _interp_axis(shape[1], small.shape[1], f)
    rows = small[:, xi] * xw + small[:, xi + 1] * (1 - xw)
    return rows[yi] * yw[:, None] + rows[yi + 1] * (1 - yw)[:, None]


def rolling_ball(img: np.ndarray, radius: float, *, light: bool, smooth: bool) -> np.ndarray:
    work = -img if light else img
    if smooth:
        work, _ = _smooth3(work, "mean")
    ball, f = _ball(radius)
    if f > 1:
        bg = _enlarge(_opening(_shrink(work, f), ball), img.shape, f)
    else:
        bg = _opening(work, ball)
    return -bg if light else bg


# --------------------------------------------------------------------------- sliding paraboloid


def _envelope(v: np.ndarray, starts: np.ndarray, coeff: float) -> np.ndarray:
    """Parabola envelope of many lines stored end to end.

    ``v`` holds the concatenated lines and ``starts`` the first index of each, plus the total
    length.
    """
    n = v.size
    lengths = np.diff(starts)
    pos = np.arange(n) - np.repeat(starts[:-1], lengths)
    g = v + coeff * pos.astype(np.float64) ** 2
    ends = np.zeros(n, bool)
    ends[starts[:-1]] = ends[starts[1:] - 1] = True
    keep = np.arange(n)
    # A point on or above the chord between two others cannot be a hull vertex, so all such
    # points may be dropped at once; repeat until nothing changes.
    while keep.size > 2:
        x, y = keep[1:-1], g[keep[1:-1]]
        x0, x1 = keep[:-2], keep[2:]
        chord = g[x0] + (g[x1] - g[x0]) * ((x - x0) / (x1 - x0))
        drop = (y >= chord) & ~ends[x]
        if not drop.any():
            break
        keep = keep[np.concatenate([[True], ~drop, [True]])]
    out = np.interp(np.arange(n), keep, g[keep]) - coeff * pos.astype(np.float64) ** 2
    out[keep] = v[keep]
    return out


def _slide(img: np.ndarray, direction: str, coeff: float) -> None:
    """One in-place pass along every line of a direction."""
    h, w = img.shape
    if direction in ("x", "y"):
        view = img if direction == "x" else img.T
        flat = np.ascontiguousarray(view).ravel()
        starts = np.arange(view.shape[0] + 1) * view.shape[1]
        view[...] = _envelope(flat, starts, coeff).reshape(view.shape)
        return
    view = img if direction[0] == "1" else img[:, ::-1]
    # Diagonals of x - y = d. ImageJ skips lines shorter than three pixels.
    if direction == "1A" or direction == "2A":
        offsets = range(0, w - 2)
    else:
        offsets = range(1, h - 2) if direction == "1B" else range(0, h - 2)
    idx = []
    for d in offsets:
        m = min(h, w - d) if direction[1] == "A" else min(w, h - d)
        k = np.arange(m)
        idx.append((k, k + d) if direction[1] == "A" else (k + d, k))
    if not idx:
        return
    rows = np.concatenate([a for a, _ in idx])
    cols = np.concatenate([b for _, b in idx])
    starts = np.concatenate([[0], np.cumsum([a.size for a, _ in idx])])
    view[rows, cols] = _envelope(view[rows, cols], starts, coeff)


def _touching_points(line: np.ndarray, coeff: float) -> tuple[np.ndarray, int, int]:
    """Envelope of one line plus its first and last touching point, in ImageJ's float32.

    On a second visit to the same diagonal every point already lies on a parabola, and which
    of them counts as "touching" is decided by single-precision rounding. ImageJ's corner
    estimate depends on that choice, so it is reproduced here instead of idealised.
    """
    f32 = np.float32
    v, c = line.astype(f32), f32(coeff)
    n = v.size
    curvature = v[1:-1] + v[1:-1] - v[:-2] - v[2:]
    cand = np.concatenate([np.flatnonzero(curvature < f32(1.999) * c) + 1, [n - 1]])
    out, first, last, i1 = v.copy(), n - 1, 0, 0
    while i1 < n - 1:
        rest = cand[np.searchsorted(cand, i1, side="right") :]
        step = (rest - i1).astype(f32)
        slopes = (v[rest] - v[i1]) / step + c * step
        best = int(np.argmin(slopes))
        i2 = int(rest[best])
        k = np.arange(1, i2 - i1, dtype=f32)
        out[i1 + 1 : i2] = v[i1] + k * (slopes[best] - k * c)
        if i1 == 0:
            first = i2
        if i2 == n - 1:
            last = i1
        i1 = i2
    return out, first, last


def _edge_estimate(line: np.ndarray, coeff: float) -> tuple[np.ndarray, float, float]:
    """Envelope of one line, and its end values extrapolated as if no particle sat on the edge."""
    n = line.size
    out, first, last = _touching_points(line, coeff)
    line = line.astype(np.float64)
    if 4 * first >= n:
        first = 0
    if 4 * (n - 1 - last) >= n:
        last = n - 1
    slope = (line[last] - line[first]) / (last - first)
    value0 = line[first] - slope * first
    mid, half = 0.5 * (last + first), (last - first) / 2.0
    coeff6 = 0.0  # vignetting, modelled as a 6th-order polynomial that is zero at both points
    for i in range((n + 2) // 3, (2 * n) // 3 + 1):
        poly = ((i - mid) / half) ** 6 - 1.0
        if line[i] < value0 + slope * i + coeff6 * poly:
            coeff6 = -(value0 + slope * i - line[i]) / poly
    left = value0 + coeff * first * first
    right = value0 + (n - 1) * slope + coeff * (n - 1 - last) ** 2
    return out, left, right


def _correct_corners(img: np.ndarray, coeff: float, work: np.ndarray) -> None:
    """Keeps particles in the image corners from being mistaken for background.

    ``work`` is the same image smoothed in float32, from which the estimates are taken.
    """
    h, w = img.shape
    c = np.zeros(4)  # top-left, top-right, bottom-left, bottom-right
    k = np.arange(min(h, w))
    all_y, all_x = np.arange(h), np.arange(w)
    lines = [
        ((np.zeros(w, int), all_x), coeff, 0, 1),
        ((np.full(w, h - 1), all_x), coeff, 2, 3),
        ((all_y, np.zeros(h, int)), coeff, 0, 2),
        ((all_y, np.full(h, w - 1)), coeff, 1, 3),
        ((k, k), 2 * coeff, 0, None),
        ((k, w - 1 - k), 2 * coeff, 1, None),
        ((h - 1 - k, k), 2 * coeff, 2, None),
        ((h - 1 - k, w - 1 - k), 2 * coeff, 3, None),
    ]
    for (ys, xs), slope2, start, end in lines:
        work[ys, xs], a, b = _edge_estimate(work[ys, xs], slope2)
        img[ys, xs] = _envelope(img[ys, xs], np.array([0, ys.size]), slope2)
        c[start] += a
        if end is not None:
            c[end] += b
    for (y, x), value in zip(((0, 0), (0, w - 1), (h - 1, 0), (h - 1, w - 1)), c / 3.0, strict=True):
        img[y, x] = min(img[y, x], value)


def sliding_paraboloid(img: np.ndarray, radius: float, *, light: bool, smooth: bool) -> np.ndarray:
    work = np.array(-img if light else img, dtype=np.float64)
    shift = 0.0
    single = work.astype(np.float32)
    if smooth:
        work, shift = _smooth3(work, "max")
        single = _smooth3(work.astype(np.float32), "mean")[0]
        work = np.array(_smooth3(work, "mean")[0])
    coeff = 0.5 / radius
    if min(work.shape) >= 4:
        _correct_corners(work, coeff, single)
    for direction in ("x", "y", "x", "1A", "1B", "2A", "2B", "1A", "1B"):
        _slide(work, direction, coeff if direction in ("x", "y") else 2 * coeff)
    bg = work - shift
    return -bg if light else bg


# --------------------------------------------------------------------------- public API


def estimate_background(
    image: np.ndarray, radius: float = 50.0, *, method: Method = "rolling_ball", light_background: bool = False, smooth: bool = True,
) -> np.ndarray:
    """Background surface in float64, in the units of the input."""
    if image.ndim != 2:
        raise ValueError("Background subtraction works on one 2D plane at a time.")
    if radius <= 0:
        raise ValueError("The radius must be greater than zero.")
    img = np.asarray(image, dtype=np.float64)
    fn = {"rolling_ball": rolling_ball, "sliding_paraboloid": sliding_paraboloid}[method]
    return fn(img, float(radius), light=light_background, smooth=smooth)


def subtract_background(
    image: np.ndarray, radius: float = 50.0, *, method: Method = "rolling_ball", light_background: bool = False,
    smooth: bool = True, round_like_imagej: bool = False,
) -> np.ndarray:
    """``image - background`` in float64.

    For a light background ImageJ keeps the result on a white base (255 or 65535); that offset
    is only applied together with ``round_like_imagej``, where it is needed to match.
    """
    bg = estimate_background(image, radius, method=method, light_background=light_background, smooth=smooth)
    out = np.asarray(image, dtype=np.float64) - bg
    if round_like_imagej and np.issubdtype(image.dtype, np.integer):
        top = float(np.iinfo(image.dtype).max)
        out = np.floor(np.clip(out + (top if light_background else 0.0) + 0.5, 0, top + 0.5))
        out = np.minimum(out, top)
    return out
