from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from server.dependencies import get_coordinator
from server.schemas.models import ModelRequest
from server.schemas.training import (
    ModelUpdate,
    TrainingCompleteRequest,
    TrainingJoinRequest,
)
from server.security.request_identity import (
    get_authenticated_admin,
    get_authenticated_hospital,
    require_matching_hospital,
)

router = APIRouter(prefix="/training")


@router.get("/status")
async def training_status() -> dict:
    """Return coordinator round, model, connection, and running-state fields."""
    return get_coordinator().get_training_status()


@router.post("/join")
async def join_training(
    payload: TrainingJoinRequest,
    authenticated_client_id: str = Depends(get_authenticated_hospital),
) -> dict:
    """Enroll the authenticated hospital in the request's training round.

    The body supplies the claimed ID and round number while TLS supplies the
    trusted identity; the coordinator records the participant and returns the
    join result to the client.
    """
    require_matching_hospital(authenticated_client_id, payload.client_id)

    coordinator = get_coordinator()
    return coordinator.join_training_round(
        authenticated_client_id,
        payload.round_id,
    )


@router.get("/model")
async def get_global_model(
    client_id: str,
    authenticated_client_id: str = Depends(get_authenticated_hospital),
) -> dict:
    """Return the authenticated hospital's current global-model snapshot.

    The ID comes from the query string and the certificate dependency; on match,
    the coordinator provides model metadata and the flattened weights, with
    unknown identities translated to HTTP 403.
    """
    require_matching_hospital(authenticated_client_id, client_id)

    coordinator = get_coordinator()
    try:
        return coordinator.get_model_snapshot(authenticated_client_id)
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc


@router.post("/update")
async def submit_update(
    payload: ModelUpdate,
    authenticated_client_id: str = Depends(get_authenticated_hospital),
) -> dict:
    """Submit a validated update body on behalf of its matching TLS identity.

    FastAPI parses the JSON into ``ModelUpdate``; its serialized dictionary is
    passed to the coordinator, whose accepted/rejected result is returned to
    the hospital.
    """
    require_matching_hospital(authenticated_client_id, payload.client_id)

    coordinator = get_coordinator()
    return coordinator.submit_update(payload.model_dump())


@router.post("/complete")
async def complete_training(
    payload: TrainingCompleteRequest,
    authenticated_client_id: str = Depends(get_authenticated_hospital),
) -> dict:
    """Ask the coordinator to complete the authenticated client's round.

    The JSON body contains the client and round IDs; the TLS-derived identity
    must match before the coordinator aggregates available submissions and
    returns the round outcome.
    """
    require_matching_hospital(authenticated_client_id, payload.client_id)

    coordinator = get_coordinator()
    return coordinator.complete_round(
        authenticated_client_id,
        payload.round_id,
    )


@router.post("/admin/start-round")
async def start_round(
    admin_identity: str = Depends(get_authenticated_admin),
) -> dict:
    """Start a round after the admin certificate dependency succeeds.

    ``admin_identity`` is supplied by FastAPI security dependency injection; the
    coordinator advances round state and its response is returned to the admin.
    """
    return get_coordinator().start_round()


@router.post("/admin/stop-round")
async def stop_round(
    admin_identity: str = Depends(get_authenticated_admin),
) -> dict:
    """Mark the current round as stopped and return its identifier.

    FastAPI injects a verified admin identity; this endpoint changes the
    coordinator's running flag and returns a small JSON status response.
    """
    coordinator = get_coordinator()
    coordinator.state.running = False
    return {
        "status": "stopped",
        "round_id": coordinator.state.current_round,
    }


@router.post("/admin/recover")
async def recover_round(
    admin_identity: str = Depends(get_authenticated_admin),
) -> dict:
    """Restore the latest checkpoint after admin certificate verification.

    The authenticated identity is injected by FastAPI; the coordinator loads
    persisted model state and returns a recovery status or no-checkpoint result.
    """
    return get_coordinator().recover_latest_checkpoint()
