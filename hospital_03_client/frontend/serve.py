#!/usr/bin/env python3
"""Serve Hospital 03's existing frontend and its local dataset."""

from __future__ import annotations

import argparse
from http.server import HTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlsplit


FRONTEND_DIR = Path(__file__).resolve().parent
DATASET_PATH = FRONTEND_DIR.parent / "data" / "hospital3.csv"


class Hospital03Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path: str) -> str:
        """Serve the local CSV at the dashboard's fixed data URL; delegate other paths to the static handler."""
        if urlsplit(path).path == "/data/hospital3.csv":
            return str(DATASET_PATH)
        return super().translate_path(path)

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main() -> None:
    """Serve the frontend directory on the selected local host/port, including its dataset route."""
    parser = argparse.ArgumentParser(description="Serve Hospital 03 frontend")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=4173)
    args = parser.parse_args()

    import os

    os.chdir(FRONTEND_DIR)
    server = HTTPServer((args.host, args.port), Hospital03Handler)
    print(f"Hospital 03 frontend available at http://{args.host}:{args.port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping Hospital 03 frontend.")
        server.server_close()


if __name__ == "__main__":
    main()
