"""FastAPI application. Routes stay thin: validate, call a module, store the analysis."""


import secrets
import tempfile
from pathlib import Path
from typing import Annotated

import numpy as np
from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from engine import __version__, demo
from engine.branding import brand
from engine.core.ij_threshold import METHODS, auto_threshold
from engine.core.measurements import ctcf, measure_mask, shape_mask
from engine.io import SUPPORTED_EXTENSIONS, ImageData, UnsupportedImage, load_image, make_image
from engine.modules import ai_orchestrator, batch, export, licensing, runner, western_blot
from engine.modules import immunofluorescence as fluo
from engine.schemas import (
    AiProviderInfo,
    AiRequest,
    AiResponse,
    BandModel,
    BatchRequest,
    BatchStatus,
    CalibrationRequest,
    ChannelHistogram,
    ColocalizationParams,
    ColocalizationResult,
    DemoRequest,
    DetectRequest,
    DetectResponse,
    ExportRequest,
    ExportResponse,
    Health,
    ImageInfo,
    ImmunofluorescenceParams,
    ImmunofluorescenceResult,
    LaneModel,
    LicenseRequest,
    LicenseState,
    MeasureRequest,
    MeasureResponse,
    OpenImageRequest,
    PathRequest,
    Protocol,
    ProtocolFile,
    ReportResponse,
    ThresholdRequest,
    ThresholdResponse,
    WesternBlotParams,
    WesternBlotResult,
)
from engine.session import Store

ORIGINS = ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost", "http://localhost:1420", "http://127.0.0.1:1420"]
HISTOGRAM_BINS = 256


