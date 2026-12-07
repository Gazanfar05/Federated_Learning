from __future__ import annotations


def build_registration_payload(client_id: str, certificate_identity: str) -> dict[str, str]:
    """Build the identity fields for registration from client configuration; networking sends the result to /auth/register."""
    return {"client_id": client_id, "certificate_identity": certificate_identity}


def build_heartbeat_payload(client_id: str, certificate_identity: str, status: str) -> dict[str, str]:
    """Build a heartbeat body from the configured identity and current client state; HospitalAPI posts it to /auth/heartbeat."""
    return {"client_id": client_id, "certificate_identity": certificate_identity, "status": status}
