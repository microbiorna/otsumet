/* Generated from services/engine/engine/schemas.py by scripts/generate-types.mjs. Do not edit. */
/* eslint-disable */

export interface EngineContracts {
  AiProviderInfo: AiProviderInfo;
  AiRequest: AiRequest;
  AiResponse: AiResponse;
  AppliedThreshold: AppliedThreshold;
  BandModel: BandModel;
  BandResult: BandResult;
  Baseline: Baseline;
  BatchFile: BatchFile;
  BatchRequest: BatchRequest;
  BatchStatus: BatchStatus;
  CalibrationRequest: CalibrationRequest;
  CellResult: CellResult;
  ChannelHistogram: ChannelHistogram;
  ChannelInfo: ChannelInfo;
  ChannelSummary: ChannelSummary;
  ColocalizationParams: ColocalizationParams;
  ColocalizationResult: ColocalizationResult;
  CostesFit: CostesFit;
  DemoRequest: DemoRequest;
  DetectRequest: DetectRequest;
  DetectResponse: DetectResponse;
  ErrorResponse: ErrorResponse;
  ExportRequest: ExportRequest;
  ExportResponse: ExportResponse;
  GroupSummary: GroupSummary;
  Health: Health;
  ImageInfo: ImageInfo;
  ImmunofluorescenceParams: ImmunofluorescenceParams;
  ImmunofluorescenceResult: ImmunofluorescenceResult;
  LaneModel: LaneModel;
  LaneProfile: LaneProfile;
  LicenseRequest: LicenseRequest;
  LicenseState: LicenseState;
  MeasureRequest: MeasureRequest;
  MeasureResponse: MeasureResponse;
  OpenImageRequest: OpenImageRequest;
  PathRequest: PathRequest;
  PositivityRule: PositivityRule;
  Protocol: Protocol;
  ProtocolFile: ProtocolFile;
  Recipe: Recipe;
  Region: Region;
  RegionInput: RegionInput;
  RegionResult: RegionResult;
  RegionStats: RegionStats;
  ReportResponse: ReportResponse;
  ScatterData: ScatterData;
  SegmentationParams: SegmentationParams;
  ThresholdRequest: ThresholdRequest;
  ThresholdResponse: ThresholdResponse;
  WesternBlotParams: WesternBlotParams;
  WesternBlotResult: WesternBlotResult;
}
export interface AiProviderInfo {
  detail: string;
  id: "rules" | "anthropic" | "openai" | "ollama";
  label: string;
  models: string[];
  ready: boolean;
}
export interface AiRequest {
  /**
   * Used for this request only; never stored or logged.
   */
  api_key?: string | null;
  image_id?: string | null;
  model?: string | null;
  provider?: "rules" | "anthropic" | "openai" | "ollama";
  text: string;
}
export interface AiResponse {
  model: string | null;
  provider: "rules" | "anthropic" | "openai" | "ollama";
  recipe: Recipe;
  steps: string[];
  warnings: string[];
}
/**
 * What the assistant proposes: parameters only. It has no field that could hold a measurement.
 */
export interface Recipe {
  /**
   * Choices made where the request was silent.
   */
  assumptions?: string[];
  colocalization?: ColocalizationParams | null;
  immunofluorescence?: ImmunofluorescenceParams | null;
  kind?: ("western_blot" | "immunofluorescence" | "colocalization") | null;
  /**
   * One or two sentences to the user, in the language of the request.
   */
  message?: string;
  /**
   * False when the request is not an analysis this app can run.
   */
  understood: boolean;
  western_blot?: WesternBlotParams | null;
}
export interface ColocalizationParams {
  channel_a?: number;
  channel_b?: number;
  projection?: "slice" | "max" | "sum" | "mean";
  roi?: Region | null;
  subtract_radius?: number;
  t?: number;
  z?: number;
}
export interface Region {
  kind: "rect" | "ellipse" | "polygon";
  points: [number, number][];
}
export interface ImmunofluorescenceParams {
  background_roi?: Region | null;
  cell_expansion_px?: number;
  /**
   * Channels to measure; null means all.
   */
  measure_channels?: number[] | null;
  nuclear_channel?: number;
  positivity?: PositivityRule[];
  projection?: "slice" | "max" | "sum" | "mean";
  segmentation?: SegmentationParams;
  t?: number;
  /**
   * Zero-based slice, used when projection is 'slice'.
   */
  z?: number;
}
export interface PositivityRule {
  channel: number;
  /**
   * Mean intensity cutoff per cell; null picks one automatically.
   */
  threshold?: number | null;
}
export interface SegmentationParams {
  background_radius?: number;
  blur_sigma?: number;
  diameter?: number | null;
  engine?: "threshold" | "cellpose";
  exclude_edges?: boolean;
  fill_holes?: boolean;
  histogram?: "256" | "full";
  manual_threshold?: number | null;
  max_area_px?: number | null;
  method?: "Default" | "Otsu" | "Triangle" | "Yen" | "Li" | "IsoData" | "Moments";
  min_area_px?: number;
  use_watershed?: boolean;
}
/**
 * Everything needed to repeat a blot analysis. Lanes and bands are filled in once detected.
 */
