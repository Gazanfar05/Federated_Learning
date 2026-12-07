"""OpenFL 1.9 component wrappers that inject lifecycle event capture."""

from __future__ import annotations

from typing import Any

from openfl.callbacks import Callback
from openfl.component.aggregator import Aggregator
from openfl.component.collaborator import Collaborator

from src.openfl_event_callback import OpenFLLifecycleCallback


def _callback_list(callbacks: Any) -> list[Callback]:
    """Normalize OpenFL's optional callback setting for the component wrappers.

    Accepts the configured single callback, list, or ``None`` and returns a fresh
    list; wrapper constructors append lifecycle capture before calling OpenFL.
    """
    if callbacks is None:
        return []
    if isinstance(callbacks, list):
        return list(callbacks)
    if isinstance(callbacks, Callback):
        return [callbacks]
    raise TypeError("callbacks must be a Callback, list, or None")


class EventAggregator(Aggregator):
    """Aggregator wrapper preserving configured callbacks and adding capture."""

    def __init__(
        self,
        *args: Any,
        callbacks: Any = None,
        workspace_dir: Any = None,
        event_log_file: str | None = None,
        **kwargs: Any,
    ) -> None:
        """Initialize the configured aggregator with lifecycle event capture.

        OpenFL plan settings and constructor arguments provide the component and
        callback options; the added callback records aggregator/round events for
        the workspace monitoring log.
        """
        callback_list = _callback_list(callbacks)
        callback_list.append(
            OpenFLLifecycleCallback(
                role="aggregator",
                workspace_dir=workspace_dir,
                event_log_file=event_log_file,
            )
        )
        super().__init__(*args, callbacks=callback_list, **kwargs)


class EventCollaborator(Collaborator):
    """Collaborator wrapper preserving configured callbacks and adding capture."""

    def __init__(
        self,
        *args: Any,
        callbacks: Any = None,
        workspace_dir: Any = None,
        event_log_file: str | None = None,
        **kwargs: Any,
    ) -> None:
        """Initialize a collaborator and attach identity-scoped event capture.

        OpenFL supplies the collaborator name and plan options; the resolved
        identity and workspace log path are passed to the lifecycle callback,
        then the base collaborator handles federation tasks.
        """
        collaborator_id = kwargs.get("collaborator_name")
        if collaborator_id is None and args:
            collaborator_id = args[0]
        callback_list = _callback_list(callbacks)
        callback_list.append(
            OpenFLLifecycleCallback(
                role="collaborator",
                collaborator_id=collaborator_id,
                workspace_dir=workspace_dir,
                event_log_file=event_log_file,
            )
        )
        super().__init__(*args, callbacks=callback_list, **kwargs)
