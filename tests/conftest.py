from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path

import numpy as np
import pytest
import tifffile
from engine.api.app import create_app
from fastapi.testclient import TestClient

VALIDATION = Path(__file__).parent / "validation"
TOKEN = "test-token"


@pytest.fixture(scope="session")
def data_dir() -> Path:
    return VALIDATION / "data"


@pytest.fixture(scope="session")
def fiji_dir() -> Path:
    return VALIDATION / "fiji_reference"


@pytest.fixture(scope="session")
def truth(data_dir: Path) -> dict:
    return json.loads((data_dir / "ground_truth.json").read_text())


@pytest.fixture(scope="session")
def tif(data_dir: Path):
    cache: dict[str, np.ndarray] = {}

    def read(name: str) -> np.ndarray:
        if name not in cache:
            cache[name] = tifffile.imread(data_dir / name)
            cache[name].flags.writeable = False
        return cache[name]

    return read


@pytest.fixture(scope="session")
def fiji_image(fiji_dir: Path):
    def read(name: str) -> np.ndarray:
        with zipfile.ZipFile(fiji_dir / f"{name}.zip") as z:
            return tifffile.imread(io.BytesIO(z.read(z.namelist()[0])))

    return read


@pytest.fixture
def config_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setenv("ENGINE_CONFIG_DIR", str(tmp_path / "config"))
    return tmp_path / "config"


@pytest.fixture
def client(config_dir: Path) -> TestClient:
    return TestClient(create_app(TOKEN), headers={"Authorization": f"Bearer {TOKEN}"})
