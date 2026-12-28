"""Where a license can come from. A new source of licenses is added here and nowhere else.

Active now: ``offline-signed``, a text that the owner signed with ``scripts/issue-license.mjs``. It
is checked against the public key below, on this computer. No setting and no environment variable
can put another key in its place.

A store such as Polar.sh or Creem becomes a subclass of :class:`StoreProvider`, listed in
``PROVIDERS``. These services answer "valid" for the keys of all their sellers, so the base class
compares the organization and the product before anything unlocks. ``licensing.current`` checks the
saved key on every call; a store therefore has to answer from a receipt it can verify offline.
"""

from __future__ import annotations

import base64
import hashlib
import json
from abc import ABC, abstractmethod
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date
from typing import final

from engine.branding import brand

#: Ed25519 public key (hex) of the owner. The private half never enters the repository.
PUBLIC_KEY = "ba1c3eff4711a9b20fcdeb16ed149b81843d77e309f5f968a0ba7397ac8147e3"


class LicenseError(ValueError):
    """The license was not accepted; the message is safe to show."""


@dataclass(frozen=True)
class Grant:
    """What a verified license allows. ``expires`` is its last valid day."""

    plan: str
    holder: str | None = None
    expires: date | None = None


class LicenseProvider(ABC):
    id: str

    @abstractmethod
    def recognizes(self, key: str) -> bool:
        """Whether the text looks like one of this provider's licenses. Decides nothing else."""

    @abstractmethod
    def verify(self, key: str) -> Grant:
        """Returns what the license allows, or raises LicenseError."""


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


# --------------------------------------------------------------------------- offline-signed


def _b64(text: str) -> bytes:
    """Strict: base64 has several spellings for some values, and only the one that was issued counts."""
    raw = base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    if base64.urlsafe_b64encode(raw).decode().rstrip("=") != text:
        raise ValueError("not canonical base64")
    return raw


class OfflineSigned(LicenseProvider):
    """``LIC1.<payload>.<signature>``, checked without any network access."""

    id = "offline-signed"

    def __init__(self, public_key: str) -> None:
        self.public_key = bytes.fromhex(public_key)

    def recognizes(self, key: str) -> bool:
        return key.startswith("LIC1.")

    def verify(self, key: str) -> Grant:
        try:
            prefix, payload, signature = key.split(".")
            body, mark = _b64(payload), _b64(signature)
        except ValueError as err:
            raise LicenseError("This license is incomplete. Paste it exactly as it was sent to you.") from err
        if prefix != "LIC1" or not verify_signature(self.public_key, body, mark):
            raise LicenseError("The license signature does not match. Paste it exactly as it was sent to you.")
        try:
            data = json.loads(body)
            return Grant(data["plan"], data.get("holder"), date.fromisoformat(data["expires"]) if data.get("expires") else None)
        except (ValueError, KeyError, TypeError, AttributeError) as err:
            raise LicenseError(f"This license was issued incorrectly. Write to {brand()['licensingEmail']} for a new one.") from err


# --------------------------------------------------------------------------- stores (none is active)


@dataclass(frozen=True)
class StoreRecord:
    """What a store says about one of its keys."""

    organization_id: str
    product_id: str
    active: bool
    holder: str | None = None
    expires: date | None = None


class StoreProvider(LicenseProvider):
    """Base for online stores. Subclasses only implement ``lookup``; the ownership check is not optional."""

    def __init__(self, organization_id: str, plans: Mapping[str, str]) -> None:
        if not organization_id.strip() or not plans or not all(k.strip() for k in plans):
            raise ValueError("A store needs its organization id and the plan of each product id.")
        self.organization_id = organization_id
        self.plans = dict(plans)

    @abstractmethod
    def lookup(self, key: str) -> StoreRecord:
        """Asks the store about the key, or raises LicenseError."""

    @final
    def verify(self, key: str) -> Grant:
        record = self.lookup(key)
        if record.organization_id != self.organization_id or record.product_id not in self.plans:
            raise LicenseError(f"This key belongs to another product, not to {brand()['name']}.")
        if record.active is not True:
            raise LicenseError("This key is no longer active.")
        return Grant(self.plans[record.product_id], record.holder, record.expires)


PROVIDERS: tuple[LicenseProvider, ...] = (OfflineSigned(PUBLIC_KEY),)
