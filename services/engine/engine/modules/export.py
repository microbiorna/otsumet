"""Exports: CSV, Excel, publication figures, JSON audit trail and a Materials & Methods paragraph."""

from __future__ import annotations

import csv
import hashlib
import io
import json
import os
import platform
import sys
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path
from typing import Any

import numpy as np

from engine import __version__
from engine.branding import brand
from engine.core.measurements import UNITS
from engine.modules.licensing import config_dir
from engine.session import Analysis

SHAPE_KEYS = ["area", "area_px", "perimeter", "circularity", "feret", "min_feret", "feret_angle"]
INTENSITY_KEYS = ["mean", "std", "min", "max", "median", "mode", "int_den", "raw_int_den", "ctcf", "area_fraction"]
HEADERS = {
    "area": "Area", "area_px": "Area_px", "perimeter": "Perimeter", "circularity": "Circularity", "feret": "Feret", "min_feret": "MinFeret",
    "feret_angle": "FeretAngle", "mean": "Mean", "std": "StdDev", "min": "Min", "max": "Max", "median": "Median", "mode": "Mode",
    "int_den": "IntDen", "raw_int_den": "RawIntDen", "ctcf": "CTCF", "area_fraction": "%Area",
}

Table = tuple[str, list[str], list[list[Any]]]


def _header(key: str, calibrated: bool) -> str:
    unit = UNITS.get(key, "")
    if not calibrated:
        unit = unit.replace("gray*um2", "gray*px").replace("um2", "px").replace("um", "px")
    show = unit and unit not in ("gray", "%") and key != "area_px"
    return f"{HEADERS[key]} ({unit})" if show else HEADERS[key]


# --------------------------------------------------------------------------- tables


def tables(a: Analysis) -> list[Table]:
    r = a.result
    calibrated = a.image["pixel_size_um"] is not None
    if a.kind == "western_blot":
        bands: Table = (
            "Bands",
            ["Lane", "Label", "Group", "Band", "Detected", "Start_px", "End_px", "ProfileArea", "Volume", "Normalized", "FoldChange", "Area_px", "Mean", "RawIntDen", "Saturated_px"],
            [[x["lane"], x["lane_label"], x["group"], x["band"], x["detected"], x["start"], x["end"], x["profile_area"], x["volume"], x["normalized"], x["fold_change"], x["area_px"], x["mean"], x["raw_int_den"], x["saturated_px"]] for x in r["rows"]],
        )
        groups: Table = ("Groups", ["Band", "Group", "n", "MeanFoldChange", "SD", "SEM"], [[s["band"], s["group"], s["n"], s["mean"], s["sd"], s["sem"]] for s in r["summary"]])
        profiles: Table = (
            "Profiles", ["Row_px", *(f"Lane {p['lane']}" for p in r["profiles"])],
            [[i, *row] for i, row in enumerate(zip(*(p["values"] for p in r["profiles"]), strict=True))],
        )
        return [bands, groups, profiles]
    if a.kind == "colocalization":
        names = a.image["channels"]
        fit = r["costes"] or {}
        rows = [
            ["Channel A", names[r["channel_a"]]], ["Channel B", names[r["channel_b"]]], ["Pixels", r["n_pixels"]], ["Pearson r", r["pearson"]],
            ["Pearson r above Costes threshold", r["pearson_above"]], ["Pearson r below Costes threshold", r["pearson_below"]],
            ["Manders M1", r["m1"]], ["Manders M2", r["m2"]], ["Manders tM1 (Costes)", r["tm1"]], ["Manders tM2 (Costes)", r["tm2"]],
            ["Costes threshold A", fit.get("threshold_a")], ["Costes threshold B", fit.get("threshold_b")], ["Regression slope", fit.get("slope")], ["Regression intercept", fit.get("intercept")],
        ]
        return [("Colocalization", ["Quantity", "Value"], rows)]
    keys = SHAPE_KEYS + INTENSITY_KEYS
    if a.kind == "measurement":
        names = a.image["channels"]
        head = ["Region", "Channel", *(_header(k, calibrated) for k in keys)]
        return [("Regions", head, [[x["name"], names[x["channel"]], *(x["stats"].get(k) for k in keys)] for x in r["results"]])]
    names = a.image["channels"]
    channels = [str(s["channel"]) for s in r["summary"]]
    head = ["Cell", "X_px", "Y_px", *(_header(k, calibrated) for k in SHAPE_KEYS)]
    for c in channels:
        head += [f"{names[int(c)]} {_header(k, calibrated)}" for k in INTENSITY_KEYS] + [f"{names[int(c)]} Positive"]
    rows = []
    for cell in r["cells"]:
        first = cell["channels"][channels[0]]
        row = [cell["label"], cell["x"], cell["y"], *(first[k] for k in SHAPE_KEYS)]
        for c in channels:
            row += [cell["channels"][c].get(k) for k in INTENSITY_KEYS] + [cell["channels"][c].get("positive")]
        rows.append(row)
    summary: Table = (
        "Summary", ["Channel", "Cells", "Background", "MeanIntensity", "MeanCTCF", "SD_CTCF", "PositivityCutoff", "PositiveCells", "Positive%"],
        [[s["name"], r["count"], s["background"], s["mean_intensity"], s["mean_ctcf"], s["sd_ctcf"], s["positivity_cutoff"], s["positive_count"], s["positive_percent"]] for s in r["summary"]],
    )
    return [("Cells", head, rows), summary]


