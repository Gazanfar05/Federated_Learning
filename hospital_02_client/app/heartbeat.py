from __future__ import annotations

import threading
from typing import Callable


class HeartbeatWorker:
    """Run a supplied status callback and heartbeat sender periodically on a daemon thread."""

    def __init__(self, interval_seconds: int, send_heartbeat: Callable[[str], object]) -> None:
        """Store the polling interval and callback used for each heartbeat.

        Args:
            interval_seconds: Delay between attempts from ClientConfig.
            send_heartbeat: Typically HospitalAPI.heartbeat, receiving a state string.
        Flow:
            Hospital2Client starts and stops this worker around its polling loop.
        """
        self.interval_seconds = interval_seconds
        self.send_heartbeat = send_heartbeat
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self, status_provider: Callable[[], str]) -> None:
        """Start the heartbeat thread once, using a callback to read current client state.

        Args:
            status_provider: Callable returning a state string at send time.
        Flow:
            The worker loop calls the provider and sender, suppresses send exceptions, then waits
            interruptibly until the next interval or stop request.
        """
        if self._thread and self._thread.is_alive():
            return

        def _loop() -> None:
            """Send heartbeats until the stop event is set."""
            while not self._stop_event.is_set():
                try:
                    self.send_heartbeat(status_provider())
                except Exception:
                    pass
                self._stop_event.wait(self.interval_seconds)

        self._stop_event.clear()
        self._thread = threading.Thread(target=_loop, daemon=True)
        self._thread.start()

    def stop(self) -> None:
        """Request worker shutdown and wait up to one second for its thread to exit.

        Flow:
            Called by Hospital2Client.stop_heartbeat during normal shutdown.
        """
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=1.0)
