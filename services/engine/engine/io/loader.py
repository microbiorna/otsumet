"""Common image model and format dispatch.

Each format lives in an adapter: a function ``(path, series) -> ImageData``. To support a
new one, write the adapter and register its extensions in ``ADAPTERS``.
"""

from __future__ import annotations

import hashlib
import math
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

#: Canonical axis order of ``ImageData.data``.
AXES = "TZCYX"

FALLBACK_COLORS = ["#3b82ff", "#22e36b", "#ff3df0", "#ff4d3d", "#ffd23d", "#29e6ff", "#ffffff"]
DYE_COLORS = [
    (r"dapi|hoechst|405|blue", "#3b82ff"),
    (r"gfp|fitc|488|green|cy2", "#22e36b"),
    (r"cy5|647|far.?red|magenta|633", "#ff3df0"),
    (r"tritc|rfp|cy3|mcherry|568|594|561|555|546|texas|red", "#ff4d3d"),
    (r"yfp|514|yellow", "#ffd23d"),
    (r"cfp|cyan", "#29e6ff"),
]


class UnsupportedImage(ValueError):
    """The file cannot be read; the message says why and what to do."""


@dataclass
class ImageData:
    """A read-only TZCYX stack of raw pixels plus the metadata an analysis needs."""

    data: np.ndarray
    name: str
    path: Path | None
    sha256: str
    format: str
    pixel_size_um: float | None = None
    z_step_um: float | None = None
    channel_names: list[str] = field(default_factory=list)
    channel_colors: list[str] = field(default_factory=list)
    series: int = 0
    series_names: list[str] = field(default_factory=list)
    lossy: bool = False
    warnings: list[str] = field(default_factory=list)

    @property
    def shape(self) -> dict[str, int]:
        return dict(zip(AXES.lower(), self.data.shape, strict=True))

    @property
    def bit_depth(self) -> int:
        return self.data.dtype.itemsize * 8

    def plane(self, c: int = 0, z: int = 0, t: int = 0) -> np.ndarray:
        for axis, i, n in (("channel", c, self.data.shape[2]), ("slice", z, self.data.shape[1]), ("time point", t, self.data.shape[0])):
            if not 0 <= i < n:
                raise IndexError(f"There is no {axis} {i + 1}; the image has {n}.")
        return self.data[t, z, c]

    def project(self, c: int, method: str = "max", t: int = 0, z_range: tuple[int, int] | None = None) -> np.ndarray:
        """Z projection as in ImageJ: ``max`` keeps the type, ``sum`` and ``mean`` are float64."""
        lo, hi = z_range or (0, self.data.shape[1] - 1)
        if not 0 <= lo <= hi < self.data.shape[1]:
            raise IndexError(f"Slices {lo + 1}-{hi + 1} are outside the stack (1-{self.data.shape[1]}).")
        stack = self.data[t, lo : hi + 1, c]
        if method == "max":
            return stack.max(axis=0)
        if method == "sum":
            return stack.sum(axis=0, dtype=np.float64)
        if method == "mean":
            return stack.mean(axis=0, dtype=np.float64)
        raise ValueError(f"Unknown projection {method!r}. Choose max, sum, mean or slice.")


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(1 << 20):
            digest.update(chunk)
    return digest.hexdigest()