# --------------------------------------------------------------------------- audit and methods


def _package(name: str) -> str | None:
    try:
        return version(name)
    except PackageNotFoundError:
        return None


def audit(a: Analysis) -> dict[str, Any]:
    """Everything needed to show how a number was produced, and to notice if it was altered."""
    results = json.dumps(a.result, sort_keys=True, separators=(",", ":"), default=str)
    return {
        "schema": "audit/1", "analysis_id": a.id, "kind": a.kind, "created_utc": a.created,
        "software": {
            "name": brand()["name"], "version": __version__, "python": platform.python_version(), "platform": f"{platform.system()} {platform.machine()}",
            "libraries": {p: _package(p) for p in ("numpy", "scipy", "scikit-image", "tifffile")},
        },
        "input": a.image, "parameters": a.params, "results_sha256": hashlib.sha256(results.encode()).hexdigest(), "results": a.result,
        "integrity": "Measured on raw pixel values in float64. Display settings are not part of the analysis.",
    }


def _plane_text(p: dict[str, Any]) -> str:
    return {"max": "a maximum intensity projection", "sum": "a sum projection", "mean": "an average intensity projection"}.get(p["projection"], f"optical section {p['z'] + 1}")


def methods(a: Analysis) -> str:
    """A paragraph written from the recorded parameters, ready for a manuscript."""
    p, r, img = a.params, a.result, a.image
    bits = {"uint8": "8-bit", "uint16": "16-bit", "float32": "32-bit floating-point"}.get(img["dtype"], img["dtype"])
    cite = f"{brand()['name']} v{__version__} ({brand()['copyrightHolder']}, https://{brand()['domain']})"
    raw = f"Images were analysed in {cite}. All measurements were made on the raw {bits} pixel values in double precision; display adjustments did not affect quantification."
    if a.kind == "western_blot":
        lanes = len(p["lanes"])
        how = {
            "gel_analyzer": "Lane intensity profiles were obtained by averaging pixel values across each lane, and the signal of each band was calculated as the area between the profile and a straight baseline joining the valleys on either side of the peak, equivalent to the ImageJ Gel Analyzer (Schneider et al., 2012).",
            "rolling_ball": f"Background was subtracted with the rolling-ball algorithm (Sternberg, 1983; radius {p['rolling_radius']:g} pixels), and band signal was integrated over a rectangle spanning the lane width.",
            "local_edge": "Band signal was integrated over a rectangle spanning the lane width after subtracting the median intensity immediately above and below the band.",
        }[p["method"]]
        text = f"{raw} Densitometry was performed on {lanes} lanes. {how}"
        if r["reference_band"]:
            text += f" Band signals were normalised to {r['reference_band']} in the same lane."
        text += f" Values are expressed as fold change relative to {('the mean of the ' + r['control_group'] + ' group') if r['control_group'] else 'the first lane'}."
    elif a.kind == "colocalization":
        names = img["channels"]
        text = f"{raw} Colocalization of {names[p['channel_a']]} and {names[p['channel_b']]} was assessed on {_plane_text(p)}{' within a user-defined region' if p['roi'] else ''}."
        if p["subtract_radius"]:
            text += f" Background was subtracted with the rolling-ball algorithm (radius {p['subtract_radius']:g} pixels)."
        text += " Pearson's correlation coefficient and Manders' overlap coefficients M1 and M2 (Manders et al., 1993) were calculated."
        if r["costes"]:
            text += f" Thresholded coefficients tM1 and tM2 were obtained with the automatic regression method of Costes et al. (2004), which set thresholds of {r['costes']['threshold_a']:.0f} and {r['costes']['threshold_b']:.0f} grey levels."
    elif a.kind == "immunofluorescence":
        names, s = img["channels"], p["segmentation"]
        text = f"{raw} Nuclei were segmented in the {names[p['nuclear_channel']]} channel on {_plane_text(p)}"
        if r["segmentation_engine"] == "cellpose":
            text += " with Cellpose (Stringer et al., 2021)."
        else:
            t = r["threshold"]
            text += f" by {'a manual threshold' if t['method'] == 'Manual' else 'the ' + t['method'] + ' threshold'} ({t['lower']:.0f} grey levels)"
            text += ", and touching nuclei were separated by a distance-transform watershed." if s["use_watershed"] else "."
        text += f" Objects smaller than {s['min_area_px']} pixels{' and objects touching the image border' if s['exclude_edges'] else ''} were excluded."
        if p["cell_expansion_px"]:
            text += f" Each nuclear mask was expanded by {p['cell_expansion_px']:g} pixels to include perinuclear cytoplasm."
        text += f" In total {r['count']} cells were measured. Corrected total cell fluorescence was calculated as CTCF = raw integrated density − (cell area × mean background intensity), with background measured in {'a user-defined cell-free region' if p['background_roi'] else 'cell-free areas of the same image'}."
        for x in r["summary"]:
            if x["positivity_cutoff"] is not None:
                text += f" Cells with a mean {x['name']} intensity of at least {x['positivity_cutoff']:.0f} grey levels were scored as positive."
    else:
        text = f"{raw} Integrated density was calculated as area × mean intensity and raw integrated density as the sum of pixel values, following ImageJ definitions."
    if img["pixel_size_um"]:
        text += f" The pixel size was {img['pixel_size_um']:.4g} µm."
    return text


