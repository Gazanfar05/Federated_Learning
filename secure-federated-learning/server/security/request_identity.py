from __future__ import annotations

from fastapi import HTTPException, Request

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
