from __future__ import annotations

import csv
import hashlib
import io
import json
import shutil
import time

import openpyxl
import pytest
from engine.core.measurements import measure_mask
from engine.modules import batch
from engine.schemas import Protocol
from PIL import Image


@pytest.fixture
def runs(client) -> dict[str, str]:
    """One finished analysis of each kind: kind -> analysis id."""
    blot = client.post("/demo", json={"kind": "western_blot"}).json()["id"]
    stack = client.post("/demo", json={"kind": "immunofluorescence"}).json()["id"]
    region = {"id": "a", "name": "ROI 1", "kind": "rect", "points": [[10, 10], [50, 40]]}
    wb = {"band_names": ["Target", "GAPDH"], "reference_band": "GAPDH", "lane_groups": ["Control", "Control", "siRNA", "siRNA", "1x", "1x", "3x", "3x"], "control_group": "Control"}
    return {
        "western_blot": client.post(f"/images/{blot}/western-blot", json=wb).json()["analysis_id"],
        "immunofluorescence": client.post(f"/images/{stack}/immunofluorescence", json={"z": 3, "positivity": [{"channel": 1}]}).json()["analysis_id"],
        "colocalization": client.post(f"/images/{stack}/colocalization", json={"channel_a": 1, "channel_b": 2, "z": 3}).json()["analysis_id"],
        "measurement": client.post(f"/images/{stack}/measure", json={"regions": [region]}).json()["analysis_id"],
    }


@pytest.mark.parametrize("kind", ["western_blot", "immunofluorescence", "colocalization", "measurement"])
def test_every_export_format(client, runs, kind, tmp_path) -> None:
    for fmt in ("csv", "xlsx", "svg", "png", "json", "md"):
        r = client.post("/export", json={"analysis_id": runs[kind], "format": fmt, "path": str(tmp_path / f"{kind}-out")})
        assert r.status_code == 200, r.text
        assert r.json()["bytes"] > 100 and r.json()["path"].endswith(f".{fmt}")
    with Image.open(tmp_path / f"{kind}-out.png") as png:
        assert round(png.info["dpi"][0]) == 300
    assert "<text" in (tmp_path / f"{kind}-out.svg").read_text()
    book = openpyxl.load_workbook(tmp_path / f"{kind}-out.xlsx")
    assert book.sheetnames[-1] == "Methods"


def test_csv_carries_full_precision(client, runs) -> None:
    text = client.get(f"/analyses/{runs['immunofluorescence']}/render?format=csv").content.decode("utf-8-sig")
    rows = list(csv.DictReader(io.StringIO(text)))
    assert len(rows) == 24
    row = rows[0]
    assert float(row["DAPI RawIntDen"]) == pytest.approx(float(row["Area_px"]) * float(row["DAPI Mean"]), rel=1e-12)
    assert float(row["DAPI IntDen (gray*um2)"]) == pytest.approx(float(row["Area (um2)"]) * float(row["DAPI Mean"]), rel=1e-12)


def test_audit_trail(client, runs) -> None:
    record = json.loads(client.get(f"/analyses/{runs['western_blot']}/render?format=json").content)
    assert len(record["input"]["sha256"]) == 64 and record["input"]["dtype"] == "uint16"
    assert record["parameters"]["reference_band"] == "GAPDH" and len(record["parameters"]["lanes"]) == 8
    assert record["software"]["version"] and record["created_utc"].endswith("+00:00")
    canonical = json.dumps(record["results"], sort_keys=True, separators=(",", ":"))
    assert hashlib.sha256(canonical.encode()).hexdigest() == record["results_sha256"]


def test_methods_text_states_what_was_done(client, runs) -> None:
    text = {k: client.get(f"/analyses/{v}/report").json()["methods"] for k, v in runs.items()}
    assert all("raw 16-bit pixel values" in t for t in text.values())
    assert "normalised to GAPDH" in text["western_blot"] and "ImageJ Gel Analyzer" in text["western_blot"]
    assert "24 cells" in text["immunofluorescence"] and "Otsu threshold (6004 grey levels)" in text["immunofluorescence"]
    assert "Costes et al. (2004)" in text["colocalization"] and "1305 and 1323" in text["colocalization"]


def test_export_never_overwrites_silently(client, runs, tmp_path) -> None:
    body = {"analysis_id": runs["measurement"], "format": "csv", "path": str(tmp_path / "a.csv")}
    assert client.post("/export", json=body).status_code == 200
    assert client.post("/export", json=body).status_code == 409
    assert client.post("/export", json={**body, "overwrite": True}).status_code == 200
    assert client.post("/export", json={**body, "path": str(tmp_path / "missing" / "a.csv")}).status_code == 404


