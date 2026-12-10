from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class ClientRegistration(BaseModel):
    """Validated request body for hospital registration."""

    model_config = ConfigDict(extra="forbid")

    client_id: str = Field(..., pattern=r"^hospital_\d{2}$")
    certificate_identity: str = Field(default="")


class ClientHeartbeat(BaseModel):
    """Validated client identity/status fields submitted for a heartbeat."""

    model_config = ConfigDict(extra="forbid")

    client_id: str = Field(..., pattern=r"^hospital_\d{2}$")
    certificate_identity: str = Field(default="")
    round_id: int | None = None
    status: str = Field(default="CONNECTED")
