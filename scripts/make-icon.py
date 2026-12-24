"""Draws the app icon and the favicon.

The mark is a blot after normalization: three target bands of rising intensity over three
equal loading controls.

    python scripts/make-icon.py && (cd apps/desktop && npx tauri icon src-tauri/icons/source.png -o src-tauri/icons)
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
S = 1024
BANDS = [(0.36, 0.62), (0.62, 0.62), (1.0, 0.62)]  # brightness of the target and control band per lane


def mark(size: int, margin: float) -> Image.Image:
    k = 4
    n = size * k
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    m = n * margin
    side = n - 2 * m
    d.rounded_rectangle((m, m, n - m, n - m), radius=side * 0.225, fill=(16, 19, 24, 255))
    w, h, gap = side * 0.19, side * 0.105, side * 0.065
    left = n / 2 - (3 * w + 2 * gap) / 2
    for i, levels in enumerate(BANDS):
        for y, level in zip((0.335, 0.60), levels, strict=True):
            x, top = left + i * (w + gap), m + side * y
            v = round(22 + (242 - 22) * level)
            d.rounded_rectangle((x, top, x + w, top + h), radius=h * 0.42, fill=(v, v, min(255, v + 4), 255))
    return img.resize((size, size), Image.Resampling.LANCZOS)


icons = ROOT / "apps/desktop/src-tauri/icons"
icons.mkdir(parents=True, exist_ok=True)
mark(S, 0.098).save(icons / "source.png")  # Apple's grid leaves about a tenth on each side

shapes = "".join(
    f'<rect x="{17.5 + i * 25.5:g}" y="{y}" width="19" height="10.5" rx="4.4" fill="#f2f4f7" fill-opacity="{level}"/>'
    for i, levels in enumerate(BANDS) for y, level in zip((33.5, 60), levels, strict=True)
)
svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22.5" fill="#101318"/>{shapes}</svg>\n'
for path in (ROOT / "apps/web/app/icon.svg", ROOT / "apps/desktop/src/assets/mark.svg"):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(svg)
