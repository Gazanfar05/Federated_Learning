#!/usr/bin/env python3
"""Serve Hospital 01's frontend and its local dataset preview."""

from __future__ import annotations

import argparse
from http.server import HTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlsplit


FRONTEND_DIR = Path(__file__).resolve().parent
DATASET_PATH = FRONTEND_DIR.parent / "data" / "hospital1.csv"


class Hospital01Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path: str) -> str:
        """Serve the browser's fixed dataset URL from Hospital 01's local data directory."""
        if urlsplit(path).path == "/data/hospital1.csv":
            return str(DATASET_PATH)
        return super().translate_path(path)

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main() -> None:
    parser = argparse.ArgumentParser(description="Serve Hospital 01 frontend")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8080)
    args = parser.parse_args()

    import os

    os.chdir(FRONTEND_DIR)
    server = HTTPServer((args.host, args.port), Hospital01Handler)
    print(f"Hospital 01 frontend available at http://{args.host}:{args.port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping Hospital 01 frontend.")
        server.server_close()


if __name__ == "__main__":
    main()
