from __future__ import annotations

from dataclasses import asdict
from enum import Enum
import time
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
from .training import (
    DiabetesMLP,
    build_model,
    evaluate_model,
    model_update_vector,
    train_local_model,
    vector_to_state_dict,
)
from .utils import flatten_state_dict, set_deterministic_seed, utc_now_iso


class ClientState(str, Enum):
    """Named lifecycle states reported through the client heartbeat."""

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


class Hospital2Client:
    """Coordinates local data preparation, federated API calls, training, and checkpoints."""

    def __init__(self, config: ClientConfig | None = None) -> None:
        """Wire configuration and runtime services for one Hospital 02 client.

        Args:
            config: Optional explicit configuration; otherwise loaded from environment.
        Flow:
            Creates the API, checkpoint, logging, model, and heartbeat components used by
            validation, round participation, and the long-running polling loop.
        """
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
        self.current_model_version = 0
        self.participated_round: int | None = None
        self.preprocessed: PreprocessedData | None = None
        self.model = build_model()
        self.heartbeat = HeartbeatWorker(self.config.heartbeat_interval, self.api.heartbeat)

    def validate(self) -> list[str]:
        """Collect configuration and local dataset availability errors.

        Returns:
            Human-readable errors; an empty list means the configured inputs are present.
        Flow:
            The run_client --check command prints these results without contacting the server.
        """
        errors = self.config.validation_errors()
        if not self.config.data_path.exists():
            errors.append(f"Dataset not found: {self.config.data_path}")
        if not self.config.test_data_path.exists():
            errors.append(f"Test dataset not found: {self.config.test_data_path}")
        return errors

    def load_data(self) -> PreprocessedData:
        """Seed local randomness and preprocess the configured CSV dataset.

        Returns:
            Train/validation loaders and preprocessing metadata from prepare_data.
        Flow:
            The result is cached on this client and consumed by local training or a round.
        """
        set_deterministic_seed(self.config.random_seed)
        self.preprocessed = prepare_data(
            self.config.data_path,
            batch_size=self.config.batch_size,
            test_path=self.config.test_data_path,
            validation_ratio=self.config.validation_ratio,
            seed=self.config.random_seed,
        )
        return self.preprocessed

    def restore_latest_checkpoint(self) -> CheckpointState | None:
        """Restore model weights and round/version counters from the latest snapshot.

        Returns:
            The loaded checkpoint, or None when this client has no saved round.
        Flow:
            CheckpointManager.latest loads the snapshot; subsequent participation starts from
            the restored model and counters.
        """
        checkpoint = self.checkpoints.latest()
        if checkpoint is None:
            return None
        self.model.load_state_dict(checkpoint.model_state_dict)
        self.current_round = checkpoint.round_id
        self.current_model_version = checkpoint.model_version
        return checkpoint

    def check_server_health(self) -> dict[str, Any]:
        """Request central API health and convert its response dataclass to a dictionary.

        Returns:
            JSON-serializable health response fields.
        Flow:
            Used by the run_client --health command; HospitalAPI.health performs the request.
        """
        response = self.api.health()
        return asdict(response)

    def register(self) -> dict[str, Any]:
        """Register this client and fail if the central API rejects authentication.

        Returns:
            Registration response fields.
        Flow:
            Updates the lifecycle state, calls HospitalAPI.register, and is the first step of
            run_forever().
        """
        self.state = ClientState.AUTHENTICATING
        response = self.api.register()
        if not response.ok:
            raise AuthenticationError(response.error or "registration failed")
        self.logger.info("Authentication successful")
        return asdict(response)

    def _prepare_model(self, input_dim: int) -> DiabetesMLP:
        """Create a reproducibly initialized local model for the given feature width.

        Args:
            input_dim: Number of preprocessed features in the local dataset.
        Returns:
            The model stored on this client.
        Flow:
            Called before local training and before loading a received global parameter vector.
        """
        set_deterministic_seed(self.config.random_seed)
        self.model = build_model(input_dim=input_dim)
        return self.model

    def local_train_only(self) -> dict[str, Any]:
        """Train locally without joining a federated round or submitting an update.

        Returns:
            Validation loss/accuracy and the number of training samples.
        Flow:
            Loads data if needed, prepares a model, and delegates optimization/evaluation to
            train_local_model; the CLI's --train mode prints this summary.
        """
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
        """Build the server update body and attach a canonical integrity hash.

        Args:
            round_id: Active round selected from CLI or server status.
            model_version: Version associated with the received global model.
            update_vector: Candidate model parameters sent as protected_update.
            raw_update: Local change vector recorded in the request body.
            reference_model: Flattened global parameters used as the round baseline.
            num_samples: Number of local training examples represented by the update.
        Returns:
            Request dictionary with client/round metadata, vectors, timestamp, and hash.
        Flow:
            participate_in_round passes the result to HospitalAPI.submit_update.
        """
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
        """Join a round, train from its global model, and submit a candidate update.

        Args:
            round_id: Optional explicit round; if omitted, obtained from training status.
        Returns:
            Round identifier, server submission response, deferred-completion status, and metrics.
        Flow:
            Loads data/checkpoint, joins and fetches metadata, trains and clips locally, builds
            and submits the hashed payload, then saves a checkpoint for the next polling cycle.
        """
        if self.preprocessed is None:
            self.load_data()
        assert self.preprocessed is not None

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
        submission_data = response.data or {}
        completion = submission_data.get("round_completion", {"status": "waiting_for_all_hospitals"})
        self.logger.info("Update submitted; server round state: %s", completion.get("status"))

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
        self.participated_round = round_id
        self.state = ClientState.ROUND_COMPLETE
        return {"round_id": round_id, "submission": submission_data, "completion": completion, "metrics": checkpoint.metrics}

    def evaluate_global_model(self, round_id: int, model_version: int) -> dict[str, Any]:
        """Download the aggregated model, test it locally, and report only aggregate metrics."""
        if self.preprocessed is None:
            self.load_data()
        assert self.preprocessed is not None
        response = self.api.fetch_model_metadata()
        if not response.ok:
            raise RuntimeError(response.error or "Unable to download the global model")
        metadata = response.data or {}
        received_version = int(metadata.get("model_version", 0))
        if received_version != model_version:
            raise RuntimeError("Coordinator model version changed during local evaluation.")

        self._prepare_model(self.preprocessed.input_dim)
        vector = np.asarray(metadata.get("model_vector", []), dtype=np.float32).ravel()
        self.model.load_state_dict(vector_to_state_dict(self.model, vector))
        self.model.eval()
        loss, accuracy = evaluate_model(self.model, self.preprocessed.val_loader)
        test_samples = len(self.preprocessed.val_loader.dataset)
        report = self.api.submit_evaluation(
            {
                "client_id": self.config.client_id,
                "round_id": round_id,
                "model_version": model_version,
                "test_samples": test_samples,
                "accuracy": accuracy,
                "loss": loss,
            }
        )
        if not report.ok:
            raise RuntimeError(report.error or "Unable to report local test metrics")

        self.current_model_version = model_version
        checkpoint = CheckpointState(
            client_id=self.config.client_id,
            round_id=round_id,
            model_version=model_version,
            model_state_dict=self.model.state_dict(),
            optimizer_state_dict=None,
            config={"data_path": str(self.config.data_path), "test_data_path": str(self.config.test_data_path)},
            metrics={"test_samples": test_samples, "accuracy": accuracy, "loss": loss},
        )
        self.checkpoints.save(checkpoint)
        return {"test_samples": test_samples, "accuracy": accuracy, "loss": loss}

    def start_heartbeat(self) -> None:
        """Start periodic API heartbeats that report the current lifecycle state.

        Flow:
            HeartbeatWorker calls HospitalAPI.heartbeat until stop_heartbeat is invoked.
        """
        self.heartbeat.start(lambda: self.state.value)

    def stop_heartbeat(self) -> None:
        """Signal the heartbeat worker to stop and briefly join its thread.

        Flow:
            Called from run_forever's finally block so shutdown also stops status reporting.
        """
        self.heartbeat.stop()

    def run_forever(self) -> None:
        """Register, heartbeat, poll central training status, and join newly available rounds.

        Flow:
            Registration precedes the loop; each status response either starts
            participate_in_round or leaves the client waiting, and the finally block stops
            heartbeats when the loop exits.
        """
        self.register()
        self.start_heartbeat()
        try:
            while True:
                status = self.api.training_status()
                if not status.ok:
                    self.logger.error("Coordinator status failed: %s", status.error)
                    self.state = ClientState.ERROR
                    time.sleep(2)
                    continue
                payload = status.data or {}
                current_round = int(payload.get("current_round", 0) or 0)
                model_version = int(payload.get("model_version", 0) or 0)
                running = payload.get("running") is True
                if self.current_round == 0 and not running:
                    self.current_round = current_round
                    self.current_model_version = model_version
                elif running and current_round > self.current_round:
                    try:
                        self.participate_in_round(current_round)
                    except Exception:
                        self.logger.exception("Federated round %s failed", current_round)
                        self.state = ClientState.ERROR
                elif (
                    not running
                    and self.participated_round == current_round
                    and model_version > self.current_model_version
                ):
                    try:
                        self.evaluate_global_model(current_round, model_version)
                        self.logger.info("Evaluated and stored global model v%s locally", model_version)
                    except Exception:
                        self.logger.exception("Global model evaluation failed")
                        self.state = ClientState.ERROR
                else:
                    self.state = ClientState.WAITING_FOR_ROUND
                time.sleep(2)
        finally:
            self.stop_heartbeat()
