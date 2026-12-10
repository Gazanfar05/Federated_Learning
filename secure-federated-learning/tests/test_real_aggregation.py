from __future__ import annotations

import numpy as np
import pytest
import torch

from server.checkpointing.checkpoint_manager import CheckpointManager
from server.core.coordinator import FederatedCoordinator
from server.federated.robust_aggregation import robust_aggregate
from server.models.diabetes_model import DiabetesMLP


def make_coordinator(tmp_path):
    coordinator = FederatedCoordinator()
    coordinator.checkpoint_manager = CheckpointManager(tmp_path / "checkpoints")
    return coordinator


def test_rejects_wrong_vector_size(tmp_path):
    coordinator = make_coordinator(tmp_path)
    with pytest.raises(ValueError, match="Expected 433 model values"):
        coordinator._vector_to_state_dict(np.zeros(8, dtype=np.float32))


def test_fedavg_uses_submitted_client_models(tmp_path):
    coordinator = make_coordinator(tmp_path)
    initial = coordinator._model_vector().copy()
    version = coordinator.model_version

    coordinator.start_round()
    round_id = coordinator.state.current_round

    first = initial + np.float32(0.01)
    second = initial + np.float32(0.02)

    common = {
        "round_id": round_id,
        "model_version": version,
        "update_hash": "sha256-test-update",
        "timestamp": "2026-10-21T00:00:00Z",
        "reference_model": initial.tolist(),
    }

    result1 = coordinator.submit_update({
        **common,
        "client_id": "hospital_01",
        "num_samples": 10,
        "protected_update": first.tolist(),
    })
    result2 = coordinator.submit_update({
        **common,
        "client_id": "hospital_02",
        "num_samples": 30,
        "protected_update": second.tolist(),
    })

    assert result1["accepted"] is True, result1
    assert result2["accepted"] is True, result2

    completed = coordinator.complete_round("hospital_01", round_id)
    assert completed["status"] == "completed", completed

    expected = (10 * first + 30 * second) / 40
    actual = coordinator._model_vector()

    np.testing.assert_allclose(actual, expected, rtol=1e-5, atol=1e-6)
    assert not np.allclose(actual, initial)
    assert coordinator.model_version == version + 1
    assert completed["metrics"]["available"] is False


def test_rejects_duplicate_client_submission(tmp_path):
    coordinator = make_coordinator(tmp_path)
    initial = coordinator._model_vector()
    coordinator.start_round()
    round_id = coordinator.state.current_round

    payload = {
        "client_id": "hospital_01",
        "round_id": round_id,
        "model_version": coordinator.model_version,
        "num_samples": 10,
        "update_hash": "sha256-duplicate-test",
        "protected_update": (initial + 0.01).tolist(),
        "reference_model": initial.tolist(),
    }

    assert coordinator.submit_update(payload)["accepted"] is True
    duplicate = coordinator.submit_update(payload)
    assert duplicate["accepted"] is False
    assert "already submitted" in duplicate["reason"]


def test_all_flagged_updates_leave_global_model_unchanged():
    global_model = DiabetesMLP()
    client_model = DiabetesMLP()

    with torch.no_grad():
        for parameter in client_model.parameters():
            parameter.fill_(9.0)

    before = {
        key: value.clone()
        for key, value in global_model.state_dict().items()
    }

    result, accepted = robust_aggregate(
        global_model,
        [client_model],
        [10],
        [1.0],
        threshold=0.8,
    )

    assert accepted == []
    for key, value in result.state_dict().items():
        torch.testing.assert_close(value, before[key])


def test_rejects_mismatched_aggregation_inputs():
    model = DiabetesMLP()
    with pytest.raises(ValueError, match="equal lengths"):
        robust_aggregate(model, [model], [10], [], threshold=0.8)


def test_local_demo_requires_all_three_recent_client_heartbeats(tmp_path):
    coordinator = make_coordinator(tmp_path)

    with pytest.raises(ValueError, match="All three hospital clients must be connected"):
        coordinator.start_round(require_all_clients=True)

    for client_id in ("hospital_01", "hospital_02", "hospital_03"):
        assert coordinator.authenticate_client(client_id, client_id)

    started = coordinator.start_round(require_all_clients=True)
    assert started["status"] == "started"
    assert started["expected_clients"] == ["hospital_01", "hospital_02", "hospital_03"]
    assert started["training_job_id"]
    status = coordinator.get_training_status()
    assert status["training_job_id"] == started["training_job_id"]
    assert status["training_progress"]["required_updates"] == 3


