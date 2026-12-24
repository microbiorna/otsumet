"""Plan and feature checks for the official builds.

Two ways to unlock a paid plan:

* a **Lemon Squeezy** license key, activated online once and then remembered; or
* a **signed license file/token** (Ed25519), which works offline. This is what Paddle
  webhooks, purchase orders and air-gapped sites use; ``scripts/issue-license.mjs`` signs them.

Running from source always unlocks everything: the AGPL gives you that right anyway.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import platform
import sys
from datetime import UTC, datetime
from pathlib import Path

from engine.branding import brand
from engine.schemas import LicenseState

FEATURES = {
    "free": ["analysis", "csv", "audit"],
    "pro": ["analysis", "csv", "audit", "batch", "xlsx", "figures", "assistant_models"],
    "lab": ["analysis", "csv", "audit", "batch", "xlsx", "figures", "assistant_models", "shared_protocols"],
}
FEATURES["developer"] = FEATURES["lab"]

#: Ed25519 public key (hex) that signed tokens are checked against. Empty until the first
#: production key pair is created with ``node scripts/issue-license.mjs --new-key``.
PUBLIC_KEY = os.environ.get("LICENSE_PUBLIC_KEY", "")
LEMON_URL = "https://api.lemonsqueezy.com/v1/licenses"


class LicenseError(ValueError):
    """The key was not accepted; the message is safe to show."""


def is_developer_build() -> bool:
    return not getattr(sys, "frozen", False) or os.environ.get("ENGINE_DEV") == "1"


def config_dir() -> Path:
    slug = brand()["slug"]
    if override := os.environ.get("ENGINE_CONFIG_DIR"):
        return Path(override)
    if platform.system() == "Darwin":
        return Path.home() / "Library" / "Application Support" / slug
    if platform.system() == "Windows":
        return Path(os.environ.get("APPDATA", Path.home() / "AppData" / "Roaming")) / slug
    return Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / slug


# --------------------------------------------------------------------------- Ed25519 verification (RFC 8032)

_P = 2**255 - 19
_L = 2**252 + 27742317777372353535851937790883648493
_D = -121665 * pow(121666, _P - 2, _P) % _P
_I = pow(2, (_P - 1) // 4, _P)
_Pt = tuple[int, int, int, int]


def _add(p: _Pt, q: _Pt) -> _Pt:
    a, b = (p[1] - p[0]) * (q[1] - q[0]) % _P, (p[1] + p[0]) * (q[1] + q[0]) % _P
    c, d = 2 * p[3] * q[3] * _D % _P, 2 * p[2] * q[2] % _P
    e, f, g, h = b - a, d - c, d + c, b + a
    return e * f % _P, g * h % _P, f * g % _P, e * h % _P


def _mul(s: int, p: _Pt) -> _Pt:
    q: _Pt = (0, 1, 1, 0)
    while s:
        if s & 1:
            q = _add(q, p)
        p = _add(p, p)
        s >>= 1
    return q


def _decompress(raw: bytes) -> _Pt | None:
    y = int.from_bytes(raw, "little")
    sign, y = y >> 255, y & ((1 << 255) - 1)
    if y >= _P:
        return None
    x2 = (y * y - 1) * pow(_D * y * y + 1, _P - 2, _P) % _P
    x = pow(x2, (_P + 3) // 8, _P)
    if (x * x - x2) % _P:
        x = x * _I % _P
    if (x * x - x2) % _P or (x == 0 and sign):
        return None
    if x & 1 != sign:
        x = _P - x
    return x, y, 1, x * y % _P


_BASE = _decompress((4 * pow(5, _P - 2, _P) % _P).to_bytes(32, "little"))


def verify_signature(public: bytes, message: bytes, signature: bytes) -> bool:
    if len(public) != 32 or len(signature) != 64:
        return False
    a, r = _decompress(public), _decompress(signature[:32])
    s = int.from_bytes(signature[32:], "little")
    if a is None or r is None or s >= _L or _BASE is None:
        return False
    h = int.from_bytes(hashlib.sha512(signature[:32] + public + message).digest(), "little") % _L
    left, right = _mul(s, _BASE), _add(r, _mul(h, a))
    return (left[0] * right[2] - right[0] * left[2]) % _P == 0 and (left[1] * right[2] - right[1] * left[2]) % _P == 0


def _b64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def read_token(token: str, public_key: str | None = None) -> LicenseState:
    """Checks a signed token ``LIC1.<payload>.<signature>`` without any network access."""
    key = public_key if public_key is not None else PUBLIC_KEY
    if not key:
        raise LicenseError("This build cannot check offline licenses. Download the official release.")
    try:
        prefix, payload, signature = token.strip().split(".")
        body = _b64(payload)
        ok = prefix == "LIC1" and verify_signature(bytes.fromhex(key), body, _b64(signature))
        data = json.loads(body) if ok else {}
    except (ValueError, json.JSONDecodeError) as err:
        raise LicenseError("This is not a valid license. Paste it exactly as it was sent to you.") from err
    if not ok or data.get("plan") not in ("pro", "lab"):
        raise LicenseError("The license signature does not match. Paste it exactly as it was sent to you.")
    expires = data.get("expires")
    if expires and datetime.fromisoformat(expires).replace(tzinfo=UTC) < datetime.now(UTC):
        raise LicenseError(f"This license expired on {expires}. Renew it to unlock {data['plan'].title()} features again.")
    return LicenseState(plan=data["plan"], features=FEATURES[data["plan"]], valid_until=expires, holder=data.get("holder"))


# --------------------------------------------------------------------------- Lemon Squeezy


def _plan_from_name(text: str) -> str:
    return "lab" if any(w in text.lower() for w in ("lab", "enterprise", "biotech")) else "pro"


def activate_lemon_squeezy(key: str) -> LicenseState:
    import httpx2

    try:
        r = httpx2.post(f"{LEMON_URL}/activate", data={"license_key": key, "instance_name": platform.node()[:60] or "computer"}, headers={"Accept": "application/json"}, timeout=20.0)
        data = r.json()
    except (httpx2.HTTPError, ValueError) as err:
        raise LicenseError("The license server could not be reached. Check the internet connection, or use an offline license.") from err
    if not data.get("activated"):
        raise LicenseError(str(data.get("error") or "The license key was not accepted."))
    meta = data.get("meta", {})
    plan = _plan_from_name(f"{meta.get('product_name', '')} {meta.get('variant_name', '')}")
    return LicenseState(plan=plan, features=FEATURES[plan], valid_until=data["license_key"].get("expires_at"), holder=meta.get("customer_name"))  # type: ignore[arg-type]


# --------------------------------------------------------------------------- state


def _path() -> Path:
    return config_dir() / "license.json"


def current() -> LicenseState:
    if is_developer_build():
        return LicenseState(plan="developer", features=FEATURES["developer"], message="Running from source: every feature is unlocked.")
    free = LicenseState(plan="free", features=FEATURES["free"])
    try:
        saved = json.loads(_path().read_text(encoding="utf-8"))
        if saved.get("token"):
            return read_token(saved["token"])
        state = LicenseState.model_validate(saved["state"])
    except FileNotFoundError:
        return free
    except LicenseError as err:
        return free.model_copy(update={"message": str(err)})
    except (ValueError, KeyError):
        return free.model_copy(update={"message": "The saved license could not be read. Enter it again."})
    if state.valid_until and datetime.fromisoformat(state.valid_until.replace("Z", "+00:00")) < datetime.now(UTC):
        return free.model_copy(update={"message": "Your license has expired."})
    return state


def activate(key: str) -> LicenseState:
    key = key.strip()
    offline = key.startswith("LIC1.")
    state = read_token(key) if offline else activate_lemon_squeezy(key)
    _path().parent.mkdir(parents=True, exist_ok=True)
    _path().write_text(json.dumps({"token": key} if offline else {"state": state.model_dump()}), encoding="utf-8")
    return state


def deactivate() -> LicenseState:
    _path().unlink(missing_ok=True)
    return current()


def require(feature: str) -> None:
    if feature not in current().features:
        raise PermissionError("This feature is part of the Pro and Lab plans. Enter a license in Settings to unlock it.")
