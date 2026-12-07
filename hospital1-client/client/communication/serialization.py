from __future__ import annotations

import json
from typing import Any


def serialize_update(payload: dict) -> str:
    """Encode an update dictionary as stable compact JSON for hashing/transport.

    Args:
        payload: JSON-serializable update data produced by protocol helpers.

    Returns:
        Sorted-key, compact JSON text consumed by transport or digest code.
    """
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def deserialize_update(serialized: str) -> dict:
    """Decode JSON update text back to its Python dictionary representation.

    Args:
        serialized: JSON text previously produced or received by the client.

    Returns:
        The decoded object; malformed JSON propagates ``json.loads`` errors.
    """
    return json.loads(serialized)


def safe_payload(payload: dict) -> dict:
    """Recursively convert payload values to JSON-safe primitives.

    Args:
        payload: Dictionary prepared by a caller for logging or serialization.

    Returns:
        A new dictionary with nested dictionaries and dictionary elements in lists
        sanitized, primitives preserved, and other direct values stringified.
        Non-dictionary list elements are copied as-is; callers may serialize result.
    """
    sanitized = {}
    for key, value in payload.items():
        if isinstance(value, dict):
            sanitized[key] = safe_payload(value)
        elif isinstance(value, list):
            sanitized[key] = [safe_payload(v) if isinstance(v, dict) else v for v in value]
        elif isinstance(value, (str, int, float, bool)) or value is None:
            sanitized[key] = value
        else:
            sanitized[key] = str(value)
    return sanitized


__all__ = ["serialize_update", "deserialize_update", "safe_payload"]