def test_hospital_evaluations_produce_weighted_central_metric(tmp_path):
    coordinator = make_coordinator(tmp_path)
    initial = coordinator._model_vector()
    coordinator.start_round()
    round_id = coordinator.state.current_round

    for index, client_id in enumerate(("hospital_01", "hospital_02", "hospital_03")):
        result = coordinator.submit_update({
            "client_id": client_id,
            "round_id": round_id,
            "model_version": coordinator.model_version,
            "num_samples": 10 + index,
            "update_hash": f"sha256-{client_id}-evaluation-test",
            "protected_update": (initial + (index + 1) * 0.01).tolist(),
            "reference_model": initial.tolist(),
            "timestamp": "2026-11-07T00:00:00Z",
        })
        assert result["accepted"] is True, result

    assert coordinator.complete_round("hospital_01", round_id)["status"] == "completed"
    model_version = coordinator.model_version
    for client_id, test_samples, accuracy in [
        ("hospital_01", 20, 0.5),
        ("hospital_02", 30, 0.75),
        ("hospital_03", 50, 0.9),
    ]:
        report = coordinator.record_evaluation({
            "client_id": client_id,
            "round_id": round_id,
            "model_version": model_version,
            "test_samples": test_samples,
            "accuracy": accuracy,
            "loss": 0.4,
        })
        assert report["accepted"] is True

    metrics = coordinator.monitoring_metrics()
    assert metrics["central"]["available"] is True
    assert metrics["central"]["accuracy"] == pytest.approx(0.775)
    assert metrics["central"]["test_samples"] == 100
    assert len(metrics["per_hospital"]) == 3


def test_update_review_exposes_metadata_not_model_vectors(tmp_path):
    coordinator = make_coordinator(tmp_path)
    initial = coordinator._model_vector()
    coordinator.start_round()
    result = coordinator.submit_update({
        "client_id": "hospital_01",
        "round_id": coordinator.state.current_round,
        "model_version": coordinator.model_version,
        "num_samples": 10,
        "update_hash": "sha256-review-test",
        "protected_update": (initial + 0.01).tolist(),
        "reference_model": initial.tolist(),
        "timestamp": "2026-11-07T00:00:00Z",
    })

    assert result["accepted"] is True
    review = coordinator.monitoring_updates("hospital_01")[0]
    assert review["status"] == "ACCEPTED"
    assert review["digest_status"] == "Client-submitted; not independently verified"
    assert "protected_update" not in review
    assert "model_vector" not in review


def test_complete_round_passes_actual_anomaly_scores(tmp_path, monkeypatch):
    coordinator = make_coordinator(tmp_path)
    initial = coordinator._model_vector().copy()
    version = coordinator.model_version

    original_aggregate = robust_aggregate
    captured = {}

    def recording_aggregate(
        global_model, client_models, sample_counts, anomaly_scores, threshold
    ):
        captured["anomaly_scores"] = list(anomaly_scores)
        return original_aggregate(
            global_model,
            client_models,
            sample_counts,
            anomaly_scores,
            threshold=threshold,
        )

    monkeypatch.setattr(
        "server.core.coordinator.robust_aggregate",
        recording_aggregate,
    )

    coordinator.start_round()
    round_id = coordinator.state.current_round

    common = {
        "round_id": round_id,
        "model_version": version,
        "update_hash": "sha256-anomaly-regression-test",
        "timestamp": "2026-11-07T00:00:00Z",
        "reference_model": initial.tolist(),
    }

    result1 = coordinator.submit_update({
        **common,
        "client_id": "hospital_01",
        "num_samples": 10,
        "protected_update": (initial + 0.01).tolist(),
    })

    result2 = coordinator.submit_update({
        **common,
        "client_id": "hospital_02",
        "num_samples": 30,
        "protected_update": (initial + 0.02).tolist(),
    })

    assert result1["accepted"] is True, result1
    assert result2["accepted"] is True, result2

    stored_scores = [
        submission.anomaly_score
        for submission in coordinator.round_store.get(round_id).submissions
    ]

    completed = coordinator.complete_round("hospital_01", round_id)

    assert completed["status"] == "completed", completed
    assert captured["anomaly_scores"] == stored_scores
    assert captured["anomaly_scores"] == [
        result1["anomaly_score"],
        result2["anomaly_score"],
    ]
