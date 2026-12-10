from __future__ import annotations

from fastapi import APIRouter

from server.config import settings
from server.dependencies import get_coordinator
from server.services.openfl_monitor import OpenFLMonitor
from server.services.openfl_metrics import OpenFLMetrics
from server.services.openfl_events import OpenFLEvents

router = APIRouter(prefix="/monitoring")


@router.get("/clients")
async def clients() -> dict:
    """Return registered-client status collected by the coordinator."""
    coordinator = get_coordinator()
    return {"clients": coordinator.monitoring_clients()}


@router.get("/round")
async def round_status() -> dict:
    """Return participant and submission status for the current training round."""
    coordinator = get_coordinator()
    return coordinator.monitoring_round()


@router.get("/metrics")
async def metrics() -> dict:
    """Return the latest locally stored training metrics."""
    coordinator = get_coordinator()
    return coordinator.monitoring_metrics()


@router.get("/events")
async def events(client_id: str | None = None) -> dict:
    """Return sourced round/update/evaluation events for the dashboard timelines."""
    return {"events": get_coordinator().monitoring_events(client_id)}


@router.get("/updates")
async def updates(client_id: str | None = None) -> dict:
    """Return sanitized accepted/rejected update metadata for review dashboards."""
    return {"updates": get_coordinator().monitoring_updates(client_id)}


@router.get("/privacy")
async def privacy() -> dict:
    """Return the privacy accountant's latest round metrics."""
    coordinator = get_coordinator()
    return coordinator.monitoring_privacy()


@router.get("/anomalies")
async def anomalies() -> dict:
    """Return anomaly decisions accumulated by the coordinator."""
    coordinator = get_coordinator()
    return {"anomalies": coordinator.monitoring_anomalies()}


@router.get("/openfl")
async def openfl_status() -> dict:
    """Inspect configured OpenFL workspace artifacts and return their status."""
    return OpenFLMonitor(settings.openfl_workspace_dir).inspect()


@router.get("/openfl/metrics")
async def openfl_metrics() -> dict:
    """Read verified scalar metrics from the configured OpenFL workspace."""
    return OpenFLMetrics(settings.openfl_workspace_dir).inspect()


@router.get("/openfl/events")
async def openfl_events() -> dict:
    """Read and normalize events from the configured OpenFL JSONL source."""
    return OpenFLEvents(
        settings.openfl_workspace_dir,
        settings.openfl_event_log_file,
    ).inspect()
