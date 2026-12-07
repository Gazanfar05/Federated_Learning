from __future__ import annotations

from typing import Any

from uvicorn.protocols.http.h11_impl import H11Protocol


class CertificateAwareH11Protocol(H11Protocol):
    """Attach the TLS peer certificate bytes to HTTP ASGI request state."""

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        """Wrap Uvicorn's ASGI app while preserving its H11 protocol setup.

        Uvicorn supplies protocol constructor arguments and TLS transport; the
        wrapped app stores peer DER bytes in the ASGI scope before dispatch.
        """
        super().__init__(*args, **kwargs)

        original_app = self.app

        async def certificate_aware_app(scope, receive, send):
            """Decorate each HTTP scope with its transport's peer certificate."""
            if scope["type"] == "http":
                ssl_object = (
                    self.transport.get_extra_info("ssl_object")
                    if self.transport is not None
                    else None
                )

                certificate_der = (
                    ssl_object.getpeercert(binary_form=True)
                    if ssl_object is not None
                    else None
                )

                request_state = scope.setdefault("state", {})
                request_state["client_certificate_der"] = certificate_der

            await original_app(scope, receive, send)

        self.app = certificate_aware_app
