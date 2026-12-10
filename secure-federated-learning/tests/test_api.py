from __future__ import annotations

from dataclasses import replace

import numpy as np
import pytest
from fastapi import HTTPException, Request
from fastapi.testclient import TestClient

from server.config import settings
from server.dependencies import get_coordinator
from server.main import app
from server.checkpointing.checkpoint_manager import CheckpointManager
from server.security.request_identity import (
    get_authenticated_admin,
    get_authenticated_hospital,
    require_local_demo_admin,
)


def override_hospital_identity(request: Request) -> str:
    client_id = request.headers.get("X-Test-Client-ID")
    if client_id not in {
        "hospital_01",
        "hospital_02",
        "hospital_03",
    }:
        raise HTTPException(status_code=401, detail="Test identity missing.")
    return client_id


def override_admin_identity(request: Request) -> str:
    if request.headers.get("X-Test-Admin") != "true":
        raise HTTPException(status_code=403, detail="Test admin identity missing.")
    return "admin"


@pytest.fixture
def client(tmp_path, monkeypatch):
    test_settings = replace(
        settings,
        checkpoint_dir=tmp_path / "checkpoints",
    )
    monkeypatch.setattr(
        "server.core.coordinator.settings",
        test_settings,
    )

    get_coordinator.cache_clear()
    app.dependency_overrides.clear()
    app.dependency_overrides[get_authenticated_hospital] = override_hospital_identity
    app.dependency_overrides[get_authenticated_admin] = override_admin_identity

    with TestClient(app) as test_client:
        test_client.headers.update({
            "X-Test-Client-ID": "hospital_01",
            "X-Test-Admin": "true",
        })
        yield test_client

    app.dependency_overrides.clear()
    get_coordinator.cache_clear()


def test_health_endpoint(client):
    response = client.get("/health")
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "healthy"


@pytest.mark.parametrize(
    "origin",
    [
        "http://localhost:8080",
        "http://localhost:3002",
        "http://localhost:4173",
        "http://127.0.0.1:8080",
        "http://127.0.0.1:3002",
        "http://127.0.0.1:4173",
    ],
)
def test_local_hospital_portal_origins_can_read_api(client, origin):
    response = client.get("/health", headers={"Origin": origin})
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin


def test_unlisted_origin_cannot_read_api(client):
    response = client.get("/health", headers={"Origin": "http://example.invalid"})
    assert response.status_code == 200
    assert "access-control-allow-origin" not in response.headers


@pytest.mark.parametrize(
    "origin",
    [
        "http://localhost:8080",
        "http://localhost:3002",
        "http://localhost:4173",
        "http://localhost:8443",
        "http://127.0.0.1:8080",
        "http://127.0.0.1:3002",
        "http://127.0.0.1:4173",
        "http://127.0.0.1:8443",
    ],
)
def test_local_demo_controls_accept_configured_loopback_origins(monkeypatch, origin):
    from starlette.requests import Request

    monkeypatch.setattr(
        "server.security.request_identity.settings",
        replace(settings, local_demo_admin_enabled=True),
    )
    request = Request({
        "type": "http",
        "headers": [(b"origin", origin.encode())],
        "client": ("127.0.0.1", 50000),
    })

    require_local_demo_admin(request)


def test_local_demo_controls_reject_unconfigured_origin(monkeypatch):
    from fastapi import HTTPException
    from starlette.requests import Request

    monkeypatch.setattr(
        "server.security.request_identity.settings",
        replace(settings, local_demo_admin_enabled=True),
    )
    request = Request({
        "type": "http",
        "headers": [(b"origin", b"http://example.invalid:4173")],
        "client": ("127.0.0.1", 50000),
    })

    with pytest.raises(HTTPException) as error:
        require_local_demo_admin(request)
    assert error.value.status_code == 403


def test_local_demo_controls_reject_non_loopback_peer(monkeypatch):
    from fastapi import HTTPException
    from starlette.requests import Request

    monkeypatch.setattr(
        "server.security.request_identity.settings",
        replace(settings, local_demo_admin_enabled=True),
    )
    request = Request({
        "type": "http",
        "headers": [(b"origin", b"http://localhost:4173")],
        "client": ("192.0.2.10", 50000),
    })

    with pytest.raises(HTTPException) as error:
        require_local_demo_admin(request)
    assert error.value.status_code == 403


