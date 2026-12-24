"""Lane profiles and peak areas, as in ImageJ's ``Analyze > Gels``.

ImageJ's gel analyzer averages each lane across its width into a profile, the user draws a
straight line between the valleys on either side of a peak, and the enclosed area is the
band's signal. The functions here do the same on the raw numbers rather than on a plotted
curve, so results do not depend on the size of a plot window.

Profiles are always oriented so that signal points up, whatever the image's polarity.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy import ndimage as ndi
from scipy.signal import find_peaks


def lane_profile(image: np.ndarray, x: int, width: int, y0: int = 0, y1: int | None = None) -> np.ndarray:
    """Mean of each row across the lane, in float64. Equals ImageJ's row-averaged plot profile."""
    h, w = image.shape
    x0, x1 = max(int(x), 0), min(int(x + width), w)
    y1 = h if y1 is None else min(int(y1), h)
    if x1 <= x0 or y1 <= y0:
        raise ValueError("The lane lies outside the image.")
    return image[y0:y1, x0:x1].astype(np.float64).mean(axis=1)


def orient(profile: np.ndarray, dark_background: bool) -> np.ndarray:
    """Flips the profile of a dark-bands-on-light image so that bands become peaks."""
    return profile if dark_background else -profile


def linear_baseline(profile: np.ndarray, start: int, end: int) -> np.ndarray:
    """Straight line joining the profile at ``start`` and ``end`` (inclusive)."""
    if not 0 <= start < end < profile.size:
        raise ValueError(f"Baseline points {start}..{end} are outside the profile (0..{profile.size - 1}).")
    t = np.arange(end - start + 1) / (end - start)
    return profile[start] + (profile[end] - profile[start]) * t


def peak_area(profile: np.ndarray, start: int, end: int) -> float:
    """Area between the profile and the valley-to-valley line. Signed, so noise averages out."""
    return float((profile[start : end + 1] - linear_baseline(profile, start, end)).sum())


def rubber_band(profile: np.ndarray, smooth: float = 2.0) -> np.ndarray:
    """Lower convex hull of the smoothed profile: a baseline for *finding* bands, not measuring them."""
    y = ndi.gaussian_filter1d(profile, smooth, mode="nearest")
    hull = [0]
    for i in range(1, y.size):
        while len(hull) >= 2 and (y[hull[-1]] - y[hull[-2]]) * (i - hull[-2]) >= (y[i] - y[hull[-2]]) * (hull[-1] - hull[-2]):
            hull.pop()
        hull.append(i)
    return np.interp(np.arange(y.size), hull, y[hull])


def noise_level(profile: np.ndarray) -> float:
    """Robust point-to-point noise SD of a profile."""
    d = np.diff(profile)
    return float(1.4826 * np.median(np.abs(d - np.median(d))) / np.sqrt(2)) if d.size else 0.0


@dataclass(frozen=True)
class Peak:
    position: int
    start: int
    end: int
    height: float


def detect_peaks(profile: np.ndarray, *, min_height: float = 0.03, smooth: float = 2.0) -> list[Peak]:
    """Finds bands and their valley points.

    ``min_height`` is relative to the lane's tallest band. Valleys are where the
    baseline-corrected profile falls to 1% of the peak, widened by 40% to take in the tail
    of a Gaussian band, but never past the lowest point between two neighbouring bands.
    """
    y = ndi.gaussian_filter1d(profile, smooth, mode="nearest")
    flat = y - rubber_band(profile, smooth)
    top = float(flat.max(initial=0.0))
    floor = max(min_height * top, 6.0 * noise_level(profile))
    if top <= 0 or top < floor:
        return []
    positions, _ = find_peaks(flat, height=floor, prominence=0.6 * floor, distance=5)
    peaks: list[Peak] = []
    for k, p in enumerate(positions):
        lo_limit = 0 if k == 0 else int(positions[k - 1]) + int(np.argmin(flat[positions[k - 1] : p]))
        hi_limit = flat.size - 1 if k == len(positions) - 1 else int(p) + int(np.argmin(flat[p : positions[k + 1]]))
        level = max(0.01 * flat[p], 1.5 * noise_level(profile))
        left = np.flatnonzero(flat[lo_limit : p + 1] <= level)
        right = np.flatnonzero(flat[p : hi_limit + 1] <= level)
        start = lo_limit + int(left[-1]) if left.size else lo_limit
        end = int(p) + int(right[0]) if right.size else hi_limit
        start = max(int(p - 1.4 * (p - start)), lo_limit)
        end = min(int(np.ceil(p + 1.4 * (end - p))), hi_limit)
        if end - start >= 3:
            peaks.append(Peak(int(p), start, end, float(flat[p])))
    return peaks
