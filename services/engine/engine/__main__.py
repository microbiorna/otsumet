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

import uvicorn

from engine import __version__
from engine.api.app import create_app


def watch_parent() -> None:
    """Exits when the parent closes our stdin, so a crashed app never leaves an engine behind."""
    try:
        while sys.stdin.buffer.read(4096):
            pass
    finally:
        os._exit(0)


def main() -> None:
    ap = argparse.ArgumentParser(prog="engine", description="Image analysis engine")
    ap.add_argument("--port", type=int, default=0, help="0 picks a free port")
    ap.add_argument("--watch-stdin", action="store_true", help="exit when stdin closes")
    ap.add_argument("--version", action="version", version=__version__)
    args = ap.parse_args()

    # Trust the operating system's certificates, including those a university proxy adds.
    import truststore

    truststore.inject_into_ssl()

    token = os.environ.pop("ENGINE_TOKEN", "") or secrets.token_urlsafe(32)
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    if sys.platform != "win32":  # on Windows this flag would let another process share the port
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("127.0.0.1", args.port))
    sock.listen(128)
    server = uvicorn.Server(uvicorn.Config(create_app(token), log_level="warning", access_log=False, server_header=False))
    if args.watch_stdin:
        threading.Thread(target=watch_parent, daemon=True).start()
    print(json.dumps({"event": "ready", "port": sock.getsockname()[1], "token": token, "version": __version__, "pid": os.getpid()}), flush=True)
    server.run(sockets=[sock])


if __name__ == "__main__":
    main()
