"""Automatic thresholds that reproduce ImageJ's ``Image > Adjust > Threshold``.

Two histogram modes are supported, as in ImageJ:

``"256"``
    ImageJ's default. A 16-bit or 32-bit image is first mapped to 8 bits over its
    min..max range, the method runs on 256 bins, and the result is scaled back.
``"full"``
    ImageJ's "16-bit histogram" option. The method runs on one bin per grey level,
    trimmed to the occupied range. 16-bit images only.

The methods follow their original publications and the behaviour of the public-domain
ImageJ 1.x ``AutoThresholder``, including its tie-breaking and rounding rules. One
deliberate difference: sums are exact here. ImageJ 1.54 accumulates some of them in 32-bit
integers, which overflow in two cases: Moments on a full 16-bit histogram (always, once
grey levels exceed 1290), and IsoData and Li on very large images. We return the correct
value there; ``test_moments_full_histogram`` shows that the gap is exactly that overflow.
"""

from __future__ import annotations

import math
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

import numpy as np

HistogramMode = Literal["256", "full"]


def _isodata_iterative(h: np.ndarray) -> int:
    """ImageJ's "Default": an IsoData variant that damps a dominant peak first."""
    data = h.astype(np.float64).copy()
    mode = int(np.argmax(data))
    others = np.delete(data, mode)
    second = float(others.max()) if others.size else 0.0
    if data[mode] > 2 * second and second != 0:
        data[mode] = math.floor(second * 1.5)
    top = data.size - 1
    data[0] = data[top] = 0.0
    occupied = np.flatnonzero(data)
    if occupied.size < 2:
        return data.size // 2
    lo, hi = int(occupied[0]), int(occupied[-1])
    idx = np.arange(data.size, dtype=np.float64)
    n, s = np.cumsum(data), np.cumsum(data * idx)
    moving = lo
    while True:
        below, above = n[moving], n[hi] - n[moving]
        result = (s[moving] / below + (s[hi] - s[moving]) / above) / 2.0
        moving += 1
        if not (moving + 1 <= result and moving < hi - 1):
            break
    return math.floor(result + 0.5)


