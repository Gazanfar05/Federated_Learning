from __future__ import annotations

from server.security.authentication import ClientAuthenticator
from server.storage.client_registry import ClientRegistry, ClientRecord


class ClientManager:
    """Coordinate trusted-client validation with the in-memory registry."""

    def __init__(self, trusted_clients: tuple[str, ...] | None = None) -> None:
        """Create registry and identity validation from configured trusted IDs."""
        self.registry = ClientRegistry()
        self.authenticator = ClientAuthenticator(trusted_clients or ("hospital_01", "hospital_02", "hospital_03"))

    def register_client(self, client_id: str, certificate_identity: str = "") -> bool:
        """Validate an ID and store it; inputs come from coordinator registration.

        Returns whether the client is trusted; a successful registration is
        written to ``ClientRegistry`` for later authentication and monitoring.
        """
        if not self.authenticator.validate_client_id(client_id):
            return False
        self.registry.register(client_id, certificate_identity)
        return True

    def heartbeat(self, client_id: str, certificate_identity: str = "") -> ClientRecord | None:
        """Validate heartbeat identity and refresh its registry record.

        The coordinator passes the client and certificate identity; a valid
        heartbeat returns the updated record for downstream status reporting.
        """
        if not self.authenticator.validate_client_id(client_id):
            return None
        if not self.authenticator.validate_certificate_identity(client_id, certificate_identity):
            return None
        return self.registry.update_heartbeat(client_id, "CONNECTED")

    def get_client(self, client_id: str) -> ClientRecord | None:
        """Look up one client ID supplied by coordinator or monitoring code."""
        return self.registry.get(client_id)

    def list_clients(self) -> list[ClientRecord]:
        """Return all registered records for coordinator and API consumers."""
        return self.registry.list()
