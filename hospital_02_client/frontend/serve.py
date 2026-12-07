#!/usr/bin/env python3
"""
Lightweight static server for Hospital 02 frontend.
Usage:
  python3 serve.py
  python3 serve.py --port 3002 --open
"""

from __future__ import annotations

import argparse
import os
import webbrowser
from pathlib import Path
from http.server import HTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlsplit


class CORSRequestHandler(SimpleHTTPRequestHandler):
    """Serve the browser application with CORS/no-cache headers and the local CSV route."""

    def translate_path(self, path: str) -> str:
        """Map the dashboard's fixed dataset URL to the client data directory.

        Args:
            path: Incoming HTTP request path.
        Returns:
            Filesystem path used by SimpleHTTPRequestHandler.
        Flow:
            The browser LocalDashboard.loadDataset fetches /data/hospital2.csv.
        """
        if urlsplit(path).path == "/data/hospital2.csv":
            return str(Path(__file__).resolve().parents[1] / "data" / "hospital2.csv")
        return super().translate_path(path)

    def end_headers(self) -> None:
        """Add browser CORS and cache-control headers before ending each response."""
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        super().end_headers()

    def do_OPTIONS(self) -> None:
        """Answer CORS preflight requests with an empty success response."""
        self.send_response(200)
        self.end_headers()


def main() -> None:
    """Parse server options and serve the frontend until interrupted.

    Inputs:
        Optional --host, --port, and --open CLI values.
    Flow:
        Changes into the frontend directory, starts HTTPServer with CORSRequestHandler, and
        optionally opens the local URL in a browser.
    """
    parser = argparse.ArgumentParser(description="Serve Hospital 02 frontend")
    parser.add_argument("--port", type=int, default=3002)
    parser.add_argument("--host", type=str, default="0.0.0.0")
    parser.add_argument("--open", action="store_true")
    args = parser.parse_args()

    os.chdir(os.path.dirname(os.path.abspath(__file__)))

    server = HTTPServer((args.host, args.port), CORSRequestHandler)
    local_url = f"http://localhost:{args.port}"

    print("=" * 68)
    print(" HOSPITAL 02 - DATASET QUALITY AND EVALUATION PORTAL")
    print("=" * 68)
    print(f" Serving from: {os.getcwd()}")
    print(f" Local URL:    {local_url}")
    print(" Press Ctrl+C to stop")
    print("=" * 68)

    if args.open:
        webbrowser.open(local_url)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down frontend server.")
        server.server_close()


if __name__ == "__main__":
    main()
