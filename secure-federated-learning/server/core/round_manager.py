from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class TrainingRoundState:
    """Participant/submission lifecycle details for one coordinator round."""

    round_id: int
    status: str = "INIT"
    participants: list[str] = field(default_factory=list)
    submitted_clients: list[str] = field(default_factory=list)
    metadata: dict[str, Any] = field(default_factory=dict)


class RoundManager:
    """Track training-round state and lifecycle transitions in memory."""

    def __init__(self) -> None:
        """Initialize in-memory round tracking used by the coordinator."""
        self.current_round = 0
        self.rounds: dict[int, TrainingRoundState] = {}

    def start_round(self, round_id: int) -> TrainingRoundState:
        """Mark the supplied round active and return its state to the coordinator."""
        self.current_round = round_id
        state = self.rounds.get(round_id)
        if state is None:
            state = TrainingRoundState(round_id=round_id)
            self.rounds[round_id] = state
        state.status = "ACTIVE"
        return state

    def join_round(self, client_id: str, round_id: int) -> TrainingRoundState:
        """Record a participant once and mark its requested round active.

        The coordinator supplies IDs after client validation; the state is
        returned for lifecycle tracking.
        """
        state = self.rounds.setdefault(round_id, TrainingRoundState(round_id=round_id))
        if client_id not in state.participants:
            state.participants.append(client_id)
        state.status = "ACTIVE"
        self.current_round = round_id
        return state

    def mark_submission(self, client_id: str, round_id: int) -> TrainingRoundState:
        """Record a client submission once and return the associated round state."""
        state = self.rounds.setdefault(round_id, TrainingRoundState(round_id=round_id))
        if client_id not in state.submitted_clients:
            state.submitted_clients.append(client_id)
        return state

    def complete_round(self, round_id: int) -> TrainingRoundState:
        """Mark the specified round complete and return its updated state."""
        state = self.rounds.setdefault(round_id, TrainingRoundState(round_id=round_id))
        state.status = "COMPLETED"
        return state