export interface WesternBlotParams {
  /**
   * Names for the band rows, top to bottom.
   */
  band_names?: string[];
  bands?: BandModel[];
  channel?: number;
  control_group?: string | null;
  dark_background?: boolean | null;
  expected_lanes?: number | null;
  /**
   * Group of each lane, left to right.
   */
  lane_groups?: string[];
  lanes?: LaneModel[];
  method?: "gel_analyzer" | "rolling_ball" | "local_edge";
  min_band_height?: number;
  /**
   * Loading control used for normalization, for example GAPDH.
   */
  reference_band?: string | null;
  rolling_radius?: number;
}
export interface BandModel {
  detected?: boolean;
  end: number;
  lane: number;
  name: string;
  position: number;
  start: number;
}
export interface LaneModel {
  group?: string;
  index: number;
  label?: string;
  width: number;
  x: number;
}
export interface AppliedThreshold {
  histogram: "256" | "full";
  lower: number;
  method: string;
  upper: number;
}
export interface BandResult {
  area_px: number;
  band: string;
  detected: boolean;
  end: number;
  fold_change: number | null;
  group: string;
  lane: number;
  lane_label: string;
  mean: number;
  normalized: number | null;
  position: number;
  profile_area: number;
  raw_int_den: number;
  saturated_px: number;
  start: number;
  volume: number;
}
export interface Baseline {
  band: string;
  end: number;
  start: number;
  y0: number;
  y1: number;
}
export interface BatchFile {
  message?: string;
  name: string;
  path: string;
  rows?: number;
  status: "pending" | "running" | "done" | "failed";
}
export interface BatchRequest {
  folder: string;
  output_folder?: string | null;
  protocol: Protocol;
  recursive?: boolean;
}
/**
 * A saved, repeatable analysis. Exactly the parameter block that matches ``kind`` is used.
 */
