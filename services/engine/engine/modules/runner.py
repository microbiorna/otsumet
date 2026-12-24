"""Runs an analysis from its parameter block. The UI, saved protocols and batch all go through here."""

from __future__ import annotations

from typing import Any

import numpy as np

from engine.io import ImageData
from engine.modules import immunofluorescence as fluo
from engine.modules import western_blot as wb
from engine.schemas import (
    BandModel,
    ColocalizationParams,
    ImmunofluorescenceParams,
    LaneModel,
    WesternBlotParams,
)

Params = WesternBlotParams | ImmunofluorescenceParams | ColocalizationParams


def run(image: ImageData, params: Params) -> tuple[Params, dict[str, Any], np.ndarray | None]:
    """Returns the fully resolved parameters, the result, and a label mask if there is one."""
    if isinstance(params, WesternBlotParams):
        resolved, result = run_western_blot(image, params)
        return resolved, result, None
    if isinstance(params, ColocalizationParams):
        roi = params.roi.model_dump() if params.roi else None
        result = fluo.analyze_colocalization(
            image, params.channel_a, params.channel_b, projection=params.projection, z=params.z, t=params.t, roi=roi,
            subtract_radius=params.subtract_radius,
        )
        return params, result, None
    result, labels = fluo.analyze(
        image, nuclear_channel=params.nuclear_channel, measure_channels=params.measure_channels, projection=params.projection,
        z=params.z, t=params.t, segmentation=params.segmentation.model_dump(), cell_expansion_px=params.cell_expansion_px,
        background_roi=params.background_roi.model_dump() if params.background_roi else None,
        positivity={r.channel: r.threshold for r in params.positivity} if params.positivity else None,
    )
    return params, result, labels


def run_western_blot(image: ImageData, p: WesternBlotParams) -> tuple[WesternBlotParams, dict[str, Any]]:
    """Detects lanes and bands when none are given, applies names and groups, then quantifies."""
    plane = image.plane(p.channel)
    lanes = [wb.Lane(**lane.model_dump()) for lane in p.lanes]
    bands = [wb.Band(**band.model_dump()) for band in p.bands]
    dark = p.dark_background if p.dark_background is not None else wb.guess_dark_background(plane)
    notes: list[str] = []
    if not lanes:
        found = wb.detect(plane, dark_background=dark, expected_lanes=p.expected_lanes, min_height=p.min_band_height)
        lanes, bands, notes = found.lanes, found.bands, found.warnings
    elif not bands:
        bands = wb.detect_bands(plane, lanes, dark, p.min_band_height)
    if not lanes or not bands:
        raise ValueError(notes[0] if notes else "No bands were found in these lanes.")
    for lane, group in zip(lanes, p.lane_groups, strict=False):
        lane.group = lane.group or group
    if p.band_names and not p.bands:
        rows = list(dict.fromkeys(b.name for b in bands))
        rename = dict(zip(rows, p.band_names, strict=False))
        for band in bands:
            band.name = rename.get(band.name, band.name)
    names = {b.name for b in bands}
    reference, control = p.reference_band, p.control_group
    if reference and reference not in names:
        notes.append(f"The loading control {reference} was not found, so values are not normalized.")
        reference = None
    if control and control not in {lane.group for lane in lanes}:
        notes.append(f"No lane belongs to the control group {control}, so the first group is used instead.")
        control = None
    result = wb.quantify(
        plane, lanes, bands, dark_background=dark, method=p.method, rolling_radius=p.rolling_radius, reference_band=reference, control_group=control,
    )
    result["warnings"] = list(dict.fromkeys(notes + result["warnings"]))
    resolved = p.model_copy(update={
        "lanes": [LaneModel(**vars(lane)) for lane in lanes], "bands": [BandModel(**vars(band)) for band in bands], "dark_background": dark,
        "reference_band": reference, "control_group": result["control_group"],
    })
    return resolved, result
