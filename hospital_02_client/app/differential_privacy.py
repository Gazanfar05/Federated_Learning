from __future__ import annotations

from dataclasses import dataclass
import math

import numpy as np

from .utils import derive_seed


@dataclass
class PrivacyMetadata:
    """Record whether noise was applied and the clipping/noise parameters and norms."""

    enabled: bool
    clip_norm: float
    epsilon: float
    delta: float
    noise_multiplier: float
    original_norm: float
    clipped_norm: float
    noise_std: float


def clip_update(update: np.ndarray, clip_norm: float) -> tuple[np.ndarray, dict[str, float]]:
    """Bound a flattened update's L2 norm without modifying the input array.

    Args:
        update: Model difference produced by local training.
        clip_norm: Maximum norm from ClientConfig or the round workflow.
    Returns:
        A float32 clipped vector and original/clipped norm metadata.
    Flow:
        Used directly by the client round flow and internally before optional DP noise.
    """
    update = np.asarray(update, dtype=np.float32).ravel()
    original_norm = float(np.linalg.norm(update))
    if original_norm <= clip_norm or original_norm == 0.0:
        return update.copy(), {"original_norm": original_norm, "clipped_norm": original_norm, "clip_norm": clip_norm}
    scale = clip_norm / original_norm
    clipped = update * scale
    return clipped, {"original_norm": original_norm, "clipped_norm": float(np.linalg.norm(clipped)), "clip_norm": clip_norm}


def gaussian_noise_std(clip_norm: float, epsilon: float, delta: float) -> float:
    """Compute the Gaussian noise standard deviation from clipping and privacy parameters.

    Args:
        clip_norm: Sensitivity bound for the update.
        epsilon: Privacy budget configured for the client.
        delta: Privacy failure probability configured for the client.
    Returns:
        Noise scale, or zero when the supplied privacy parameters are out of range.
    Flow:
        Called by apply_differential_privacy only when noise is enabled.
    """
    if epsilon <= 0 or delta <= 0 or delta >= 1:
        return 0.0
    return float((clip_norm * math.sqrt(2.0 * math.log(1.25 / delta))) / epsilon)


def apply_differential_privacy(update: np.ndarray, *, enabled: bool, clip_norm: float, epsilon: float, delta: float, seed_parts: tuple[object, ...]) -> tuple[np.ndarray, PrivacyMetadata]:
    """Clip an update and optionally add reproducible Gaussian noise.

    Args:
        update: Local model update vector.
        enabled: Whether this invocation should add DP noise.
        clip_norm: L2 bound; also used to derive the noise scale.
        epsilon: Privacy budget.
        delta: Privacy failure probability.
        seed_parts: Stable identifiers hashed by derive_seed for deterministic noise.
    Returns:
        The clipped/noisy vector and metadata describing the actual operation.
    Flow:
        Called by participate_in_round before the candidate model payload is assembled.
    """
    clipped, clip_meta = clip_update(update, clip_norm)
    if not enabled:
        return clipped, PrivacyMetadata(False, clip_norm, epsilon, delta, 0.0, clip_meta["original_norm"], clip_meta["clipped_norm"], 0.0)
    noise_std = gaussian_noise_std(clip_norm, epsilon, delta)
    rng = np.random.default_rng(derive_seed(*seed_parts))
    noise = rng.normal(loc=0.0, scale=noise_std, size=clipped.shape).astype(np.float32)
    noisy = clipped + noise
    return noisy, PrivacyMetadata(True, clip_norm, epsilon, delta, noise_std / clip_norm if clip_norm else 0.0, clip_meta["original_norm"], clip_meta["clipped_norm"], noise_std)
