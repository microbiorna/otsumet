#!/usr/bin/env python3
"""Runs the generated macros in a local Fiji and refreshes fiji_reference/.

    python tests/validation/run_fiji.py [--fiji /Applications/Fiji.app] [macro ...]

Fiji's preferences are redirected to a temporary home, so your own setup is untouched.
Exit code 3 means no Fiji was found.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from datetime import UTC, datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "fiji_reference"


def find_fiji(explicit: Path | None) -> Path | None:
    candidates = [explicit, os.environ.get("FIJI_HOME"), "/Applications/Fiji.app", Path.home() / "Fiji.app", Path.home() / "Applications/Fiji.app", "C:/Fiji.app"]
    return next((Path(c) for c in candidates if c and (Path(c) / "jars").is_dir()), None)


def find_java(fiji: Path) -> str | None:
    exe = "java.exe" if platform.system() == "Windows" else "java"
    bundled = sorted(p for p in (fiji / "java").rglob(f"bin/{exe}") if "jre" not in p.parts) if (fiji / "java").is_dir() else []
    return str(bundled[0]) if bundled else shutil.which("java")


def run_macro(fiji: Path, java: str, macro: Path, home: Path) -> int:
    launcher = next((fiji / "jars").glob("imagej-launcher*.jar"))
    cmd = [
        java, "-Djava.awt.headless=true", "-Dapple.awt.UIElement=true", f"-Duser.home={home}",
        f"-Dij.dir={fiji}", f"-Dplugins.dir={fiji}", f"-Dfiji.dir={fiji}", "-Xmx3g",
        "-cp", str(launcher), "net.imagej.launcher.ClassLauncher",
        "-ijjarpath", "jars", "-ijjarpath", "plugins", "net.imagej.Main", "--headless", "-macro", str(macro), str(HERE),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=900)
    noise = re.compile(r"^\s*$|Ignoring invalid argument")
    lines = [ln for ln in (proc.stdout + proc.stderr).splitlines() if not noise.search(ln)]
    print("\n".join("    " + ln for ln in lines[:15]))
    return proc.returncode


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--fiji", type=Path)
    ap.add_argument("macros", nargs="*", help="e.g. 03_thresholds (default: all)")
    args = ap.parse_args()
    fiji = find_fiji(args.fiji)
    java = find_java(fiji) if fiji else None
    if not fiji or not java:
        print("No Fiji found. Install it from https://fiji.sc or pass --fiji.")
        return 3
    OUT.mkdir(exist_ok=True)
    # Coloc 2 cannot open its dialog headless; run 08_coloc2.ijm from the Fiji window instead.
    wanted = args.macros or [p.stem for p in sorted((HERE / "macros").glob("0*.ijm")) if "coloc2" not in p.stem]
    with tempfile.TemporaryDirectory() as home:
        for name in wanted:
            print(f"== {name}", flush=True)
            if code := run_macro(fiji, java, HERE / "macros" / f"{name}.ijm", Path(home)):
                return code
    # ImageJ's ZIP output barely compresses; repack so the reference stays small.
    for z in OUT.glob("*.zip"):
        with zipfile.ZipFile(z) as src:
            entries = [(i.filename, src.read(i)) for i in src.infolist()]
        with zipfile.ZipFile(z, "w", zipfile.ZIP_LZMA) as dst:
            for fname, blob in entries:
                info = zipfile.ZipInfo(fname, (2026, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_LZMA
                dst.writestr(info, blob)
    ij = next((fiji / "jars").glob("ij-1*.jar")).stem.removeprefix("ij-")
    coloc = next((p.stem.rsplit("-", 1)[-1] for p in (fiji / "plugins").glob("Colocalisation_Analysis-*.jar")), None)
    truth = json.loads((HERE / "data" / "ground_truth.json").read_text())
    (OUT / "provenance.json").write_text(json.dumps({
        "imagej": ij, "coloc2": coloc, "generated": datetime.now(UTC).date().isoformat(),
        "platform": f"{platform.system()} {platform.machine()}", "input_sha256_pixels": truth["sha256_pixels"],
    }, indent=1) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
