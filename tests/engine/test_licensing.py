from __future__ import annotations

import base64
import json
import sys
from datetime import date, timedelta

import pytest
from engine.modules import licensing


def test_rfc8032_vectors() -> None:
    """Test vectors 1-3 from RFC 8032, section 7.1."""
    vectors = [
        ("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a", "", "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b"),
        ("3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c", "72", "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00"),
        ("fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025", "af82", "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a"),
    ]
    for public, message, signature in vectors:
        p, m, s = (bytes.fromhex(x) for x in (public, message, signature))
        assert licensing.verify_signature(p, m, s)
        assert not licensing.verify_signature(p, m + b"x", s)
        assert not licensing.verify_signature(p, m, s[:-1] + b"\x00" if s[-1] else s[:-1] + b"\x01")


@pytest.fixture
def signed():
    """Signs tokens with the reference algorithm, so the test needs no crypto package."""
    import hashlib

    seed = b"\x07" * 32
    h = hashlib.sha512(seed).digest()
    a = (int.from_bytes(h[:32], "little") & ((1 << 254) - 8)) | (1 << 254)

    def compress(p) -> bytes:
        z = pow(p[2], licensing._P - 2, licensing._P)
        x, y = p[0] * z % licensing._P, p[1] * z % licensing._P
        return (y | (x & 1) << 255).to_bytes(32, "little")

    public = compress(licensing._mul(a, licensing._BASE))

    def sign(payload: dict) -> str:
        body = json.dumps(payload).encode()
        r = int.from_bytes(hashlib.sha512(h[32:] + body).digest(), "little") % licensing._L
        big_r = compress(licensing._mul(r, licensing._BASE))
        k = int.from_bytes(hashlib.sha512(big_r + public + body).digest(), "little") % licensing._L
        sig = big_r + ((r + k * a) % licensing._L).to_bytes(32, "little")
        return "LIC1." + ".".join(base64.urlsafe_b64encode(x).decode().rstrip("=") for x in (body, sig))

    return public.hex(), sign


def test_offline_token(signed, monkeypatch, config_dir) -> None:
    public, sign = signed
    monkeypatch.setattr(licensing, "PUBLIC_KEY", public)
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    assert licensing.current().plan == "free"
    with pytest.raises(PermissionError, match="Pro and Lab"):
        licensing.require("batch")
    state = licensing.activate(sign({"plan": "lab", "holder": "Test Lab", "expires": str(date.today() + timedelta(days=30))}))
    assert state.plan == "lab" and state.holder == "Test Lab"
    assert licensing.current().plan == "lab"
    licensing.require("batch")
    assert licensing.deactivate().plan == "free"


def test_rejected_tokens(signed) -> None:
    public, sign = signed
    good = sign({"plan": "pro", "holder": "A", "expires": "2999-01-01"})
    head, _, sig = good.split(".")
    forged = base64.urlsafe_b64encode(json.dumps({"plan": "lab", "holder": "A", "expires": "2999-01-01"}).encode()).decode().rstrip("=")
    for bad in (f"{head}.{forged}.{sig}", "LIC1.abc", "nonsense", sign({"plan": "pro", "expires": "2020-01-01"}), sign({"plan": "god"})):
        with pytest.raises(licensing.LicenseError):
            licensing.read_token(bad, public)
    assert licensing.read_token(good, public).plan == "pro"


def test_source_builds_unlock_everything(client) -> None:
    body = client.get("/license").json()
    assert body["plan"] == "developer" and "batch" in body["features"]
