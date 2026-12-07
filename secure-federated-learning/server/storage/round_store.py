from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class RoundSubmission:
    """One validated client update and metadata retained for aggregation."""

    client_id: str
    round_id: int
    model_version: int
    num_samples: int
    anomaly_score: float
    update_hash: str
    protected_update: list[float]
    timestamp: str


@dataclass
class RoundRecord:
    """Participants, submissions, and status accumulated for a training round."""

    round_id: int
    participants: list[str] = field(default_factory=list)
    submissions: list[RoundSubmission] = field(default_factory=list)
    status: str = "INIT"
    metrics: dict[str, Any] = field(default_factory=dict)


class RoundStore:
    """Keep validated per-round submissions until the coordinator aggregates them."""

    def __init__(self) -> None:
        """Initialize in-memory round records keyed by round number."""
        self._rounds: dict[int, RoundRecord] = {}

    def ensure_round(self, round_id: int) -> RoundRecord:
        """Get or create the round record used by update intake."""
        record = self._rounds.get(round_id)
        if record is None:
            record = RoundRecord(round_id=round_id)
            self._rounds[round_id] = record
        return record

    def add_submission(self, round_id: int, submission: RoundSubmission) -> None:
        """Append a validated submission and register its client as a participant."""
        record = self.ensure_round(round_id)
        record.submissions.append(submission)
        if submission.client_id not in record.participants:
            record.participants.append(submission.client_id)

    def get(self, round_id: int) -> RoundRecord | None:
        """Return a round's stored submissions, or ``None`` when not yet created."""
        return self._rounds.get(round_id)

    def list(self) -> list[RoundRecord]:
        """Return all round records ordered by round ID for consumers."""
        return [self._rounds[key] for key in sorted(self._rounds)]
