from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class MetricRecord:
    """Metrics collected for one round, with optional additional named values."""

    round_id: int
    loss: float | None = None
    accuracy: float | None = None
    f1_score: float | None = None
    extra: dict[str, Any] = field(default_factory=dict)


class MetricsStore:
    """Keep per-round metric records for coordinator monitoring."""

    def __init__(self) -> None:
        """Initialize an in-memory mapping of round IDs to metric records."""
        self._metrics: dict[int, MetricRecord] = {}

    def set(self, round_id: int, **kwargs: Any) -> MetricRecord:
        """Create or update a round record from metric values supplied by callers."""
        record = self._metrics.get(round_id)
        if record is None:
            record = MetricRecord(round_id=round_id)
            self._metrics[round_id] = record
        for key, value in kwargs.items():
            setattr(record, key, value)
        return record

    def get(self, round_id: int) -> MetricRecord | None:
        """Look up one round's metrics for downstream reporting."""
        return self._metrics.get(round_id)

    def latest(self) -> MetricRecord | None:
        """Return metrics for the greatest recorded round ID, if any."""
        if not self._metrics:
            return None
        return self._metrics[max(self._metrics)]

    def list(self) -> list[MetricRecord]:
        """Return all stored round metrics ordered by round ID."""
        return [self._metrics[key] for key in sorted(self._metrics)]
