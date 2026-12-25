# PyInstaller spec for the analysis engine. Built through scripts/build-sidecar.mjs:
#   pyinstaller services/engine/engine.spec
# One file, because Tauri's externalBin bundles exactly one binary per target.
import sys
from pathlib import Path

from PyInstaller.utils.hooks import collect_data_files, collect_submodules, copy_metadata

ROOT = Path(SPECPATH)

hidden = [
    "uvicorn.logging", "uvicorn.loops.auto", "uvicorn.protocols.http.auto", "uvicorn.protocols.websockets.auto", "uvicorn.lifespan.on",
    "engine.io.tiff", "engine.io.czi", "engine.io.lif", "engine.io.raster",
    "matplotlib.backends.backend_svg", "matplotlib.backends.backend_agg",
    # imagecodecs loads each codec by name at run time.
    "imagecodecs._imcd", "imagecodecs._shared", "imagecodecs._zlib", "imagecodecs._zstd", "imagecodecs._deflate", "imagecodecs._png",
    "imagecodecs._jpeg", "imagecodecs._jpegls", "imagecodecs._jpegxl", "imagecodecs._jpeg2k", "imagecodecs._jpegxr", "imagecodecs._lzma", "imagecodecs._lz4", "imagecodecs._lerc", "imagecodecs._webp",
    *collect_submodules("skimage.morphology"),
]

a = Analysis(
    [str(ROOT / "run_engine.py")],
    pathex=[str(ROOT)],
    datas=[
        (str(ROOT / "engine" / "brand.json"), "engine"),
        *collect_data_files("skimage", includes=["**/*.pyi"]),
        *[d for p in ("numpy", "scipy", "scikit-image", "tifffile") for d in copy_metadata(p)],
    ],
    hiddenimports=hidden,
    # Not used, or not wanted in a permissively licensed bundle. Cellpose and PyTorch are never bundled.
    excludes=[
        "tkinter", "PyQt5", "PyQt6", "PySide2", "PySide6", "IPython", "jupyter", "cellpose", "torch", "cv2", "pandas",
        "pytest", "_pytest", "pygments", "setuptools", "_distutils_hack",
        "certifi",  # MPL-2.0; matplotlib would take it from the computer that builds. The system's certificates are used instead.
        "imagecodecs._heif", "imagecodecs._avif", "imagecodecs._rgbe", "matplotlib.tests", "numpy.tests",
    ],
    noarchive=False,
    optimize=1,
)
pyz = PYZ(a.pure)
exe = EXE(
    pyz, a.scripts, a.binaries, a.datas, [],
    name="engine",
    console=True,  # the handshake is printed on stdout; Tauri starts it without a window
    upx=False,  # packed executables trip antivirus software
    strip=False,
    target_arch=None,
    codesign_identity=None,
)
