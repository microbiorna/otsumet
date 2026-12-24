"""Pixel colocalization: Pearson, Manders, and Costes' automatic threshold.

Implemented from the publications (Manders et al. 1993, J. Microsc. 169:375; Costes et al.
2004, Biophys. J. 86:3993) and checked against the numbers Fiji's Coloc 2 reports. Coloc 2
is GPL, so its source was not consulted; conventions such as ">=" were inferred from output.

Agreement with Coloc 2 3.1.0: Pearson to 1e-14, regression slope to 3e-5, Costes thresholds
to one grey level (Coloc 2's own two search modes differ by as much), tM1/tM2 to 1e-4.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

#: The search stops at the first threshold where the correlation below it drops under this.
R_STOP = 1e-4


@dataclass(frozen=True)
class CostesThreshold:
    slope: float
    intercept: float
    ch1: float
    ch2: float
    r_below: float
    warnings: tuple[str, ...] = ()


@dataclass(frozen=True)
class Colocalization:
    pearson: float
    pearson_above: float
    pearson_below: float
    m1: float
    m2: float
    tm1: float
    tm2: float
    costes: CostesThreshold | None
    n_pixels: int
    warnings: tuple[str, ...] = ()


def pearson(a: np.ndarray, b: np.ndarray) -> float:
    """Pearson's r. NaN when a channel is constant or fewer than two pixels are given."""
    x, y = a.astype(np.float64).ravel(), b.astype(np.float64).ravel()
    if x.size < 2:
        return math.nan
    x, y = x - x.mean(), y - y.mean()
    denom = math.sqrt(float(x @ x) * float(y @ y))
    return float(x @ y) / denom if denom > 0 else math.nan


def manders(a: np.ndarray, b: np.ndarray, thresholds: tuple[float, float] | None = None) -> tuple[float, float]:
    """Fraction of each channel's intensity found where the *other* channel is present.

    Without thresholds "present" means above zero (M1, M2). With them it means at or above
    the other channel's threshold (tM1, tM2), which is the convention Coloc 2's numbers follow.
    """
    x, y = a.astype(np.float64).ravel(), b.astype(np.float64).ravel()
    in_x, in_y = (x > 0, y > 0) if thresholds is None else (x >= thresholds[0], y >= thresholds[1])
    sx, sy = float(x.sum()), float(y.sum())
    return (float(x[in_y].sum()) / sx if sx else math.nan, float(y[in_x].sum()) / sy if sy else math.nan)


