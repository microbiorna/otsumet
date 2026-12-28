"""Starts the engine on a free loopback port and announces it on stdout.

The first line printed is one JSON object::

    {"event": "ready", "port": 53124, "token": "...", "version": "0.1.0", "pid": 4711}

The desktop shell reads it, then talks to ``http://127.0.0.1:<port>`` with the bearer token.
"""

from __future__ import annotations

import argparse
import json
import os
import secrets
import socket
import sys
import threading
import time

import uvicorn

from engine import __version__
from engine.api.app import create_app


def watch_parent() -> None:
    """Exits when the parent closes our stdin, so a crashed app never leaves an engine behind."""
    try:
        if sys.platform == "win32":
            _wait_for_closed_pipe()
        else:
            while sys.stdin.buffer.read(4096):
                pass
    finally:
        os._exit(0)


def _wait_for_closed_pipe() -> None:
    """Polls instead of reading. On Windows a pending read holds the handle, and libraries that look
    at stdin while they load (Fortran runtimes, for one) would then hang until the app quits."""
    import ctypes
    import msvcrt

    handle = msvcrt.get_osfhandle(sys.stdin.fileno())  # type: ignore[attr-defined]
    peek = ctypes.windll.kernel32.PeekNamedPipe  # type: ignore[attr-defined]
    peek.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p]
    while peek(handle, None, 0, None, None, None):
        time.sleep(0.5)


def self_test() -> None:
    """Renders one analysis in every export format and prints the sizes. Some libraries are loaded by
    name, so only a run of the packaged engine shows whether one is missing. Nothing is handed out."""
    import tempfile
    from pathlib import Path

    from engine import demo
    from engine.io import load_image
    from engine.modules import export, runner
    from engine.schemas import WesternBlotParams
    from engine.session import Store

    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        path = Path(folder) / "blot.tif"
        demo.write_tiff("western_blot", path)
        image = load_image(path)
        params, result, _ = runner.run(image, WesternBlotParams())
        a = Store().add_analysis("western_blot", params.model_dump(), result, image)
        print(json.dumps({"event": "self-test", "bytes": {f: len(export.render(a, f)) for f in ("csv", "xlsx", "json", "md", "svg", "png")}}), flush=True)


def main() -> None:
    ap = argparse.ArgumentParser(prog="engine", description="Image analysis engine")
    ap.add_argument("--port", type=int, default=0, help="0 picks a free port")
    ap.add_argument("--watch-stdin", action="store_true", help="exit when stdin closes")
    ap.add_argument("--version", action="version", version=__version__)
    ap.add_argument("--self-test", action="store_true", help="render one analysis in every export format, then exit")
    args = ap.parse_args()
    if args.self_test:
        return self_test()

    # Trust the operating system's certificates, including those a university proxy adds.
    import truststore

    truststore.inject_into_ssl()

    verbose = os.environ.get("ENGINE_LOG") == "1"  # one line per request, for diagnosing a build
    token = os.environ.pop("ENGINE_TOKEN", "") or secrets.token_urlsafe(32)
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    if sys.platform != "win32":  # on Windows this flag would let another process share the port
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("127.0.0.1", args.port))
    sock.listen(128)
    server = uvicorn.Server(uvicorn.Config(create_app(token), log_level="info" if verbose else "warning", access_log=verbose, server_header=False))
    if args.watch_stdin:
        threading.Thread(target=watch_parent, daemon=True).start()
    print(json.dumps({"event": "ready", "port": sock.getsockname()[1], "token": token, "version": __version__, "pid": os.getpid()}), flush=True)
    server.run(sockets=[sock])


if __name__ == "__main__":
    main()