def make_image(data: np.ndarray, axes: str, **meta: object) -> ImageData:
    """Normalises any axis order to TZCYX and freezes the array against accidental writes."""
    axes = axes.upper()
    if data.dtype == bool:
        data = data.astype(np.uint8) * 255
    if data.dtype == np.float16 or data.dtype.kind not in "uif" or data.dtype.itemsize > 4:
        data = data.astype(np.float32 if data.dtype == np.float16 else np.float64)
    if "S" in axes:  # RGB samples become channels
        if "C" in axes and data.shape[axes.index("C")] == 1:
            data = np.squeeze(data, axes.index("C"))
            axes = axes.replace("C", "")
        axes = axes.replace("S", "C") if "C" not in axes else axes
    known = {"T": "T", "Z": "Z", "C": "C", "Y": "Y", "X": "X"}
    mapped = ""
    for ax, n in zip(axes, data.shape, strict=True):
        if ax in known:
            mapped += ax
        elif n == 1:
            mapped += "_"
        else:  # unlabelled stack axes: most often a Z stack, then time
            free = [a for a in "ZTC" if a not in axes and a not in mapped]
            if not free:
                raise UnsupportedImage(f"This file has more dimensions than can be displayed ({axes}, {data.shape}).")
            mapped += free[0]
    keep = [i for i, a in enumerate(mapped) if a != "_"]
    data = data.reshape([data.shape[i] for i in keep])
    mapped = "".join(mapped[i] for i in keep)
    order = [mapped.index(a) for a in AXES if a in mapped]
    data = data.transpose(order)
    data = data.reshape([data.shape[[a for a in AXES if a in mapped].index(a)] if a in mapped else 1 for a in AXES])
    if data.dtype.byteorder == ">" or not data.dtype.isnative:
        data = data.astype(data.dtype.newbyteorder("="))
    data = np.ascontiguousarray(data)
    data.flags.writeable = False

    n_channels = data.shape[2]
    names = [str(n) for n in (meta.pop("channel_names", None) or [])][:n_channels]
    names += [f"Channel {i + 1}" for i in range(len(names), n_channels)]
    colors = [c for c in (meta.pop("channel_colors", None) or [])][:n_channels]
    if len(colors) < n_channels:
        colors = ["#ffffff"] if n_channels == 1 else default_colors(names)
    return ImageData(data=data, channel_names=names, channel_colors=colors, **meta)  # type: ignore[arg-type]


def default_colors(names: list[str]) -> list[str]:
    """Colour from the dye name where it is recognisable, otherwise the next unused one."""
    out: list[str | None] = []
    for name in names:
        hit = next((c for pattern, c in DYE_COLORS if re.search(pattern, name, re.I)), None)
        out.append(hit if hit not in out else None)
    spare = iter([c for c in FALLBACK_COLORS if c not in out] * 8)
    return [c or next(spare) for c in out]


_UNIT_UM = {
    "um": 1.0, "µm": 1.0, "μm": 1.0, "micron": 1.0, "microns": 1.0, "micrometer": 1.0, "nm": 1e-3, "mm": 1e3, "cm": 1e4,
    "m": 1e6, "meter": 1e6, "inch": 25400.0, "in": 25400.0, "\\u00b5m": 1.0, "å": 1e-4, "pm": 1e-6,
}


def to_um(value: float | None, unit: str | None) -> float | None:
    if value is None or not math.isfinite(value) or value <= 0:
        return None
    factor = _UNIT_UM.get((unit or "").strip().lower())
    return value * factor if factor else None


def _adapters() -> dict[str, Callable[[Path, int], ImageData]]:
    from engine.io import czi, lif, raster, tiff

    return {
        ".tif": tiff.read, ".tiff": tiff.read, ".png": raster.read, ".jpg": raster.read, ".jpeg": raster.read,
        ".bmp": raster.read, ".czi": czi.read, ".lif": lif.read,
    }


SUPPORTED_EXTENSIONS = (".tif", ".tiff", ".png", ".jpg", ".jpeg", ".bmp", ".czi", ".lif")


def load_image(path: str | Path, series: int = 0) -> ImageData:
    p = Path(path).expanduser()
    if not p.is_file():
        raise FileNotFoundError(f"There is no file at {p}.")
    reader = _adapters().get(p.suffix.lower())
    if reader is None:
        raise UnsupportedImage(f"{p.suffix or 'This file type'} is not supported. Export the image as TIFF or OME-TIFF.")
    try:
        img = reader(p, series)
    except (UnsupportedImage, IndexError):
        raise
    except Exception as err:
        raise UnsupportedImage(f"{p.name} could not be read. The file may be damaged or incomplete ({err}).") from err
    if min(img.data.shape) == 0:
        raise UnsupportedImage(f"{p.name} contains no pixels.")
    return img
