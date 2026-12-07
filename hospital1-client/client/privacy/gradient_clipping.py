from __future__ import annotations

import numpy as np


def clip_update(update, clipping_norm: float):
    """Scale an update to the requested global L2 norm when it exceeds the limit.

    Args:
        update: Numeric vector/array or mapping of named parameter arrays.
        clipping_norm: Positive maximum L2 norm selected by the caller.

    Returns:
        ``(update_or_clipped_value, metadata)`` with original/result norms and
        whether clipping occurred; the coordinator uses the vector and logs the
        metadata before building the outbound update.
    """
    if clipping_norm <= 0:
        raise ValueError("clipping_norm must be positive")
    if isinstance(update, dict):
        flat = np.concatenate([np.asarray(v, dtype=float).ravel() for v in update.values()])
    else:
        flat = np.asarray(update, dtype=float).ravel()

    norm = float(np.linalg.norm(flat))
    if norm > clipping_norm:
        clipped = flat * (clipping_norm / norm)
        if isinstance(update, dict):
            result = {}
            pointer = 0
            for key, value in update.items():
                size = np.asarray(value, dtype=float).size
                result[key] = clipped[pointer : pointer + size].reshape(np.asarray(value).shape)
                pointer += size
            return result, {"original_norm": norm, "clipped_norm": float(np.linalg.norm(clipped)), "clipping_applied": True}
        return clipped, {"original_norm": norm, "clipped_norm": float(np.linalg.norm(clipped)), "clipping_applied": True}

    if isinstance(update, dict):
        return update, {"original_norm": norm, "clipped_norm": norm, "clipping_applied": False}
    return update, {"original_norm": norm, "clipped_norm": norm, "clipping_applied": False}


__all__ = ["clip_update"]
