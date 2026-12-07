from __future__ import annotations

import hashlib
import json


def sha256_hex(data):
    """Return a SHA-256 hex digest of canonical JSON data or stringified input.

    Args:
        data: Payload or value to identify; mappings/sequences are encoded as
            sorted compact JSON, while other values use their string form.

    Returns:
        Lowercase hexadecimal digest for integrity/identity checks.
    """
    if isinstance(data, (dict, list, tuple)):
        payload = json.dumps(data, sort_keys=True, separators=(",", ":")).encode("utf-8")
    else:
        payload = str(data).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


__all__ = ["sha256_hex"]