# --------------------------------------------------------------------------- figures

INK, MUTED, GRID = "#14171c", "#5b6470", "#e3e6ea"
SERIES = ["#2f6fde", "#0f9d6b", "#c2410c", "#7c3aed", "#b45309", "#0e7490", "#be185d", "#4d7c0f"]


def figure(a: Analysis, fmt: str) -> bytes:
    """A 300 dpi figure on white. Fonts stay editable text in SVG."""
    if getattr(sys, "frozen", False):  # keep the font cache between runs instead of rebuilding it every start
        cache = config_dir() / "matplotlib"
        cache.mkdir(parents=True, exist_ok=True)
        os.environ["MPLCONFIGDIR"] = str(cache)
    import matplotlib

    matplotlib.use("Agg")
    from matplotlib import pyplot as plt

    style = {
        "font.family": ["Helvetica", "Arial", "DejaVu Sans"], "font.size": 8, "axes.edgecolor": INK, "axes.labelcolor": INK, "xtick.color": INK,
        "ytick.color": INK, "axes.linewidth": 0.8, "axes.spines.top": False, "axes.spines.right": False, "svg.fonttype": "none", "svg.hashsalt": a.id,
    }
    with plt.rc_context(style):
        fig = {"western_blot": _figure_wb, "colocalization": _figure_coloc, "immunofluorescence": _figure_if, "measurement": _figure_regions}[a.kind](a, plt)
        out = io.BytesIO()
        meta = {"Date": None, "Creator": brand()["name"]} if fmt == "svg" else {"Software": brand()["name"]}
        fig.savefig(out, format=fmt, dpi=300, bbox_inches="tight", facecolor="white", metadata=meta)
        plt.close(fig)
    return out.getvalue()


