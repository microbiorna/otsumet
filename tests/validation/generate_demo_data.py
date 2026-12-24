#!/usr/bin/env python3
"""Writes the synthetic validation images and their ground truth to tests/validation/data.

    python tests/validation/generate_demo_data.py            write files
    python tests/validation/generate_demo_data.py --check    verify that committed files match the generator
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import tifffile
from engine import demo

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"


def pixel_sha(a: np.ndarray) -> str:
    return hashlib.sha256(np.ascontiguousarray(a).tobytes()).hexdigest()


def write_imagej(path: Path, img: np.ndarray, axes: str, um: float | None = None, **meta: object) -> None:
    """ImageJ-flavoured TIFF: opens in plain ImageJ with calibration, no Bio-Formats needed."""
    metadata: dict[str, object] = {"axes": axes, **meta}
    kwargs: dict[str, object] = {}
    if um:
        metadata["unit"] = "um"
        kwargs["resolution"] = (1 / um, 1 / um)
    tifffile.imwrite(path, img, imagej=True, metadata=metadata, compression="zlib", **kwargs)


def build() -> tuple[dict[str, tuple[np.ndarray, dict]], dict]:
    wb, stack = demo.make_western_blot(), demo.make_if_zstack()
    measure, blobs = demo.make_measure_phantom(), demo.make_blobs()
    pearson, manders = demo.make_pearson_phantom(), demo.make_manders_phantom()
    mid, um = stack.truth["measure_slice"], stack.truth["pixel_size_um"]
    assert stack.labels is not None and measure.labels is not None
    plane = stack.image[mid]
    background = wb.image[150:406, 40:296]
    images = {
        "demo_wb.tif": (wb.image, {"axes": "YX", "um": 65.0}),
        "demo_if_zstack.tif": (stack.image, {"axes": "ZCYX", "um": um, "spacing": stack.truth["z_step_um"], "mode": "composite", "Labels": stack.truth["channels"] * stack.image.shape[0]}),
        "demo_if_labels.tif": (stack.labels, {"axes": "YX", "um": um}),
        "phantom_measure.tif": (measure.image, {"axes": "YX", "um": um}),
        "phantom_measure_labels.tif": (measure.labels, {"axes": "YX", "um": um}),
        "phantom_blobs.tif": (blobs.image, {"axes": "YX"}),
        "phantom_background16.tif": (background, {"axes": "YX"}),
        "phantom_background32.tif": (background.astype(np.float32) / 7.0, {"axes": "YX"}),
        "phantom_pearson.tif": (pearson.image, {"axes": "CYX"}),
        "phantom_manders.tif": (manders.image, {"axes": "CYX"}),
        "coloc_a.tif": (plane[1], {"axes": "YX"}),
        "coloc_b.tif": (plane[2], {"axes": "YX"}),
        "dapi_slice.tif": (plane[0], {"axes": "YX"}),
    }
    truth = {
        "western_blot": wb.truth, "if_zstack": stack.truth, "measure": measure.truth,
        "pearson": pearson.truth, "manders": manders.truth,
        "sha256_pixels": {k: pixel_sha(v[0]) for k, v in images.items()},
    }
    return images, truth


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--out", type=Path, default=DATA)
    args = ap.parse_args()
    images, truth = build()
    if args.check:
        bad = [k for k, (img, _) in images.items() if not np.array_equal(np.squeeze(tifffile.imread(args.out / k)), np.squeeze(img))]
        print("mismatch: " + ", ".join(bad) if bad else f"{len(images)} images match the generator")
        return bool(bad)
    args.out.mkdir(parents=True, exist_ok=True)
    for name, (img, opt) in images.items():
        write_imagej(args.out / name, img, **opt)
        print(f"{name:30s} {img.dtype!s:8s} {'x'.join(map(str, img.shape)):>16s}  {(args.out / name).stat().st_size / 1024:8.0f} KB")
    (args.out / "ground_truth.json").write_text(json.dumps(truth, indent=1) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
