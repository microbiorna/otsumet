"""Open images and finished analyses, held in memory for the lifetime of the engine."""

from __future__ import annotations

import threading
import uuid
from collections import OrderedDict
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import numpy as np

from engine.io import ImageData
from engine.modules.western_blot import guess_dark_background
from engine.schemas import ChannelInfo, ImageInfo

MAX_IMAGES = 6
MAX_ANALYSES = 200


@dataclass
class Analysis:
    """A finished run. Exports read from here, so what is written is what was computed."""

    id: str
    kind: str
    params: dict[str, Any]
    result: dict[str, Any]
    image: dict[str, Any]
    created: str
    labels: np.ndarray | None = None
    outline_plane: np.ndarray | None = field(default=None, repr=False)


class Store:
    def __init__(self) -> None:
        self._images: OrderedDict[str, tuple[ImageData, ImageInfo]] = OrderedDict()
        self._analyses: OrderedDict[str, Analysis] = OrderedDict()
        self._lock = threading.RLock()

    def add_image(self, image: ImageData) -> ImageInfo:
        info = describe_image(uuid.uuid4().hex[:12], image)
        with self._lock:
            self._images[info.id] = (image, info)
            while len(self._images) > MAX_IMAGES:
                self._images.popitem(last=False)
        return info

    def image(self, image_id: str) -> tuple[ImageData, ImageInfo]:
        with self._lock:
            if image_id not in self._images:
                raise KeyError("That image is no longer open. Open the file again.")
            self._images.move_to_end(image_id)
            return self._images[image_id]

    def set_pixel_size(self, image_id: str, um: float | None) -> ImageInfo:
        with self._lock:
            image, info = self.image(image_id)
            image.pixel_size_um = um
            info = info.model_copy(update={"pixel_size_um": um})
            self._images[image_id] = (image, info)
            return info

    def close_image(self, image_id: str) -> None:
        with self._lock:
            self._images.pop(image_id, None)

    def add_analysis(self, kind: str, params: dict[str, Any], result: dict[str, Any], image: ImageData, labels: np.ndarray | None = None) -> Analysis:
        a = Analysis(
            id=uuid.uuid4().hex[:12], kind=kind, params=params, result=result, image=image_record(image),
            created=datetime.now(UTC).isoformat(timespec="seconds"), labels=labels,
        )
        with self._lock:
            self._analyses[a.id] = a
            while len(self._analyses) > MAX_ANALYSES:
                self._analyses.popitem(last=False)
        return a

    def analysis(self, analysis_id: str) -> Analysis:
        with self._lock:
            if analysis_id not in self._analyses:
                raise KeyError("That analysis is no longer available. Run it again.")
            return self._analyses[analysis_id]


def image_record(image: ImageData) -> dict[str, Any]:
    """The facts about an input that an audit trail needs."""
    return {
        "file": image.name, "sha256": image.sha256, "format": image.format, "series": image.series, "dtype": str(image.data.dtype),
        "shape_tzcyx": list(image.data.shape), "pixel_size_um": image.pixel_size_um, "z_step_um": image.z_step_um,
        "channels": list(image.channel_names), "lossy": image.lossy,
    }


def display_range(channel: np.ndarray, dark_background: bool = True) -> tuple[float, float]:
    """Auto-contrast for the first look only, from a subsample. Does not touch the data."""
    step = max(1, int(np.sqrt(channel.size / 400_000)))
    sample = channel[..., ::step, ::step]
    lo, hi = np.percentile(sample, [0.35, 99.85] if dark_background else [0.15, 99.65])
    if hi <= lo:
        lo, hi = float(channel.min()), float(channel.max())
    return float(lo), float(hi if hi > lo else lo + 1)


def describe_image(image_id: str, image: ImageData) -> ImageInfo:
    d = image.data
    dark = guess_dark_background(d[0, d.shape[1] // 2, 0])
    channels = []
    for c in range(d.shape[2]):
        stack = d[0, :, c]
        lo, hi = display_range(stack, dark)
        channels.append(ChannelInfo(
            index=c, name=image.channel_names[c], color=image.channel_colors[c], min=float(stack.min()), max=float(stack.max()),
            display_min=lo, display_max=hi,
        ))
    return ImageInfo(
        id=image_id, name=image.name, path=str(image.path) if image.path else None, format=image.format, sha256=image.sha256,
        width=d.shape[4], height=d.shape[3], channels=channels, z_slices=d.shape[1], time_points=d.shape[0], bit_depth=image.bit_depth,
        dtype=str(d.dtype), pixel_size_um=image.pixel_size_um, z_step_um=image.z_step_um, series=image.series,
        series_names=image.series_names, lossy=image.lossy, dark_background=dark, warnings=image.warnings,
    )
