from __future__ import annotations

import time

from client.api.authentication import heartbeat


def periodic_heartbeat(client_id: str, round_id: int, interval_seconds: int = 10, stop_event=None):
    """Send heartbeats on a fixed interval until the optional stop event is set.

    Args:
        client_id: Client identifier passed to the authentication endpoint.
        round_id: Active round identifier included in each heartbeat.
        interval_seconds: Delay between requests.
        stop_event: Optional threading-style event whose ``is_set`` ends the loop.

    Returns:
        None; failures are printed and the loop continues until stopped.

    Called by: Available to client orchestration; each iteration calls
    ``client.api.authentication.heartbeat``.
    """
    while stop_event is None or not stop_event.is_set():
        result = heartbeat(client_id=client_id, round_id=round_id, status="active")
        if not result.get("ok"):
            print(f"Heartbeat failed: {result.get('error')}")
        time.sleep(interval_seconds)


__all__ = ["periodic_heartbeat"]
