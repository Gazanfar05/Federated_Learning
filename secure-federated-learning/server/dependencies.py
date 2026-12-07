from __future__ import annotations

from functools import lru_cache

from server.config import settings
from server.core.coordinator import FederatedCoordinator


@lru_cache(maxsize=1)
def get_coordinator() -> FederatedCoordinator:
    """Return the process-wide coordinator instance used by API route handlers."""
    return FederatedCoordinator()


def get_settings():
    """Expose immutable application settings through FastAPI dependency injection."""
    return settings
