from __future__ import annotations

import ssl
import time
from urllib.parse import urljoin

import requests

from client.communication.protocol import build_auth_payload
from client.config import CA_CERT, CLIENT_CERT, CLIENT_KEY, CLIENT_ID, SERVER_URL


def _verify_server_tls(base_url: str):
    """Build a mutual-TLS context from configured CA/client certificates.

    Args:
        base_url: Server URL supplied by the caller; retained for the helper's
            interface, though certificate selection comes from client config.

    Returns:
        An SSLContext with server CA validation and the client certificate loaded.

    Called by: No current in-scope caller; authentication uses requests.Session
    with the same configured certificate paths directly.
    """
    cert = ssl.create_default_context(cafile=CA_CERT)
    cert.load_cert_chain(certfile=CLIENT_CERT, keyfile=CLIENT_KEY)
    return cert


def authenticate_client(server_url: str = SERVER_URL, client_id: str = CLIENT_ID):
    """Register this client with the configured server using mutual TLS.

    Args:
        server_url: Registration server URL, defaulted from client config.
        client_id: Hospital/client identifier, defaulted from client config.

    Returns:
        A result dictionary with ``ok``, decoded response or error text, and the
        requests session so callers can retain the authenticated connection.

    Called by: ``run_hospital1_round``; success continues to round enrollment.
    """
    session = requests.Session()
    session.verify = CA_CERT
    session.cert = (CLIENT_CERT, CLIENT_KEY)
    payload = build_auth_payload(client_id=client_id, status=None)
    endpoint = urljoin(server_url.rstrip("/") + "/", "auth/register")
    try:
        response = session.post(endpoint, json=payload, timeout=15)
        response.raise_for_status()
        data = response.json()
        return {"ok": True, "response": data, "session": session}
    except Exception as exc:
        return {"ok": False, "error": str(exc), "session": session}


def heartbeat(client_id: str = CLIENT_ID, round_id: int = 0, status: str = "connected"):
    """Post the client's current status to the configured heartbeat endpoint.

    Args:
        client_id: Client identifier, normally from client configuration.
        round_id: Current federation round, or zero when not in a round.
        status: Status label included in the auth payload.

    Returns:
        ``{"ok": True, "response": ...}`` on success or an ``ok=False`` error.

    Called by: ``periodic_heartbeat``; its loop reports failures and retries.
    """
    session = requests.Session()
    session.verify = CA_CERT
    session.cert = (CLIENT_CERT, CLIENT_KEY)
    payload = build_auth_payload(client_id=client_id, round_id=round_id, status=status)
    endpoint = urljoin(SERVER_URL.rstrip("/") + "/", "auth/heartbeat")
    try:
        response = session.post(endpoint, json=payload, timeout=10)
        response.raise_for_status()
        return {"ok": True, "response": response.json()}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


__all__ = ["authenticate_client", "heartbeat"]