def test_labels_that_look_like_formulas_stay_text(client, tmp_path) -> None:
    stack = client.post("/demo", json={"kind": "immunofluorescence"}).json()["id"]
    region = {"id": "a", "name": "=1+1", "kind": "rect", "points": [[10, 10], [50, 40]]}
    run = client.post(f"/images/{stack}/measure", json={"regions": [region]}).json()["analysis_id"]
    client.post("/export", json={"analysis_id": run, "format": "xlsx", "path": str(tmp_path / "a.xlsx")})
    cell = openpyxl.load_workbook(tmp_path / "a.xlsx")["Regions"]["A2"]
    assert cell.data_type == "s" and cell.value == "'=1+1"


# --------------------------------------------------------------------------- protocols and batch


def test_protocol_round_trip(client, tmp_path) -> None:
    protocol = {"name": "Nuclei", "kind": "immunofluorescence", "immunofluorescence": {"segmentation": {"method": "Li", "min_area_px": 80}}}
    r = client.post("/protocols/save", json={"path": str(tmp_path / "nuclei"), "protocol": protocol})
    loaded = client.post("/protocols/load", json={"path": r.json()["path"]}).json()
    assert loaded["immunofluorescence"]["segmentation"]["method"] == "Li"
    (tmp_path / "bad.json").write_text('{"kind": "immunofluorescence", "surprise": 1}')
    assert "not a protocol" in client.post("/protocols/load", json={"path": str(tmp_path / "bad.json")}).json()["detail"]


def wait(client, job: str) -> dict:
    for _ in range(600):
        s = client.get(f"/batch/{job}").json()
        if s["state"] != "running":
            return s
        time.sleep(0.05)
    raise AssertionError("batch did not finish")


def test_batch_folder(client, data_dir, tmp_path) -> None:
    folder = tmp_path / "in"
    folder.mkdir()
    shutil.copy(data_dir / "demo_wb.tif", folder / "blot 1.tif")
    shutil.copy(data_dir / "demo_wb.tif", folder / "blot 2.tif")
    (folder / "broken.tif").write_bytes(b"nope")
    (folder / "notes.txt").write_text("ignored")
    wb = {"band_names": ["Target", "GAPDH"], "reference_band": "GAPDH", "lane_groups": ["Control", "Control", "siRNA", "siRNA", "1x", "1x", "3x", "3x"], "control_group": "Control"}
    body = {"folder": str(folder), "output_folder": str(tmp_path / "out"), "protocol": {"kind": "western_blot", "western_blot": wb}}
    status = wait(client, client.post("/batch", json=body).json()["id"])
    assert (status["state"], status["total"], status["completed"], status["failed"]) == ("done", 3, 3, 1)
    assert {f["name"]: f["status"] for f in status["files"]} == {"blot 1.tif": "done", "blot 2.tif": "done", "broken.tif": "failed"}
    rows = list(csv.DictReader((tmp_path / "out" / "results.csv").open(encoding="utf-8-sig")))
    assert len(rows) == 32 and {r["File"] for r in rows} == {"blot 1.tif", "blot 2.tif"}
    fold = [float(r["FoldChange"]) for r in rows if r["Band"] == "Target" and r["Group"] == "3x"]
    assert fold == pytest.approx([3.0] * 4, rel=0.01)
    audit = json.loads((tmp_path / "out" / "audit.json").read_text())
    assert len(audit["analyses"]) == 2 and audit["protocol"]["kind"] == "western_blot"


def test_batch_drops_positions_that_belong_to_one_image() -> None:
    p = Protocol.model_validate({
        "kind": "western_blot",
        "western_blot": {
            "lanes": [{"index": 1, "x": 5, "width": 20, "group": "A"}, {"index": 2, "x": 35, "width": 20, "group": "B"}],
            "bands": [{"lane": 1, "name": "GAPDH", "start": 50, "end": 60, "position": 55}, {"lane": 1, "name": "p53", "start": 10, "end": 20, "position": 15}],
        },
    })
    wb = batch.for_batch(p).western_blot
    assert wb is not None and wb.lanes == [] and wb.bands == []
    assert wb.lane_groups == ["A", "B"] and wb.band_names == ["p53", "GAPDH"]


def test_empty_folder_is_an_error(client, tmp_path) -> None:
    r = client.post("/batch", json={"folder": str(tmp_path), "protocol": {"kind": "colocalization"}})
    assert r.status_code == 422 and "no supported images" in r.json()["detail"]


def test_measuring_a_region_equals_measuring_its_pixels(tif) -> None:
    image = tif("dapi_slice.tif")
    mask = image > 6000
    m = measure_mask(image, mask)
    assert m.raw_int_den == int(image[mask].astype("int64").sum())
