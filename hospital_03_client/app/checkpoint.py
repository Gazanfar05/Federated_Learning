from __future__ import annotations

from dataclasses import asdict, dataclass
from pathlib import Path

import torch


@dataclass
class CheckpointState:
    """Persisted training snapshot: model/round identity, optional optimizer state, configuration, and metrics."""

    client_id: str
    round_id: int
    model_version: int
    model_state_dict: dict[str, torch.Tensor]
    optimizer_state_dict: dict | None
    config: dict
    metrics: dict


class CheckpointManager:
    """Store and recover client round snapshots in the configured checkpoint directory."""

    def __init__(self, checkpoint_dir: str | Path) -> None:
        """Accept a path from client configuration and ensure the checkpoint directory exists."""
        self.checkpoint_dir = Path(checkpoint_dir)
        self.checkpoint_dir.mkdir(parents=True, exist_ok=True)

    def checkpoint_path(self, round_id: int) -> Path:
        """Map a round number to its .pt file path; save uses this naming scheme and latest scans it."""
        return self.checkpoint_dir / f"round_{round_id:03d}.pt"

    def save(self, state: CheckpointState) -> Path:
        """Serialize a CheckpointState with torch.save and return the file path for the client round flow."""
        path = self.checkpoint_path(state.round_id)
        torch.save(asdict(state), path)
        return path

    def load(self, path: str | Path) -> CheckpointState:
        """Read a saved mapping on CPU, rebuild CheckpointState, and return it to restore_latest_checkpoint."""
        data = torch.load(path, map_location="cpu", weights_only=False)
        return CheckpointState(**data)

    def latest(self) -> CheckpointState | None:
        """Load the lexically latest round_*.pt snapshot, or return None when no checkpoint exists."""
        candidates = sorted(self.checkpoint_dir.glob("round_*.pt"))
        if not candidates:
            return None
        return self.load(candidates[-1])
