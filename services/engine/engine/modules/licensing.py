"""Plan and feature checks for the official builds.

A paid plan needs a license that one of the ``PROVIDERS`` in :mod:`engine.modules.license_providers`
verifies. The license itself is saved and verified again on every start and every use; a saved
"plan" is never trusted, because anyone can write one into a file.

Running from source always unlocks everything: the AGPL gives you that right anyway.
"""

from __future__ import annotations

import json
import os
import platform
import sys
from datetime import date
from pathlib import Path

from engine.branding import brand
from engine.modules.license_providers import PROVIDERS, Grant, LicenseError, LicenseProvider
from engine.schemas import LicenseState

FEATURES = {
    "free": ["analysis", "csv", "audit"],
    "pro": ["analysis", "csv", "audit", "batch", "xlsx", "figures", "assistant_models"],
    "lab": ["analysis", "csv", "audit", "batch", "xlsx", "figures", "assistant_models", "shared_protocols"],
}
FEATURES["developer"] = FEATURES["lab"]


def is_developer_build() -> bool:
    return not getattr(sys, "frozen", False)


def config_dir() -> Path:
    slug = brand()["slug"]
    if override := os.environ.get("ENGINE_CONFIG_DIR"):
        return Path(override)
    if platform.system() == "Darwin":
        return Path.home() / "Library" / "Application Support" / slug
    if platform.system() == "Windows":
        return Path(os.environ.get("APPDATA", Path.home() / "AppData" / "Roaming")) / slug
    return Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / slug


def _path() -> Path:
    return config_dir() / "license.json"


def _state(grant: Grant) -> LicenseState:
    """The checks that hold for every provider."""
    if grant.plan not in ("pro", "lab"):
        raise LicenseError(f"This license is for a plan that this version does not know. Update {brand()['name']}.")
    if grant.expires and grant.expires < date.today():
        raise LicenseError(f"This license expired on {grant.expires}. Renew it to unlock {grant.plan.title()} features again.")
    return LicenseState(plan=grant.plan, features=FEATURES[grant.plan], valid_until=str(grant.expires) if grant.expires else None, holder=grant.holder)  # type: ignore[arg-type]


def _provider(key: str) -> LicenseProvider:
    for provider in PROVIDERS:
        if provider.recognizes(key):
            return provider
    b = brand()
    raise LicenseError(f"This is not a license for {b['name']}. Paste the whole text you received by email; it starts with LIC1. Questions: {b['licensingEmail']}")


def current() -> LicenseState:
    if is_developer_build():
        return LicenseState(plan="developer", features=FEATURES["developer"], message="Running from source: every feature is unlocked.")
    free = LicenseState(plan="free", features=FEATURES["free"])
    try:
        saved = json.loads(_path().read_text(encoding="utf-8"))
        provider = next(p for p in PROVIDERS if p.id == saved["provider"])
        return _state(provider.verify(saved["key"]))
    except FileNotFoundError:
        return free
    except LicenseError as err:
        return free.model_copy(update={"message": str(err)})
    except (ValueError, KeyError, TypeError, AttributeError, StopIteration):
        return free.model_copy(update={"message": "The saved license could not be read. Enter it again."})


def activate(key: str) -> LicenseState:
    key = "".join(key.split())  # emails wrap long lines
    provider = _provider(key)
    state = _state(provider.verify(key))
    _path().parent.mkdir(parents=True, exist_ok=True)
    _path().write_text(json.dumps({"provider": provider.id, "key": key}), encoding="utf-8")
    return state


def deactivate() -> LicenseState:
    _path().unlink(missing_ok=True)
    return current()


def require(feature: str) -> None:
    if feature not in current().features:
        raise PermissionError("This feature is part of the Pro and Lab plans. Enter a license in Settings to unlock it.")
