from __future__ import annotations

import os


def validate_server_response(response):
    """Check that a response exists and, when available, decodes to a mapping.

    Args:
        response: Response-like object returned from an HTTP call.

    Returns:
        Boolean validity result; JSON decoding exceptions are treated as false.
    """
    if response is None:
        return False
    data = getattr(response, "json", None)
    if callable(data):
        try:
            return isinstance(data(), dict)
        except Exception:
            return False
    return True


def ensure_no_patient_data(payload):
    """Reject payload mappings containing known patient-field names recursively.

    Args:
        payload: Candidate outbound mapping supplied to the server client.

    Returns:
        True when no forbidden key is found; non-dictionaries pass through.
        ``ServerClient.submit_update`` uses false to block transmission.
    """
    if not isinstance(payload, dict):
        return True
    forbidden = {
        "patient_id",
        "name",
        "age",
        "glucose",
        "blood_pressure",
        "bmi",
        "insulin",
        "pregnancies",
        "outcome",
    }
    def walk(value):
        """Search nested mappings/lists for a forbidden patient field."""
        if isinstance(value, dict):
            for key, child in value.items():
                if str(key).lower() in forbidden:
                    return False
                if not walk(child):
                    return False
        elif isinstance(value, list):
            for child in value:
                if not walk(child):
                    return False
        return True
    return walk(payload)


__all__ = ["validate_server_response", "ensure_no_patient_data"]
