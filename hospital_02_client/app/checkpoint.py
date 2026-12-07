from __future__ import annotations

from dataclasses import asdict, dataclass
from pathlib import Path

import torch


@dataclass
class CheckpointState:
    """Persisted snapshot of a client's model, round, configuration, and metrics."""

    client_id: str
    round_id: int
    model_version: int
    model_state_dict: dict[str, torch.Tensor]
    optimizer_state_dict: dict | None
    config: dict
    metrics: dict


class CheckpointManager:
    """Store and retrieve per-round PyTorch snapshots in the configured directory."""

    def __init__(self, checkpoint_dir: str | Path) -> None:
        """Create the checkpoint directory used by subsequent save/load operations.

        Args:
            checkpoint_dir: Path from ClientConfig.checkpoints_dir.
        Flow:
            Hospital2Client owns this manager and calls it when resuming or completing a round.
        """
        self.checkpoint_dir = Path(checkpoint_dir)
        self.checkpoint_dir.mkdir(parents=True, exist_ok=True)

    def checkpoint_path(self, round_id: int) -> Path:
        """Return the deterministic filename used for a round's snapshot.

        Args:
            round_id: Federated round identifier from the server/client workflow.
        Returns:
            A path under the configured checkpoint directory.
        Flow:
            save() uses this path before writing the serialized state.
        """
        return self.checkpoint_dir / f"round_{round_id:03d}.pt"

    def save(self, state: CheckpointState) -> Path:
        """Serialize a completed round's state to disk.

        Args:
            state: Model and run metadata assembled by Hospital2Client.
        Returns:
            The path written by torch.save.
        Flow:
            Called after an update is submitted; later latest() can restore the snapshot.
        """
        path = self.checkpoint_path(state.round_id)
        torch.save(asdict(state), path)
        return path

    def load(self, path: str | Path) -> CheckpointState:
        """Load a snapshot on CPU and restore its typed state container.

        Args:
            path: Checkpoint file selected by latest() or supplied by a caller.
        Returns:
            Reconstructed CheckpointState.
        Flow:
            Hospital2Client.restore_latest_checkpoint applies its model and round fields.
        """
        data = torch.load(path, map_location="cpu", weights_only=False)
        return CheckpointState(**data)

    def latest(self) -> CheckpointState | None:
        """Load the lexicographically latest round checkpoint, if one exists.

        Returns:
            The latest CheckpointState, or None when no round snapshot is present.
        Flow:
            Called during client startup/round participation before model training.
        """
        candidates = sorted(self.checkpoint_dir.glob("round_*.pt"))
        if not candidates:
            return None
        return self.load(candidates[-1])
