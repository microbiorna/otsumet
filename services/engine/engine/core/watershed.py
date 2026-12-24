"""ImageJ's ``Process > Binary > Watershed``, expressed as array operations.

Follows the public-domain ImageJ 1.x ``EDM`` and ``MaximumFinder`` (M. Schmid):

1. Euclidean distance map (image borders do not count as background).
2. Seeds are the maxima of a ridge-corrected map that stand out by more than ``tolerance``.
3. Every other peak is levelled down to its saddle, so only seeds can grow.
4. Seeds dilate level by level, highest first. A lookup over the eight neighbours forbids
   any step that would join two particles, which is what leaves the one-pixel cut lines.
"""

from __future__ import annotations

import math

import numpy as np
from scipy import ndimage as ndi
from skimage.morphology import local_maxima, reconstruction

SQRT2 = math.sqrt(2.0)
#: Neighbours clockwise from the top, as (dy, dx).
NEIGHBOURS = [(-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1)]
#: Order in which directions are tried at each level: diagonals first.
PASSES = [7, 3, 1, 5, 0, 4, 2, 6]


def _fate_table() -> np.ndarray:
    """For each neighbour pattern, the directions in which growing into the centre is allowed."""
    table = np.zeros(256, np.int64)
    for item in range(256):
        is_set = [bool(item >> i & 1) for i in range(8)]
        allowed = sum(1 << i for i in range(8) if is_set[(i + 4) % 8])
        filled = list(is_set)
        for i in range(0, 8, 2):  # a side neighbour connects to both corners next to it
            if is_set[i]:
                filled[(i + 1) % 8] = filled[(i + 7) % 8] = True
        transitions = sum(filled[i] != filled[(i + 1) % 8] for i in range(8))
        table[item] = 0 if transitions >= 4 else allowed
    return table


FATE = _fate_table()


def _ridge_height(edm: np.ndarray) -> np.ndarray:
    """Distance map corrected on ridges, where the true maximum can lie between pixel centres."""
    f32 = np.float32
    p = np.pad(edm, 1)
    v = edm
    height = v + f32(0.5 * SQRT2)
    on_ridge = np.zeros(v.shape, bool)
    for d in range(4):
        (ay, ax), (by, bx) = NEIGHBOURS[d], NEIGHBOURS[d + 4]
        a = p[1 + ay : 1 + ay + v.shape[0], 1 + ax : 1 + ax + v.shape[1]]
        b = p[1 + by : 1 + by + v.shape[0], 1 + bx : 1 + bx + v.shape[1]]
        crest = (v >= a) & (v >= b)
        on_ridge |= crest
        h = np.where(crest, (a + b) / f32(2), np.minimum(a, b)) + f32(1 if d % 2 == 0 else SQRT2)
        height = np.minimum(height, h)
    height = np.where(on_ridge, height, v)
    height[v == 0] = 0
    for edge in (np.s_[0], np.s_[-1], np.s_[:, 0], np.s_[:, -1]):  # border pixels are left as they are
        height[edge] = v[edge]
    return height


def watershed_mask(mask: np.ndarray, tolerance: float = 0.5) -> np.ndarray:
    """The input mask with one-pixel lines cut between touching particles."""
    mask = np.asarray(mask, bool)
    if not mask.any() or mask.all():
        return mask.copy()
    edm = ndi.distance_transform_edt(mask).astype(np.float32)
    height = _ridge_height(edm)
    lowered = reconstruction((height - np.float32(tolerance)).astype(np.float32), height, footprint=np.ones((3, 3)))
    seeds = local_maxima(lowered, connectivity=2) & mask

    span = float(edm.max()) - 1.0  # one level per pixel of distance, compressed only if it exceeds 253
    factor = min(253.0 / span, 1.0) if span > 0 else 1.0
    base = 1.0 - span * (1.0 / 253 / 2 - 1e-6)
    level = np.clip(1 + np.floor((edm.astype(np.float64) - base) * factor + 0.5), 1, 254)
    level = np.where(mask, np.where(seeds, 255, level), 0)
    level = reconstruction(np.where(seeds, 255, 0), level, footprint=np.ones((3, 3))).astype(np.int64)

    h, w = mask.shape
    stride = w + 2
    padded = np.zeros((h + 2, stride), np.int64)
    padded[1:-1, 1:-1] = level
    flat = padded.ravel()
    offsets = np.array([dy * stride + dx for dy, dx in NEIGHBOURS])
    bits = 1 << np.arange(8)
    active = np.flatnonzero((flat > 0) & (flat < 255))
    order = np.argsort(flat[active], kind="stable")
    active, values = active[order], flat[active][order]
    inside = np.zeros((h + 2, stride), bool)
    inside[1:-1, 1:-1] = True
    outside = ~inside.ravel()
    grown = flat == 255
    zero = flat == 0
    carried = np.empty(0, np.int64)
    for lv in range(int(values[-1]) if values.size else 0, 0, -1):
        todo = np.concatenate([active[np.searchsorted(values, lv, "left") : np.searchsorted(values, lv, "right")], carried])
        carried = np.empty(0, np.int64)
        if not todo.size:
            continue
        idle, k = 0, 0
        while todo.size and idle < 8:
            pattern = (grown[todo[:, None] + offsets] * bits).sum(axis=1)
            go = (FATE[pattern] >> PASSES[k % 8] & 1).astype(bool)
            if go.any():
                grown[todo[go]] = True
                todo = todo[~go]
                idle = 0
            else:
                idle += 1
            k += 1
        if todo.size:  # unreached pixels on a border get another chance one level down
            around = todo[:, None] + offsets
            carried = todo[(zero[around] | outside[around]).any(axis=1)]
    return grown.reshape(h + 2, stride)[1:-1, 1:-1] & mask
