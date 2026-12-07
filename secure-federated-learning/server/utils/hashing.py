from __future__ import annotations

import hashlib
from typing import Any


def stable_hash(payload: Any) -> str:
    """Hash the stable ``repr`` encoding of an input payload with SHA-256.

    Update or model metadata comes from the caller; the digest can be stored as
    an integrity identifier in the next protocol or logging step.
    """
    serialized = repr(payload).encode("utf-8")
    return hashlib.sha256(serialized).hexdigest()
