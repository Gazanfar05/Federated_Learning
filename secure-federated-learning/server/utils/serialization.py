from __future__ import annotations

import json
from typing import Any


def json_safe_dump(payload: Any) -> str:
    """Encode caller-provided JSON-compatible data deterministically as compact JSON."""
    return json.dumps(payload, sort_keys=True, separators=(",", ":"))
