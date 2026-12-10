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
    """Attach the caller's TLS context to requests connection pools and proxy pools."""

    def __init__(self, ssl_context: ssl.SSLContext, *args: Any, **kwargs: Any) -> None:
        """Keep the TLS context supplied by HospitalAPI while initializing the requests adapter."""
        self.ssl_context = ssl_context
        super().__init__(*args, **kwargs)

    def init_poolmanager(self, connections: int, maxsize: int, block: bool = False, **pool_kwargs: Any) -> None:
        """Pass the TLS context to urllib3's direct connection pool."""
        pool_kwargs["ssl_context"] = self.ssl_context
        return super().init_poolmanager(connections, maxsize, block=block, **pool_kwargs)

    def proxy_manager_for(self, *args: Any, **kwargs: Any):
        """Pass the same TLS context to any proxy connection pool requests creates."""
        kwargs["ssl_context"] = self.ssl_context
        return super().proxy_manager_for(*args, **kwargs)


class ClientError(RuntimeError):
    """Base exception for client API failures that should stop the current operation."""

    pass


class AuthenticationError(ClientError):
    """Represent an HTTP authentication/authorization rejection from the coordinator."""

    pass


class InvalidRequestError(ClientError):
    """Represent a request rejected as invalid by the coordinator."""

    pass


class ServerRejectedError(ClientError):
    """Represent an HTTP response outside the endpoint's accepted status codes."""

    pass


@dataclass
class APIResponse:
    """Normalize API success, HTTP status, parsed response body, and failure text."""

    ok: bool
    status_code: int | None = None
    data: dict[str, Any] | None = None
    error: str | None = None


class HospitalAPI:
    """Provide authenticated TLS requests to the coordinator endpoints used by Hospital3Client."""

    def __init__(self, server_url: str, client_id: str, certificate_identity: str, ca_cert: str, client_cert: str, client_key: str, timeout_seconds: int, max_retries: int, backoff_seconds: float) -> None:
        """Create a requests session with CA and client certificates and a TLS 1.3-only adapter."""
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
        """Issue a retried JSON request, raise typed HTTP rejections, and return normalized response/error data."""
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
        """Fetch coordinator health and return the normalized /health response to CLI/UI callers."""
        return self._request("GET", "/health")

    def register(self) -> APIResponse:
        """Build configured identity data and register this client; the client uses failure to halt startup."""
        return self._request("POST", "/auth/register", json_payload=build_registration_payload(self.client_id, self.certificate_identity))

    def heartbeat(self, status: str) -> APIResponse:
        """Build a status heartbeat and post it; HeartbeatWorker invokes this periodically."""
        return self._request("POST", "/auth/heartbeat", json_payload=build_heartbeat_payload(self.client_id, self.certificate_identity, status))

    def join_round(self, round_id: int) -> APIResponse:
        """Ask the coordinator to add this client to round_id and return its response to the round flow."""
        return self._request("POST", "/training/join", json_payload={"client_id": self.client_id, "round_id": round_id})

    def fetch_model_metadata(self) -> APIResponse:
        """Fetch this client's current model metadata/vector for initialization of local round training."""
        return self._request("GET", "/training/model", params={"client_id": self.client_id})

    def submit_update(self, payload: dict[str, Any]) -> APIResponse:
        """Submit the prepared round payload and return coordinator acceptance/error data to the client."""
        return self._request("POST", "/training/update", json_payload=payload)

    def submit_evaluation(self, payload: dict[str, Any]) -> APIResponse:
        """Submit locally measured test metrics for the downloaded global model."""
        return self._request("POST", "/training/evaluation", json_payload=payload)

    def complete_round(self, round_id: int) -> APIResponse:
        """Request round completion for this client; callers may use this endpoint after submission."""
        return self._request("POST", "/training/complete", json_payload={"client_id": self.client_id, "round_id": round_id})

    def training_status(self) -> APIResponse:
        """Fetch coordinator round status, which run_forever uses to decide whether to participate."""
        return self._request("GET", "/training/status")
