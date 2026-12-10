from __future__ import annotations

import ipaddress
from urllib.parse import urlparse

from fastapi import HTTPException, Request

from server.config import settings
from server.security.identity import CertificateIdentityResolver


def get_authenticated_hospital(request: Request) -> str:
    """Resolve a trusted hospital identity from FastAPI request certificate state.

    The custom HTTP protocol attaches DER bytes and application setup provides the
    resolver; FastAPI injects the resulting client ID into protected endpoints.
    """
    resolver: CertificateIdentityResolver = (
        request.app.state.hospital_identity_resolver
    )
    certificate_der = getattr(
        request.state, "client_certificate_der", None
    )

    client_id = resolver.resolve_der_certificate(certificate_der)

    if client_id is None:
        raise HTTPException(
            status_code=401,
            detail="A trusted hospital client certificate is required.",
        )

    return client_id


def get_authenticated_admin(request: Request) -> str:
    """Require that the request certificate resolve to the configured admin ID.

    Certificate bytes come from request state and the admin-only resolver from
    app setup; the returned identity is injected into admin route handlers.
    """
    resolver: CertificateIdentityResolver = (
        request.app.state.admin_identity_resolver
    )
    certificate_der = getattr(
        request.state, "client_certificate_der", None
    )

    identity = resolver.resolve_der_certificate(certificate_der)

    if identity != "admin":
        raise HTTPException(
            status_code=403,
            detail="A valid administrator certificate is required.",
        )

    return identity


def require_matching_hospital(
    authenticated_client_id: str,
    claimed_client_id: str,
) -> None:
    """Reject a request when its body/query client ID differs from TLS identity.

    Route handlers pass the dependency-resolved ID and request's claimed ID;
    success allows that route to continue to its coordinator operation.
    """
    if authenticated_client_id != claimed_client_id:
        raise HTTPException(
            status_code=403,
            detail="Client identity does not match the TLS certificate.",
        )


def require_local_demo_admin(request: Request) -> None:
    """Allow configured loopback dashboards and hospital portals to start demo rounds."""
    if not settings.local_demo_admin_enabled:
        raise HTTPException(
            status_code=403,
            detail="Local demo controls are disabled by server configuration.",
        )

    peer = request.client.host if request.client else ""
    try:
        if not ipaddress.ip_address(peer).is_loopback:
            raise HTTPException(status_code=403, detail="Local demo control is loopback-only.")
    except ValueError as exc:
        raise HTTPException(status_code=403, detail="Local demo control is loopback-only.") from exc

    origin = urlparse(request.headers.get("origin", ""))
    if (
        origin.scheme != "http"
        or origin.hostname not in {"localhost", "127.0.0.1"}
        or f"{origin.scheme}://{origin.netloc}" not in settings.cors_allowed_origins
    ):
        raise HTTPException(
            status_code=403,
            detail="Local demo control requires a configured loopback dashboard origin.",
        )
