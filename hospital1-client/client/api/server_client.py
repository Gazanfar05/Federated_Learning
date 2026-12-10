from __future__ import annotations

import json
import time
from urllib.parse import urljoin

import requests

from client.config import CA_CERT, CLIENT_CERT, CLIENT_ID, CLIENT_KEY, SERVER_URL
from client.communication.protocol import build_auth_payload
from client.security.validation import ensure_no_patient_data


class ServerClient:
    """HTTP(S) client for hospital-to-coordinator round and monitoring routes.

    The instance owns a requests session configured with the certificate paths
    from ``client.config``; method results flow back to the coordinator.
    """

    def __init__(self, server_url: str = SERVER_URL, client_id: str = CLIENT_ID):
        """Create a client session with configured mutual-TLS credentials.

        Args:
            server_url: Coordinator base URL from config unless overridden.
            client_id: Hospital identity from config unless overridden.

        Returns:
            None; initializes ``server_url``, ``client_id``, and ``session``.
        """
        self.server_url = server_url.rstrip("/") + "/"
        self.client_id = client_id
        self.session = requests.Session()
        self.session.verify = CA_CERT
        self.session.cert = (CLIENT_CERT, CLIENT_KEY)

    def health_check(self):
        """Query ``/health`` and return decoded health data or a request error.

        Inputs come from this instance's configured session; the result is
        consumed by the CLI connection check or dashboard health display.
        """
        try:
            resp = self.session.get(urljoin(self.server_url, "health"), timeout=10)
            resp.raise_for_status()
            return {"ok": True, "data": resp.json()}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    def join_round(self, round_id: int | str):
        """Enroll this client in a federation round.

        Args:
            round_id: Round selected by the coordinator loop or CLI.

        Returns:
            An ``ok`` result containing the server response, or request error;
            the round runner stops if enrollment fails.
        """
        payload = {"client_id": self.client_id, "round_id": round_id}
        try:
            resp = self.session.post(urljoin(self.server_url, "training/join"), json=payload, timeout=15)
            resp.raise_for_status()
            return {"ok": True, "data": resp.json()}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    def fetch_model(self, model_version: int | str = 0):
        """Fetch current global model metadata for this client.

        Args:
            model_version: Compatibility/default argument; the request currently
                identifies the client and lets the server select the model.

        Returns:
            An ``ok`` result with decoded model metadata or an error; the round
            runner restores the returned vector into its local model.
        """
        try:
            resp = self.session.get(urljoin(self.server_url, "training/model"), params={"client_id": self.client_id}, timeout=15)
            resp.raise_for_status()
            return {"ok": True, "data": resp.json()}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    def submit_update(self, payload: dict):
        """Validate and submit a model update to ``/training/update``.

        Args:
            payload: Update assembled by the round coordinator.

        Returns:
            Server response on success or an ``ok=False`` request result.
            Raises ``ValueError`` before sending if patient fields are present.
        """
        if not ensure_no_patient_data(payload):
            raise ValueError("Patient data detected in outbound update payload")
        try:
            resp = self.session.post(urljoin(self.server_url, "training/update"), json=payload, timeout=20)
            resp.raise_for_status()
            return {"ok": True, "data": resp.json()}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    def heartbeat(self, round_id: int = 0, status: str = "connected"):
        """Refresh this hospital's coordinator connection status over mTLS.

        ``round_id`` remains accepted for caller compatibility; the coordinator
        determines the active round and does not accept this field in heartbeat bodies.
        """
        payload = build_auth_payload(
            client_id=self.client_id,
            status=status,
        )
        try:
            resp = self.session.post(
                urljoin(self.server_url, "auth/heartbeat"),
                json=payload,
                timeout=10,
            )
            resp.raise_for_status()
            return {"ok": True, "data": resp.json()}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    def submit_evaluation(self, payload: dict):
        """Submit local aggregate test metrics for a downloaded global model."""
        if not ensure_no_patient_data(payload):
            raise ValueError("Patient data detected in outbound evaluation payload")
        try:
            resp = self.session.post(
                urljoin(self.server_url, "training/evaluation"),
                json=payload,
                timeout=20,
            )
            resp.raise_for_status()
            return {"ok": True, "data": resp.json()}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    def complete_round(self, payload: dict):
        """Send a round-completion payload and wrap the server response.

        Args:
            payload: Completion metadata prepared by a caller.

        Returns:
            ``ok`` plus decoded response or request error; no current round
            runner call follows this route.
        """
        try:
            resp = self.session.post(urljoin(self.server_url, "training/complete"), json=payload, timeout=20)
            resp.raise_for_status()
            return {"ok": True, "data": resp.json()}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    def status(self):
        """Query the coordinator's training status and wrap its response.

        Returns:
            ``ok`` plus decoded status data or request error, for orchestration
            or monitoring callers.
        """
        try:
            resp = self.session.get(urljoin(self.server_url, "training/status"), timeout=10)
            resp.raise_for_status()
            return {"ok": True, "data": resp.json()}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}


__all__ = ["ServerClient"]
