from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class TrainingJoinRequest(BaseModel):
    """Authenticated hospital and round identifiers for joining training."""

    model_config = ConfigDict(extra="forbid")

    client_id: str = Field(..., pattern=r"^hospital_\d{2}$")
    round_id: int = Field(..., ge=1)


class ModelUpdate(BaseModel):
    """Validated model submission received by the training update endpoint."""

    model_config = ConfigDict(extra="forbid", protected_namespaces=())

    client_id: str = Field(..., pattern=r"^hospital_\d{2}$")
    round_id: int = Field(..., ge=1)
    model_version: int = Field(..., ge=1)
    num_samples: int = Field(..., ge=1)
    update_hash: str = Field(..., min_length=10)
    protected_update: list[float] = Field(..., min_length=1)
    raw_update: list[float] | None = None
    reference_model: list[float] | None = None
    timestamp: datetime


class TrainingCompleteRequest(BaseModel):
    """Hospital and round identifiers for the completion endpoint."""

    model_config = ConfigDict(extra="forbid")

    client_id: str = Field(..., pattern=r"^hospital_\d{2}$")
    round_id: int = Field(..., ge=1)
