"""Licenses, signed by the real script (scripts/issue-license.mjs) and checked by the engine.

By default the script signs with a key pair made for this run. To run the same tests with the
production key, against the public key that ships in the app::

    LICENSE_SIGNING_KEY=~/.config/otsumet/license-signing.key python -m pytest tests/engine/test_licensing.py
"""

from __future__ import annotations

import importlib
import json
import os
import socket
import string
import subprocess
import sys
from datetime import date, timedelta
from pathlib import Path

import pytest
from engine.modules import license_providers as providers
from engine.modules import licensing
from engine.modules.license_providers import LicenseError, OfflineSigned, StoreProvider, StoreRecord

SCRIPT = Path(__file__).parents[2] / "scripts" / "issue-license.mjs"
TODAY = date.today()
FOREIGN_KEY = "7F3C21A9-5E0B-4D8E-9B1A-2C64D0E7F815"  # made up, in the form that many stores use


def script(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(["node", str(SCRIPT), *args], capture_output=True, text=True, check=False)


@pytest.fixture(scope="session")
def key_pair(tmp_path_factory) -> tuple[str, str]:
    if given := os.environ.get("LICENSE_SIGNING_KEY"):
        return str(Path(given).expanduser()), providers.PUBLIC_KEY
    path = tmp_path_factory.mktemp("keys") / "test.key"
    return str(path), script("--new-key", "--key", str(path)).stdout.strip()


@pytest.fixture(scope="session")
def issue(key_pair):
    def sign(plan: str = "lab", expires: date | None = None, holder: str = "Test Lab") -> str:
        run = script("--key", key_pair[0], "--plan", plan, "--holder", holder, *(["--expires", str(expires)] if expires else []))
        assert run.returncode == 0, run.stderr
        return run.stdout.strip()

    return sign


@pytest.fixture
def release(key_pair, monkeypatch, config_dir) -> Path:
    """An installed official build that trusts the key pair above and has no network."""

    def offline(*_: object) -> None:
        raise AssertionError("a license check must not use the network")

    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(licensing, "PROVIDERS", (OfflineSigned(key_pair[1]),))
    monkeypatch.setattr(socket.socket, "connect", offline)
    return config_dir / "license.json"


def test_rfc8032_vectors() -> None:
    """Test vectors 1-3 from RFC 8032, section 7.1."""
    vectors = [
        ("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a", "", "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b"),
        ("3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c", "72", "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00"),
        ("fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025", "af82", "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a"),
    ]
    for public, message, signature in vectors:
        p, m, s = (bytes.fromhex(x) for x in (public, message, signature))
        assert providers.verify_signature(p, m, s)
        assert not providers.verify_signature(p, m + b"x", s)
        assert not providers.verify_signature(p, m, s[:-1] + b"\x00" if s[-1] else s[:-1] + b"\x01")


def test_issued_license_unlocks_and_is_remembered(release, issue) -> None:
    assert licensing.current().plan == "free"
    with pytest.raises(PermissionError, match="Pro and Lab"):
        licensing.require("batch")
    text = issue("lab", TODAY + timedelta(days=30))
    wrapped = "\r\n ".join(text[i : i + 60] for i in range(0, len(text), 60))  # as an email program wraps it
    state = licensing.activate(wrapped)
    assert (state.plan, state.holder, state.valid_until) == ("lab", "Test Lab", str(TODAY + timedelta(days=30)))
    assert licensing.current() == state
    licensing.require("batch")
    assert licensing.deactivate().plan == "free" and not release.exists()


def test_every_changed_character_is_rejected(key_pair, issue) -> None:
    """Includes the last characters, whose spare base64 bits a lenient decoder would ignore."""
    provider, text = OfflineSigned(key_pair[1]), issue("pro", TODAY + timedelta(days=30))
    alphabet = string.ascii_uppercase + string.ascii_lowercase + string.digits + "-_"
    assert provider.verify(text).plan == "pro"
    for i, c in enumerate(text):
        other = alphabet[(alphabet.find(c) + 1) % 64]
        for bad in (text[:i] + other + text[i + 1 :], text[:i] + text[i + 1 :], text[:i] + "!" + text[i:]):
            with pytest.raises(LicenseError):
                provider.verify(bad)


def test_expiry(release, issue) -> None:
    for days in (-1, -400):
        with pytest.raises(LicenseError, match="expired on"):
            licensing.activate(issue("pro", TODAY + timedelta(days=days)))
    assert not release.exists()
    assert licensing.activate(issue("pro", TODAY)).plan == "pro"  # the last valid day
    assert licensing.activate(issue("pro")).valid_until is None


def test_a_license_that_expires_later_locks_again(release, issue, monkeypatch) -> None:
    licensing.activate(issue("lab", TODAY + timedelta(days=1)))

    class Later(date):
        @classmethod
        def today(cls) -> date:
            return TODAY + timedelta(days=2)

    monkeypatch.setattr(licensing, "date", Later)
    assert licensing.current().plan == "free" and "expired" in licensing.current().message


def test_other_signers_are_rejected(release, tmp_path) -> None:
    stranger = str(tmp_path / "stranger.key")
    script("--new-key", "--key", stranger)
    run = script("--key", stranger, "--plan", "lab")
    assert "will reject" in run.stderr
    with pytest.raises(LicenseError, match="signature"):
        licensing.activate(run.stdout.strip())


def test_script_refuses_unsafe_input(key_pair) -> None:
    assert "outside the repository" in script("--new-key", "--key", str(SCRIPT.parent / "x.key")).stderr
    assert "already exists" in script("--new-key", "--key", key_pair[0]).stderr
    for wrong in (["--plan", "god"], ["--plan", "lab", "--expires", "2027-02-30"], ["--plan", "lab", "--expires", "soon"]):
        assert script("--key", key_pair[0], *wrong).returncode == 2


def test_store_keys_unlock_nothing(release, client) -> None:
    for key in (FOREIGN_KEY, FOREIGN_KEY.lower(), "LIC1.abc", "LIC2.a.b", "nonsense"):
        with pytest.raises(LicenseError):
            licensing.activate(key)
    answer = client.post("/license", json={"key": FOREIGN_KEY})
    assert answer.status_code == 422 and "starts with LIC1" in answer.json()["detail"]
    assert not release.exists() and licensing.current().plan == "free"


def test_no_back_door(release, monkeypatch) -> None:
    """Neither a hand-written file nor an environment variable opens an official build."""
    release.parent.mkdir(parents=True)
    lab = {"plan": "lab", "features": licensing.FEATURES["lab"]}
    for content in ({"state": lab}, {"provider": "offline-signed", "state": lab}, {"provider": "shop", "key": FOREIGN_KEY}, {"provider": "offline-signed", "key": FOREIGN_KEY}, [lab], {"provider": "offline-signed", "key": 5}):
        release.write_text(json.dumps(content))
        assert licensing.current().plan == "free" and licensing.current().message
    release.unlink()
    monkeypatch.setenv("ENGINE_DEV", "1")
    assert licensing.current().plan == "free"
    before = providers.PUBLIC_KEY
    monkeypatch.setenv("LICENSE_PUBLIC_KEY", "00" * 32)
    fresh = importlib.util.spec_from_file_location("fresh_providers", providers.__file__)
    module = importlib.util.module_from_spec(fresh)
    monkeypatch.setitem(sys.modules, "fresh_providers", module)
    fresh.loader.exec_module(module)
    assert module.PUBLIC_KEY == before


def test_shipped_configuration() -> None:
    assert [p.id for p in providers.PROVIDERS] == ["offline-signed"]
    assert providers._decompress(bytes.fromhex(providers.PUBLIC_KEY)) is not None and len(providers.PUBLIC_KEY) == 64


class Shop(StoreProvider):
    id = "shop"
    record = StoreRecord("org-ours", "prod-lab", True, "A Lab")

    def recognizes(self, key: str) -> bool:
        return key == FOREIGN_KEY

    def lookup(self, key: str) -> StoreRecord:
        return self.record


def test_a_store_must_prove_that_the_key_is_ours(release, monkeypatch) -> None:
    for organization, plans in (("", {"prod-lab": "lab"}), (" ", {"prod-lab": "lab"}), ("org-ours", {}), ("org-ours", {"": "lab"})):
        with pytest.raises(ValueError, match="organization id"):
            Shop(organization, plans)
    shop = Shop("org-ours", {"prod-lab": "lab"})
    monkeypatch.setattr(licensing, "PROVIDERS", (*licensing.PROVIDERS, shop))
    for record, reason in (
        (StoreRecord("org-other", "prod-lab", True), "another product"),
        (StoreRecord("org-ours", "prod-other", True), "another product"),
        (StoreRecord("", "", True), "another product"),
        (StoreRecord("org-ours", "prod-lab", False), "no longer active"),
        (StoreRecord("org-ours", "prod-lab", True, expires=TODAY - timedelta(days=1)), "expired"),
    ):
        shop.record = record
        with pytest.raises(LicenseError, match=reason):
            licensing.activate(FOREIGN_KEY)
    shop.record = Shop.record
    assert licensing.activate(FOREIGN_KEY).plan == "lab" and licensing.current().holder == "A Lab"


def test_source_builds_unlock_everything(client) -> None:
    body = client.get("/license").json()
    assert body["plan"] == "developer" and "batch" in body["features"]
