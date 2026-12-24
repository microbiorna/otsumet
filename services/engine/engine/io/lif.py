"""Leica LIF via liffile (BSD-3)."""

from __future__ import annotations

from pathlib import Path

import liffile
import numpy as np

from engine.io.loader import ImageData, UnsupportedImage, make_image, sha256_file


def read(path: Path, series: int = 0) -> ImageData:
    with liffile.LifFile(path) as lif:
        images = list(lif.images)
        if not images:
            raise UnsupportedImage(f"{path.name} contains no images.")
        if series >= len(images):
            raise IndexError(f"There is no series {series + 1}; the file has {len(images)}.")
        img = images[series]

        def step_um(axis: str) -> float | None:  # liffile reports coordinates in metres
            values = np.asarray(img.coords.get(axis, []))
            return float(abs(values[1] - values[0]) * 1e6) if values.size > 1 and values.dtype.kind == "f" else None

        names = [str(n) for n in np.asarray(img.coords["C"])] if "C" in img.coords else None
        return make_image(
            np.asarray(img.asarray()), "".join(img.dims), name=path.name, path=path, sha256=sha256_file(path), format="LIF",
            pixel_size_um=step_um("X"), z_step_um=step_um("Z"), channel_names=names, series=series,
            series_names=[str(i.name) for i in images],
        )