def _isodata(h: np.ndarray) -> int:
    """Ridler & Calvard (1978): the first level midway between the two class means."""
    data = h.astype(np.int64)
    idx = np.arange(data.size, dtype=np.int64)
    occupied = np.flatnonzero(data[1:] > 0)
    start = int(occupied[0]) + 2 if occupied.size else 0
    n, s = np.cumsum(data), np.cumsum(data * idx)
    g = np.arange(max(start, 1), data.size - 1)
    n_lo, n_hi = n[g - 1], n[-1] - n[g]
    s_lo, s_hi = s[g - 1], s[-1] - s[g]
    ok = (n_lo > 0) & (n_hi > 0)
    g, n_lo, n_hi, s_lo, s_hi = g[ok], n_lo[ok], n_hi[ok], s_lo[ok], s_hi[ok]
    midpoint = (s_lo // n_lo + s_hi // n_hi + 1) // 2  # round half up
    hits = np.flatnonzero(midpoint == g)
    return int(g[hits[0]]) if hits.size else -1


def _otsu(h: np.ndarray) -> int:
    """Otsu (1979): maximum between-class variance; the first level wins a tie."""
    p = h.astype(np.float64) / float(h.sum())
    omega = np.cumsum(p)
    mu = np.cumsum(np.arange(p.size, dtype=np.float64) * p)
    num, denom = mu[-1] * omega - mu, omega * (1.0 - omega)
    bcv = np.divide(num * num, denom, out=np.zeros_like(num), where=denom > 0)
    return int(np.argmax(bcv))


def _triangle(h: np.ndarray) -> int:
    """Zack, Rogers & Latt (1977): farthest histogram point from the peak-to-tail line."""
    data = h.astype(np.float64)
    occupied = np.flatnonzero(data)
    lo, hi = int(occupied[0]), int(occupied[-1])
    lo = max(lo - 1, 0)
    hi = min(hi + 1, data.size - 1)
    peak = int(np.argmax(data))
    flipped = (peak - lo) < (hi - peak)
    if flipped:
        data = data[::-1]
        lo, peak = data.size - 1 - hi, data.size - 1 - peak
    if lo == peak:
        return lo
    nx, ny = data[peak], float(lo - peak)
    norm = math.sqrt(nx * nx + ny * ny)
    nx, ny = nx / norm, ny / norm
    i = np.arange(lo + 1, peak + 1)
    dist = nx * i + ny * data[i] - (nx * lo + ny * data[lo])
    best = int(np.argmax(dist))
    split = (int(i[best]) if dist[best] > 0 else lo) - 1
    return data.size - 1 - split if flipped else split


def _yen(h: np.ndarray) -> int:
    """Yen, Chang & Chang (1995): maximum correlation criterion."""
    p = h.astype(np.float64) / float(h.sum())
    p1 = np.cumsum(p)
    p1_sq = np.cumsum(p * p)
    p2_sq = np.concatenate([np.cumsum((p * p)[::-1])[::-1][1:], [0.0]])
    a, b = p1_sq * p2_sq, p1 * (1.0 - p1)
    log_a = np.log(a, out=np.zeros_like(a), where=a > 0)
    log_b = np.log(b, out=np.zeros_like(b), where=b > 0)
    crit = -log_a + 2.0 * log_b
    best = int(np.argmax(crit))
    return best if crit[best] > 0 else -1


def _li(h: np.ndarray) -> int:
    """Li & Tam (1998): iterative minimum cross-entropy."""
    data = h.astype(np.float64)
    idx = np.arange(data.size, dtype=np.float64)
    n, s = np.cumsum(data), np.cumsum(data * idx)
    new = float(s[-1] / n[-1])
    for _ in range(10_000):
        old = new
        t = min(int(old + 0.5), data.size - 1)
        back = s[t] / n[t] if n[t] else 0.0
        n_obj = n[-1] - n[t]
        obj = (s[-1] - s[t]) / n_obj if n_obj else 0.0
        log_back = math.log(back) if back > 0 else -math.inf
        log_obj = math.log(obj) if obj > 0 else -math.inf
        denom = log_back - log_obj
        temp = (back - obj) / denom if denom and not math.isnan(denom) else 0.0
        new = float(int(temp - 0.5) if temp < -2.220446049250313e-16 else int(temp + 0.5))
        if abs(new - old) <= 0.5:
            break
    return t


def _moments(h: np.ndarray) -> int:
    """Tsai (1985): preserve the first three grey-level moments."""
    p = h.astype(np.float64) / float(h.sum())
    i = np.arange(p.size, dtype=np.float64)
    m1, m2, m3 = (float(np.cumsum(x)[-1]) for x in (i * p, i * i * p, i * i * i * p))
    cd = m2 - m1 * m1
    c0 = (-m2 * m2 + m1 * m3) / cd
    c1 = (-m3 + m2 * m1) / cd
    root = math.sqrt(max(c1 * c1 - 4.0 * c0, 0.0))
    z0, z1 = 0.5 * (-c1 - root), 0.5 * (-c1 + root)
    p0 = (z1 - m1) / (z1 - z0)
    above = np.flatnonzero(np.cumsum(p) > p0)
    return int(above[0]) if above.size else -1


METHODS: dict[str, Callable[[np.ndarray], int]] = {
    "Default": _isodata_iterative,
    "Otsu": _otsu,
    "Triangle": _triangle,
    "Yen": _yen,
    "Li": _li,
    "IsoData": _isodata,
    "Moments": _moments,
}


@dataclass(frozen=True)
class Threshold:
    """An inclusive grey-level range ``lower <= pixel <= upper`` marked as foreground."""

    method: str
    histogram: HistogramMode
    dark_background: bool
    bin: int
    lower: float
    upper: float

    def mask(self, image: np.ndarray) -> np.ndarray:
        return (image >= self.lower) & (image <= self.upper)

    @property
    def level(self) -> float:
        """The single number people quote: the boundary between background and signal."""
        return self.lower if self.dark_background else self.upper


def histogram_threshold(hist: np.ndarray, method: str, *, bilevel_minus_one: bool = False) -> int:
    """Threshold bin for a histogram, following ``AutoThresholder.getThreshold``."""
    if method not in METHODS:
        raise ValueError(f"Unknown threshold method {method!r}. Choose one of {', '.join(METHODS)}.")
    hist = np.asarray(hist)
    occupied = np.flatnonzero(hist)
    if occupied.size == 0:
        raise ValueError("The histogram is empty, so there is nothing to threshold.")
    if occupied.size <= 2:  # one or two grey levels: the split is unambiguous
        return int(occupied[-1]) - (1 if bilevel_minus_one else 0)
    if hist.size > 256:
        first, last = int(occupied[0]), int(occupied[-1])
        return max(METHODS[method](hist[first : last + 1]), 0) + first
    return max(METHODS[method](hist), 0)


def to_8bit(image: np.ndarray, lo: float, hi: float) -> np.ndarray:
    """ImageJ's 16-bit/32-bit to 8-bit conversion over a display range. For histograms only."""
    if np.issubdtype(image.dtype, np.integer):
        v = np.clip(image.astype(np.float64) - lo, 0, None) * (256.0 / (hi - lo + 1.0)) + 0.5
    else:
        v = np.clip(image.astype(np.float64) - lo, 0, None) * (255.0 / (hi - lo)) + 0.5
    return np.minimum(v.astype(np.int64), 255)


def auto_threshold(
    image: np.ndarray, method: str = "Otsu", *, dark_background: bool = True,
    histogram: HistogramMode = "256", mask: np.ndarray | None = None,
) -> Threshold:
    """Computes an automatic threshold on raw pixels.

    ``mask`` restricts the histogram to a region, like an ImageJ selection. The min..max
    scaling range still comes from the whole image, as it does in ImageJ.
    """
    img = np.asarray(image)
    region = img[mask] if mask is not None else img
    if region.size == 0:
        raise ValueError("The selected region contains no pixels.")

    if img.dtype == np.uint8:
        t = histogram_threshold(np.bincount(region.ravel(), minlength=256), method, bilevel_minus_one=True)
        lo, up = (min(t + 1, 255), 255) if dark_background else (0, t)
        return Threshold(method, "256", dark_background, t, float(lo), float(up))

    if histogram == "full":
        if img.dtype != np.uint16:
            raise ValueError("The full histogram needs a 16-bit image. Use the 256-bin histogram for 32-bit data.")
        t = histogram_threshold(np.bincount(region.ravel(), minlength=65536), method)
        lo, up = (t, 65535) if dark_background else (0, t)
        return Threshold(method, "full", dark_background, t, float(lo), float(up))

    vmin, vmax = float(img.min()), float(img.max())
    if vmax <= vmin:
        raise ValueError("Every pixel has the same value, so no threshold can separate signal from background.")
    hist = np.bincount(to_8bit(region, vmin, vmax).ravel(), minlength=256)
    t = histogram_threshold(hist, method, bilevel_minus_one=True)
    lo_bin, up_bin = (min(t + 1, 255), 255) if dark_background else (0, t)
    is_int = np.issubdtype(img.dtype, np.integer)

    def scale(b: int) -> float:
        v = vmin + (b / 255.0) * (vmax - vmin)
        return float(math.floor(v + 0.5)) if is_int else v

    lower = scale(lo_bin) if lo_bin else (0.0 if is_int else min(vmin, -1e30))
    upper = scale(up_bin) if up_bin != 255 else (65535.0 if is_int else max(vmax, 1e30))
    return Threshold(method, "256", dark_background, t, lower, upper)
