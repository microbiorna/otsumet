"""Renders the start-screen and website previews from the synthetic demo images.

    python scripts/make-thumbnails.py

Pictures of the product show data the product can open, with the same values.
"""

from pathlib import Path

import numpy as np
from PIL import Image

from engine import demo

ROOT = Path(__file__).resolve().parent.parent
DESKTOP = ROOT / "apps/desktop/src/assets"
COLORS = [(0x3B, 0x82, 0xFF), (0x22, 0xE3, 0x6B), (0xFF, 0x3D, 0xF0)]
RANGES = [(330, 13500), (300, 9500), (330, 9000)]


def norm(a: np.ndarray, lo: float, hi: float) -> np.ndarray:
    return np.clip((a.astype(float) - lo) / (hi - lo), 0, 1)


def composite(planes: np.ndarray) -> np.ndarray:
    out = np.zeros((*planes.shape[1:], 3))
    for plane, (lo, hi), color in zip(planes, RANGES, COLORS, strict=True):
        out += norm(plane, lo, hi)[..., None] * np.array(color)
    return np.clip(out, 0, 255).astype(np.uint8)


def save(a: np.ndarray, path: Path, size: tuple[int, int]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(a).resize(size, Image.Resampling.LANCZOS).save(path, quality=88, method=6)
    print(path.relative_to(ROOT), path.stat().st_size // 1024, "KB")


blot = demo.make_western_blot().image
stack = demo.make_if_zstack().image
save((255 * (1 - norm(blot, 1300, 15000))).astype(np.uint8)[110:520, 30:1010], DESKTOP / "demo-blot.webp", (980, 410))
save(composite(stack[3])[70:372, 0:512], DESKTOP / "demo-cells.webp", (1024, 604))
sheet = np.full((2 * 140 + 3 * 12, 4 * 140 + 5 * 12, 3), 9, np.uint8)  # a contact sheet: one tile per field
for i, (z, y, x) in enumerate([(3, 12, 96), (2, 96, 300), (4, 196, 280), (3, 350, 80), (3, 100, 0), (4, 300, 190), (2, 190, 80), (3, 300, 370)]):
    r, c = 12 + (i // 4) * 152, 12 + (i % 4) * 152
    sheet[r : r + 140, c : c + 140] = composite(stack[z])[y : y + 140, x : x + 140]
save(sheet, DESKTOP / "demo-batch.webp", (1240, 632))
