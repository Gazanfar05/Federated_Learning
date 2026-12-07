from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
from typing import Any

import numpy as np
import torch


def utc_now_iso() -> str:
    """Return the current UTC time as a whole-second ISO-8601 string ending in Z.

    Returns:
        UTC timestamp used on outgoing update payloads.
    """
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def ensure_directory(path: Path) -> Path:
    """Create a directory and its parents, then return the original Path.

    Args:
        path: Output directory requested by a caller.
    Returns:
        The same path, ready for writing.
    """
    path.mkdir(parents=True, exist_ok=True)
    return path


def stable_json_bytes(payload: Any) -> bytes:
    """Encode JSON with stable key ordering and compact UTF-8 formatting.

    Args:
        payload: JSON-compatible value.
    Returns:
        Deterministic bytes used by serialization and payload hashing.
    """
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def sha256_hex(data: bytes) -> str:
    """Compute a lowercase SHA-256 hexadecimal digest for the supplied bytes.

    Args:
        data: Canonical payload bytes or other content to fingerprint.
    Returns:
        Hex digest consumed by update integrity checks.
    """
    return hashlib.sha256(data).hexdigest()


def derive_seed(*parts: object) -> int:
    """Derive a deterministic integer seed from stable, ordered identity parts.

    Args:
        parts: Values such as client, round, and model version.
    Returns:
        Unsigned integer derived from the first eight SHA-256 bytes.
    Flow:
        Used for reproducible DP noise and update masks.
    """
    raw = "|".join(str(part) for part in parts).encode("utf-8")
    return int.from_bytes(hashlib.sha256(raw).digest()[:8], byteorder="big", signed=False)


def set_deterministic_seed(seed: int) -> None:
    """Seed NumPy and PyTorch CPU/CUDA generators for repeatable client training.

    Args:
        seed: Random seed from ClientConfig.
    Flow:
        Called before preprocessing/model initialization in the client workflow.
    """
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def flatten_state_dict(state_dict: dict[str, torch.Tensor]) -> np.ndarray:
    """Concatenate sorted state tensors as a CPU float32 parameter vector.

    Args:
        state_dict: PyTorch model state mapping.
    Returns:
        Stable flattened vector; an empty float32 array for an empty mapping.
    Flow:
        Used to serialize global/local model parameters and compute updates.
    """
    ordered = []
    for key in sorted(state_dict):
        ordered.append(state_dict[key].detach().cpu().to(dtype=torch.float32).reshape(-1).numpy())
    return np.concatenate(ordered) if ordered else np.asarray([], dtype=np.float32)