def create_app(token: str) -> FastAPI:
    """``token`` must accompany every request, so other local programs cannot use the engine."""
    store = Store()

    def authorise(request: Request) -> None:
        given = request.headers.get("authorization", "")
        if not secrets.compare_digest(given.encode(), f"Bearer {token}".encode()):
            raise HTTPException(401, "Missing or wrong session token.")

    app = FastAPI(title=f"{brand()['name']} engine", version=__version__, dependencies=[Depends(authorise)], docs_url=None, redoc_url=None, openapi_url=None)
    app.state.store = store
    app.add_middleware(
        CORSMiddleware, allow_origins=ORIGINS, allow_methods=["*"], allow_headers=["authorization", "content-type"],
        expose_headers=["x-dtype", "x-width", "x-height", "x-min", "x-max"],
    )

    def problem(status: int):
        def handler(_: Request, err: Exception) -> JSONResponse:
            text = err.args[0] if isinstance(err, KeyError) and err.args else str(err)
            return JSONResponse({"detail": str(text)}, status_code=status)

        return handler

    for kind, status in ((KeyError, 404), (FileNotFoundError, 404), (FileExistsError, 409), (IndexError, 422), (UnsupportedImage, 422), (licensing.LicenseError, 422), (ValueError, 422), (PermissionError, 403)):
        app.add_exception_handler(kind, problem(status))

    def image_or_404(image_id: str) -> tuple[ImageData, ImageInfo]:
        return store.image(image_id)

    Opened = Annotated[tuple[ImageData, ImageInfo], Depends(image_or_404)]

    # ------------------------------------------------------------------ app

    @app.get("/health")
    def health() -> Health:
        has = fluo.cellpose_available()
        return Health(status="ok", app=brand()["name"], version=__version__, cellpose=has, cellpose_device=fluo.cellpose_device() if has else None, supported_extensions=list(SUPPORTED_EXTENSIONS))

    @app.get("/license")
    def license_state() -> LicenseState:
        return licensing.current()

    @app.post("/license")
    def license_activate(body: LicenseRequest) -> LicenseState:
        return licensing.activate(body.key)

    @app.delete("/license")
    def license_remove() -> LicenseState:
        return licensing.deactivate()

    # ------------------------------------------------------------------ images

    @app.post("/images")
    def open_image(body: OpenImageRequest) -> ImageInfo:
        return store.add_image(load_image(body.path, body.series))

    @app.post("/demo")
    def open_demo(body: DemoRequest) -> ImageInfo:
        """Writes the synthetic image to disk and opens it like any other file, so its audit trail is real."""
        folder = Path(tempfile.gettempdir()) / f"{brand()['slug']}-demo-{__version__}"
        folder.mkdir(exist_ok=True)
        path = folder / ("demo_wb.tif" if body.kind == "western_blot" else "demo_if_zstack.tif")
        if not path.exists():
            demo.write_tiff(body.kind, path)
        return store.add_image(load_image(path))

    @app.get("/images/{image_id}")
    def image_info(opened: Opened) -> ImageInfo:
        return opened[1]

    @app.delete("/images/{image_id}", status_code=204)
    def close_image(image_id: str) -> None:
        store.close_image(image_id)

    @app.put("/images/{image_id}/calibration")
    def calibrate(image_id: str, body: CalibrationRequest) -> ImageInfo:
        return store.set_pixel_size(image_id, body.pixel_size_um)

    @app.get("/images/{image_id}/plane")
    def plane(
        opened: Opened, c: Annotated[int, Query(ge=0)] = 0, z: Annotated[int, Query(ge=0)] = 0, t: Annotated[int, Query(ge=0)] = 0,
        projection: str = "slice",
    ) -> Response:
        """Raw little-endian pixels, exactly as stored. The viewer applies contrast on the GPU."""
        data = fluo.get_plane(opened[0], c, projection, z, t)
        if data.dtype == np.float64:
            data = data.astype(np.float32)
        out = np.ascontiguousarray(data.astype(data.dtype.newbyteorder("<")))
        headers = {"x-dtype": str(data.dtype), "x-width": str(data.shape[1]), "x-height": str(data.shape[0]), "x-min": repr(float(data.min())), "x-max": repr(float(data.max())), "cache-control": "no-store"}
        return Response(out.tobytes(), media_type="application/octet-stream", headers=headers)

    @app.get("/images/{image_id}/histogram")
    def histogram(opened: Opened, c: Annotated[int, Query(ge=0)] = 0, z: Annotated[int, Query(ge=0)] = 0, t: Annotated[int, Query(ge=0)] = 0, projection: str = "slice") -> ChannelHistogram:
        data = fluo.get_plane(opened[0], c, projection, z, t)
        info = opened[1].channels[c]
        lo, hi = (info.min, info.max) if projection in ("slice", "max") else (float(data.min()), float(data.max()))
        counts, _ = np.histogram(data, bins=HISTOGRAM_BINS, range=(lo, hi if hi > lo else lo + 1))
        return ChannelHistogram(channel=c, bins=counts.tolist(), min=lo, max=hi)

    # ------------------------------------------------------------------ analyses

    @app.post("/images/{image_id}/measure")
    def measure(opened: Opened, body: MeasureRequest) -> MeasureResponse:
        image, _ = opened
        channels = body.channels if body.channels is not None else list(range(image.data.shape[2]))
        um = image.pixel_size_um or 1.0
        planes = {c: fluo.get_plane(image, c, body.projection, body.z, body.t) for c in channels}
        shape = (image.data.shape[3], image.data.shape[4])
        background = None
        if body.background_region:
            area = shape_mask(shape, body.background_region.kind, body.background_region.points)
            if not area.any():
                raise ValueError("The background region contains no pixels.")
            background = {str(c): float(p[area].astype(np.float64).mean()) for c, p in planes.items()}
        results = []
        for region in body.regions:
            mask = shape_mask(shape, region.kind, region.points)
            if not mask.any():
                raise ValueError(f"{region.name or 'A region'} contains no pixels.")
            for c in channels:
                stats = measure_mask(planes[c], mask, um).to_dict()
                stats["ctcf"] = ctcf(stats["raw_int_den"], stats["area_px"], background[str(c)]) if background else None
                stats["positive"] = None
                results.append({"id": region.id, "name": region.name, "channel": c, "stats": stats})
        result = {"results": results, "background": background, "warnings": []}
        a = store.add_analysis("measurement", body.model_dump(), result, image)
        return MeasureResponse(analysis_id=a.id, results=results, background=background)  # type: ignore[arg-type]

    @app.post("/images/{image_id}/threshold")
    def threshold(opened: Opened, body: ThresholdRequest) -> ThresholdResponse:
        data = fluo.get_plane(opened[0], body.channel, body.projection, body.z, body.t)
        mode = body.histogram if data.dtype == np.uint16 else "256"
        levels = {m: auto_threshold(data, m, dark_background=body.dark_background, histogram=mode) for m in METHODS}
        chosen = levels[body.method]
        n = int(chosen.mask(data).sum())
        return ThresholdResponse(method=body.method, histogram=mode, lower=chosen.lower, upper=chosen.upper, foreground_px=n, foreground_percent=100.0 * n / data.size, all_methods={m: v.level for m, v in levels.items()})

    @app.post("/images/{image_id}/western-blot/detect")
    def detect(opened: Opened, body: DetectRequest) -> DetectResponse:
        found = western_blot.detect(opened[0].plane(body.channel), dark_background=body.dark_background, expected_lanes=body.expected_lanes, min_height=body.min_band_height)
        return DetectResponse(lanes=[LaneModel(**vars(x)) for x in found.lanes], bands=[BandModel(**vars(x)) for x in found.bands], dark_background=found.dark_background, warnings=found.warnings)

    @app.post("/images/{image_id}/western-blot")
    def analyze_blot(opened: Opened, body: WesternBlotParams) -> WesternBlotResult:
        params, result, _ = runner.run(opened[0], body)
        a = store.add_analysis("western_blot", params.model_dump(), result, opened[0])
        return WesternBlotResult(analysis_id=a.id, params=params, **result)  # type: ignore[arg-type]

    @app.post("/images/{image_id}/immunofluorescence")
    def analyze_if(opened: Opened, body: ImmunofluorescenceParams) -> ImmunofluorescenceResult:
        params, result, labels = runner.run(opened[0], body)
        a = store.add_analysis("immunofluorescence", params.model_dump(), result, opened[0], labels)
        return ImmunofluorescenceResult(analysis_id=a.id, params=params, **result)  # type: ignore[arg-type]

    @app.post("/images/{image_id}/colocalization")
    def analyze_coloc(opened: Opened, body: ColocalizationParams) -> ColocalizationResult:
        params, result, _ = runner.run(opened[0], body)
        a = store.add_analysis("colocalization", params.model_dump(), result, opened[0])
        return ColocalizationResult(analysis_id=a.id, params=params, **result)  # type: ignore[arg-type]

    @app.get("/analyses/{analysis_id}/labels")
    def labels(analysis_id: str) -> Response:
        a = store.analysis(analysis_id)
        if a.labels is None:
            raise KeyError("This analysis has no cell mask.")
        data = a.labels.astype("<u2") if a.labels.max() <= 65535 else a.labels.astype("<u4")
        return Response(data.tobytes(), media_type="application/octet-stream", headers={"x-dtype": str(data.dtype), "x-width": str(data.shape[1]), "x-height": str(data.shape[0])})

    # ------------------------------------------------------------------ export, protocols, batch

    @app.get("/analyses/{analysis_id}/report")
    def report(analysis_id: str) -> ReportResponse:
        a = store.analysis(analysis_id)
        record = export.audit(a)
        record.pop("results")
        return ReportResponse(methods=export.methods(a), audit=record)

    @app.post("/export")
    def export_file(body: ExportRequest) -> ExportResponse:
        if feature := {"xlsx": "xlsx", "svg": "figures", "png": "figures"}.get(body.format):
            licensing.require(feature)
        path = export.write(store.analysis(body.analysis_id), body.format, Path(body.path), body.overwrite)
        return ExportResponse(path=str(path), bytes=path.stat().st_size)

    @app.get("/analyses/{analysis_id}/render")
    def render(analysis_id: str, format: str) -> Response:
        """The same bytes as /export, returned inline. Used when the UI runs in a browser."""
        if feature := {"xlsx": "xlsx", "svg": "figures", "png": "figures"}.get(format):
            licensing.require(feature)
        types = {"csv": "text/csv", "json": "application/json", "md": "text/markdown", "svg": "image/svg+xml", "png": "image/png", "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}
        if format not in types:
            raise ValueError(f"Unknown export format {format!r}.")
        return Response(export.render(store.analysis(analysis_id), format), media_type=types[format])

    @app.post("/protocols/save")
    def protocol_save(body: ProtocolFile) -> ExportResponse:
        path = batch.save_protocol(body.protocol, Path(body.path))
        return ExportResponse(path=str(path), bytes=path.stat().st_size)

    @app.post("/protocols/load")
    def protocol_load(body: PathRequest) -> Protocol:
        return batch.load_protocol(Path(body.path))

    @app.post("/batch")
    def batch_start(body: BatchRequest) -> BatchStatus:
        licensing.require("batch")
        return batch.start(Path(body.folder), body.protocol, Path(body.output_folder) if body.output_folder else None, body.recursive).status

    @app.get("/batch/{job_id}")
    def batch_status(job_id: str) -> BatchStatus:
        return batch.get(job_id).status

    @app.delete("/batch/{job_id}")
    def batch_cancel(job_id: str) -> BatchStatus:
        job = batch.get(job_id)
        job.cancel()
        return job.status

    # ------------------------------------------------------------------ assistant

    @app.get("/assistant/providers")
    def assistant_providers() -> list[AiProviderInfo]:
        return ai_orchestrator.providers()

    @app.post("/assistant")
    def assistant(body: AiRequest) -> AiResponse:
        if body.provider != "rules":
            licensing.require("assistant_models")
        info = store.image(body.image_id)[1] if body.image_id else None
        return ai_orchestrator.interpret(body.text, info, body.provider, body.model, body.api_key)

    # make_image is re-exported for tests that inject arrays directly
    app.state.make_image = make_image
    return app