def test_diabetes_prediction_uses_global_model_and_does_not_store_input(client):
    def allow_local_demo_admin(request: Request) -> None:
        return None

    app.dependency_overrides[require_local_demo_admin] = allow_local_demo_admin
    coordinator = get_coordinator()
    coordinator.state.current_round = 1
    coordinator.round_manager.complete_round(1)
    response = client.post("/training/predict", json={
        "pregnancies": 2,
        "glucose": 120,
        "blood_pressure": 70,
        "skin_thickness": 25,
        "insulin": 80,
        "bmi": 28.5,
        "diabetes_pedigree_function": 0.4,
        "age": 35,
    })

    assert response.status_code == 200, response.text
    result = response.json()
    assert result["prediction"] in {0, 1}
    assert result["label"] == ("Positive" if result["prediction"] else "Negative")
    assert 0 <= result["probability"] <= 1
    assert result["model_version"] >= 1
    assert result["stored"] is False

    invalid = client.post("/training/predict", json={
        "pregnancies": 2,
        "glucose": 401,
        "blood_pressure": 70,
        "skin_thickness": 25,
        "insulin": 80,
        "bmi": 28.5,
        "diabetes_pedigree_function": 0.4,
        "age": 35,
    })
    assert invalid.status_code == 422


def test_diabetes_prediction_requires_a_completed_federated_model(client):
    def allow_local_demo_admin(request: Request) -> None:
        return None

    app.dependency_overrides[require_local_demo_admin] = allow_local_demo_admin
    response = client.post("/training/predict", json={
        "pregnancies": 2,
        "glucose": 120,
        "blood_pressure": 70,
        "skin_thickness": 25,
        "insulin": 80,
        "bmi": 28.5,
        "diabetes_pedigree_function": 0.4,
        "age": 35,
    })

    assert response.status_code == 409
    assert "Complete a federated round first" in response.json()["detail"]


def test_local_dashboard_saves_current_global_model_checkpoint(client, tmp_path):
    def allow_local_demo_admin(request: Request) -> None:
        return None

    app.dependency_overrides[require_local_demo_admin] = allow_local_demo_admin
    coordinator = get_coordinator()
    coordinator.state.current_round = 9
    coordinator.model_version = 13
    coordinator.checkpoint_manager.save_checkpoint(
        9,
        coordinator.model,
        {
            "model_version": 13,
            "client_participation": ["hospital_01", "hospital_02", "hospital_03"],
            "metrics": {"accuracy": 0.79},
        },
    )

    response = client.post("/training/local/save-checkpoint")

    assert response.status_code == 200, response.text
    result = response.json()
    assert result["status"] == "saved"
    assert result["round_id"] == 9
    assert result["model_version"] == 13
    assert result["model_digest"] == coordinator._model_digest()

    checkpoint_dir = tmp_path / "checkpoints" / "round_009"
    saved_model, metadata = coordinator.checkpoint_manager.load_checkpoint(9)
    assert (checkpoint_dir / "global_model.pt").is_file()
    assert metadata["checkpoint_type"] == "manual"
    assert metadata["model_digest"] == result["model_digest"]
    assert metadata["client_participation"] == [
        "hospital_01",
        "hospital_02",
        "hospital_03",
    ]
    assert metadata["metrics"] == {"accuracy": 0.79}
    for name, tensor in coordinator.model.state_dict().items():
        assert np.array_equal(tensor.numpy(), saved_model.state_dict()[name].numpy())

    status = client.get("/training/status").json()
    assert status["checkpoint_saved"] is True
    assert status["checkpoint_type"] == "manual"
    assert status["round_status"] == "COMPLETED"
    assert status["training_progress"]["submitted_updates"] == 3


