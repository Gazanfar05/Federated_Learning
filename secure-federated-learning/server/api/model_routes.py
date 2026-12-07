from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from server.dependencies import get_coordinator
from server.schemas.models import ModelRequest, ModelResponse
from server.security.request_identity import (
    get_authenticated_hospital,
    require_matching_hospital,
)

router = APIRouter(prefix="/model")


@router.get("/current")
async def get_model(
    client_id: str,
    authenticated_client_id: str = Depends(get_authenticated_hospital),
) -> dict:
    """Return a model snapshot for the certificate-authenticated hospital.

    ``client_id`` is a query parameter and the authenticated ID comes from the
    TLS-certificate dependency; after matching, the coordinator builds the
    snapshot returned as JSON (unknown IDs are translated to HTTP 403).
    """
    require_matching_hospital(authenticated_client_id, client_id)

    coordinator = get_coordinator()

    try:
        return coordinator.get_model_snapshot(authenticated_client_id)
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc


@router.post("/current")
async def fetch_model(
    payload: ModelRequest,
    authenticated_client_id: str = Depends(get_authenticated_hospital),
) -> ModelResponse:
    """Return typed model metadata for a hospital's current-model request.

    The request body names a hospital and the dependency identifies its
    certificate; the coordinator snapshot is mapped to ``ModelResponse`` for
    FastAPI serialization to the caller.
    """
    require_matching_hospital(authenticated_client_id, payload.client_id)

    coordinator = get_coordinator()
    data = coordinator.get_model_snapshot(authenticated_client_id)

    return ModelResponse(
        client_id=data["client_id"],
        model_version=data["model_version"],
        round_id=data["round_id"],
        architecture=data["architecture"],
        parameter_count=data["parameter_count"],
        update_hash=data["update_hash"],
    )
