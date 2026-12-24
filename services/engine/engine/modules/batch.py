"""Runs one saved protocol over a folder and collects a single results table."""

from __future__ import annotations

import json
import threading
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from engine.io import SUPPORTED_EXTENSIONS, load_image
from engine.modules import export
from engine.modules.runner import run
from engine.schemas import BatchFile, BatchStatus, Protocol
from engine.session import Analysis, image_record

_jobs: dict[str, BatchJob] = {}


def save_protocol(protocol: Protocol, path: Path) -> Path:
    path = path.expanduser().with_suffix(".json")
    path.write_text(protocol.model_dump_json(indent=2, exclude_none=True) + "\n", encoding="utf-8")
    return path


def load_protocol(path: Path) -> Protocol:
    try:
        return Protocol.model_validate_json(path.expanduser().read_text(encoding="utf-8"))
    except ValueError as err:
        raise ValueError(f"{path.name} is not a protocol saved by this app.") from err


def for_batch(protocol: Protocol) -> Protocol:
    """Lane boxes and drawn regions belong to one image, so each file gets its own detection."""
    p = protocol.model_copy(deep=True)
    if p.western_blot:
        wb = p.western_blot
        if wb.lanes and not wb.lane_groups:
            wb.lane_groups = [lane.group for lane in sorted(wb.lanes, key=lambda x: x.index)]
        if wb.bands and not wb.band_names:
            order = sorted({b.name: b.position for b in reversed(wb.bands)}.items(), key=lambda x: x[1])
            wb.band_names = [name for name, _ in order]
        wb.lanes, wb.bands = [], []
    if p.immunofluorescence:
        p.immunofluorescence.background_roi = None
    if p.colocalization:
        p.colocalization.roi = None
    return p


class BatchJob:
    def __init__(self, folder: Path, protocol: Protocol, output: Path | None, recursive: bool) -> None:
        if not folder.is_dir():
            raise FileNotFoundError(f"There is no folder at {folder}.")
        self.output = output or folder / f"results-{datetime.now(UTC):%Y%m%d-%H%M%S}"
        found = folder.rglob("*") if recursive else folder.iterdir()
        paths = sorted(p for p in found if p.is_file() and p.suffix.lower() in SUPPORTED_EXTENSIONS and not p.name.startswith("."))
        if not paths:
            raise ValueError("The folder contains no supported images.")
        self.protocol = for_batch(protocol)
        self._cancel = threading.Event()
        self.status = BatchStatus(
            id=uuid.uuid4().hex[:12], state="running", total=len(paths), completed=0, failed=0, outputs=[],
            files=[BatchFile(name=p.name, path=str(p), status="pending") for p in paths],
        )
        self.thread = threading.Thread(target=self._run, daemon=True, name=f"batch-{self.status.id}")

    def cancel(self) -> None:
        self._cancel.set()

    def _run(self) -> None:
        analyses: list[Analysis] = []
        try:
            for file in self.status.files:
                if self._cancel.is_set():
                    break
                file.status = "running"
                try:
                    image = load_image(file.path)
                    params, result, _ = run(image, self.protocol.params())
                    a = Analysis(
                        id=uuid.uuid4().hex[:12], kind=self.protocol.kind, params=params.model_dump(), result=result,
                        image=image_record(image), created=datetime.now(UTC).isoformat(timespec="seconds"),
                    )
                    analyses.append(a)
                    file.status, file.rows = "done", len(export.tables(a)[0][2])
                    file.message = " ".join(result.get("warnings", []))
                except Exception as err:  # one bad file must not stop the folder
                    file.status, file.message = "failed", str(err)
                    self.status.failed += 1
                self.status.completed += 1
            if analyses:
                self._write(analyses)
            self.status.state = "cancelled" if self._cancel.is_set() else "done"
        except Exception as err:
            self.status.state, self.status.message = "failed", str(err)

    def _write(self, analyses: list[Analysis]) -> None:
        self.output.mkdir(parents=True, exist_ok=True)
        merged: dict[str, tuple[list[str], list[list[Any]]]] = {}
        for a in analyses:
            for name, head, rows in export.tables(a):
                if name == "Profiles":
                    continue
                columns, body = merged.setdefault(name, (["File"], []))
                columns += [h for h in head if h not in columns]
                index = [columns.index(h) for h in head]
                for row in rows:
                    line: list[Any] = [None] * len(columns)
                    line[0] = a.image["file"]
                    for i, v in zip(index, row, strict=True):
                        line[i] = v
                    body.append(line)
        tabs: list[export.Table] = [(name, head, [r + [None] * (len(head) - len(r)) for r in rows]) for name, (head, rows) in merged.items()]
        notes = [("Methods", export.methods(analyses[0])), ("Files", str(len(analyses))), *((a.image["file"], a.image["sha256"]) for a in analyses)]
        blobs = {
            "results.csv": export.to_csv(tabs), "results.xlsx": export.to_xlsx(tabs, notes),
            "audit.json": json.dumps({"schema": "audit-batch/1", "protocol": self.protocol.model_dump(), "analyses": [export.audit(a) for a in analyses]}, indent=2, default=str, ensure_ascii=False).encode(),
            "methods.md": export.render(analyses[0], "md"),
        }
        for name, blob in blobs.items():
            (self.output / name).write_bytes(blob)
            self.status.outputs.append(str(self.output / name))


def start(folder: Path, protocol: Protocol, output: Path | None = None, recursive: bool = False) -> BatchJob:
    job = BatchJob(folder.expanduser(), protocol, output.expanduser() if output else None, recursive)
    _jobs[job.status.id] = job
    job.thread.start()
    return job


def get(job_id: str) -> BatchJob:
    if job_id not in _jobs:
        raise KeyError("That batch run does not exist.")
    return _jobs[job_id]
