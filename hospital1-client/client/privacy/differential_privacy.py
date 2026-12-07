from __future__ import annotations

import numpy as np


def add_gaussian_noise(update, noise_multiplier: float = 0.5, delta: float = 1e-5):
    """Add independent Gaussian noise and return a privacy metadata summary.

    Args:
        update: Numeric vector/array or mapping of parameter names to values,
            typically produced by local training.
        noise_multiplier: Standard deviation used for each generated noise
            element; non-positive values leave the original update unchanged.
        delta: Delta value copied into metadata (no accountant computes epsilon).

    Returns:
        ``(noisy_update, metadata)``; the coordinator can pass the update through
        clipping/transport. This helper is not currently used by that flow.
    """
    if noise_multiplier <= 0:
        return update, {"epsilon": None, "delta": delta, "noise_multiplier": noise_multiplier, "noise_added": False}

    if isinstance(update, dict):
        noisy = {}
        for key, value in update.items():
            arr = np.asarray(value, dtype=float)
            noise = np.random.normal(0.0, noise_multiplier, arr.shape)
            noisy[key] = arr + noise
        return noisy, {"epsilon": None, "delta": delta, "noise_multiplier": noise_multiplier, "noise_added": True}

    arr = np.asarray(update, dtype=float)
    noise = np.random.normal(0.0, noise_multiplier, arr.shape)
    return arr + noise, {"epsilon": None, "delta": delta, "noise_multiplier": noise_multiplier, "noise_added": True}


__all__ = ["add_gaussian_noise"]
