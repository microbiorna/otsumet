"""Synthetic 16-bit images whose correct answers are known by construction.

Used twice: by the validation suite (``tests/validation/generate_demo_data.py``) and
by the app's one-click demo. This module only *synthesises*; it imports nothing from
``engine.core``, so ground truth never depends on the code it is used to verify.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from fractions import Fraction
from pathlib import Path
from typing import Any

import numpy as np
from scipy import ndimage as ndi

PIXEL_UM = 0.207
Z_STEP_UM = 0.5

WB_GROUPS = [("Control", 1.0), ("siRNA", 0.5), ("Drug 1x", 2.0), ("Drug 3x", 3.0)]
WB_LOADING = [1.00, 0.92, 1.08, 0.95, 1.05, 0.90, 1.10, 0.98]


@dataclass
class Synthetic:
    image: np.ndarray
    truth: dict[str, Any]
    labels: np.ndarray | None = field(default=None)


def _to_uint16(img: np.ndarray) -> np.ndarray:
    return np.clip(np.rint(img), 0, 65535).astype(np.uint16)


# --------------------------------------------------------------------------- western blot


def make_western_blot(seed: int = 20260115) -> Synthetic:
    """Eight lanes, target band on top and GAPDH below, on a sloped noisy background.

    Every band is normalised so that its noise-free pixels sum to exactly its stated
    volume. Lanes are loaded unevenly on purpose: raw target volumes do *not* follow the
    0.5/1/2/3 design, only GAPDH-normalised ones do.
    """
    rng = np.random.default_rng(seed)
    h, w = 620, 1040
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    background = 1400.0 + 0.55 * xx + 0.35 * yy + 90.0 * np.sin(xx / w * math.pi)

    lane_w, pitch, x0 = 96, 122, 92
    rows = {"target": (218.0, 9.0, 6.0e6), "GAPDH": (446.0, 10.0, 1.6e7)}
    signal = np.zeros((h, w))
    lanes: list[dict[str, Any]] = []
    for i, loading in enumerate(WB_LOADING):
        group, ratio = WB_GROUPS[i // 2]
        cx = x0 + i * pitch
        lane: dict[str, Any] = {
            "index": i + 1, "group": group, "ratio": ratio, "loading": loading,
            "x": cx - lane_w // 2, "width": lane_w, "bands": {},
        }
        for name, (cy, sigma, volume) in rows.items():
            smile = 2.5 * ((xx - cx) / 40.0) ** 2
            shape = np.exp(-(np.abs(xx - cx) / 38.0) ** 6) * np.exp(-0.5 * ((yy - cy + smile) / sigma) ** 2)
            shape[shape < 1e-9] = 0.0
            true_volume = volume * loading * (ratio if name == "target" else 1.0)
            signal += shape * (true_volume / shape.sum())
            lane["bands"][name] = {"y": cy, "sigma": sigma, "volume": true_volume}
        lanes.append(lane)

    clean = background + signal
    noisy = clean + rng.standard_normal((h, w)) * np.sqrt(0.25 * clean + 12.0**2)
    truth = {
        "shape": [h, w], "lanes": lanes, "control_group": "Control", "reference_band": "GAPDH",
        "expected_fold_change": {g: r for g, r in WB_GROUPS},
        "dark_background": True,
    }
    return Synthetic(_to_uint16(noisy), truth)


# --------------------------------------------------------------------------- immunofluorescence


def _soft_disk(dist: np.ndarray, softness: float) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(np.clip((dist - 1.0) / softness, -60, 60)))


def _place_nuclei(rng: np.random.Generator, size: int) -> list[tuple[float, float]]:
    """24 nuclei: 18 isolated and three touching pairs, all clear of the image border."""
    grid = [(c, r) for r in range(5) for c in range(5)]
    skip, paired = {(4, 4), (0, 0), (2, 2), (4, 0)}, [(1, 1), (3, 2), (1, 4)]
    cell = size / 5.0
    out: list[tuple[float, float]] = []
    for c, r in grid:
        if (c, r) in skip:
            continue
        jitter = 5 if (c, r) in paired else 15
        cx = (c + 0.5) * cell + rng.uniform(-jitter, jitter)
        cy = (r + 0.5) * cell + rng.uniform(-jitter, jitter)
        if (c, r) in paired:
            ang = rng.uniform(-0.5, 0.5)
            dx, dy = 20.5 * math.cos(ang), 20.5 * math.sin(ang)
            out += [(cx - dx, cy - dy), (cx + dx, cy + dy)]
        else:
            out.append((cx, cy))
    return out


def make_if_zstack(seed: int = 20260116, size: int = 512, depth: int = 7) -> Synthetic:
    """Three-channel confocal-like stack, axes ZCYX: DAPI, a marker, and a partner protein.

    ``truth['nuclei'][i]['ctcf']`` is the noise-free signal inside the true nuclear mask of
    the middle slice, which is what a background-corrected measurement should recover.
    """
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float64)
    offsets = np.array([310.0, 260.0, 285.0])
    centres = _place_nuclei(rng, size)
    n = len(centres)
    positive = np.zeros(n, bool)
    positive[rng.permutation(n)[: round(n * 0.625)]] = True

    def texture(sigma: float, amount: float) -> np.ndarray:
        t = ndi.gaussian_filter(rng.standard_normal((size, size)), sigma)
        return 1.0 + amount * t / t.std()

    chromatin, cyto_tex, cyto_tex2 = texture(2.6, 0.13), texture(5.0, 0.16), texture(3.5, 0.2)
    labels = np.zeros((size, size), np.uint16)
    nearest = np.full((size, size), np.inf)
    dapi_z = np.zeros((depth, size, size))
    marker_z = np.zeros_like(dapi_z)
    partner_z = np.zeros_like(dapi_z)
    zs = np.arange(depth, dtype=np.float64)
    mid = depth // 2

    def add(stack: np.ndarray, plane: np.ndarray, z0: float, sz: float) -> None:
        weight = np.exp(-0.5 * ((zs - z0) / sz) ** 2)
        stack += weight[:, None, None] * plane

    nuclei: list[dict[str, Any]] = []
    for i, (cx, cy) in enumerate(centres):
        a, b, theta = rng.uniform(21.0, 24.0), rng.uniform(18.5, 20.5), rng.uniform(0, math.pi)
        dx, dy = xx - cx, yy - cy
        u, v = dx * math.cos(theta) + dy * math.sin(theta), -dx * math.sin(theta) + dy * math.cos(theta)
        dist = np.sqrt((u / a) ** 2 + (v / b) ** 2)
        inside = (dist <= 1.0) & (dist < nearest)
        labels[inside] = i + 1
        nearest = np.minimum(nearest, dist)
        z0 = mid + rng.uniform(-0.6, 0.6)
        nuc = _soft_disk(dist, 0.045)
        add(dapi_z, nuc * chromatin * rng.uniform(9500, 15000), z0, 1.7)

        ang = np.arctan2(dy, dx)
        outline = 46.0 * (1 + sum(rng.uniform(-0.09, 0.09) * np.cos(k * ang + rng.uniform(0, 6.28)) for k in (1, 2, 3, 5)))
        cyto = _soft_disk(np.hypot(dx, dy) / outline, 0.06)
        level = rng.uniform(2600, 4200) if positive[i] else 0.0
        add(marker_z, (nuc * level + cyto * (0.30 * level + 90.0)) * cyto_tex, z0, 1.7)
        add(partner_z, cyto * (1 - 0.75 * nuc) * rng.uniform(900, 1500) * cyto_tex2, z0, 1.9)

        for k in range(46):  # vesicles in the cytoplasm; the first 26 carry both proteins
            phi, rad = rng.uniform(0, 2 * math.pi), rng.uniform(1.08, 1.75)
            px, py = cx + a * rad * math.cos(phi), cy + b * rad * math.sin(phi)
            spot = np.exp(-0.5 * ((xx - px) ** 2 + (yy - py) ** 2) / rng.uniform(1.3, 2.2) ** 2)
            zv = np.clip(z0 + rng.uniform(-1.5, 1.5), 0, depth - 1)
            cargo = rng.uniform(6500, 15000)
            if k < 32 and positive[i]:
                add(marker_z, spot * cargo * rng.uniform(0.85, 1.15), zv, 0.9)
            if k < 26 or k >= 40:
                add(partner_z, spot * cargo * rng.uniform(0.75, 1.05), zv, 0.9)
        nuclei.append({"label": i + 1, "x": cx, "y": cy, "marker_positive": bool(positive[i])})

    signal = np.stack([dapi_z, marker_z, partner_z], axis=1)
    clean = signal + offsets[None, :, None, None]
    noisy = clean + rng.standard_normal(clean.shape) * np.sqrt(0.6 * clean + 9.0**2)
    image = _to_uint16(noisy)

    plane, clean_plane = image[mid], signal[mid]
    for nucleus in nuclei:
        mask = labels == nucleus["label"]
        nucleus["area_px"] = int(mask.sum())
        nucleus["raw_int_den"] = [int(plane[c][mask].astype(np.int64).sum()) for c in range(3)]
        nucleus["ctcf"] = [float(clean_plane[c][mask].sum()) for c in range(3)]

    far = ndi.distance_transform_edt(labels == 0) > 62
    ys, xs = np.nonzero(far)
    best = None
    for y, x in zip(ys[::37], xs[::37], strict=True):  # a 28 px square of pure background
        if y + 28 <= size and x + 28 <= size and far[y : y + 28, x : x + 28].all():
            best = [int(x), int(y), 28, 28]
            break
    truth = {
        "axes": "ZCYX", "shape": list(image.shape), "pixel_size_um": PIXEL_UM, "z_step_um": Z_STEP_UM,
        "channels": ["DAPI", "Marker", "Partner"], "offsets": offsets.tolist(),
        "nucleus_count": n, "marker_positive_count": int(positive.sum()),
        "marker_positive_percent": 100.0 * int(positive.sum()) / n,
        "measure_slice": mid, "background_roi": best, "nuclei": nuclei,
        "colocalization": {"channels": [1, 2], "slice": mid, "pearson": exact_pearson(plane[1], plane[2])},
    }
    return Synthetic(image, truth, labels)


def write_tiff(kind: str, path: Path) -> None:
    """Saves a demo image as a calibrated ImageJ TIFF, via a temporary name so a crash leaves no half file."""
    import tifffile

    if kind == "western_blot":
        s, um, meta = make_western_blot(), 65.0, {"axes": "YX"}
    else:
        s, um = make_if_zstack(), PIXEL_UM
        meta = {"axes": "ZCYX", "spacing": Z_STEP_UM, "mode": "composite", "Labels": s.truth["channels"] * s.image.shape[0]}
    partial = path.with_suffix(".part")
    tifffile.imwrite(partial, s.image, imagej=True, metadata={"unit": "um", **meta}, resolution=(1 / um, 1 / um))
    partial.replace(path)


# --------------------------------------------------------------------------- analytic phantoms


def make_measure_phantom() -> Synthetic:
    """Flat and ramped objects on a flat background: every statistic has a closed form."""
    h, w, bg = 256, 256, 1000
    img = np.full((h, w), bg, np.uint16)
    labels = np.zeros((h, w), np.uint16)
    yy, xx = np.mgrid[0:h, 0:w]
    objects = {
        "rectangle": ((xx >= 20) & (xx < 60) & (yy >= 20) & (yy < 50), 5000),
        "disk": ((xx - 120) ** 2 + (yy - 50) ** 2 <= 20**2, 12000),
        "ellipse": (((xx - 200) / 30.0) ** 2 + ((yy - 50) / 14.0) ** 2 <= 1, 30011),
        "l_shape": (((xx >= 20) & (xx < 32) & (yy >= 100) & (yy < 160)) | ((xx >= 20) & (xx < 70) & (yy >= 148) & (yy < 160)), 8191),
        "ring": (((xx - 130) ** 2 + (yy - 135) ** 2 <= 26**2) & ((xx - 130) ** 2 + (yy - 135) ** 2 > 12**2), 47000),
        "pixel": ((xx == 200) & (yy == 130), 65535),
        "square_2x2": ((xx >= 220) & (xx < 222) & (yy >= 130) & (yy < 132), 60000),
    }
    truth: dict[str, Any] = {"background": bg, "pixel_size_um": PIXEL_UM, "objects": {}}
    for i, (name, (mask, level)) in enumerate(objects.items(), start=1):
        img[mask], labels[mask] = level, i
        n = int(mask.sum())
        truth["objects"][name] = {
            "label": i, "area_px": n, "mean": level, "std": 0.0, "min": level, "max": level,
            "raw_int_den": n * level, "ctcf_raw": n * (level - bg),
        }
    ramp = (xx >= 20) & (xx < 120) & (yy >= 190) & (yy < 230)  # value = 2000 + 100*(x-20): 2000..11900
    img[ramp] = (2000 + 100 * (xx - 20))[ramp]
    labels[ramp] = len(objects) + 1
    truth["objects"]["ramp"] = {
        "label": len(objects) + 1, "area_px": 4000, "mean": 6950.0,
        "std": math.sqrt(sum((2000 + 100 * k - 6950) ** 2 for k in range(100)) * 40 / 3999),
        "min": 2000, "max": 11900, "raw_int_den": 4000 * 6950, "ctcf_raw": 4000 * 5950,
    }
    return Synthetic(img, truth, labels)


def make_blobs(seed: int = 7, size: int = 320) -> Synthetic:
    """8-bit irregular blobs, for comparing outlines, perimeters and Feret diameters."""
    rng = np.random.default_rng(seed)
    f = ndi.gaussian_filter(rng.standard_normal((size, size)), 4.0) + 0.35 * ndi.gaussian_filter(rng.standard_normal((size, size)), 1.6)
    f = (f - f.min()) / (f.max() - f.min())
    return Synthetic(np.rint(f**1.4 * 255).astype(np.uint8), {"shape": [size, size]})


def make_pearson_phantom(r: float = 0.6, seed: int = 11, size: int = 256) -> Synthetic:
    """Two channels whose Pearson coefficient is ``r`` by construction.

    B = r*A + sqrt(1-r^2)*N with N made exactly orthogonal to A; only rounding to
    integers moves the result, by less than 1e-6.
    """
    rng = np.random.default_rng(seed)
    a = ndi.gaussian_filter(rng.standard_normal((size, size)), 2.0).ravel()
    e = ndi.gaussian_filter(rng.standard_normal((size, size)), 2.0).ravel()
    a = (a - a.mean()) / a.std()
    e = e - e.mean()
    e = e - a * (a @ e) / (a @ a)
    e /= e.std()
    b = r * a + math.sqrt(1 - r * r) * e
    stack = np.stack([20000 + 4000 * a, 24000 + 4500 * b]).reshape(2, size, size)
    img = _to_uint16(stack)
    return Synthetic(img, {"pearson_design": r, "pearson_exact": exact_pearson(img[0], img[1])})


def make_manders_phantom(size: int = 256) -> Synthetic:
    """Flat objects on a zero background, so M1 and M2 are exact ratios.

    Channel A has 8 equal squares, B has 6; 2 are shared. M1 = 2/8, M2 = 2/6.
    """
    a = np.zeros((size, size), np.uint16)
    b = np.zeros_like(a)
    slots = [(16 + 60 * c, 16 + 60 * r) for r in range(3) for c in range(4)]
    for i, (x, y) in enumerate(slots):
        if i < 8:
            a[y : y + 30, x : x + 30] = 20000
        if i >= 6:
            b[y : y + 30, x : x + 30] = 30000
    img = np.stack([a, b])
    return Synthetic(img, {"m1": 0.25, "m2": 1 / 3, "pearson_exact": exact_pearson(a, b)})


def exact_pearson(a: np.ndarray, b: np.ndarray) -> float:
    """Pearson's r in exact integer arithmetic; rounds once, at the final square root."""
    x, y = a.ravel().astype(np.int64), b.ravel().astype(np.int64)
    n = x.size
    sx, sy = int(x.sum()), int(y.sum())
    sxx, syy, sxy = int((x * x).sum()), int((y * y).sum()), int((x * y).sum())
    cov, vx, vy = n * sxy - sx * sy, n * sxx - sx * sx, n * syy - sy * sy
    r2 = Fraction(cov * cov, vx * vy)
    return math.copysign(math.sqrt(r2), cov)
