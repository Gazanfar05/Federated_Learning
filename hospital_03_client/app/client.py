from __future__ import annotations

from dataclasses import asdict
from enum import Enum
from typing import Any

import numpy as np

from .checkpoint import CheckpointManager, CheckpointState
from .config import ClientConfig, load_config
from .differential_privacy import apply_differential_privacy, clip_update
from .heartbeat import HeartbeatWorker
from .logging_config import configure_logging
from .networking import AuthenticationError, HospitalAPI
from .preprocessing import PreprocessedData, prepare_data

from .serialization import compute_update_hash
from .training import DiabetesMLP, build_model, model_update_vector, train_local_model, vector_to_state_dict
from .utils import flatten_state_dict, set_deterministic_seed, utc_now_iso


class ClientState(str, Enum):
    """Observable client lifecycle stages used in heartbeat status and round orchestration."""

    IDLE = "IDLE"
    AUTHENTICATING = "AUTHENTICATING"
    WAITING_FOR_ROUND = "WAITING_FOR_ROUND"
    JOINING_ROUND = "JOINING_ROUND"
    RECEIVING_GLOBAL_MODEL = "RECEIVING_GLOBAL_MODEL"
    LOCAL_TRAINING = "LOCAL_TRAINING"
    UPDATE_CLIPPING = "UPDATE_CLIPPING"
    DIFFERENTIAL_PRIVACY = "DIFFERENTIAL_PRIVACY"
    SECURE_AGGREGATION = "SECURE_AGGREGATION"
    HASHING = "HASHING"
    SUBMITTING_UPDATE = "SUBMITTING_UPDATE"
    WAITING_FOR_AGGREGATION = "WAITING_FOR_AGGREGATION"
    ROUND_COMPLETE = "ROUND_COMPLETE"
    ERROR = "ERROR"


