"""Zeiss CZI via czifile (BSD-3)."""

from __future__ import annotations

from pathlib import Path

import czifile

from engine.io.loader import ImageData, UnsupportedImage, make_image, sha256_file, to_um


def read(path: Path, series: int = 0) -> ImageData:
    with czifile.CziFile(path) as czi:
        scenes = list(czi.scenes.values())
        if not scenes:
            raise UnsupportedImage(f"{path.name} contains no images.")
        if series >= len(scenes):
            raise IndexError(f"There is no scene {series + 1}; the file has {len(scenes)}.")
        img = scenes[series]
        scales, units = dict(img.coord_scales or {}), dict(img.coord_units or {})
        data = img.asarray()
        return make_image(
            data, "".join(img.dims), name=path.name, path=path, sha256=sha256_file(path), format="CZI",
            pixel_size_um=to_um(scales.get("X"), units.get("X")), z_step_um=to_um(scales.get("Z"), units.get("Z")),
            channel_names=list(img.channels or {}), series=series, series_names=[f"Scene {i + 1}" for i in range(len(scenes))],
        )
