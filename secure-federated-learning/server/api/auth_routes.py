from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from server.dependencies import get_coordinator
from server.schemas.auth import ClientHeartbeat, ClientRegistration
from server.security.request_identity import (
    get_authenticated_hospital,
    require_matching_hospital,
)

router = APIRouter(prefix="/auth")


@router.post("/register")
async def register_client(
    payload: ClientRegistration,
    authenticated_client_id: str = Depends(get_authenticated_hospital),
) -> dict:
    """Register the hospital in the coordinator using the authenticated TLS identity.

    ``payload`` comes from the JSON request and ``authenticated_client_id`` from
    the certificate dependency; after identity matching, the coordinator updates
    its client registry and this endpoint returns the registration status.
    """
    require_matching_hospital(authenticated_client_id, payload.client_id)

    coordinator = get_coordinator()
    ok = coordinator.register_client(
        authenticated_client_id,
        authenticated_client_id,
    )

    if not ok:
        raise HTTPException(
            status_code=403,
            detail="Unknown client identity. Registration rejected.",
        )

    return {
        "status": "registered",
        "client_id": authenticated_client_id,
        "certificate_identity": authenticated_client_id,
    }


@router.post("/heartbeat")
async def heartbeat(
    payload: ClientHeartbeat,
    authenticated_client_id: str = Depends(get_authenticated_hospital),
) -> dict:
    """Authenticate a registered hospital heartbeat and report the active round.

    The body supplies the claimed client ID and the dependency supplies its
    certificate identity; coordinator authentication updates client status and
    the response returns that identity with the coordinator's current round.
    """
    require_matching_hospital(authenticated_client_id, payload.client_id)

    coordinator = get_coordinator()
    ok = coordinator.authenticate_client(
        authenticated_client_id,
        authenticated_client_id,
    )

    if not ok:
        raise HTTPException(
            status_code=401,
            detail="Authentication failed. Client rejected.",
        )

    return {
        "status": "alive",
        "client_id": authenticated_client_id,
        "round_id": coordinator.state.current_round,
    }