def costes_threshold(a: np.ndarray, b: np.ndarray) -> CostesThreshold | None:
    """Costes' regression threshold, or ``None`` when the channels are not positively correlated.

    The orthogonal regression line ties the two thresholds together. Walking down that line
    from the brightest value, the threshold is the first grey level at which the pixels below
    it are no longer correlated. A pixel is "below" at level t exactly when its critical value
    ``min(ch1, (ch2 - b)/m)`` is under t, so one sort plus running sums gives r at every level
    without revisiting the image.
    """
    x, y = a.astype(np.float64).ravel(), b.astype(np.float64).ravel()
    mx, my = float(x.mean()), float(y.mean())
    vx, vy = float(((x - mx) ** 2).mean()), float(((y - my) ** 2).mean())
    cov = float(((x - mx) * (y - my)).mean())
    if cov <= 0 or vx == 0 or vy == 0:
        return None
    slope = (vy - vx + math.sqrt((vy - vx) ** 2 + 4 * cov * cov)) / (2 * cov)
    intercept = my - slope * mx

    # Step along the channel with the wider range, so that no grey level is skipped.
    step_x = slope <= 1
    lead, other = (x, y) if step_x else (y, x)
    k, c = (slope, intercept) if step_x else (1 / slope, -intercept / slope)
    integer = np.issubdtype(a.dtype, np.integer) and np.issubdtype(b.dtype, np.integer)
    lo, hi = float(lead.min()), float(lead.max())
    levels = np.arange(math.floor(hi), math.floor(lo), -1.0) if integer else np.linspace(hi, lo, 4096, endpoint=False)
    partner = np.floor(levels * k + c + 0.5) if integer else levels * k + c

    # Level index at which each pixel stops being "below": the last level with
    # lead < level or other < partner(level). Levels descend, so search on the reversed arrays.
    up_lead, up_partner = levels[::-1], partner[::-1]
    n_levels = levels.size
    first_lead = np.searchsorted(up_lead, lead, side="right")
    first_partner = np.searchsorted(up_partner, other, side="right")
    first = np.minimum(first_lead, first_partner)  # ascending index from which the pixel is below
    x0, y0 = x - mx, y - my

    def running(weights: np.ndarray | None) -> np.ndarray:
        return np.cumsum(np.bincount(first, weights=weights, minlength=n_levels + 1)[:n_levels])

    n = running(None).astype(np.float64)
    sx, sy, sxx, syy, sxy = (running(w) for w in (x0, y0, x0 * x0, y0 * y0, x0 * y0))
    with np.errstate(divide="ignore", invalid="ignore"):
        r = (n * sxy - sx * sy) / np.sqrt((n * sxx - sx * sx) * (n * syy - sy * sy))
    r = r[::-1]  # back to descending levels
    below = np.flatnonzero(r < R_STOP)
    notes: list[str] = []
    if below.size:
        i = int(below[0])
    else:
        i = int(np.nanargmin(r)) if np.isfinite(r).any() else n_levels - 1
        notes.append("Correlation below the threshold never reached zero, so the Costes threshold is a best effort.")
    t_lead, t_other = float(levels[i]), float(partner[i])
    t1, t2 = (t_lead, t_other) if step_x else (t_other, t_lead)
    if t1 < x.min() or t2 < y.min():
        notes.append("The Costes threshold lies below the darkest pixel; subtract the background first.")
    return CostesThreshold(slope, intercept, t1, t2, float(r[i]), tuple(notes))


def colocalize(a: np.ndarray, b: np.ndarray, mask: np.ndarray | None = None) -> Colocalization:
    """Full analysis of two raw channels, optionally restricted to a mask."""
    if a.shape != b.shape:
        raise ValueError("Both channels must have the same size.")
    x, y = (a[mask], b[mask]) if mask is not None else (a.ravel(), b.ravel())
    if x.size < 10:
        raise ValueError("Colocalization needs at least 10 pixels.")
    if x.min() == x.max() or y.min() == y.max():
        raise ValueError("A channel is completely uniform in this region, so correlation is undefined.")
    r = pearson(x, y)
    m1, m2 = manders(x, y)
    warnings: list[str] = []
    costes = costes_threshold(x, y)
    if costes is None:
        warnings.append("The channels are not positively correlated, so Costes' method does not apply and tM1/tM2 are not reported.")
        return Colocalization(r, math.nan, math.nan, m1, m2, math.nan, math.nan, None, int(x.size), tuple(warnings))
    warnings += costes.warnings
    tm1, tm2 = manders(x, y, (costes.ch1, costes.ch2))
    above = (x > costes.ch1) | (y > costes.ch2)  # the complement of "below", as Coloc 2 reports it
    if abs(costes.intercept) > 0.25 * float(y.mean()):
        warnings.append("The regression line misses the origin by a wide margin. Subtract the background for reliable tM1/tM2.")
    return Colocalization(
        pearson=r, pearson_above=pearson(x[above], y[above]), pearson_below=costes.r_below, m1=m1, m2=m2, tm1=tm1, tm2=tm2,
        costes=costes, n_pixels=int(x.size), warnings=tuple(warnings),
    )


def scatter_histogram(a: np.ndarray, b: np.ndarray, bins: int = 128, mask: np.ndarray | None = None) -> dict:
    """Joint histogram for plotting. Pixel counts, never used for the coefficients."""
    x, y = (a[mask], b[mask]) if mask is not None else (a.ravel(), b.ravel())
    hist, ex, ey = np.histogram2d(x.astype(np.float64), y.astype(np.float64), bins=bins)
    return {"counts": hist.T.astype(int).tolist(), "x_min": float(ex[0]), "x_max": float(ex[-1]), "y_min": float(ey[0]), "y_max": float(ey[-1])}
