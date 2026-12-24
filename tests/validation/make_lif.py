"""Writes a minimal but valid Leica LIF file, so the reader is tested on real bytes."""

from __future__ import annotations

import struct
from pathlib import Path

import numpy as np


def ramp_stack(c: int = 2, z: int = 3, y: int = 64, x: int = 80) -> np.ndarray:
    """The pixel pattern used in both sample.czi and the generated LIF; axes CZYX."""
    return (np.arange(c * z * y * x, dtype=np.uint32).reshape(c, z, y, x) * 7 % 60000).astype(np.uint16)


def write_lif(path: Path, data: np.ndarray, pixel_m: float = 1e-7, z_step_m: float = 5e-7) -> None:
    c, z, y, x = data.shape
    row, plane, volume = 2 * x, 2 * x * y, 2 * x * y * z
    channels = "".join(
        f'<ChannelDescription DataType="0" ChannelTag="0" Resolution="16" NameOfMeasuredQuantity="" Min="0" Max="65535" Unit="" LUTName="{lut}" IsLUTInverted="0" BytesInc="{i * volume}" BitInc="0"/>'
        for i, lut in zip(range(c), ["Blue", "Green", "Red", "Gray"], strict=False)
    )
    dims = "".join(
        f'<DimensionDescription DimID="{d}" NumberOfElements="{n}" Origin="0" Length="{(n - 1) * step}" Unit="m" BitInc="0" BytesInc="{inc}"/>'
        for d, n, step, inc in ((1, x, pixel_m, 2), (2, y, pixel_m, row), (3, z, z_step_m, plane))
    )
    size = data.nbytes
    xml = (
        '<LMSDataContainerHeader Version="2"><Element Name="Project" Visibility="1" CopyOption="1" UniqueID="root"><Data/>'
        '<Memory Size="0" MemoryBlockID="MemBlock_0"/><Children><Element Name="Series001" Visibility="1" CopyOption="1" UniqueID="s1">'
        f"<Data><Image><ImageDescription><Channels>{channels}</Channels><Dimensions>{dims}</Dimensions></ImageDescription>"
        f'</Image></Data><Memory Size="{size}" MemoryBlockID="MemBlock_1"/><Children/></Element></Children></Element></LMSDataContainerHeader>'
    )

    def block(block_id: str, payload: bytes) -> bytes:
        name = block_id.encode("utf-16-le")
        body = b"\x2a" + struct.pack("<Q", len(payload)) + b"\x2a" + struct.pack("<I", len(block_id)) + name
        return struct.pack("<II", 0x70, len(body)) + body + payload

    text = xml.encode("utf-16-le")
    head = b"\x2a" + struct.pack("<I", len(xml)) + text
    path.write_bytes(struct.pack("<II", 0x70, len(head)) + head + block("MemBlock_0", b"") + block("MemBlock_1", data.tobytes()))
