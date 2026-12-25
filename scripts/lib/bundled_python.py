"""Prints, as JSON, what PyInstaller put into the engine and which license texts belong to it.

    python scripts/lib/bundled_python.py [path to Analysis-00.toc]

Without a path it lists every installed package instead.
"""

import ast
import json
import os
import re
import sys
import sysconfig
from importlib.metadata import distributions
from pathlib import Path

LEGAL = re.compile(r"^(licen[cs]e|copying|notice|copyright|authors|patents|unlicense)", re.I)


def real(path: object) -> str:
    return os.path.normcase(os.path.realpath(str(path)))


def license_name(meta) -> str:
    """The short name; older packages paste the whole text into this field, or only set a classifier."""
    stated = meta.get("License-Expression") or meta.get("License") or ""
    if stated and len(stated) < 60 and "\n" not in stated:
        return stated
    return ", ".join(c.split(" :: ")[-1] for c in meta.get_all("Classifier") or [] if c.startswith("License :: ") and c.count(" :: ") > 1)


def main() -> None:
    owner: dict[str, str] = {}
    packages: dict[str, dict] = {}
    for dist in distributions():
        meta = dist.metadata
        files = [f for f in dist.files or [] if ".." not in f.parts]
        texts = [f for f in files if LEGAL.match(f.name) and f.suffix != ".py" and f.suffix != ".pyc"]
        packages[meta["Name"]] = {
            "name": meta["Name"],
            "version": dist.version,
            "license": license_name(meta),
            "texts": [{"file": f.as_posix(), "text": Path(dist.locate_file(f)).read_text("utf-8", "replace")} for f in texts],
            "crates": [
                c
                for f in files
                if f.parent.name == "sboms"
                for c in json.loads(Path(dist.locate_file(f)).read_text("utf-8"))["components"]
                if (c.get("purl") or "").startswith("pkg:cargo/") and c.get("scope") != "excluded" and "download_url" not in c["purl"]
            ],
            "url": f"https://pypi.org/project/{meta['Name']}/{dist.version}/",
            "files": [],
        }
        for f in files:
            owner[real(dist.locate_file(f))] = meta["Name"]

    stray: list[str] = []
    if len(sys.argv) > 1:
        toc = Path(sys.argv[1])
        ours = real(Path(__file__).parents[2] / "services" / "engine")
        python = tuple(real(p) for p in (sys.base_prefix, sysconfig.get_path("stdlib")))
        for table in ast.literal_eval(toc.read_text("utf-8")):
            for name, source, kind in (r for r in table if isinstance(r, tuple) and len(r) == 3) if isinstance(table, list) else ():
                if kind == "SYMLINK" or source in ("", "-", None):  # points at another entry, or a package without a file
                    continue
                path = real(source)
                if path in owner:
                    packages[owner[path]]["files"].append(name)
                elif not path.startswith((ours, *python)):
                    stray.append(name)
        packages = {k: v for k, v in packages.items() if v["files"]}

    candidates = [Path(sysconfig.get_path("stdlib"), "LICENSE.txt"), Path(sys.base_prefix, "LICENSE.txt"), Path(sys.base_prefix, "LICENSE")]
    text = next((p.read_text("utf-8", "replace") for p in candidates if p.is_file()), "")
    print(json.dumps({"python": {"version": sys.version.split()[0], "text": text}, "packages": list(packages.values()), "stray": sorted(set(stray))}))


main()