def _bars(ax: Any, groups: list[dict[str, Any]], ylabel: str) -> None:
    rng = np.random.default_rng(0)
    for i, g in enumerate(groups):
        ax.bar(i, g["mean"], width=0.62, color="#d5dbe3", edgecolor=INK, linewidth=0.8, zorder=2)
        if g["sd"] is not None:
            ax.errorbar(i, g["mean"], yerr=g["sd"], color=INK, capsize=3, linewidth=0.8, zorder=3)
        ax.scatter(i + rng.uniform(-0.12, 0.12, len(g["values"])), g["values"], s=11, color=SERIES[0], edgecolor="white", linewidth=0.4, zorder=4)
    ax.set_xticks(range(len(groups)), [g["group"] for g in groups], rotation=0 if len(groups) <= 5 else 40, ha="center" if len(groups) <= 5 else "right")
    ax.set_ylabel(ylabel)
    ax.set_ylim(bottom=min(0, *(v for g in groups for v in g["values"])) if groups else 0)


def _figure_wb(a: Analysis, plt: Any) -> Any:
    names = list(dict.fromkeys(s["band"] for s in a.result["summary"])) or ["No bands"]
    fig, axes = plt.subplots(1, len(names), figsize=(3.3 * len(names), 2.6), squeeze=False)
    for ax, name in zip(axes[0], names, strict=True):
        _bars(ax, [s for s in a.result["summary"] if s["band"] == name], f"{name}{' / ' + a.result['reference_band'] if a.result['reference_band'] else ''}\n(fold change)")
        ax.axhline(1, color=MUTED, linewidth=0.7, linestyle=(0, (4, 3)), zorder=1)
    return fig


def _figure_coloc(a: Analysis, plt: Any) -> Any:
    r, s, names = a.result, a.result["scatter"], a.image["channels"]
    fig, ax = plt.subplots(figsize=(3.2, 3.0))
    counts = np.log10(np.array(s["counts"], float) + 1)
    image = ax.imshow(np.where(counts > 0, counts, np.nan), origin="lower", aspect="auto", cmap="viridis", extent=(s["x_min"], s["x_max"], s["y_min"], s["y_max"]))
    if r["costes"]:
        c = r["costes"]
        x = np.array([s["x_min"], s["x_max"]])
        ax.plot(x, c["slope"] * x + c["intercept"], color="#d9480f", linewidth=1)
        ax.axvline(c["threshold_a"], color=MUTED, linewidth=0.7, linestyle=(0, (4, 3)))
        ax.axhline(c["threshold_b"], color=MUTED, linewidth=0.7, linestyle=(0, (4, 3)))
    ax.set(xlim=(s["x_min"], s["x_max"]), ylim=(s["y_min"], s["y_max"]), xlabel=f"{names[r['channel_a']]} (grey levels)", ylabel=f"{names[r['channel_b']]} (grey levels)")
    tm = f", tM1 = {r['tm1']:.3f}, tM2 = {r['tm2']:.3f}" if r["tm1"] is not None else ""
    ax.set_title(f"r = {r['pearson']:.3f}{tm}", fontsize=8, loc="left")
    fig.colorbar(image, ax=ax, label="log10(pixels + 1)", shrink=0.85)
    return fig


def _figure_if(a: Analysis, plt: Any) -> Any:
    summary = a.result["summary"]
    fig, axes = plt.subplots(1, len(summary), figsize=(2.2 * len(summary), 2.6), squeeze=False)
    rng = np.random.default_rng(0)
    for ax, s in zip(axes[0], summary, strict=True):
        cells = [c["channels"][str(s["channel"])] for c in a.result["cells"]]
        values = np.array([c["ctcf"] for c in cells])
        positive = np.array([bool(c["positive"]) for c in cells])
        x = rng.uniform(-0.16, 0.16, len(values))
        if s["positivity_cutoff"] is not None and len(values):
            ax.scatter(x[~positive], values[~positive], s=10, facecolor="white", edgecolor=MUTED, linewidth=0.7, label="negative")
            ax.scatter(x[positive], values[positive], s=10, color=SERIES[1], label=f"positive ({s['positive_percent']:.1f}%)")
            ax.legend(frameon=False, fontsize=7, loc="upper center", bbox_to_anchor=(0.5, -0.04))
        else:
            ax.scatter(x, values, s=10, color=SERIES[0], alpha=0.85, linewidth=0)
        if len(values):
            ax.hlines(np.median(values), -0.26, 0.26, color=INK, linewidth=1.2)
        ax.set(xlim=(-0.5, 0.5), xticks=[], title=s["name"])
        ax.set_ylabel("CTCF (grey levels)")
    fig.tight_layout()
    return fig


