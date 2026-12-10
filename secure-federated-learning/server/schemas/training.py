from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class TrainingJoinRequest(BaseModel):
    """Authenticated hospital and round identifiers for joining training."""

    model_config = ConfigDict(extra="forbid")

    client_id: str = Field(..., pattern=r"^hospital_\d{2}$")
    round_id: int = Field(..., ge=1)


class DiabetesPredictionRequest(BaseModel):
    """Feature-only input for a transient prediction from the current global model."""

    model_config = ConfigDict(extra="forbid")

    pregnancies: float = Field(..., ge=0, le=20)
    glucose: float = Field(..., ge=0, le=400)
    blood_pressure: float = Field(..., ge=0, le=250)
    skin_thickness: float = Field(..., ge=0, le=100)
    insulin: float = Field(..., ge=0, le=1000)
    bmi: float = Field(..., ge=0, le=100)
    diabetes_pedigree_function: float = Field(..., ge=0, le=3)
    age: float = Field(..., ge=1, le=120)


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


class ModelEvaluation(BaseModel):
    """Aggregate test metrics measured locally by one hospital on global weights."""

    model_config = ConfigDict(extra="forbid")

    client_id: str = Field(..., pattern=r"^hospital_\d{2}$")
    round_id: int = Field(..., ge=1)
    model_version: int = Field(..., ge=1)
    test_samples: int = Field(..., ge=1)
    accuracy: float = Field(..., ge=0, le=1, allow_inf_nan=False)
    loss: float = Field(..., ge=0, allow_inf_nan=False)
