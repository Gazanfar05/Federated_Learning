
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import torch

from server.models.diabetes_model import DiabetesMLP


class CheckpointManager:
    """Persist and load round model states and JSON metadata."""

    def __init__(self, checkpoint_dir: str | Path) -> None:
        """Create the checkpoint root supplied by settings or the caller."""
        self.checkpoint_dir = Path(checkpoint_dir)
        self.checkpoint_dir.mkdir(parents=True, exist_ok=True)

    def save_checkpoint(
        self,
        round_id: int,
        model: DiabetesMLP,
        metadata: dict[str, Any] | None = None,
    ) -> Path:
        """Persist a model state dict and selected round metadata.

        ``round_id``, ``model`` and optional coordinator metadata are supplied by
        the training flow; Torch and JSON write the round directory, returned so
        the coordinator can include its location in the completion response.
        """
        round_dir = self.checkpoint_dir / f"round_{round_id:03d}"
        round_dir.mkdir(parents=True, exist_ok=True)

        # Save model parameters
        torch.save(model.state_dict(), round_dir / "global_model.pt")

        payload = {
            "round_id": round_id,
            "model_version": metadata.get("model_version", round_id) if metadata else round_id,
            "client_participation": metadata.get("client_participation", []) if metadata else [],
            "metrics": metadata.get("metrics", {}) if metadata else {},
            "privacy_state": metadata.get("privacy_state", {}) if metadata else {},
            "config": metadata.get("config", {}) if metadata else {},
        }

        (round_dir / "metadata.json").write_text(
            json.dumps(payload, indent=2),
            encoding="utf-8",
        )

        return round_dir

    def load_checkpoint(
        self,
        round_id: int,
    ) -> tuple[DiabetesMLP, dict[str, Any]]:
        """Load a round checkpoint into a fresh model and return its metadata.

        The round ID comes from recovery or inspection; tensors are loaded with
        ``torch.load`` and metadata from JSON, then the coordinator consumes both.
        """
        round_dir = self.checkpoint_dir / f"round_{round_id:03d}"

        if not round_dir.exists():
            raise FileNotFoundError(
                f"Checkpoint for round {round_id} does not exist."
            )

        model = DiabetesMLP()

        # Load only tensors and safe primitive types
        state_dict = torch.load(
            round_dir / "global_model.pt",
            map_location="cpu",
            weights_only=True,
        )

        model.load_state_dict(state_dict)

        metadata = json.loads(
            (round_dir / "metadata.json").read_text(encoding="utf-8")
        )

        return model, metadata

    def recover_latest_checkpoint(
        self,
    ) -> tuple[DiabetesMLP | None, dict[str, Any] | None]:
        """Find and load the numerically latest saved round, if present.

        The checkpoint root was set at construction; round directories are
        ordered by their numeric suffix and the latest is passed to
        ``load_checkpoint`` for use by coordinator recovery.
        """
        if not self.checkpoint_dir.exists():
            return None, None

        round_dirs = sorted(
            self.checkpoint_dir.glob("round_*"),
            key=lambda p: int(p.name.split("_")[-1]),
        )

        if not round_dirs:
            return None, None

        latest_dir = round_dirs[-1]

        model, metadata = self.load_checkpoint(
            int(latest_dir.name.split("_")[-1])
        )

        return model, metadata