@pytest.mark.parametrize(
    ("model_version", "round_id", "running", "detail"),
    [
        (1, 0, False, "No aggregated global model"),
        (13, 9, True, "training round is active"),
    ],
)
def test_local_dashboard_rejects_unavailable_checkpoint_state(
    client,
    model_version,
    round_id,
    running,
    detail,
):
    def allow_local_demo_admin(request: Request) -> None:
        return None

    app.dependency_overrides[require_local_demo_admin] = allow_local_demo_admin
    coordinator = get_coordinator()
    coordinator.model_version = model_version
    coordinator.state.current_round = round_id
    coordinator.state.running = running

    response = client.post("/training/local/save-checkpoint")

    assert response.status_code == 409
    assert detail in response.json()["detail"]


def test_frontend_assets_served(client):
    index_response = client.get("/")
    assert index_response.status_code == 200
    assert "SECURE FL HEALTHCARE" in index_response.text

    js_response = client.get("/app.js")
    assert js_response.status_code == 200
    assert "SECURE FEDERATED LEARNING" in js_response.text

    status_response = client.get("/server-status")
    assert status_response.status_code == 200
    assert "Server Status: ONLINE" in status_response.text


def test_auth_register_and_monitoring(client):
    response = client.post(
        "/auth/register",
        json={
            "client_id": "hospital_01",
            "certificate_identity": "hospital_01",
        },
    )
    assert response.status_code == 200

    status_response = client.get("/training/status")
    assert status_response.status_code == 200

    privacy_response = client.get("/monitoring/privacy")
    assert privacy_response.status_code == 200


def test_heartbeat_accepts_round_context(client):
    registration = client.post(
        "/auth/register",
        json={
            "client_id": "hospital_01",
            "certificate_identity": "hospital_01",
        },
    )
    assert registration.status_code == 200

    response = client.post(
        "/auth/heartbeat",
        json={
            "client_id": "hospital_01",
            "certificate_identity": "hospital_01",
            "round_id": 4,
            "status": "TRAINING",
        },
    )

    assert response.status_code == 200
    assert response.json()["round_id"] == 0


def test_update_submission_and_round_completion(client):
    coordinator = get_coordinator()
    start = client.post("/training/admin/start-round")
    assert start.status_code == 200
    round_id = start.json()["round_id"]

    model = client.get(
        "/training/model", params={"client_id": "hospital_01"}
    ).json()
    initial = np.asarray(model["model_vector"], dtype=np.float32)
    assert initial.size == 433

    # Two clients are required by the default quorum.
    for client_id, num_samples, delta in [
        ("hospital_01", 10, 0.01),
        ("hospital_02", 30, 0.02),
    ]:
        update = {
            "client_id": client_id,
            "round_id": round_id,
            "model_version": model["model_version"],
            "num_samples": num_samples,
            "update_hash": f"test-update-{client_id}-123",
            "protected_update": (initial + delta).tolist(),
            "reference_model": initial.tolist(),
            "timestamp": "2026-10-21T00:00:00Z",
        }
        response = client.post(
            "/training/update",
            json=update,
            headers={"X-Test-Client-ID": client_id},
        )
        assert response.status_code == 200
        assert response.json()["accepted"] is True, response.json()

    before_version = coordinator.model_version
    complete_response = client.post(
        "/training/complete",
        json={"client_id": "hospital_01", "round_id": round_id},
    )
    assert complete_response.status_code == 200
    completed = complete_response.json()
    assert completed["status"] == "completed", completed
    assert coordinator.model_version == before_version + 1
    assert completed["metrics"]["available"] is False


def test_rejects_wrong_vector_size(client):
    client.post("/training/admin/start-round")
    model = client.get(
        "/training/model", params={"client_id": "hospital_01"}
    ).json()

    update = {
        "client_id": "hospital_01",
        "round_id": model["round_id"],
        "model_version": model["model_version"],
        "num_samples": 10,
        "update_hash": "wrong-vector-size-test",
        "protected_update": [0.1] * 8,
        "reference_model": model["model_vector"],
        "timestamp": "2026-10-21T00:00:00Z",
    }
    response = client.post("/training/update", json=update)
    assert response.status_code == 200
    assert response.json()["accepted"] is False
    assert "Expected 433 model values" in response.json()["reason"]