def _figure_regions(a: Analysis, plt: Any) -> Any:
    rows = a.result["results"]
    fig, ax = plt.subplots(figsize=(max(2.8, 0.45 * len(rows) + 1), 2.6))
    ax.bar(range(len(rows)), [x["stats"]["mean"] for x in rows], width=0.62, color="#d5dbe3", edgecolor=INK, linewidth=0.8)
    ax.set_xticks(range(len(rows)), [f"{x['name']}\n{a.image['channels'][x['channel']]}" for x in rows], fontsize=7)
    ax.set_ylabel("Mean intensity (grey levels)")
    return fig


# --------------------------------------------------------------------------- writers


def to_csv(tabs: list[Table]) -> bytes:
    """The main table only, UTF-8 with a BOM so Excel shows µ correctly."""
    _, head, rows = tabs[0]
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    w.writerow(head)
    w.writerows([["" if v is None else _cell(v) for v in row] for row in rows])
    return ("\ufeff" + out.getvalue()).encode()


def _cell(v: Any) -> Any:
    """Text that starts like a formula (a lane labelled "=A1") must stay text."""
    return "'" + v if isinstance(v, str) and v.startswith("=") else v


def to_xlsx(tabs: list[Table], notes: list[tuple[str, str]]) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font
    from openpyxl.utils import get_column_letter

    book = Workbook()
    book.remove(book.active)
    for name, head, rows in tabs:
        ws = book.create_sheet(name[:31])
        ws.append([_cell(h) for h in head])
        for cell in ws[1]:
            cell.font = Font(bold=True)
        for row in rows:
            ws.append([_cell(v) for v in row])
        ws.freeze_panes = "A2"
        for i, h in enumerate(head, start=1):
            ws.column_dimensions[get_column_letter(i)].width = max(10, min(len(h) + 3, 34))
    ws = book.create_sheet("Methods")
    ws.column_dimensions["A"].width, ws.column_dimensions["B"].width = 20, 110
    for k, v in notes:
        ws.append([k, _cell(v)])
        ws.cell(ws.max_row, 1).font = Font(bold=True)
        ws.cell(ws.max_row, 2).alignment = Alignment(wrap_text=True, vertical="top")
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def render(a: Analysis, fmt: str) -> bytes:
    if fmt == "csv":
        return to_csv(tables(a))
    if fmt == "xlsx":
        rec = audit(a)
        notes = [
            ("Methods", methods(a)), ("Software", f"{rec['software']['name']} {rec['software']['version']}"), ("Input file", a.image["file"]),
            ("Input SHA-256", a.image["sha256"]), ("Created (UTC)", a.created), ("Results SHA-256", rec["results_sha256"]),
            ("Parameters", json.dumps(a.params, ensure_ascii=False)), *(("Note", w) for w in a.result.get("warnings", [])),
        ]
        return to_xlsx(tables(a), notes)
    if fmt == "json":
        return json.dumps(audit(a), indent=2, ensure_ascii=False, default=str).encode()
    if fmt == "md":
        return f"## Materials & Methods\n\n{methods(a)}\n".encode()
    if fmt in ("svg", "png"):
        return figure(a, fmt)
    raise ValueError(f"Unknown export format {fmt!r}.")


def write(a: Analysis, fmt: str, path: Path, overwrite: bool = False) -> Path:
    path = path.expanduser()
    if path.suffix.lower() != f".{fmt}":
        path = path.with_name(path.name + f".{fmt}")
    if not path.parent.is_dir():
        raise FileNotFoundError(f"The folder {path.parent} does not exist.")
    if path.exists() and not overwrite:
        raise FileExistsError(f"{path.name} already exists.")
    if path.exists() and a.image["file"] == path.name and hashlib.sha256(path.read_bytes()).hexdigest() == a.image["sha256"]:
        raise FileExistsError("Exporting here would overwrite the source image. Choose another name.")
    path.write_bytes(render(a, fmt))
    return path
