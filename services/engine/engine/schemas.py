"""Data contracts shared by the API, saved protocols, the AI assistant and the UI.

``packages/shared-types`` is generated from these models (``make types``).
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

ThresholdMethod = Literal["Default", "Otsu", "Triangle", "Yen", "Li", "IsoData", "Moments"]
Histogram = Literal["256", "full"]
ProjectionMode = Literal["slice", "max", "sum", "mean"]
BandMethod = Literal["gel_analyzer", "rolling_ball", "local_edge"]
BackgroundMethod = Literal["rolling_ball", "sliding_paraboloid"]
AnalysisKind = Literal["western_blot", "immunofluorescence", "colocalization"]
Point = Annotated[list[float], Field(min_length=2, max_length=2)]


class Strict(BaseModel):
    """Rejects unknown keys, so a typo in a protocol fails loudly instead of being ignored."""

    model_config = ConfigDict(extra="forbid")


# --------------------------------------------------------------------------- images


class ChannelInfo(BaseModel):
    index: int
    name: str
    color: str
    min: float
    max: float
    display_min: float
    display_max: float


class ImageInfo(BaseModel):
    id: str
    name: str
    path: str | None
    format: str
    sha256: str
    width: int
    height: int
    channels: list[ChannelInfo]
    z_slices: int
    time_points: int
    bit_depth: int
    dtype: str
    pixel_size_um: float | None
    z_step_um: float | None
    series: int
    series_names: list[str]
    lossy: bool
    dark_background: bool
    warnings: list[str]


class OpenImageRequest(Strict):
    path: str
    series: int = Field(0, ge=0)


class DemoRequest(Strict):
    kind: Literal["western_blot", "immunofluorescence"]


class CalibrationRequest(Strict):
    pixel_size_um: float | None = Field(None, gt=0)


class ChannelHistogram(BaseModel):
    channel: int
    bins: list[int]
    min: float
    max: float


# --------------------------------------------------------------------------- regions and measurements


class Region(Strict):
    kind: Literal["rect", "ellipse", "polygon"]
    points: list[Point]


class RegionInput(Region):
    id: str
    name: str = ""


class MeasureRequest(Strict):
    regions: list[RegionInput]
    channels: list[int] | None = None
    projection: ProjectionMode = "slice"
    z: int = Field(0, ge=0)
    t: int = Field(0, ge=0)
    background_region: Region | None = None


class RegionStats(BaseModel):
    area: float
    area_px: int
    mean: float
    std: float
    min: float
    max: float
    median: float
    mode: float
    int_den: float
    raw_int_den: float
    area_fraction: float
    perimeter: float
    circularity: float
    feret: float
    min_feret: float
    feret_angle: float
    x: float
    y: float
    ctcf: float | None = None
    positive: bool | None = None


class RegionResult(BaseModel):
    id: str
    name: str
    channel: int
    stats: RegionStats


class MeasureResponse(BaseModel):
    analysis_id: str
    results: list[RegionResult]
    background: dict[str, float] | None = None


class ThresholdRequest(Strict):
    channel: int = Field(0, ge=0)
    projection: ProjectionMode = "slice"
    z: int = Field(0, ge=0)
    t: int = Field(0, ge=0)
    method: ThresholdMethod = "Otsu"
    histogram: Histogram = "256"
    dark_background: bool = True


class ThresholdResponse(BaseModel):
    method: str
    histogram: Histogram
    lower: float
    upper: float
    foreground_px: int
    foreground_percent: float
    all_methods: dict[str, float]


# --------------------------------------------------------------------------- western blot


class LaneModel(Strict):
    index: int = Field(ge=1)
    x: int
    width: int = Field(ge=2)
    group: str = ""
    label: str = ""


class BandModel(Strict):
    lane: int = Field(ge=1)
    name: str
    start: int
    end: int
    position: int
    detected: bool = True


class DetectRequest(Strict):
    channel: int = Field(0, ge=0)
    dark_background: bool | None = None
    expected_lanes: int | None = Field(None, ge=1, le=60)
    min_band_height: float = Field(0.03, gt=0, le=1)


class DetectResponse(BaseModel):
    lanes: list[LaneModel]
    bands: list[BandModel]
    dark_background: bool
    warnings: list[str]


class WesternBlotParams(Strict):
    """Everything needed to repeat a blot analysis. Lanes and bands are filled in once detected."""

    channel: int = Field(0, ge=0)
    method: BandMethod = "gel_analyzer"
    rolling_radius: float = Field(50.0, gt=0, le=1000)
    dark_background: bool | None = None
    expected_lanes: int | None = Field(None, ge=1, le=60)
    min_band_height: float = Field(0.03, gt=0, le=1)
    band_names: list[str] = Field(default_factory=list, description="Names for the band rows, top to bottom.")
    reference_band: str | None = Field(None, description="Loading control used for normalization, for example GAPDH.")
    lane_groups: list[str] = Field(default_factory=list, description="Group of each lane, left to right.")
    control_group: str | None = None
    lanes: list[LaneModel] = Field(default_factory=list)
    bands: list[BandModel] = Field(default_factory=list)


class BandResult(BaseModel):
    lane: int
    lane_label: str
    group: str
    band: str
    start: int
    end: int
    position: int
    detected: bool
    profile_area: float
    volume: float
    area_px: int
    raw_int_den: float
    mean: float
    saturated_px: int
    normalized: float | None
    fold_change: float | None


class GroupSummary(BaseModel):
    band: str
    group: str
    n: int
    mean: float
    sd: float | None
    sem: float | None
    values: list[float]


class Baseline(BaseModel):
    band: str
    start: int
    end: int
    y0: float
    y1: float


class LaneProfile(BaseModel):
    lane: int
    values: list[float]
    baselines: list[Baseline]


class WesternBlotResult(BaseModel):
    analysis_id: str
    params: WesternBlotParams
    rows: list[BandResult]
    summary: list[GroupSummary]
    profiles: list[LaneProfile]
    control_group: str | None
    reference_band: str | None
    method: BandMethod
    warnings: list[str]


# --------------------------------------------------------------------------- immunofluorescence


class SegmentationParams(Strict):
    engine: Literal["threshold", "cellpose"] = "threshold"
    method: ThresholdMethod = "Otsu"
    histogram: Histogram = "256"
    manual_threshold: float | None = None
    background_radius: float = Field(0.0, ge=0, le=1000)
    blur_sigma: float = Field(0.0, ge=0, le=50)
    fill_holes: bool = True
    use_watershed: bool = True
    min_area_px: int = Field(50, ge=1)
    max_area_px: int | None = Field(None, ge=1)
    exclude_edges: bool = False
    diameter: float | None = Field(None, gt=0)


class PositivityRule(Strict):
    channel: int = Field(ge=0)
    threshold: float | None = Field(None, description="Mean intensity cutoff per cell; null picks one automatically.")


class ImmunofluorescenceParams(Strict):
    nuclear_channel: int = Field(0, ge=0)
    measure_channels: list[int] | None = Field(None, description="Channels to measure; null means all.")
    projection: ProjectionMode = "slice"
    z: int = Field(0, ge=0, description="Zero-based slice, used when projection is 'slice'.")
    t: int = Field(0, ge=0)
    segmentation: SegmentationParams = Field(default_factory=SegmentationParams)
    cell_expansion_px: float = Field(0.0, ge=0, le=500)
    background_roi: Region | None = None
    positivity: list[PositivityRule] = Field(default_factory=list)


class CellResult(BaseModel):
    label: int
    x: float
    y: float
    channels: dict[str, RegionStats]


class ChannelSummary(BaseModel):
    channel: int
    name: str
    background: float
    background_px: int
    mean_ctcf: float | None
    sd_ctcf: float | None
    mean_intensity: float | None
    positivity_cutoff: float | None
    positive_count: int | None
    positive_percent: float | None


class AppliedThreshold(BaseModel):
    method: str
    histogram: Histogram
    lower: float
    upper: float


class ImmunofluorescenceResult(BaseModel):
    analysis_id: str
    params: ImmunofluorescenceParams
    count: int
    cells: list[CellResult]
    summary: list[ChannelSummary]
    threshold: AppliedThreshold | None
    segmentation_engine: Literal["threshold", "cellpose"]
    warnings: list[str]


class ColocalizationParams(Strict):
    channel_a: int = Field(0, ge=0)
    channel_b: int = Field(1, ge=0)
    projection: ProjectionMode = "slice"
    z: int = Field(0, ge=0)
    t: int = Field(0, ge=0)
    roi: Region | None = None
    subtract_radius: float = Field(0.0, ge=0, le=1000)


class CostesFit(BaseModel):
    slope: float
    intercept: float
    threshold_a: float
    threshold_b: float


class ScatterData(BaseModel):
    counts: list[list[int]]
    x_min: float
    x_max: float
    y_min: float
    y_max: float


class ColocalizationResult(BaseModel):
    analysis_id: str
    params: ColocalizationParams
    channel_a: int
    channel_b: int
    n_pixels: int
    pearson: float
    pearson_above: float | None
    pearson_below: float | None
    m1: float | None
    m2: float | None
    tm1: float | None
    tm2: float | None
    costes: CostesFit | None
    scatter: ScatterData
    warnings: list[str]


# --------------------------------------------------------------------------- protocols and batch


class Protocol(Strict):
    """A saved, repeatable analysis. Exactly the parameter block that matches ``kind`` is used."""

    schema_version: Literal[1] = 1
    name: str = "Untitled protocol"
    kind: AnalysisKind
    western_blot: WesternBlotParams | None = None
    immunofluorescence: ImmunofluorescenceParams | None = None
    colocalization: ColocalizationParams | None = None

    def params(self) -> WesternBlotParams | ImmunofluorescenceParams | ColocalizationParams:
        block = getattr(self, self.kind)
        if block is None:
            block = {
                "western_blot": WesternBlotParams, "immunofluorescence": ImmunofluorescenceParams,
                "colocalization": ColocalizationParams,
            }[self.kind]()
        return block


class ProtocolFile(Strict):
    path: str
    protocol: Protocol


class PathRequest(Strict):
    path: str


class BatchRequest(Strict):
    folder: str
    protocol: Protocol
    output_folder: str | None = None
    recursive: bool = False


class BatchFile(BaseModel):
    name: str
    path: str
    status: Literal["pending", "running", "done", "failed"]
    message: str = ""
    rows: int = 0


class BatchStatus(BaseModel):
    id: str
    state: Literal["running", "done", "cancelled", "failed"]
    total: int
    completed: int
    failed: int
    files: list[BatchFile]
    outputs: list[str]
    message: str = ""


# --------------------------------------------------------------------------- export

ExportFormat = Literal["csv", "xlsx", "svg", "png", "json", "md"]


class ExportRequest(Strict):
    analysis_id: str
    format: ExportFormat
    path: str
    overwrite: bool = False


class ExportResponse(BaseModel):
    path: str
    bytes: int


class ReportResponse(BaseModel):
    methods: str
    audit: dict[str, Any]


# --------------------------------------------------------------------------- assistant

AiProvider = Literal["rules", "anthropic", "openai", "ollama"]


class Recipe(Strict):
    """What the assistant proposes: parameters only. It has no field that could hold a measurement."""

    understood: bool = Field(description="False when the request is not an analysis this app can run.")
    kind: AnalysisKind | None = None
    western_blot: WesternBlotParams | None = None
    immunofluorescence: ImmunofluorescenceParams | None = None
    colocalization: ColocalizationParams | None = None
    assumptions: list[str] = Field(default_factory=list, description="Choices made where the request was silent.")
    message: str = Field("", description="One or two sentences to the user, in the language of the request.")


class AiRequest(Strict):
    text: str = Field(min_length=1, max_length=4000)
    image_id: str | None = None
    provider: AiProvider = "rules"
    model: str | None = None
    api_key: str | None = Field(None, description="Used for this request only; never stored or logged.")


class AiResponse(BaseModel):
    recipe: Recipe
    steps: list[str]
    provider: AiProvider
    model: str | None
    warnings: list[str]


class AiProviderInfo(BaseModel):
    id: AiProvider
    label: str
    ready: bool
    detail: str
    models: list[str]


# --------------------------------------------------------------------------- app


class LicenseState(BaseModel):
    plan: Literal["free", "pro", "lab", "developer"]
    features: list[str]
    valid_until: str | None = None
    holder: str | None = None
    message: str = ""


class LicenseRequest(Strict):
    key: str = Field(min_length=8, max_length=2000)


class Health(BaseModel):
    status: Literal["ok"]
    app: str
    version: str
    cellpose: bool
    cellpose_device: str | None
    supported_extensions: list[str]


class ErrorResponse(BaseModel):
    detail: str
