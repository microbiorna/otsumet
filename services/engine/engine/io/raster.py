"""PNG, JPEG and BMP via Pillow."""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image

from engine.io.loader import ImageData, make_image, sha256_file


def read(path: Path, series: int = 0) -> ImageData:
    warnings: list[str] = []
    with Image.open(path) as im:
        fmt = im.format or path.suffix.lstrip(".").upper()
        if im.mode == "P":
            im = im.convert("RGB")
        elif im.mode in ("CMYK", "YCbCr"):
            im = im.convert("RGB")
            warnings.append("Converted from a print colour space to RGB; intensities are approximate.")
        data = np.asarray(im)
        mode = im.mode
    if data.dtype == np.int32 and data.min() >= 0 and data.max() <= 65535:  # Pillow widens some 16-bit PNGs
        data = data.astype(np.uint16)
    if path.suffix.lower() == ".png" and mode in ("RGB", "RGBA"):
        with path.open("rb") as f:  # Pillow silently reduces 16-bit colour PNGs to 8 bits
            if f.read(26)[24] == 16:
                import imagecodecs

                data = np.asarray(imagecodecs.png_decode(path.read_bytes()))
    lossy = fmt == "JPEG"
    if lossy:
        warnings.append("JPEG is lossy and 8-bit. Use the original TIFF from your imager for quantification.")
    names = None
    if data.ndim == 3:
        if data.shape[2] in (2, 4):  # drop alpha
            data = data[..., : data.shape[2] - 1]
        if data.shape[2] == 3 and (data[..., 0] == data[..., 1]).all() and (data[..., 1] == data[..., 2]).all():
            data = data[..., 0]  # a grey image saved as RGB
        elif data.shape[2] == 3:
            names = ["Red", "Green", "Blue"]
        else:
            data = data[..., 0]
    return make_image(
        data, "YXS" if data.ndim == 3 else "YX", name=path.name, path=path, sha256=sha256_file(path), format=fmt,
        lossy=lossy, warnings=warnings, channel_names=names, channel_colors=["#ff4d3d", "#22e36b", "#3b82ff"] if names else None,
    )
