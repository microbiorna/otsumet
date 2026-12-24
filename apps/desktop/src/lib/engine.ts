import type {
  AiProviderInfo, AiRequest, AiResponse, BatchRequest, BatchStatus, ChannelHistogram, ColocalizationParams, ColocalizationResult,
  EngineConnection, ExportRequest, ExportResponse, Health, ImageInfo, ImmunofluorescenceParams, ImmunofluorescenceResult, LicenseState,
  MeasureRequest, MeasureResponse, Protocol, ReportResponse, ThresholdRequest, ThresholdResponse, WesternBlotParams, WesternBlotResult,
} from "@workspace/shared-types";
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "./platform";

export class EngineError extends Error {
  constructor(message: string, readonly status: number, cause?: unknown) {
    super(message, { cause });
  }
}

export type ProjectionMode = NonNullable<ImmunofluorescenceParams["projection"]>;
export interface PlaneKey { c: number; z: number; t: number; projection: ProjectionMode }
export type Pixels = Uint8Array | Uint16Array | Uint32Array | Float32Array;
export interface Plane { data: Pixels; width: number; height: number; min: number; max: number }

let connection: Promise<EngineConnection> | null = null;

/** The native shell hands over the port and token; in a browser they come from scripts/dev.mjs. */
export function connect(): Promise<EngineConnection> {
  connection ??= (async () => {
    if (isTauri) return invoke<EngineConnection>("engine_connection");
    const url = import.meta.env.VITE_ENGINE_URL as string | undefined;
    const token = import.meta.env.VITE_ENGINE_TOKEN as string | undefined;
    if (!url || !token) throw new EngineError("The analysis engine is not running. Start everything with: make dev", 0);
    return { url, token };
  })().catch((e: unknown) => {
    connection = null;
    throw e instanceof Error ? e : new EngineError(String(e), 0);
  });
  return connection;
}

async function send(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  const { url, token } = await connect();
  let response: Response;
  try {
    response = await fetch(url + path, {
      method, signal,
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    connection = null; // the native shell starts a new engine on the next request
    throw new EngineError("The analysis engine stopped. Open the image again to continue; your files are unchanged.", 0, e);
  }
  if (!response.ok) {
    const detail = await response.json().then((d: { detail?: unknown }) => d.detail, () => null);
    throw new EngineError(typeof detail === "string" ? detail : "The engine could not accept these settings.", response.status);
  }
  return response;
}

const json = async <T>(method: string, path: string, body?: unknown, signal?: AbortSignal) => (await send(method, path, body, signal)).json() as Promise<T>;

const TYPED = { uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array, float32: Float32Array } as const;

async function pixels(response: Response): Promise<Plane> {
  const h = (k: string) => response.headers.get(k) ?? "";
  const Type = TYPED[h("x-dtype") as keyof typeof TYPED];
  if (!Type) throw new EngineError(`The viewer cannot show ${h("x-dtype")} pixels.`, 0);
  return { data: new Type(await response.arrayBuffer()), width: +h("x-width"), height: +h("x-height"), min: +h("x-min"), max: +h("x-max") };
}

const planeQuery = (k: PlaneKey) => `c=${k.c}&z=${k.z}&t=${k.t}&projection=${k.projection}`;

export const engine = {
  health: () => json<Health>("GET", "/health"),
  open: (path: string, series = 0) => json<ImageInfo>("POST", "/images", { path, series }),
  demo: (kind: "western_blot" | "immunofluorescence") => json<ImageInfo>("POST", "/demo", { kind }),
  close: (id: string) => send("DELETE", `/images/${id}`),
  calibrate: (id: string, pixel_size_um: number | null) => json<ImageInfo>("PUT", `/images/${id}/calibration`, { pixel_size_um }),
  plane: async (id: string, key: PlaneKey, signal?: AbortSignal) => pixels(await send("GET", `/images/${id}/plane?${planeQuery(key)}`, undefined, signal)),
  histogram: (id: string, key: PlaneKey, signal?: AbortSignal) => json<ChannelHistogram>("GET", `/images/${id}/histogram?${planeQuery(key)}`, undefined, signal),
  threshold: (id: string, body: ThresholdRequest) => json<ThresholdResponse>("POST", `/images/${id}/threshold`, body),
  measure: (id: string, body: MeasureRequest) => json<MeasureResponse>("POST", `/images/${id}/measure`, body),
  westernBlot: (id: string, body: WesternBlotParams) => json<WesternBlotResult>("POST", `/images/${id}/western-blot`, body),
  immunofluorescence: (id: string, body: ImmunofluorescenceParams) => json<ImmunofluorescenceResult>("POST", `/images/${id}/immunofluorescence`, body),
  colocalization: (id: string, body: ColocalizationParams) => json<ColocalizationResult>("POST", `/images/${id}/colocalization`, body),
  labels: async (analysisId: string) => pixels(await send("GET", `/analyses/${analysisId}/labels`)),
  report: (analysisId: string) => json<ReportResponse>("GET", `/analyses/${analysisId}/report`),
  render: async (analysisId: string, format: string) => (await send("GET", `/analyses/${analysisId}/render?format=${format}`)).blob(),
  export: (body: ExportRequest) => json<ExportResponse>("POST", "/export", body),
  saveProtocol: (path: string, protocol: Protocol) => json<ExportResponse>("POST", "/protocols/save", { path, protocol }),
  loadProtocol: (path: string) => json<Protocol>("POST", "/protocols/load", { path }),
  startBatch: (body: BatchRequest) => json<BatchStatus>("POST", "/batch", body),
  batch: (id: string) => json<BatchStatus>("GET", `/batch/${id}`),
  cancelBatch: (id: string) => json<BatchStatus>("DELETE", `/batch/${id}`),
  providers: () => json<AiProviderInfo[]>("GET", "/assistant/providers"),
  ask: (body: AiRequest) => json<AiResponse>("POST", "/assistant", body),
  license: () => json<LicenseState>("GET", "/license"),
  activate: (key: string) => json<LicenseState>("POST", "/license", { key }),
  deactivate: () => json<LicenseState>("DELETE", "/license"),
};
