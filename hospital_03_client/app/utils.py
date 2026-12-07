from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
from typing import Any

import numpy as np
import torch


def utc_now_iso() -> str:
    """Return the current UTC time at whole-second precision for outgoing update metadata."""
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def ensure_directory(path: Path) -> Path:
    """Create the requested directory (including parents) and return its Path for caller chaining."""
    path.mkdir(parents=True, exist_ok=True)
    return path


def stable_json_bytes(payload: Any) -> bytes:
    """Encode JSON with stable key/separator settings so hashes are reproducible across callers."""
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def sha256_hex(data: bytes) -> str:
    """Hash bytes with SHA-256 and return lowercase hexadecimal, used by payload hashing."""
    return hashlib.sha256(data).hexdigest()


def derive_seed(*parts: object) -> int:
    """Derive a deterministic integer seed from identity/context parts for repeatable noise and masks."""
    raw = "|".join(str(part) for part in parts).encode("utf-8")
    return int.from_bytes(hashlib.sha256(raw).digest()[:8], byteorder="big", signed=False)


def set_deterministic_seed(seed: int) -> None:
    """Seed NumPy and Torch (including available CUDA devices) before preprocessing/model operations."""
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def flatten_state_dict(state_dict: dict[str, torch.Tensor]) -> np.ndarray:
    """Concatenate sorted state tensors as CPU float32 values for model vector conversion."""
    ordered = []
    for key in sorted(state_dict):
        ordered.append(state_dict[key].detach().cpu().to(dtype=torch.float32).reshape(-1).numpy())
    return np.concatenate(ordered) if ordered else np.asarray([], dtype=np.float32)
