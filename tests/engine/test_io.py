from __future__ import annotations

import numpy as np
import pytest
import tifffile
from engine.io import UnsupportedImage, load_image, make_image
from engine.io.loader import to_um
from make_lif import ramp_stack, write_lif
from PIL import Image


def test_czi(data_dir) -> None:
    img = load_image(data_dir / "sample.czi")
    np.testing.assert_array_equal(img.data[0].transpose(1, 0, 2, 3), ramp_stack())
    assert img.channel_names == ["DAPI", "AF488"] and img.channel_colors == ["#3b82ff", "#22e36b"]
    assert img.pixel_size_um == pytest.approx(0.1) and img.z_step_um == pytest.approx(0.5)


def test_lif(tmp_path) -> None:
    write_lif(tmp_path / "s.lif", ramp_stack())
    img = load_image(tmp_path / "s.lif")
    np.testing.assert_array_equal(img.data[0].transpose(1, 0, 2, 3), ramp_stack())
    assert img.pixel_size_um == pytest.approx(0.1) and img.z_step_um == pytest.approx(0.5)
    assert img.series_names == ["Series001"]


def test_ome_tiff(tmp_path) -> None:
    stack = ramp_stack(c=3, z=4)
    tifffile.imwrite(tmp_path / "a.ome.tif", stack, metadata={"axes": "CZYX", "PhysicalSizeX": 65, "PhysicalSizeXUnit": "nm", "PhysicalSizeZ": 0.3, "Channel": {"Name": ["Hoechst", "GFP", "mCherry"]}})
    img = load_image(tmp_path / "a.ome.tif")
    assert img.format == "OME-TIFF" and img.shape == {"t": 1, "z": 4, "c": 3, "y": 64, "x": 80}
    assert img.pixel_size_um == pytest.approx(0.065) and img.z_step_um == pytest.approx(0.3)
    assert img.channel_names == ["Hoechst", "GFP", "mCherry"]
    assert img.channel_colors == ["#3b82ff", "#22e36b", "#ff4d3d"]


@pytest.mark.parametrize("dtype", [np.uint8, np.uint16, np.float32])
@pytest.mark.parametrize("byteorder", ["<", ">"])
def test_tiff_types_and_byte_order(tmp_path, dtype, byteorder) -> None:
    a = (np.random.default_rng(0).random((40, 50)) * 200).astype(dtype)
    tifffile.imwrite(tmp_path / "a.tif", a, byteorder=byteorder)
    img = load_image(tmp_path / "a.tif")
    assert img.data.dtype == dtype
    np.testing.assert_array_equal(img.plane(), a)


def test_sixteen_bit_png(tmp_path) -> None:
    a = np.arange(40 * 50, dtype=np.uint16).reshape(40, 50) * 31
    Image.fromarray(a).save(tmp_path / "a.png")
    img = load_image(tmp_path / "a.png")
    assert img.data.dtype == np.uint16
    np.testing.assert_array_equal(img.plane(), a)


def test_sixteen_bit_colour_png(tmp_path) -> None:
    import imagecodecs

    a = (np.arange(20 * 30 * 3, dtype=np.uint16).reshape(20, 30, 3) * 36).astype(np.uint16)
    (tmp_path / "a.png").write_bytes(imagecodecs.png_encode(a))
    np.testing.assert_array_equal(load_image(tmp_path / "a.png").data[0, 0].transpose(1, 2, 0), a)


def test_jpeg_is_flagged_as_lossy(tmp_path) -> None:
    Image.fromarray(np.random.default_rng(0).integers(0, 255, (40, 50, 3), np.uint8)).save(tmp_path / "a.jpg")
    img = load_image(tmp_path / "a.jpg")
    assert img.lossy and "JPEG" in img.warnings[0] and img.channel_names == ["Red", "Green", "Blue"]


def test_grey_saved_as_rgb_becomes_one_channel(tmp_path) -> None:
    g = np.random.default_rng(0).integers(0, 255, (40, 50), np.uint8)
    Image.fromarray(np.dstack([g, g, g])).save(tmp_path / "a.png")
    assert load_image(tmp_path / "a.png").shape["c"] == 1


def test_print_resolution_is_not_mistaken_for_calibration(tmp_path) -> None:
    tifffile.imwrite(tmp_path / "a.tif", np.zeros((8, 8), np.uint8), resolution=(300, 300), resolutionunit="INCH")
    assert load_image(tmp_path / "a.tif").pixel_size_um is None


def test_axes_and_units() -> None:
    img = make_image(np.zeros((2, 5, 6, 3), np.uint8), "ZYXS", name="", path=None, sha256="", format="")
    assert img.data.shape == (1, 2, 3, 5, 6)
    assert to_um(65, "nm") == pytest.approx(0.065) and to_um(1, "furlong") is None and to_um(0, "um") is None
    with pytest.raises(UnsupportedImage):
        make_image(np.zeros((2, 2, 2, 2, 2, 2), np.uint8), "QABCYX"[:6].replace("C", "D"), name="", path=None, sha256="", format="")


def test_bad_indices(data_dir) -> None:
    img = load_image(data_dir / "demo_if_zstack.tif")
    with pytest.raises(IndexError, match="no channel 9"):
        img.plane(8)
    with pytest.raises(IndexError, match="no slice 99"):
        img.plane(0, 98)
