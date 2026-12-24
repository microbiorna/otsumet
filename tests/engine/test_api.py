from __future__ import annotations

import json
import subprocess
import sys
import time
import urllib.error
import urllib.request

import pytest

PIXELS = {"id": "r1", "name": "Cell", "kind": "ellipse", "points": [[100, 100], [180, 170]]}


def open_demo(client, kind: str) -> dict:
    r = client.post("/demo", json={"kind": kind})
    assert r.status_code == 200, r.text
    return r.json()


def test_every_route_needs_the_token(client) -> None:
    anonymous = {"Authorization": "Bearer wrong"}
    for route in client.app.routes:
        for method in getattr(route, "methods", None) or []:
            if method in ("HEAD", "OPTIONS"):
                continue
            path = route.path.replace("{image_id}", "x").replace("{analysis_id}", "x").replace("{job_id}", "x")
            assert client.request(method, path, headers=anonymous).status_code == 401, (method, path)


def test_only_the_app_may_call_from_a_browser(client) -> None:
    preflight = {"Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization"}
    assert client.options("/health", headers={**preflight, "Origin": "tauri://localhost"}).headers["access-control-allow-origin"] == "tauri://localhost"
    assert "access-control-allow-origin" not in client.options("/health", headers={**preflight, "Origin": "https://evil.example"}).headers


def test_demo_blot_end_to_end(client) -> None:
    info = open_demo(client, "western_blot")
    assert (info["width"], info["height"], info["dtype"]) == (1040, 620, "uint16")
    found = client.post(f"/images/{info['id']}/western-blot/detect", json={}).json()
    assert len(found["lanes"]) == 8
    groups = ["Control"] * 2 + ["siRNA"] * 2 + ["Drug 1x"] * 2 + ["Drug 3x"] * 2
    for lane, group in zip(found["lanes"], groups, strict=True):
        lane["group"] = group
    body = {"lanes": found["lanes"], "bands": found["bands"], "reference_band": "Band 2", "control_group": "Control"}
    r = client.post(f"/images/{info['id']}/western-blot", json=body).json()
    assert {s["group"]: round(s["mean"], 1) for s in r["summary"]} == {"Control": 1.0, "siRNA": 0.5, "Drug 1x": 2.0, "Drug 3x": 3.0}
    assert len(r["profiles"]) == 8 and len(r["profiles"][0]["values"]) == 620


def test_demo_stack_end_to_end(client) -> None:
    info = open_demo(client, "immunofluorescence")
    assert [c["name"] for c in info["channels"]] == ["DAPI", "Marker", "Partner"]
    assert info["pixel_size_um"] == pytest.approx(0.207)
    r = client.post(f"/images/{info['id']}/immunofluorescence", json={"z": 3, "positivity": [{"channel": 1}]}).json()
    assert r["count"] == 24 and r["summary"][1]["positive_percent"] == 62.5
    labels = client.get(f"/analyses/{r['analysis_id']}/labels")
    assert len(labels.content) == 512 * 512 * 2
    c = client.post(f"/images/{info['id']}/colocalization", json={"channel_a": 1, "channel_b": 2, "z": 3}).json()
    assert c["pearson"] == pytest.approx(0.4743375, abs=1e-6) and c["costes"]["threshold_a"] == 1305


def test_regions_with_background(client) -> None:
    info = open_demo(client, "immunofluorescence")
    body = {"regions": [PIXELS], "channels": [0], "z": 3, "background_region": {"kind": "rect", "points": [[0, 0], [28, 28]]}}
    r = client.post(f"/images/{info['id']}/measure", json=body).json()
    s = r["results"][0]["stats"]
    assert s["int_den"] == pytest.approx(s["area"] * s["mean"])
    assert s["raw_int_den"] == pytest.approx(s["area_px"] * s["mean"])
    assert s["ctcf"] == pytest.approx(s["raw_int_den"] - s["area_px"] * r["background"]["0"])


def test_threshold_and_histogram(client) -> None:
    info = open_demo(client, "immunofluorescence")
    r = client.post(f"/images/{info['id']}/threshold", json={"z": 3}).json()
    assert r["lower"] == 6004 and set(r["all_methods"]) == {"Default", "Otsu", "Triangle", "Yen", "Li", "IsoData", "Moments"}
    h = client.get(f"/images/{info['id']}/histogram?c=0&z=3").json()
    assert sum(h["bins"]) == 512 * 512


def test_calibration_changes_units_only(client) -> None:
    info = open_demo(client, "immunofluorescence")
    before = client.post(f"/images/{info['id']}/measure", json={"regions": [PIXELS], "channels": [0]}).json()["results"][0]["stats"]
    assert client.put(f"/images/{info['id']}/calibration", json={"pixel_size_um": 0.414}).json()["pixel_size_um"] == 0.414
    after = client.post(f"/images/{info['id']}/measure", json={"regions": [PIXELS], "channels": [0]}).json()["results"][0]["stats"]
    assert after["raw_int_den"] == before["raw_int_den"]
    assert after["area"] == pytest.approx(4 * before["area"])


@pytest.mark.parametrize(
    ("method", "path", "body", "status", "words"),
    [
        ("POST", "/images", {"path": "/nowhere/a.tif"}, 404, "no file"),
        ("POST", "/images/none/measure", {"regions": []}, 404, "no longer open"),
        ("GET", "/analyses/none/report", None, 404, "Run it again"),
        ("POST", "/demo", {"kind": "poetry"}, 422, ""),
        ("POST", "/images", {"path": "a.tif", "typo": 1}, 422, ""),
    ],
)
def test_errors_explain_themselves(client, method, path, body, status, words) -> None:
    r = client.request(method, path, json=body)
    assert r.status_code == status
    assert words in str(r.json()["detail"])


def test_unsupported_and_damaged_files(client, tmp_path) -> None:
    (tmp_path / "notes.txt").write_text("hello")
    (tmp_path / "broken.tif").write_bytes(b"II*\x00garbage")
    assert "not supported" in client.post("/images", json={"path": str(tmp_path / "notes.txt")}).json()["detail"]
    r = client.post("/images", json={"path": str(tmp_path / "broken.tif")})
    assert r.status_code == 422 and "broken.tif" in r.json()["detail"]


def test_process_handshake_and_parent_watch() -> None:
    """The real process announces a free port and token, serves, and exits when its parent goes away."""
    p = subprocess.Popen([sys.executable, "-m", "engine", "--watch-stdin"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    try:
        assert p.stdout and p.stdin
        ready = json.loads(p.stdout.readline())
        assert ready["event"] == "ready" and ready["port"] > 1024 and len(ready["token"]) >= 32
        url = f"http://127.0.0.1:{ready['port']}/health"
        with pytest.raises(urllib.error.HTTPError, match="401"):
            urllib.request.urlopen(url, timeout=10)
        with urllib.request.urlopen(urllib.request.Request(url, headers={"Authorization": f"Bearer {ready['token']}"}), timeout=10) as r:
            assert json.load(r)["status"] == "ok"
        p.stdin.close()
        assert p.wait(timeout=10) == 0
    finally:
        if p.poll() is None:
            p.kill()
    time.sleep(0)
