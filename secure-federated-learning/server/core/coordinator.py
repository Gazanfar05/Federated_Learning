from __future__ import annotations

import hashlib
import json
import uuid
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import torch

from server.config import settings
from server.checkpointing.checkpoint_manager import CheckpointManager
from server.core.client_manager import ClientManager
from server.core.round_manager import RoundManager
from server.core.state_manager import RuntimeState
from server.federated.anomaly_detection import flag_update
from server.federated.robust_aggregation import robust_aggregate
from server.models.diabetes_model import DiabetesMLP
from server.privacy.dp_accountant import DifferentialPrivacyAccountant
from server.storage.metrics_store import MetricsStore
from server.storage.round_store import RoundStore, RoundSubmission


class FederatedCoordinator:
    """Own federation state and route client updates through aggregation/recovery."""

    def __init__(self) -> None:
        """Build the in-memory federation services and restore saved model state.

        Configuration is read from ``server.config``; managers, model,
        accountant, and checkpoint services are initialized here, then known
        clients and the latest checkpoint are loaded for API use.
        """
        self.settings = settings
        self.client_manager = ClientManager()
        self.round_manager = RoundManager()
        self.state = RuntimeState()
        self.metrics_store = MetricsStore()
        self.round_store = RoundStore()
        self.checkpoint_manager = CheckpointManager(self.settings.checkpoint_dir)
        np.random.seed(42)
        torch.manual_seed(42)
        self.model = DiabetesMLP()
        self.model_version = 1
        self.privacy_accountant = DifferentialPrivacyAccountant(
            epsilon_target=self.settings.dp_epsilon_target,
            delta=self.settings.dp_delta,
            clipping_norm=self.settings.dp_clipping_norm,
        )
        self.synced_clients = []
        self.anomaly_log: list[dict] = []
        self.evaluations: dict[int, dict[str, dict]] = {}
        self.update_reviews: dict[str, list[dict]] = {}
        self.audit_events: list[dict] = []
        self._bootstrap_known_clients()
        self._recover_checkpoint_if_present()

    def _bootstrap_known_clients(self) -> None:
        """Load trusted IDs without claiming hospital processes are connected."""
        for client_id in ("hospital_01", "hospital_02", "hospital_03"):
            self.client_manager.register_client(client_id, client_id)
            record = self.client_manager.registry.get(client_id)
            if record is not None:
                record.status = "REGISTERED"
                record.connection_status = "DISCONNECTED"

    def _model_vector(self) -> np.ndarray:
        """Flatten the current model parameters in sorted state-dict key order.

        The model is coordinator-owned; the vector is sent in snapshots and is
        also used to validate updates before aggregation.
        """
        flat = []
        for key in sorted(self.model.state_dict()):
            flat.append(self.model.state_dict()[key].detach().cpu().numpy().ravel())
        return np.concatenate(flat) if flat else np.array([], dtype=np.float32)

    def _model_digest(self) -> str:
        """Return a content digest for the current float32 global model vector."""
        vector = np.asarray(self._model_vector(), dtype="<f4")
        return "sha256:" + hashlib.sha256(vector.tobytes(order="C")).hexdigest()

    def _record_event(self, event_type: str, **details: object) -> None:
        """Append a bounded, sourced coordinator event for portal audit views."""
        self.audit_events.append(
            {
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "event_type": event_type,
                "round_id": self.state.current_round,
                "model_version": self.model_version,
                **details,
            }
        )
        del self.audit_events[:-500]

    def _vector_to_state_dict(self, vector: np.ndarray) -> dict[str, torch.Tensor]:
        """Reshape a client vector to the current model's ordered tensor layout.

        The submitted protected vector is normalized to float32 and checked
        against model size and finiteness; the reconstructed state dict feeds a
        temporary client model during round completion.
        """
        state = self.model.state_dict()
        flat = np.asarray(vector, dtype=np.float32).reshape(-1)
        expected_size = sum(tensor.numel() for tensor in state.values())
        if flat.size != expected_size:
            raise ValueError(
                f"Expected {expected_size} model values, received {flat.size}."
            )
        if not np.isfinite(flat).all():
            raise ValueError("Model vector contains NaN or infinite values.")

        offset = 0
        updated: dict[str, torch.Tensor] = {}
        for key in sorted(state):
            numel = state[key].numel()
            slice_ = flat[offset : offset + numel]
            updated[key] = torch.tensor(slice_.reshape(state[key].shape), dtype=state[key].dtype)
            offset += numel
        return updated

    def register_client(self, client_id: str, certificate_identity: str = "") -> bool:
        """Pass registration identity from the auth route to ClientManager."""
        return self.client_manager.register_client(client_id, certificate_identity)

    def authenticate_client(self, client_id: str, certificate_identity: str = "") -> bool:
        """Validate a heartbeat identity and refresh the known client's status.

        The auth route supplies IDs derived from the request and TLS certificate;
        success updates the registry timestamp and is returned to the route.
        """
        if not self.client_manager.authenticator.validate_client_id(client_id):
            return False
        if not self.client_manager.authenticator.validate_certificate_identity(client_id, certificate_identity):
            return False
        record = self.client_manager.registry.get(client_id)
        if record is None:
            return False
        record.status = "CONNECTED"
        record.connection_status = "CONNECTED"
        record.last_seen = datetime.now(timezone.utc).isoformat()
        return True

    def get_client_status(self) -> list[dict]:
        """Project registered client records to JSON-ready monitoring rows."""
        rows: list[dict] = []
        for client in self.client_manager.list_clients():
            rows.append(
                {
                    "client_id": client.client_id,
                    "certificate_identity": client.certificate_identity,
                    "status": client.status,
                    "last_seen": client.last_seen,
                    "current_round": client.current_round,
                    "submitted_updates": client.submitted_updates,
                    "connection_status": client.connection_status,
                }
            )
        return rows

    def start_round(self, require_all_clients: bool = False) -> dict:
        """Advance the round, activate it, and mark registered clients training.

        Called by the admin route; the returned round/quorum fields go back to
        the dashboard or administrator.
        """
        expected_clients = []
        if require_all_clients:
            now = datetime.now(timezone.utc)
            timeout = self.settings.client_heartbeat_timeout_seconds
            connected = {
                record.client_id
                for record in self.client_manager.list_clients()
                if record.connection_status == "CONNECTED"
                and (
                    now
                    - datetime.fromisoformat(record.last_seen.replace("Z", "+00:00"))
                ).total_seconds()
                <= timeout
            }
            expected_clients = ["hospital_01", "hospital_02", "hospital_03"]
            missing = sorted(set(expected_clients) - connected)
            if missing:
                raise ValueError(
                    "All three hospital clients must be connected before training; "
                    f"not connected: {', '.join(missing)}."
                )

        self.state.current_round += 1
        round_state = self.round_manager.start_round(self.state.current_round)
        round_state.metadata["expected_clients"] = expected_clients
        training_job_id = f"round-{self.state.current_round}-{uuid.uuid4().hex[:8]}"
        round_state.metadata["training_job_id"] = training_job_id
        self.state.running = True
        for record in self.client_manager.list_clients():
            record.current_round = self.state.current_round
            record.status = "TRAINING"
        self._record_event(
            "round_started",
            training_job_id=training_job_id,
            expected_clients=expected_clients or None,
        )
        return {
            "status": "started",
            "round_id": self.state.current_round,
            "training_job_id": training_job_id,
            "expected_clients": expected_clients or None,
            "min_clients": self.settings.min_clients,
            "max_clients": self.settings.max_clients,
        }

    def join_training_round(self, client_id: str, round_id: int) -> dict:
        """Validate and record a hospital's participation in the requested round.

        The training route supplies the certificate-authenticated client ID and
        body round ID; updated round/client records are summarized for the caller.
        """
        if not self.client_manager.authenticator.validate_client_id(client_id):
            raise ValueError(f"Unknown client {client_id}.")
        round_state = self.round_manager.rounds.get(round_id)
        if (
            round_id != self.state.current_round
            or not self.state.running
            or round_state is None
            or round_state.status != "ACTIVE"
        ):
            raise ValueError("The requested training round is not active.")
        self.round_manager.join_round(client_id, round_id)
        record = self.client_manager.registry.get(client_id)
        if record:
            record.current_round = round_id
            record.status = "TRAINING"
        self._record_event("client_joined", client_id=client_id)
        return {"client_id": client_id, "round_id": round_id, "status": "joined"}

    def get_model_snapshot(self, client_id: str) -> dict:
        """Build a client-specific snapshot of current global model metadata/weights.

        The route supplies a client ID, which is checked before flattening the
        current model; the result is serialized to a client by the API layer.
        """
        if not self.client_manager.authenticator.validate_client_id(client_id):
            raise ValueError(f"Unknown client {client_id}.")
        return {
            "client_id": client_id,
            "model_version": self.model_version,
            "round_id": self.state.current_round,
            "architecture": "DiabetesMLP(input_dim=8, hidden_dim=16)",
            "parameter_count": sum(p.numel() for p in self.model.parameters()),
            "model_vector": self._model_vector().tolist(),
            "update_hash": self._model_digest(),
        }

    def submit_update(self, update_payload: dict) -> dict:
        """Validate, screen, and store one client model update.

        The training route passes ``ModelUpdate.model_dump()``; identity,
        round/version, shape, finiteness, and anomaly checks precede storage in
        the round registry, and an acceptance/rejection dictionary returns to
        the client for the next training-flow decision.
        """
        client_id = update_payload["client_id"]
        round_id = int(update_payload["round_id"])

        def reject(reason: str) -> dict:
            """Format a rejection reason for the enclosing update endpoint."""
            self._record_update_review(
                update_payload,
                status="REJECTED",
                reason=reason,
            )
            return {
                "accepted": False,
                "status": "REJECTED",
                "client_id": client_id,
                "reason": reason,
            }

        if not self.client_manager.authenticator.validate_client_id(client_id):
            return reject("Unknown client identity.")

        if int(update_payload["model_version"]) != self.model_version:
            return reject("Submitted model version does not match the current global model.")

        round_state = self.round_manager.rounds.get(round_id)
        if (
            round_id != self.state.current_round
            or not self.state.running
            or round_state is None
            or round_state.status != "ACTIVE"
        ):
            return reject("The requested training round is not active.")

        existing_round = self.round_store.get(round_id)
        if existing_round and any(
            item.client_id == client_id for item in existing_round.submissions
        ):
            return reject("This client has already submitted an update for this round.")

        num_samples = int(update_payload["num_samples"])
        if num_samples < 1:
            return reject("num_samples must be positive.")

        try:
            candidate = np.asarray(
                update_payload["protected_update"], dtype=np.float32
            ).reshape(-1)
        except (TypeError, ValueError):
            return reject("Model update must be a numeric vector.")

        expected_reference = self._model_vector()
        if candidate.size != expected_reference.size:
            return reject(
                f"Expected {expected_reference.size} model values, received {candidate.size}."
            )
        if not np.isfinite(candidate).all():
            return reject("Model update contains NaN or infinite values.")

        reference_payload = update_payload.get("reference_model")
        if reference_payload is not None:
            try:
                reference = np.asarray(reference_payload, dtype=np.float32).reshape(-1)
            except (TypeError, ValueError):
                return reject("Reference model must be a numeric vector.")
            if (
                reference.shape != expected_reference.shape
                or not np.isfinite(reference).all()
                or not np.allclose(
                    reference, expected_reference, rtol=1e-4, atol=1e-5
                )
            ):
                anomaly_score = 1.0
                reason = "Client reference model does not match the current global model."
                self.anomaly_log.append({
                    "client_id": client_id,
                    "round_id": round_id,
                    "anomaly_score": anomaly_score,
                    "decision": "SUSPICIOUS",
                    "reason": reason,
                })
                return reject(reason)

        # Updates are full model vectors, so assess their distance from the
        # global model rather than applying a norm threshold to absolute weights.
        delta_norm = float(np.linalg.norm(candidate - expected_reference))
        anomaly_score = min(delta_norm, 1.0)
        suspicious = delta_norm > self.settings.anomaly_threshold
        reason = (
            "Model change exceeds the configured anomaly threshold."
            if suspicious
            else "Model change is within the configured threshold."
        )
        self.anomaly_log.append({
            "client_id": client_id,
            "round_id": round_id,
            "anomaly_score": anomaly_score,
            "decision": "SUSPICIOUS" if suspicious else "NORMAL",
            "reason": reason,
        })

        if suspicious:
            return {
                **reject(reason),
                "anomaly_score": anomaly_score,
            }

        record = self.client_manager.registry.get(client_id)
        if record is not None:
            record.status = "SUBMITTED"
            record.connection_status = "CONNECTED"
            record.submitted_updates += 1
            record.current_round = round_id

        submission = RoundSubmission(
            client_id=client_id,
            round_id=round_id,
            model_version=self.model_version,
            num_samples=num_samples,
            anomaly_score=anomaly_score,
            update_hash=str(update_payload["update_hash"]),
            protected_update=candidate.tolist(),
            timestamp=datetime.now(timezone.utc).isoformat(),
        )
        self.round_store.add_submission(round_id, submission)
        self.round_manager.mark_submission(client_id, round_id)
        self._record_update_review(
            update_payload,
            status="ACCEPTED",
            reason="Update accepted for federated aggregation.",
            anomaly_score=anomaly_score,
        )
        self._record_event(
            "update_accepted",
            client_id=client_id,
            training_job_id=round_state.metadata.get("training_job_id"),
            update_hash=submission.update_hash,
            num_samples=num_samples,
        )

        response = {
            "accepted": True,
            "status": "ACCEPTED",
            "client_id": client_id,
            "anomaly_score": anomaly_score,
        }
        expected_clients = set(round_state.metadata.get("expected_clients", []))
        submitted_clients = {
            item.client_id
            for item in self.round_store.get(round_id).submissions
        }
        if expected_clients and expected_clients.issubset(submitted_clients):
            response["round_completion"] = self.complete_round(client_id, round_id)
        return response

    def _record_update_review(
        self,
        payload: dict,
        *,
        status: str,
        reason: str,
        anomaly_score: float | None = None,
    ) -> None:
        """Store browser-safe update metadata without retaining or returning vectors."""
        client_id = str(payload.get("client_id", "unknown"))
        received_at = datetime.now(timezone.utc).isoformat()
        reviews = self.update_reviews.setdefault(client_id, [])
        review = {
            "update_id": f"{payload.get('round_id', 'unknown')}:{client_id}:{len(reviews) + 1}",
            "client_id": client_id,
            "round_id": payload.get("round_id"),
            "model_version": payload.get("model_version"),
            "training_job_id": self.round_manager.rounds.get(
                int(payload.get("round_id", 0) or 0)
            ).metadata.get("training_job_id")
            if self.round_manager.rounds.get(int(payload.get("round_id", 0) or 0))
            else None,
            "update_hash": payload.get("update_hash"),
            "digest_status": "Client-submitted; not independently verified",
            "num_samples": payload.get("num_samples"),
            "status": status,
            "reason": reason,
            "anomaly_score": anomaly_score,
            "artifact_status": (
                "Retained in coordinator memory for aggregation"
                if status == "ACCEPTED"
                else "Rejected before aggregation"
            ),
            "received_at": received_at,
        }
        reviews.append(review)
        del reviews[:-100]

    def record_evaluation(self, evaluation: dict) -> dict:
        """Store one hospital's metrics for the downloaded global model."""
        client_id = evaluation["client_id"]
        round_id = int(evaluation["round_id"])
        model_version = int(evaluation["model_version"])
        round_state = self.round_manager.rounds.get(round_id)
        if not self.client_manager.authenticator.validate_client_id(client_id):
            return {"accepted": False, "reason": "Unknown client identity."}
        if model_version != self.model_version:
            return {"accepted": False, "reason": "Evaluation uses a stale model version."}
        if (
            round_state is None
            or round_state.status != "COMPLETED"
            or client_id not in round_state.submitted_clients
        ):
            return {"accepted": False, "reason": "Client has not completed this model round."}

        per_hospital = self.evaluations.setdefault(model_version, {})
        result = {
            "client_id": client_id,
            "round_id": round_id,
            "model_version": model_version,
            "test_samples": int(evaluation["test_samples"]),
            "accuracy": float(evaluation["accuracy"]),
            "loss": float(evaluation["loss"]),
            "evaluated_at": datetime.now(timezone.utc).isoformat(),
        }
        previous = per_hospital.get(client_id)
        if previous is not None:
            same_metrics = all(
                previous[key] == result[key]
                for key in ("round_id", "model_version", "test_samples", "accuracy", "loss")
            )
            if not same_metrics:
                return {
                    "accepted": False,
                    "reason": "A different evaluation was already recorded for this model.",
                }
            result = previous
        else:
            per_hospital[client_id] = result
            self._record_event(
                "global_model_evaluated",
                client_id=client_id,
                accuracy=result["accuracy"],
                test_samples=result["test_samples"],
            )

        expected_clients = round_state.metadata.get("expected_clients") or [
            "hospital_01",
            "hospital_02",
            "hospital_03",
        ]
        completed_evaluations = [
            per_hospital[expected_id]
            for expected_id in expected_clients
            if expected_id in per_hospital
        ]
        sample_count = sum(item["test_samples"] for item in completed_evaluations)
        all_evaluated = len(completed_evaluations) == len(expected_clients)
        central_accuracy = (
            sum(item["test_samples"] * item["accuracy"] for item in completed_evaluations)
            / sample_count
            if sample_count
            else None
        )
        central_loss = (
            sum(item["test_samples"] * item["loss"] for item in completed_evaluations)
            / sample_count
            if sample_count
            else None
        )
        self.metrics_store.set(
            round_id,
            accuracy=central_accuracy if all_evaluated else None,
            loss=central_loss if all_evaluated else None,
            extra={
                "model_version": model_version,
                "available": all_evaluated,
                "reason": None if all_evaluated else "Waiting for all hospitals to evaluate the global model.",
                "per_hospital": dict(per_hospital),
                "central": {
                    "available": all_evaluated,
                    "accuracy": central_accuracy if all_evaluated else None,
                    "loss": central_loss if all_evaluated else None,
                    "test_samples": sample_count,
                    "method": "test-sample-weighted mean of hospital-local global-model evaluations",
                },
            },
        )
        return {
            "accepted": True,
            "model_version": model_version,
            "central_metrics_available": all_evaluated,
        }

    def complete_round(self, client_id: str, round_id: int) -> dict:
        """Validate quorum, robustly aggregate submissions, and checkpoint state.

        Client and round IDs come from the training completion route; saved
        submissions become model candidates, ``robust_aggregate`` filters and
        combines them, and a result dictionary returns after state persistence.
        """
        if not self.client_manager.authenticator.validate_client_id(client_id):
            return {"status": "failed", "reason": "Unknown client."}

        if round_id != self.state.current_round or not self.state.running:
            return {
                "status": "failed",
                "round_id": round_id,
                "reason": "The requested training round is not active.",
            }

        round_record = self.round_store.get(round_id)
        if round_record is None or not round_record.submissions:
            return {"status": "completed_without_updates", "round_id": round_id}

        if len(round_record.submissions) < self.settings.min_clients:
            return {
                "status": "paused",
                "round_id": round_id,
                "reason": "Minimum client quorum not met.",
                "received_clients": len(round_record.submissions),
                "required_clients": self.settings.min_clients,
            }

        client_models = []
        sample_counts = []
        anomaly_scores = []

        for submission in round_record.submissions:
            if submission.model_version != self.model_version:
                return {
                    "status": "failed",
                    "round_id": round_id,
                    "reason": "A submission uses a stale global model version.",
                }

            client_model = DiabetesMLP()
            try:
                client_model.load_state_dict(
                    self._vector_to_state_dict(
                        np.asarray(submission.protected_update, dtype=np.float32)
                    )
                )
            except (ValueError, RuntimeError) as exc:
                return {
                    "status": "failed",
                    "round_id": round_id,
                    "reason": f"Invalid client model: {exc}",
                }

            client_models.append(client_model)
            sample_counts.append(submission.num_samples)
            anomaly_scores.append(submission.anomaly_score)

        aggregated_model, valid_indices = robust_aggregate(
            self.model,
            client_models,
            sample_counts,
            anomaly_scores,
            threshold=self.settings.anomaly_threshold,
        )

        if not valid_indices:
            return {
                "status": "failed",
                "round_id": round_id,
                "reason": "No client updates passed robust aggregation.",
            }

        self.model = aggregated_model
        self.model_version += 1
        self.state.model_version = self.model_version
        self.privacy_accountant.register_round(round_id, len(valid_indices))

        accepted_clients = [
            round_record.submissions[index].client_id for index in valid_indices
        ]

        # No held-out evaluation is configured yet. Do not publish invented
        # loss, accuracy, or F1 values as if they were measured.
        metrics = {
            "available": False,
            "reason": "No held-out evaluation dataset configured.",
        }
        checkpoint_dir = self.checkpoint_manager.save_checkpoint(
            round_id,
            self.model,
            {
                "model_version": self.model_version,
                "client_participation": accepted_clients,
                "metrics": metrics,
                "model_digest": self._model_digest(),
                "privacy_state": self.privacy_accountant.current_metrics(),
                "config": {
                    "num_rounds": self.settings.num_rounds,
                    "min_clients": self.settings.min_clients,
                    "max_clients": self.settings.max_clients,
                    "local_epochs": self.settings.local_epochs,
                },
            },
        )

        self.round_manager.complete_round(round_id)
        self.state.running = False
        self._record_event(
            "round_completed",
            accepted_clients=accepted_clients,
            model_digest=self._model_digest(),
        )

        return {
            "status": "completed",
            "round_id": round_id,
            "model_version": self.model_version,
            "checkpoint_dir": str(checkpoint_dir),
            "accepted_clients": accepted_clients,
            "metrics": metrics,
        }

    def get_training_status(self) -> dict:
        """Return the coordinator's current lifecycle fields for the status API."""
        round_state = self.round_manager.rounds.get(self.state.current_round)
        model_digest = self._model_digest()
        checkpoint_metadata = self.checkpoint_manager.get_checkpoint_metadata(
            self.state.current_round
        )
        checkpoint_saved = bool(
            checkpoint_metadata
            and int(checkpoint_metadata.get("round_id", -1)) == self.state.current_round
            and int(checkpoint_metadata.get("model_version", -1)) == self.model_version
            and (
                not checkpoint_metadata.get("model_digest")
                or checkpoint_metadata["model_digest"] == model_digest
            )
        )
        checkpoint_participants = (
            checkpoint_metadata.get("client_participation", [])
            if checkpoint_saved and checkpoint_metadata
            else []
        )
        expected_clients = (
            round_state.metadata.get("expected_clients")
            if round_state
            else None
        ) or []
        required_updates = (
            len(expected_clients)
            or len(checkpoint_participants)
            or self.settings.min_clients
        )
        submitted_clients = (
            list(round_state.submitted_clients)
            if round_state
            else list(checkpoint_participants)
        )
        participants = (
            list(round_state.participants)
            if round_state
            else list(checkpoint_participants)
        )
        submitted_count = len(submitted_clients)
        training_progress = {
            "submitted_updates": submitted_count,
            "required_updates": required_updates,
            "percent": min(100, int(submitted_count / required_updates * 100))
            if required_updates
            else 0,
            "participants": participants,
            "submitted_clients": submitted_clients,
        }
        if round_state is not None:
            round_status = round_state.status
        else:
            round_status = "COMPLETED" if checkpoint_saved else "INIT"
        return {
            "status": "online",
            "current_round": self.state.current_round,
            "model_version": self.model_version,
            "architecture": "DiabetesMLP(input_dim=8, hidden_dim=16)",
            "parameter_count": sum(p.numel() for p in self.model.parameters()),
            "model_digest": model_digest,
            "clients_connected": len(self.client_manager.list_clients()),
            "running": self.state.running,
            "round_status": round_status,
            "checkpoint_saved": checkpoint_saved,
            "checkpoint_type": checkpoint_metadata.get("checkpoint_type")
            if checkpoint_saved and checkpoint_metadata
            else None,
            "checkpoint_saved_at": checkpoint_metadata.get("saved_at")
            if checkpoint_saved and checkpoint_metadata
            else None,
            "training_job_id": round_state.metadata.get("training_job_id") if round_state else None,
            "training_progress": training_progress,
        }

    def monitoring_clients(self) -> list[dict]:
        """Expose client rows through the monitoring API's coordinator facade."""
        return self.get_client_status()

    def monitoring_round(self) -> dict:
        """Project active round state for the round-monitoring endpoint."""
        round_state = self.round_manager.rounds.get(self.state.current_round)
        return {
            "round_id": self.state.current_round,
            "status": round_state.status if round_state else "INIT",
            "participants": round_state.participants if round_state else [],
            "submitted_clients": round_state.submitted_clients if round_state else [],
        }

    def monitoring_metrics(self) -> dict:
        """Return sourced hospital evaluations and their weighted aggregate."""
        latest_metrics = self.metrics_store.latest()
        history = [
            {
                "round_id": record.round_id,
                "model_version": record.extra.get("model_version"),
                "available": record.extra.get("available", False),
                "accuracy": record.accuracy,
                "loss": record.loss,
                "per_hospital": record.extra.get("per_hospital", {}),
                "central": record.extra.get(
                    "central",
                    {"available": False, "accuracy": None, "test_samples": 0},
                ),
            }
            for record in self.metrics_store.list()
        ]
        if latest_metrics is None:
            return {
                "round_id": self.state.current_round,
                "model_version": self.model_version,
                "available": False,
                "reason": "No hospitals have evaluated the current global model.",
                "per_hospital": {},
                "central": {"available": False, "accuracy": None, "test_samples": 0},
                "accuracy": None,
                "loss": None,
                "f1_score": None,
                "history": history,
            }
        extra = latest_metrics.extra
        return {
            "round_id": latest_metrics.round_id,
            "model_version": extra.get("model_version", self.model_version),
            "available": extra.get("available", False),
            "reason": extra.get("reason"),
            "per_hospital": extra.get("per_hospital", {}),
            "central": extra.get(
                "central",
                {"available": False, "accuracy": None, "test_samples": 0},
            ),
            "loss": latest_metrics.loss,
            "accuracy": latest_metrics.accuracy,
            "f1_score": None,
            "history": history,
        }

    def monitoring_events(self, client_id: str | None = None) -> list[dict]:
        """Return recent coordinator events, optionally limited to one hospital."""
        events = self.audit_events
        if client_id:
            events = [
                event
                for event in events
                if event.get("client_id") in {None, client_id}
            ]
        return list(reversed(events[-100:]))

    def monitoring_updates(self, client_id: str | None = None) -> list[dict]:
        """Return update review metadata, never model vectors or patient rows."""
        if client_id:
            return list(reversed(self.update_reviews.get(client_id, [])))
        return sorted(
            (
                review
                for reviews in self.update_reviews.values()
                for review in reviews
            ),
            key=lambda review: review["received_at"],
            reverse=True,
        )[:100]

    def monitoring_privacy(self) -> dict:
        """Expose current accountant metrics to the monitoring route."""
        return self.privacy_accountant.current_metrics()

    def monitoring_anomalies(self) -> list[dict]:
        """Return the coordinator's accumulated anomaly decisions."""
        return self.anomaly_log

    def save_global_model_checkpoint(self) -> dict:
        """Persist the current stable global model and return its checkpoint details."""
        if self.state.running:
            raise ValueError("Cannot save a checkpoint while a training round is active.")
        if self.model_version <= 1 or self.state.current_round <= 0:
            raise ValueError("No aggregated global model is available to checkpoint.")

        round_id = self.state.current_round
        round_state = self.round_manager.rounds.get(round_id)
        if round_state is not None and round_state.status != "COMPLETED":
            raise ValueError("A global-model checkpoint can only be saved after round completion.")

        saved_at = datetime.now(timezone.utc).isoformat()
        model_digest = self._model_digest()
        metadata = {
            "model_version": self.model_version,
            "checkpoint_type": "manual",
            "model_digest": model_digest,
            "saved_at": saved_at,
        }
        if round_state is not None and round_state.submitted_clients:
            metadata["client_participation"] = list(round_state.submitted_clients)

        metrics = self.metrics_store.get(round_id)
        if metrics is not None:
            metadata["metrics"] = {
                "loss": metrics.loss,
                "accuracy": metrics.accuracy,
                "f1_score": metrics.f1_score,
                **metrics.extra,
            }

        checkpoint_dir = self.checkpoint_manager.save_checkpoint(
            round_id,
            self.model,
            metadata,
        )
        self._record_event(
            "global_checkpoint_saved",
            checkpoint_dir=str(checkpoint_dir),
            model_digest=model_digest,
        )
        return {
            "status": "saved",
            "round_id": round_id,
            "model_version": self.model_version,
            "checkpoint_dir": str(checkpoint_dir),
            "model_digest": model_digest,
            "saved_at": saved_at,
        }

    def recover_latest_checkpoint(self) -> dict:
        """Load the newest checkpoint and restore model/version/round in memory.

        The admin recovery route calls this method; it returns a status payload
        describing either the restored checkpoint or absence of saved state.
        """
        model, metadata = self.checkpoint_manager.recover_latest_checkpoint()
        if model is None or metadata is None:
            return {"status": "no_checkpoint"}
        self.model = model
        self.model_version = int(metadata.get("model_version", self.model_version))
        self.state.current_round = int(metadata.get("round_id", self.state.current_round))
        return {
            "status": "recovered",
            "round_id": self.state.current_round,
            "model_version": self.model_version,
            "checkpoint": metadata,
        }

    def _recover_checkpoint_if_present(self) -> None:
        """Restore model version and round during coordinator construction.

        The checkpoint manager locates persisted state; any recovered model and
        metadata seed the coordinator before request handling starts.
        """
        recovered = self.checkpoint_manager.recover_latest_checkpoint()
        if recovered[0] is not None:
            self.model = recovered[0]
            metadata = recovered[1] or {}
            self.model_version = int(metadata.get("model_version", self.model_version))
            self.state.current_round = int(metadata.get("round_id", self.state.current_round))
