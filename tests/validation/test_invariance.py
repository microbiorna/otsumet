"""What you see must never change what is measured."""

from __future__ import annotations

import inspect

import numpy as np
import pytest
import tifffile
from engine import schemas
from engine.core import background, coloc, gel, ij_threshold, measurements, watershed
from engine.io import load_image

DISPLAY_WORDS = {"brightness", "contrast", "gamma", "lut", "display_min", "display_max", "colormap"}


def test_measurements_ignore_display_settings(client, data_dir) -> None:
    """Measures, simulates a contrast/gamma/LUT session, and measures again: 0.0000 % change."""
    info = client.post("/images", json={"path": str(data_dir / "demo_if_zstack.tif")}).json()
    body = {"regions": [{"id": "a", "kind": "rect", "points": [[40, 40], [300, 310]]}], "z": 3}
    before = client.post(f"/images/{info['id']}/measure", json=body).json()["results"]
    raw = client.get(f"/images/{info['id']}/plane?c=1&z=3").content
    for lo, hi, gamma in ((0, 500, 1.0), (300, 9000, 0.45), (20000, 65535, 2.2)):
        shown = np.clip((np.frombuffer(raw, "<u2").astype(float) - lo) / (hi - lo), 0, 1) ** gamma  # what the GPU does
        assert shown.max() <= 1
        client.get(f"/images/{info['id']}/histogram?c=1&z=3")
    after = client.post(f"/images/{info['id']}/measure", json=body).json()["results"]
    assert after == before
    assert client.get(f"/images/{info['id']}/plane?c=1&z=3").content == raw


def test_viewer_receives_the_stored_pixels(client, data_dir) -> None:
    path = data_dir / "demo_if_zstack.tif"
    info = client.post("/images", json={"path": str(path)}).json()
    r = client.get(f"/images/{info['id']}/plane?c=2&z=5")
    assert r.headers["x-dtype"] == "uint16"
    np.testing.assert_array_equal(np.frombuffer(r.content, "<u2").reshape(512, 512), tifffile.imread(path)[5, 2])


def test_raw_data_is_read_only(data_dir) -> None:
    image = load_image(data_dir / "demo_wb.tif")
    with pytest.raises(ValueError, match="read-only"):
        image.data[0, 0, 0, 0, 0] = 1
    with pytest.raises(ValueError, match="read-only"):
        image.plane()[0, 0] = 1


@pytest.mark.parametrize("module", [background, coloc, gel, ij_threshold, measurements, watershed], ids=lambda m: m.__name__.split(".")[-1])
def test_core_functions_take_no_display_parameters(module) -> None:
    for name, fn in inspect.getmembers(module, inspect.isfunction):
        assert not DISPLAY_WORDS & set(inspect.signature(fn).parameters), name


def test_analysis_parameters_have_no_display_fields() -> None:
    for model in (schemas.WesternBlotParams, schemas.ImmunofluorescenceParams, schemas.ColocalizationParams, schemas.MeasureRequest, schemas.SegmentationParams):
        assert not DISPLAY_WORDS & set(model.model_fields), model.__name__


def test_sixteen_bits_survive(tif) -> None:
    """Values that differ only below 8-bit resolution must stay distinguishable."""
    image = np.full((32, 32), 40000, np.uint16)
    image[8:16, 8:16] = 40001
    mask = np.zeros_like(image, bool)
    mask[8:16, 8:16] = True
    assert measurements.measure_mask(image, mask).mean - measurements.measure_mask(image, ~mask).mean == 1.0
    assert background.subtract_background(tif("demo_wb.tif")[:64, :64], 50).dtype == np.float64
