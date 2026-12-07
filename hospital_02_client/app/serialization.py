from __future__ import annotations

from typing import Any

import numpy as np

from .utils import sha256_hex, stable_json_bytes


def _json_ready(value: Any) -> Any:
    """Recursively convert NumPy containers/scalars into JSON-compatible values."""
    if isinstance(value, np.ndarray):
        return value.astype(np.float32).ravel().tolist()
    if isinstance(value, dict):
        return {key: _json_ready(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_json_ready(item) for item in value]
    if isinstance(value, tuple):
        return [_json_ready(item) for item in value]
    if isinstance(value, (np.floating, np.integer)):
        return value.item()
    return value


def canonical_payload_bytes(payload: dict[str, Any]) -> bytes:
    """Normalize and deterministically encode a payload as UTF-8 JSON bytes.

    Args:
        payload: Update or metadata dictionary to serialize.
    Returns:
        Stable sorted-key bytes from stable_json_bytes.
    Flow:
        Used by hashing and string serialization so equivalent payloads have identical encoding.
    """
    return stable_json_bytes(_json_ready(payload))


def compute_update_hash(payload: dict[str, Any]) -> str:
    """Return a SHA-256 digest of a canonicalized update payload.

    Args:
        payload: JSON-compatible update body, typically excluding its hash field.
    Returns:
        Lowercase hexadecimal digest used for update integrity metadata.
    Flow:
        Called while building the submission request in Hospital2Client.
    """
    return sha256_hex(canonical_payload_bytes(payload))


def serialize_payload(payload: dict[str, Any]) -> str:
    """Encode a normalized payload as a deterministic UTF-8 JSON string."""
    return canonical_payload_bytes(payload).decode("utf-8")


def deserialize_payload(serialized: str) -> dict[str, Any]:
    """Parse a previously serialized JSON payload into a dictionary.

    Args:
        serialized: JSON string produced by serialize_payload or another compatible sender.
    Returns:
        Decoded payload mapping.
    """
    import json

    return json.loads(serialized)