export interface Protocol {
  colocalization?: ColocalizationParams | null;
  immunofluorescence?: ImmunofluorescenceParams | null;
  kind: "western_blot" | "immunofluorescence" | "colocalization";
  name?: string;
  schema_version?: 1;
  western_blot?: WesternBlotParams | null;
}
export interface BatchStatus {
  completed: number;
  failed: number;
  files: BatchFile[];
  id: string;
  message?: string;
  outputs: string[];
  state: "running" | "done" | "cancelled" | "failed";
  total: number;
}
export interface CalibrationRequest {
  pixel_size_um?: number | null;
}
export interface CellResult {
  channels: {
    [k: string]: RegionStats;
  };
  label: number;
  x: number;
  y: number;
}
export interface RegionStats {
  area: number;
  area_fraction: number;
  area_px: number;
  circularity: number;
  ctcf?: number | null;
  feret: number;
  feret_angle: number;
  int_den: number;
  max: number;
  mean: number;
  median: number;
  min: number;
  min_feret: number;
  mode: number;
  perimeter: number;
  positive?: boolean | null;
  raw_int_den: number;
  std: number;
  x: number;
  y: number;
}
export interface ChannelHistogram {
  bins: number[];
  channel: number;
  max: number;
  min: number;
}
export interface ChannelInfo {
  color: string;
  display_max: number;
  display_min: number;
  index: number;
  max: number;
  min: number;
  name: string;
}
export interface ChannelSummary {
  background: number;
  background_px: number;
  channel: number;
  mean_ctcf: number | null;
  mean_intensity: number | null;
  name: string;
  positive_count: number | null;
  positive_percent: number | null;
  positivity_cutoff: number | null;
  sd_ctcf: number | null;
}
export interface ColocalizationResult {
  analysis_id: string;
  channel_a: number;
  channel_b: number;
  costes: CostesFit | null;
  m1: number | null;
  m2: number | null;
  n_pixels: number;
  params: ColocalizationParams;
  pearson: number;
  pearson_above: number | null;
  pearson_below: number | null;
  scatter: ScatterData;
  tm1: number | null;
  tm2: number | null;
  warnings: string[];
}
export interface CostesFit {
  intercept: number;
  slope: number;
  threshold_a: number;
  threshold_b: number;
}
export interface ScatterData {
  counts: number[][];
  x_max: number;
  x_min: number;
  y_max: number;
  y_min: number;
}
export interface DemoRequest {
  kind: "western_blot" | "immunofluorescence";
}
export interface DetectRequest {
  channel?: number;
  dark_background?: boolean | null;
  expected_lanes?: number | null;
  min_band_height?: number;
}
export interface DetectResponse {
  bands: BandModel[];
  dark_background: boolean;
  lanes: LaneModel[];
  warnings: string[];
}
export interface ErrorResponse {
  detail: string;
}
export interface ExportRequest {
  analysis_id: string;
  format: "csv" | "xlsx" | "svg" | "png" | "json" | "md";
  overwrite?: boolean;
  path: string;
}
export interface ExportResponse {
  bytes: number;
  path: string;
}
export interface GroupSummary {
  band: string;
  group: string;
  mean: number;
  n: number;
  sd: number | null;
  sem: number | null;
  values: number[];
}
export interface Health {
  app: string;
  cellpose: boolean;
  cellpose_device: string | null;
  status: "ok";
  supported_extensions: string[];
  version: string;
}
export interface ImageInfo {
  bit_depth: number;
  channels: ChannelInfo[];
  dark_background: boolean;
  dtype: string;
  format: string;
  height: number;
  id: string;
  lossy: boolean;
  name: string;
  path: string | null;
  pixel_size_um: number | null;
  series: number;
  series_names: string[];
  sha256: string;
  time_points: number;
  warnings: string[];
  width: number;
  z_slices: number;
  z_step_um: number | null;
}
export interface ImmunofluorescenceResult {
  analysis_id: string;
  cells: CellResult[];
  count: number;
  params: ImmunofluorescenceParams;
  segmentation_engine: "threshold" | "cellpose";
  summary: ChannelSummary[];
  threshold: AppliedThreshold | null;
  warnings: string[];
}
export interface LaneProfile {
  baselines: Baseline[];
  lane: number;
  values: number[];
}
export interface LicenseRequest {
  key: string;
}
export interface LicenseState {
  features: string[];
  holder?: string | null;
  message?: string;
  plan: "free" | "pro" | "lab" | "developer";
  valid_until?: string | null;
}
export interface MeasureRequest {
  background_region?: Region | null;
  channels?: number[] | null;
  projection?: "slice" | "max" | "sum" | "mean";
  regions: RegionInput[];
  t?: number;
  z?: number;
}
export interface RegionInput {
  id: string;
  kind: "rect" | "ellipse" | "polygon";
  name?: string;
  points: [number, number][];
}
export interface MeasureResponse {
  analysis_id: string;
  background?: {
    [k: string]: number;
  } | null;
  results: RegionResult[];
}
export interface RegionResult {
  channel: number;
  id: string;
  name: string;
  stats: RegionStats;
}
export interface OpenImageRequest {
  path: string;
  series?: number;
}
export interface PathRequest {
  path: string;
}
export interface ProtocolFile {
  path: string;
  protocol: Protocol;
}
export interface ReportResponse {
  audit: {
    [k: string]: unknown;
  };
  methods: string;
}
export interface ThresholdRequest {
  channel?: number;
  dark_background?: boolean;
  histogram?: "256" | "full";
  method?: "Default" | "Otsu" | "Triangle" | "Yen" | "Li" | "IsoData" | "Moments";
  projection?: "slice" | "max" | "sum" | "mean";
  t?: number;
  z?: number;
}
export interface ThresholdResponse {
  all_methods: {
    [k: string]: number;
  };
  foreground_percent: number;
  foreground_px: number;
  histogram: "256" | "full";
  lower: number;
  method: string;
  upper: number;
}
export interface WesternBlotResult {
  analysis_id: string;
  control_group: string | null;
  method: "gel_analyzer" | "rolling_ball" | "local_edge";
  params: WesternBlotParams;
  profiles: LaneProfile[];
  reference_band: string | null;
  rows: BandResult[];
  summary: GroupSummary[];
  warnings: string[];
}
