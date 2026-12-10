from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from server.api.auth_routes import router as auth_router
from server.api.health_routes import router as health_router
from server.api.model_routes import router as model_router
from server.api.monitoring_routes import router as monitoring_router
from server.api.training_routes import router as training_router
from server.config import BASE_DIR, settings
from server.security.identity import CertificateIdentityResolver


def create_app() -> FastAPI:
    """Configure the FastAPI application, identity resolvers, routers, and UI.

    Certificate files and frontend paths come from the project layout/settings;
    app setup creates identity resolvers before registering route dependencies,
    then serves API responses and the optional static dashboard.
    """
    app = FastAPI(
        title="Secure Federated Learning Server",
        description="Central server for privacy-preserving diabetes prediction in a multi-hospital setup.",
        version="1.0.0",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_allowed_origins),
        allow_methods=["GET", "POST"],
        allow_headers=["Accept", "Content-Type"],
    )

    certificate_dir = BASE_DIR / "certificates"

    app.state.hospital_identity_resolver = (
        CertificateIdentityResolver.from_certificate_directory(
            certificate_dir
        )
    )

    app.state.admin_identity_resolver = (
        CertificateIdentityResolver.from_certificate_directory(
            certificate_dir,
            client_ids=("admin",),
        )
    )
    app.include_router(health_router)
    app.include_router(auth_router)
    app.include_router(training_router)
    app.include_router(model_router)
    app.include_router(monitoring_router)

    frontend_dir = Path(__file__).resolve().parents[1] / "frontend"
    if frontend_dir.exists():
        app.mount("/", StaticFiles(directory=str(frontend_dir), html=True), name="frontend")
    return app


app = create_app()
