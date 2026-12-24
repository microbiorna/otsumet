"""Brand strings, read from the JSON that ``scripts/rebrand.mjs`` writes next to this file."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any


@lru_cache
def brand() -> dict[str, Any]:
    return json.loads((Path(__file__).parent / "brand.json").read_text(encoding="utf-8"))
