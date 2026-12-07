from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class AnomalyResult(BaseModel):
    """One client's anomaly decision exposed to monitoring consumers."""

    model_config = ConfigDict(extra="forbid")

    client_id: str
    round_id: int
    anomaly_score: float
    threshold: float
    decision: str
    reason: str


class PrivacyMetrics(BaseModel):
    """Current privacy accountant values returned by monitoring."""

    model_config = ConfigDict(extra="forbid")

    epsilon: float
    delta: float
    noise_multiplier: float
    clipping_norm: float
    rounds: int


class ServerMetrics(BaseModel):
    """Round-level model and evaluation fields for server monitoring."""

    model_config = ConfigDict(extra="forbid")

    round_id: int
    client_count: int
    total_samples: int
    model_version: int
    loss: float | None = None
    accuracy: float | None = None
    f1_score: float | None = None


class ClientStatus(BaseModel):
    """Client registry fields serialized for monitoring responses."""

    model_config = ConfigDict(extra="forbid")

    client_id: str
    certificate_identity: str
    status: str
    last_seen: str
    current_round: int
    submitted_updates: int
    connection_status: str
