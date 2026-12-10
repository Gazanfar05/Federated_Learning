from __future__ import annotations

import ssl
import threading
import time
import uvicorn

from server.config import settings
from server.main import app
from server.security.uvicorn_protocol import CertificateAwareH11Protocol


class CertificateAwareConfig(uvicorn.Config):
    """Use the H11 protocol wrapper that exposes TLS peer certificates to the app."""

    def load(self) -> None:
        super().load()
        self.http_protocol_class = CertificateAwareH11Protocol


def run_local_demo() -> None:
    """Run loopback HTTP for the dashboard and mTLS for hospital clients."""
    client_config = CertificateAwareConfig(
        app,
        host="127.0.0.1",
        port=settings.client_tls_port,
        log_level="info",
        http="h11",
        ssl_keyfile=settings.tls_key_file,
        ssl_certfile=settings.tls_cert_file,
        ssl_ca_certs=settings.tls_ca_file,
        ssl_cert_reqs=ssl.CERT_REQUIRED,
    )
    client_server = uvicorn.Server(client_config)
    client_thread = threading.Thread(
        target=client_server.run,
        name="hospital-mtls-api",
        daemon=True,
    )
    client_thread.start()

    deadline = time.monotonic() + 10
    while not client_server.started and client_thread.is_alive() and time.monotonic() < deadline:
        time.sleep(0.05)
    if not client_server.started:
        client_server.should_exit = True
        client_thread.join(timeout=2)
        raise RuntimeError(
            f"Hospital mTLS API did not start on 127.0.0.1:{settings.client_tls_port}."
        )

    dashboard = uvicorn.Server(
        CertificateAwareConfig(
            app,
            host="127.0.0.1",
            port=settings.server_port,
            log_level="info",
            http="h11",
        )
    )
    try:
        dashboard.run()
    finally:
        client_server.should_exit = True
        client_thread.join(timeout=10)


# Build Uvicorn options from settings and enable mutual TLS when configured.
if __name__ == "__main__":
    if settings.local_demo_admin_enabled:
        run_local_demo()
        raise SystemExit(0)

    server_options = {
        "host": settings.server_host,
        "port": settings.server_port,
        "reload": False,
        "log_level": "info",
        "http": "h11",
    }

    if settings.tls_enabled:
        server_options.update(
            ssl_keyfile=settings.tls_key_file,
            ssl_certfile=settings.tls_cert_file,
            ssl_ca_certs=settings.tls_ca_file,
            ssl_cert_reqs=ssl.CERT_REQUIRED,
        )

    uvicorn.Server(CertificateAwareConfig(app, **server_options)).run()
