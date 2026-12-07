from __future__ import annotations


def build_registration_payload(client_id: str, certificate_identity: str) -> dict[str, str]:
    """Build the identity body sent by HospitalAPI.register.

    Args:
        client_id: Client identifier loaded from ClientConfig.
        certificate_identity: Identity associated with the configured client certificate.
    Returns:
        JSON-ready identity fields for POST /auth/register.
    Flow:
        HospitalAPI._request sends the payload to the central server.
    """
    return {"client_id": client_id, "certificate_identity": certificate_identity}


def build_heartbeat_payload(client_id: str, certificate_identity: str, status: str) -> dict[str, str]:
    """Build the authenticated status body for a client heartbeat.

    Args:
        client_id: Client identifier loaded from ClientConfig.
        certificate_identity: Identity associated with the configured client certificate.
        status: Current client state supplied by HeartbeatWorker's status provider.
    Returns:
        JSON-ready fields for POST /auth/heartbeat.
    Flow:
        HospitalAPI.heartbeat passes this body to the central API request helper.
    """
    return {"client_id": client_id, "certificate_identity": certificate_identity, "status": status}