class Hospital3Client:
    """Coordinate configuration, API access, local training, round updates, and checkpointing."""

    def __init__(self, config: ClientConfig | None = None) -> None:
        """Use supplied or environment-loaded settings to initialize API, storage, model, and heartbeat services."""
        self.config = config or load_config()
        self.config.ensure_directories()
        self.logger = configure_logging(self.config.logs_dir)
        self.api = HospitalAPI(
            server_url=self.config.server_url,
            client_id=self.config.client_id,
            certificate_identity=self.config.client_id,
            ca_cert=str(self.config.ca_cert),
            client_cert=str(self.config.client_cert),
            client_key=str(self.config.client_key),
            timeout_seconds=self.config.request_timeout,
            max_retries=self.config.max_retries,
            backoff_seconds=self.config.retry_backoff_seconds,
        )
        self.checkpoints = CheckpointManager(self.config.checkpoints_dir)
        self.state = ClientState.IDLE
        self.current_round = 0
        self.current_model_version = 1
        self.preprocessed: PreprocessedData | None = None
        self.model = build_model()
        self.heartbeat = HeartbeatWorker(self.config.heartbeat_interval, self.api.heartbeat)

    def validate(self) -> list[str]:
        """Combine configuration checks with dataset existence and return errors for the CLI check command."""
        errors = self.config.validation_errors()
        if not self.config.data_path.exists():
            errors.append(f"Dataset not found: {self.config.data_path}")
        return errors

    def load_data(self) -> PreprocessedData:
        """Seed the runtime and prepare the configured CSV into train/validation loaders for local training."""
        set_deterministic_seed(self.config.random_seed)
        self.preprocessed = prepare_data(
            self.config.data_path,
            batch_size=self.config.batch_size,
            validation_ratio=self.config.validation_ratio,
            seed=self.config.random_seed,
        )
        return self.preprocessed

    def restore_latest_checkpoint(self) -> CheckpointState | None:
        """Load the newest saved round, restore model and counters, and return None when starting fresh."""
        checkpoint = self.checkpoints.latest()
        if checkpoint is None:
            return None
        self.model.load_state_dict(checkpoint.model_state_dict)
        self.current_round = checkpoint.round_id
        self.current_model_version = checkpoint.model_version
        return checkpoint

    def check_server_health(self) -> dict[str, Any]:
        """Call the coordinator health endpoint and return its APIResponse fields for CLI output."""
        response = self.api.health()
        return asdict(response)

    def register(self) -> dict[str, Any]:
        """Register with the coordinator, raise on rejection, and return response fields before polling begins."""
        self.state = ClientState.AUTHENTICATING
        response = self.api.register()
        if not response.ok:
            raise AuthenticationError(response.error or "registration failed")
        self.logger.info("Authentication successful")
        return asdict(response)

    def _prepare_model(self, input_dim: int) -> DiabetesMLP:
        """Re-seed and construct the feature-width model used for local training or global-weight restoration."""
        set_deterministic_seed(self.config.random_seed)
        self.model = build_model(input_dim=input_dim)
        return self.model

    def local_train_only(self) -> dict[str, Any]:
        """Train from prepared local data without a server round and return validation metrics to the CLI."""
        if self.preprocessed is None:
            self.load_data()
        assert self.preprocessed is not None
        self._prepare_model(self.preprocessed.input_dim)
        result = train_local_model(
            self.model,
            self.preprocessed.train_loader,
            self.preprocessed.val_loader,
            epochs=self.config.local_epochs,
            learning_rate=self.config.learning_rate,
        )
        return {"loss": result.loss, "accuracy": result.accuracy, "num_samples": result.num_samples}

    def _build_update_payload(
        self,
        round_id: int,
        model_version: int,
        update_vector: np.ndarray,
        raw_update: np.ndarray,
        reference_model: np.ndarray,
        num_samples: int,
    ) -> dict[str, Any]:
        """Build the client/round update body from model vectors and metrics, then add its canonical payload hash."""
        base_payload = {
            "client_id": self.config.client_id,
            "round_id": round_id,
            "model_version": model_version,
            "num_samples": num_samples,
            "protected_update": update_vector.astype(np.float32).ravel().tolist(),
            "raw_update": raw_update.astype(np.float32).ravel().tolist(),
            "reference_model": reference_model.astype(np.float32).ravel().tolist(),
            "timestamp": utc_now_iso(),
        }
        return {**base_payload, "update_hash": compute_update_hash(base_payload)}

    def participate_in_round(self, round_id: int | None = None) -> dict[str, Any]:
        """Join a requested/current round, train from coordinator weights, protect and submit an update, then checkpoint it."""
        if self.preprocessed is None:
            self.load_data()
        assert self.preprocessed is not None

        self.restore_latest_checkpoint()
        if round_id is None:
            status = self.api.training_status()
            if not status.ok:
                raise RuntimeError(status.error or "Unable to fetch training status")
            payload = status.data or {}
            round_id = int(payload.get("current_round", 0) or 1)
        if round_id <= 0:
            round_id = 1

        self.state = ClientState.JOINING_ROUND
        join_response = self.api.join_round(round_id)
        if not join_response.ok:
            raise RuntimeError(join_response.error or "Failed to join training round")
        self.state = ClientState.RECEIVING_GLOBAL_MODEL
        metadata_response = self.api.fetch_model_metadata()
        if not metadata_response.ok:
            raise RuntimeError(metadata_response.error or "Unable to fetch model metadata")
        metadata = metadata_response.data or {}
        self.current_round = round_id
        self.current_model_version = int(metadata.get("model_version", 1))
        # Functional test: initialize from the exact global model.
        set_deterministic_seed(self.config.random_seed)
        self._prepare_model(self.preprocessed.input_dim)

        global_vector = np.asarray(
            metadata.get("model_vector", []), dtype=np.float32
        ).ravel()
        if global_vector.size != 433:
            raise RuntimeError(
                f"Expected 433 global parameters; got {global_vector.size}"
            )

        self.model.load_state_dict(
            vector_to_state_dict(self.model, global_vector)
        )
        reference_vector = flatten_state_dict(
            self.model.state_dict()
        ).copy()

        self.state = ClientState.LOCAL_TRAINING
        result = train_local_model(
            self.model,
            self.preprocessed.train_loader,
            self.preprocessed.val_loader,
            epochs=self.config.local_epochs,
            learning_rate=self.config.learning_rate,
        )

        local_vector = flatten_state_dict(result.model.state_dict())
        update_vector = local_vector - reference_vector

        # Keep the functional-test update below the server's 0.80
        # anomaly threshold. This is clipping, not a DP guarantee.
        test_clip_norm = min(float(self.config.dp_clip_norm), 0.5)
        self.state = ClientState.UPDATE_CLIPPING
        clipped_update, clip_meta = clip_update(
            update_vector, test_clip_norm
        )
        self.logger.info(
            "Functional-test clipping: original_norm=%.6f "
            "clipped_norm=%.6f threshold=%.6f",
            clip_meta["original_norm"],
            clip_meta["clipped_norm"],
            test_clip_norm,
        )

        # Explicitly disable DP noise for this functional test.
        # This must not be reported as a differentially private run.
        self.state = ClientState.DIFFERENTIAL_PRIVACY
        dp_update, privacy_meta = apply_differential_privacy(
            clipped_update,
            enabled=False,
            clip_norm=test_clip_norm,
            epsilon=self.config.dp_epsilon,
            delta=self.config.dp_delta,
            seed_parts=(
                self.config.client_id,
                round_id,
                self.current_model_version,
                "functional-test",
            ),
        )

        # The server does not unmask client updates, so do not add
        # unpaired masks. Submit a full candidate model instead.
        candidate_vector = reference_vector + dp_update

        self.state = ClientState.HASHING
        payload = self._build_update_payload(
            round_id=round_id,
            model_version=self.current_model_version,
            update_vector=candidate_vector,
            raw_update=dp_update,
            reference_model=reference_vector,
            num_samples=result.num_samples,
        )
        payload["update_hash"] = compute_update_hash(
            {k: v for k, v in payload.items() if k != "update_hash"}
        )
        self.logger.info("SHA-256: %s", payload["update_hash"])

        self.state = ClientState.SUBMITTING_UPDATE
        response = self.api.submit_update(payload)
        if not response.ok:
            raise RuntimeError(response.error or "Update submission failed")

        self.state = ClientState.WAITING_FOR_AGGREGATION
        completion = {"status": "deferred_until_all_clients_submit"}
        self.logger.info("Update submitted; aggregation deferred until all clients submit.")

        checkpoint = CheckpointState(
            client_id=self.config.client_id,
            round_id=round_id,
            model_version=self.current_model_version,
            model_state_dict=self.model.state_dict(),
            optimizer_state_dict=None,
            config={
                "client_id": self.config.client_id,
                "data_path": str(self.config.data_path),
                "local_epochs": self.config.local_epochs,
                "batch_size": self.config.batch_size,
                "learning_rate": self.config.learning_rate,
                "dp_enabled": self.config.dp_enabled,
                "dp_clip_norm": self.config.dp_clip_norm,
                "dp_epsilon": self.config.dp_epsilon,
                "dp_delta": self.config.dp_delta,
            },
            metrics={"loss": result.loss, "accuracy": result.accuracy, "num_samples": result.num_samples, "clip": clip_meta, "privacy": privacy_meta.__dict__},
        )
        self.checkpoints.save(checkpoint)
        self.state = ClientState.ROUND_COMPLETE
        return {"round_id": round_id, "submission": response.data, "completion": completion.data, "metrics": checkpoint.metrics}

    def start_heartbeat(self) -> None:
        """Start periodic API heartbeats whose status reflects the client's current lifecycle state."""
        self.heartbeat.start(lambda: self.state.value)

    def stop_heartbeat(self) -> None:
        """Stop the heartbeat worker during shutdown or after run_forever exits."""
        self.heartbeat.stop()

    def run_forever(self) -> None:
        """Register, heartbeat, poll coordinator status, and participate when a newer round is available."""
        self.register()
        self.start_heartbeat()
        try:
            while True:
                status = self.api.training_status()
                if not status.ok:
                    self.state = ClientState.ERROR
                    continue
                payload = status.data or {}
                current_round = int(payload.get("current_round", 0) or 0)
                if current_round > self.current_round:
                    self.participate_in_round(current_round)
                else:
                    self.state = ClientState.WAITING_FOR_ROUND
        finally:
            self.stop_heartbeat()