def test_rejects_inactive_round(client):
    client.post("/training/admin/start-round")
    client.post("/training/admin/stop-round")
    model = client.get(
        "/training/model", params={"client_id": "hospital_01"}
    ).json()
    update = {
        "client_id": "hospital_01",
        "round_id": model["round_id"],
        "model_version": model["model_version"],
        "num_samples": 10,
        "update_hash": "inactive-round-test",
        "protected_update": model["model_vector"],
        "reference_model": model["model_vector"],
        "timestamp": "2026-10-21T00:00:00Z",
    }
    response = client.post("/training/update", json=update)
    assert response.status_code == 200, response.text
    assert response.json()["accepted"] is False, response.json()
    assert "not active" in response.json()["reason"]


def test_rejects_stale_model_version(client):
    client.post("/training/admin/start-round")
    coordinator = get_coordinator()
    coordinator.model_version = 2
    coordinator.state.model_version = 2
    model = client.get(
        "/training/model", params={"client_id": "hospital_01"}
    ).json()
    update = {
        "client_id": "hospital_01",
        "round_id": model["round_id"],
        "model_version": 1,
        "num_samples": 10,
        "update_hash": "stale-model-version-test",
        "protected_update": model["model_vector"],
        "reference_model": model["model_vector"],
        "timestamp": "2026-10-21T00:00:00Z",
    }
    response = client.post("/training/update", json=update)
    assert response.status_code == 200, response.text
    assert response.json()["accepted"] is False, response.json()
    assert "model version" in response.json()["reason"]


def test_rejects_duplicate_client_submission(client):
    client.post("/training/admin/start-round")
    model = client.get(
        "/training/model", params={"client_id": "hospital_01"}
    ).json()
    update = {
        "client_id": "hospital_01",
        "round_id": model["round_id"],
        "model_version": model["model_version"],
        "num_samples": 10,
        "update_hash": "duplicate-submission-test",
        "protected_update": (
            np.asarray(model["model_vector"], dtype=np.float32) + 0.01
        ).tolist(),
        "reference_model": model["model_vector"],
        "timestamp": "2026-10-21T00:00:00Z",
    }
    first = client.post("/training/update", json=update).json()
    second = client.post("/training/update", json=update).json()

    assert first["accepted"] is True, first
    assert second["accepted"] is False, second
    assert "already submitted" in second["reason"]


def test_rejects_mismatched_reference_model(client):
    client.post("/training/admin/start-round")
    model = client.get(
        "/training/model",
        params={"client_id": "hospital_02"},
        headers={"X-Test-Client-ID": "hospital_02"},
    ).json()
    reference = np.asarray(model["model_vector"], dtype=np.float32)
    reference[0] += 10.0

    update = {
        "client_id": "hospital_02",
        "round_id": model["round_id"],
        "model_version": model["model_version"],
        "num_samples": 10,
        "update_hash": "reference-mismatch-test",
        "protected_update": model["model_vector"],
        "reference_model": reference.tolist(),
        "timestamp": "2026-10-21T00:00:00Z",
    }
    response = client.post(
        "/training/update",
        json=update,
        headers={"X-Test-Client-ID": "hospital_02"},
    )
    assert response.status_code == 200
    assert response.json()["accepted"] is False
    assert "reference model" in response.json()["reason"]


def test_rejects_hospital_identity_mismatch(client):
    response = client.post(
        "/auth/register",
        json={
            "client_id": "hospital_02",
            "certificate_identity": "hospital_02",
        },
    )
    assert response.status_code == 403


def test_rejects_hospital_access_to_admin_endpoint(client):
    response = client.post(
        "/training/admin/start-round",
        headers={"X-Test-Admin": "false"},
    )
    assert response.status_code == 403


def test_registration_ignores_spoofed_certificate_identity(client):
    response = client.post(
        "/auth/register",
        json={
            "client_id": "hospital_01",
            "certificate_identity": "hospital_02",
        },
    )
    assert response.status_code == 200
    assert response.json()["client_id"] == "hospital_01"
    assert response.json()["certificate_identity"] == "hospital_01"
