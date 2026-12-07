from __future__ import annotations

from server.checkpointing.checkpoint_manager import CheckpointManager


def recover_and_continue(checkpoint_manager: CheckpointManager) -> tuple[object | None, dict | None]:
    """Delegate latest-checkpoint recovery and return model plus metadata.

    The manager is provided by the caller; its recovery result is passed back to
    the application startup or training flow.
    """
    return checkpoint_manager.recover_latest_checkpoint()
