"""TIFF, ImageJ hyperstack TIFF and OME-TIFF via tifffile (BSD-3)."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from pathlib import Path

import tifffile

from engine.io.loader import ImageData, UnsupportedImage, make_image, sha256_file, to_um


def _ome(xml: str, series: int) -> dict:
    root = ET.fromstring(xml)
    ns = {"o": root.tag.split("}")[0].strip("{")}
    images = root.findall("o:Image", ns)
    if series >= len(images):
        return {}
    pixels = images[series].find("o:Pixels", ns)
    if pixels is None:
        return {}

    def size(axis: str) -> float | None:
        raw = pixels.get(f"PhysicalSize{axis}")
        return to_um(float(raw), pixels.get(f"PhysicalSize{axis}Unit", "µm")) if raw else None

    channels = pixels.findall("o:Channel", ns)
    colors = []
    for ch in channels:
        raw = ch.get("Color")
        rgba = int(raw) & 0xFFFFFFFF if raw else None  # OME stores RGBA in a signed int
        colors.append(f"#{rgba >> 8:06x}" if rgba is not None and rgba >> 8 not in (0, 0xFFFFFF) else None)
    return {
        "pixel_size_um": size("X"), "z_step_um": size("Z"),
        "channel_names": [ch.get("Name") or ch.get("Fluor") or f"Channel {i + 1}" for i, ch in enumerate(channels)],
        "channel_colors": colors if colors and all(colors) and len(set(colors)) == len(colors) else None,
    }


def _imagej(tif: tifffile.TiffFile) -> dict:
    meta = tif.imagej_metadata or {}
    unit = str(meta.get("unit", ""))
    out: dict = {}
    res = tif.pages[0].tags.get("XResolution")  # type: ignore[union-attr]
    if res is not None and res.value[0]:
        out["pixel_size_um"] = to_um(res.value[1] / res.value[0], unit)
    spacing = meta.get("spacing")
    out["z_step_um"] = to_um(abs(float(spacing)), unit) if spacing else None
    channels = int(meta.get("channels", 1))
    labels = meta.get("Labels")
    if labels and channels > 1:
        first = [str(s).split("\n")[0].strip() for s in labels[:channels]]
        if len(set(first)) == channels and all(0 < len(s) <= 40 for s in first):
            out["channel_names"] = first
    return out


def _baseline(tif: tifffile.TiffFile) -> dict:
    """Plain TIFF resolution tags. Print resolutions such as 72 or 300 dpi say nothing about the sample."""
    page = tif.pages[0]
    res, unit = page.tags.get("XResolution"), page.tags.get("ResolutionUnit")  # type: ignore[union-attr]
    if res is None or unit is None or not res.value[0] or int(unit.value) != 3:
        return {}
    um = 1e4 * res.value[1] / res.value[0]
    return {"pixel_size_um": um} if um < 50 else {}


def read(path: Path, series: int = 0) -> ImageData:
    with tifffile.TiffFile(path) as tif:
        if not tif.series:
            raise UnsupportedImage(f"{path.name} contains no images.")
        if series >= len(tif.series):
            raise IndexError(f"There is no series {series + 1}; the file has {len(tif.series)}.")
        s = tif.series[series]
        page = s.pages[0] if s.pages else tif.pages[0]
        lossy = page is not None and int(getattr(page, "compression", 1)) in (6, 7, 33007, 34892)
        meta: dict = {}
        if tif.is_ome and tif.ome_metadata:
            fmt, meta = "OME-TIFF", _ome(tif.ome_metadata, series)
        elif tif.is_imagej:
            fmt, meta = "ImageJ TIFF", _imagej(tif)
        else:
            fmt, meta = "TIFF", _baseline(tif)
        warnings = []
        if page is not None and page.photometric == tifffile.PHOTOMETRIC.PALETTE:
            warnings.append("This is an indexed-colour image. Palette indices, not colours, are measured.")
        if page is not None and page.photometric == tifffile.PHOTOMETRIC.MINISWHITE:
            warnings.append("The file marks zero as white. Stored values are measured as they are, without inverting.")
        if lossy:
            warnings.append("The file uses lossy JPEG compression, so its intensities are not the original camera values.")
        if "S" in s.axes and "channel_names" not in meta:
            meta["channel_names"] = ["Red", "Green", "Blue", "Alpha"][: s.shape[s.axes.index("S")]]
        data = s.asarray()
        names = [f"{x.name or f'Series {i + 1}'} ({'x'.join(map(str, x.shape))})" for i, x in enumerate(tif.series)]
        return make_image(
            data, s.axes, name=path.name, path=path, sha256=sha256_file(path), format=fmt, series=series,
            series_names=names, lossy=lossy, warnings=warnings, **meta,
        )
