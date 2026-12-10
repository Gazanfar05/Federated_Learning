from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from urllib.parse import urljoin
import ssl
import time

import requests
from requests.adapters import HTTPAdapter

from .authentication import build_heartbeat_payload, build_registration_payload


class TLS13Adapter(HTTPAdapter):
    """Attach the configured TLS context to requests connection and proxy pools."""

    def __init__(self, ssl_context: ssl.SSLContext, *args: Any, **kwargs: Any) -> None:
        """Retain the SSL context before initializing the requests adapter.

        Args:
            ssl_context: Context configured with the client's CA and TLS 1.3 bounds.
        """
        self.ssl_context = ssl_context
        super().__init__(*args, **kwargs)

    def init_poolmanager(self, connections: int, maxsize: int, block: bool = False, **pool_kwargs: Any) -> None:
        """Pass the TLS context to the direct urllib3 connection pool."""
        pool_kwargs["ssl_context"] = self.ssl_context
        return super().init_poolmanager(connections, maxsize, block=block, **pool_kwargs)

    def proxy_manager_for(self, *args: Any, **kwargs: Any):
        """Pass the same TLS context to a proxy connection pool when requested."""
        kwargs["ssl_context"] = self.ssl_context
        return super().proxy_manager_for(*args, **kwargs)


class ClientError(RuntimeError):
    """Base exception for client-side API failures."""

    pass


class AuthenticationError(ClientError):
    """Raised when the server rejects client authentication."""

    pass


class InvalidRequestError(ClientError):
    """Raised when the server reports an invalid request payload."""

    pass


class ServerRejectedError(ClientError):
    """Raised when the server rejects a request for another HTTP status."""

    pass


@dataclass
class APIResponse:
    """Normalized success/failure envelope returned by HospitalAPI methods."""

    ok: bool
    status_code: int | None = None
    data: dict[str, Any] | None = None
    error: str | None = None


class HospitalAPI:
    """Perform authenticated TLS requests to the central federated-training API."""

    def __init__(self, server_url: str, client_id: str, certificate_identity: str, ca_cert: str, client_cert: str, client_key: str, timeout_seconds: int, max_retries: int, backoff_seconds: float) -> None:
        """Create a requests session with client certificates and TLS 1.3 only.

        Args:
            server_url: Central HTTPS base URL from ClientConfig.
            client_id: Client identifier included in request bodies/queries.
            certificate_identity: Identity used by authentication payload builders.
            ca_cert: CA file used to verify the server.
            client_cert: Client certificate for mutual TLS.
            client_key: Matching private-key path.
            timeout_seconds: Per-request timeout.
            max_retries: Number of additional attempts for transport/unclassified errors.
            backoff_seconds: Base for exponential retry delay.
        Flow:
            Public endpoint methods call _request through this configured session.
        """
        self.server_url = server_url.rstrip("/") + "/"
        self.client_id = client_id
        self.certificate_identity = certificate_identity
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries
        self.backoff_seconds = backoff_seconds
        self.session = requests.Session()
        self.session.trust_env = False
        self.session.verify = ca_cert
        self.session.cert = (client_cert, client_key)
        context = ssl.create_default_context(purpose=ssl.Purpose.SERVER_AUTH, cafile=ca_cert)
        context.minimum_version = ssl.TLSVersion.TLSv1_3
        context.maximum_version = ssl.TLSVersion.TLSv1_3
        self.session.mount("https://", TLS13Adapter(context))

    def _request(self, method: str, path: str, *, params: dict[str, Any] | None = None, json_payload: dict[str, Any] | None = None, expected_status: tuple[int, ...] = (200,)) -> APIResponse:
        """Send a central API request, normalize its response, and retry transient failures.

        Args:
            method: HTTP verb.
            path: Endpoint path relative to server_url.
            params: Optional query parameters.
            json_payload: Optional JSON request body.
            expected_status: HTTP codes considered successful.
        Returns:
            APIResponse containing decoded JSON (or response text) on success, or last transport
            error details after retries.
        Raises:
            AuthenticationError, InvalidRequestError, or ServerRejectedError for explicit
            non-success server responses.
        Flow:
            Called by each public endpoint wrapper; callers use the normalized response.
        """
        url = urljoin(self.server_url, path.lstrip("/"))
        last_error: Exception | None = None
        for attempt in range(self.max_retries + 1):
            try:
                response = self.session.request(method, url, params=params, json=json_payload, timeout=self.timeout_seconds)
                if response.status_code in expected_status:
                    try:
                        return APIResponse(True, response.status_code, response.json(), None)
                    except Exception:
                        return APIResponse(True, response.status_code, {"text": response.text}, None)
                if response.status_code in (401, 403):
                    raise AuthenticationError(response.text)
                if response.status_code == 422:
                    raise InvalidRequestError(response.text)
                raise ServerRejectedError(f"HTTP {response.status_code}: {response.text}")
            except (AuthenticationError, InvalidRequestError, ServerRejectedError):
                raise
            except Exception as exc:
                last_error = exc
                if attempt < self.max_retries:
                    time.sleep(self.backoff_seconds * (2**attempt))
        return APIResponse(False, error=str(last_error) if last_error else "Unknown request failure")

    def health(self) -> APIResponse:
        """Fetch central service health via GET /health."""
        return self._request("GET", "/health")

    def register(self) -> APIResponse:
        """Register this client via POST /auth/register using its identity payload."""
        return self._request("POST", "/auth/register", json_payload=build_registration_payload(self.client_id, self.certificate_identity))

    def heartbeat(self, status: str) -> APIResponse:
        """Post the current client status to /auth/heartbeat."""
        return self._request("POST", "/auth/heartbeat", json_payload=build_heartbeat_payload(self.client_id, self.certificate_identity, status))

    def join_round(self, round_id: int) -> APIResponse:
        """Ask the server to add this client to the specified training round."""
        return self._request("POST", "/training/join", json_payload={"client_id": self.client_id, "round_id": round_id})

    def fetch_model_metadata(self) -> APIResponse:
        """Fetch this client's current global-model metadata from /training/model."""
        return self._request("GET", "/training/model", params={"client_id": self.client_id})

    def submit_update(self, payload: dict[str, Any]) -> APIResponse:
        """Submit the prepared local model update to POST /training/update."""
        return self._request("POST", "/training/update", json_payload=payload)

    def submit_evaluation(self, payload: dict[str, Any]) -> APIResponse:
        """Report aggregate test metrics measured locally on the global model."""
        return self._request("POST", "/training/evaluation", json_payload=payload)

    def complete_round(self, round_id: int) -> APIResponse:
        """Notify the server that this client completed the specified round."""
        return self._request("POST", "/training/complete", json_payload={"client_id": self.client_id, "round_id": round_id})

    def training_status(self) -> APIResponse:
        """Fetch the central training status, including the current round."""
        return self._request("GET", "/training/status")
