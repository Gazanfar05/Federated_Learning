from __future__ import annotations

import copy
import json
import os
from pathlib import Path
import time

import numpy as np
import torch
from torch.utils.data import DataLoader

from client.api.authentication import authenticate_client
from client.api.server_client import ServerClient
from client.communication.protocol import build_update_payload
from client.communication.serialization import serialize_update
from client.config import CLIENT_ID, DATA_PATH, DP_CLIPPING_NORM, DP_ENABLED, DP_NOISE_MULTIPLIER, LEARNING_RATE, LOCAL_EPOCHS, ROOT_DIR
from client.privacy.differential_privacy import add_gaussian_noise
from client.privacy.gradient_clipping import clip_update
from client.security.hashing import sha256_hex
from client.security.secure_aggregation import compute_update_hash, mask_update
from client.training.dataset import prepare_local_dataset
from client.training.evaluation import evaluate_model
from client.training.local_trainer import model_delta, train_local_model
from client.training.model import create_model
from client.utils.logging_config import logger
from client.utils.metrics import update_norm


def save_checkpoint(round_id: int, model: torch.nn.Module, optimizer: torch.optim.Optimizer, model_version: int):
    """Persist local model/optimizer state and training settings for one round.

    Args:
        round_id, model_version: Federation metadata from the current round.
        model: Locally trained PyTorch model.
        optimizer: Optimizer whose state should be stored with the checkpoint.

    Returns:
        Path to ``models/local_round_NNN.pt`` after creating its parent directory.
    """
    path = Path(ROOT_DIR) / "models" / f"local_round_{round_id:03d}.pt"
    path.parent.mkdir(parents=True, exist_ok=True)
    torch.save(
        {
            "round_id": round_id,
            "model_version": model_version,
            "model_state": model.state_dict(),
            "optimizer_state": optimizer.state_dict(),
            "training_config": {
                "learning_rate": LEARNING_RATE,
                "epochs": LOCAL_EPOCHS,
            },
        },
        path,
    )
    return path


def run_hospital1_round(round_id: int = 1):
    """Execute one hospital round from authentication through update acceptance.

    Args:
        round_id: Round selected by the CLI or ``run_client_loop``.

    Returns:
        ``ok=False`` with an error at the first failed server/training validation
        step; otherwise the submitted payload, round identifier, and local model.

    Flow: authenticate, join, fetch and restore global weights, prepare local
    data, train, clip the delta, build/hash/submit the payload, then checkpoint
    the accepted model. The returned status is consumed by CLI/loop orchestration.
    """
    logger.info("========================================")
    logger.info("HOSPITAL 1 CLIENT")
    logger.info("========================================")
    logger.info("Client ID: %s", CLIENT_ID)

    client = ServerClient()
    auth_result = authenticate_client()
    if not auth_result["ok"]:
        logger.error("Authentication failed: %s", auth_result.get("error"))
        return {"ok": False, "error": "Authentication failed"}

    logger.info("Authentication: SUCCESS ✓")

    join_response = client.join_round(round_id)
    if not join_response["ok"]:
        logger.error("Join round failed: %s", join_response.get("error"))
        return {"ok": False, "error": "Join round failed"}

    model_response = client.fetch_model(round_id)
    if not model_response["ok"]:
        logger.error("Failed to fetch global model: %s", model_response.get("error"))
        return {"ok": False, "error": "Failed to fetch global model"}

    model_metadata = model_response["data"]
    model_version = int(model_metadata["model_version"])
    global_vector = np.asarray(model_metadata["model_vector"], dtype=np.float32).reshape(-1)

    model = create_model()
    expected_size = sum(p.numel() for p in model.parameters())
    if global_vector.size != expected_size:
        return {"ok": False, "error": f"Global vector size mismatch: expected {expected_size}, received {global_vector.size}"}

    # Restore tensors in the same sorted state_dict order as the server; verify
    # the reconstructed vector before passing this model into local training.
    state = model.state_dict()
    restored_state = {}
    offset = 0
    for key in sorted(state):
        tensor = state[key]
        count = tensor.numel()
        values = global_vector[offset:offset + count]
        if values.size != count:
            return {"ok": False, "error": f"Global vector ended while restoring {key}"}
        restored_state[key] = torch.from_numpy(
            values.reshape(tuple(tensor.shape)).copy()
        ).to(dtype=tensor.dtype)
        offset += count
    if offset != global_vector.size:
        return {"ok": False, "error": "Global vector has unused parameters"}
    model.load_state_dict(restored_state)

    reference_vector = np.concatenate([
        model.state_dict()[key].detach().cpu().numpy().astype(np.float32).ravel()
        for key in sorted(model.state_dict())
    ])
    if reference_vector.size != global_vector.size or not np.allclose(
        reference_vector, global_vector, rtol=1e-4, atol=1e-5
    ):
        return {"ok": False, "error": "Restored model does not match the server global vector ordering"}

    logger.info("Round %s; Global Model v%s received ✓", round_id, model_version)

    dataset = prepare_local_dataset(DATA_PATH)
    train_ds = dataset["train"]
    local_model, train_update = train_local_model(
        model,
        train_ds,
        epochs=LOCAL_EPOCHS,
        learning_rate=LEARNING_RATE,
        batch_size=32,
        evaluation_dataset=dataset["val"],
    )

    logger.info("Local Samples: %s", train_update["num_samples"])
    logger.info("Training loss: %.4f", train_update["training_metrics"]["training_loss"])
    accuracy_label = "Validation accuracy" if dataset["val"] is not None else "Training-set accuracy"
    logger.info("%s: %.4f", accuracy_label, train_update["training_metrics"]["accuracy"])

    delta = model_delta(model, local_model)
    delta_flat = np.concatenate([
        delta[key].detach().cpu().numpy().astype(np.float32).ravel()
        for key in sorted(delta)
    ])
    clipped_delta, clip_meta = clip_update(delta_flat, 0.5)
    logger.info("Original norm: %.4f", clip_meta["original_norm"])
    logger.info("Clipped norm: %.4f", clip_meta["clipped_norm"])
    logger.info("Clipping applied: %s", clip_meta["clipping_applied"])

    # Keep this integration path deterministic: configured DP noise is not applied
    # or claimed until its accounting/configuration is validated.
    candidate_vector = (reference_vector + clipped_delta).astype(np.float32)
    privacy_meta = {
        "epsilon": None,
        "delta": 1e-5,
        "noise_multiplier": 0.0,
        "clipping_norm": 0.5,
        "differential_privacy_enabled": False,
    }
    raw_update = clipped_delta.astype(float).tolist()
    protected_update = candidate_vector.astype(float).tolist()

    hash_payload = {
        "protected_update": protected_update,
        "client_id": CLIENT_ID,
        "round_id": round_id,
        "model_version": model_version,
    }
    payload = build_update_payload(
        client_id=CLIENT_ID,
        round_id=round_id,
        model_version=model_version,
        protected_update=protected_update,
        num_samples=int(train_update["num_samples"]),
        privacy_metadata=privacy_meta,
        update_hash=compute_update_hash(hash_payload),
        raw_update=raw_update,
        reference_model=reference_vector.astype(float).tolist(),
    )
    submit_response = client.submit_update(payload)
    if not submit_response["ok"]:
        logger.error("Submission request failed: %s", submit_response.get("error"))
        return {"ok": False, "error": "Submission request failed"}

    submission_data = submit_response.get("data", {})
    if submission_data.get("accepted") is not True:
        reason = submission_data.get("reason", submission_data.get("status", "unknown rejection"))
        logger.error("Server rejected update: %s", reason)
        return {"ok": False, "error": f"Server rejected update: {reason}"}

    logger.info("Server accepted update; anomaly score: %s", submission_data.get("anomaly_score"))

    # The server aggregates after updates from every hospital are accepted;
    # this client records the deferred state and does not trigger aggregation.
    completion_data = {"status": "deferred_until_all_clients_submit"}
    logger.info("Update submitted; aggregation deferred until all clients submit.")

    save_checkpoint(
        round_id,
        local_model,
        torch.optim.Adam(local_model.parameters(), lr=LEARNING_RATE),
        model_version,
    )
    logger.info("Update accepted ✓")
    return {
        "ok": True,
        "payload": payload,
        "round_id": round_id,
        "model_version": model_version,
        "local_model": local_model,
    }


def evaluate_hospital1_global_model(
    client: ServerClient,
    round_id: int,
    model_version: int,
):
    """Evaluate the downloaded global model on Hospital 01's local test split."""
    model_response = client.fetch_model(round_id)
    if not model_response["ok"]:
        return {"ok": False, "error": model_response.get("error", "Model download failed")}
    metadata = model_response["data"]
    if int(metadata["model_version"]) != model_version:
        return {"ok": False, "error": "Coordinator model version changed before evaluation"}

    model = create_model()
    vector = np.asarray(metadata["model_vector"], dtype=np.float32).reshape(-1)
    state = model.state_dict()
    expected_size = sum(tensor.numel() for tensor in state.values())
    if vector.size != expected_size:
        return {"ok": False, "error": f"Global vector size mismatch: expected {expected_size}, received {vector.size}"}

    restored_state = {}
    offset = 0
    for key in sorted(state):
        tensor = state[key]
        count = tensor.numel()
        values = vector[offset:offset + count]
        restored_state[key] = torch.from_numpy(
            values.reshape(tuple(tensor.shape)).copy()
        ).to(dtype=tensor.dtype)
        offset += count
    if offset != vector.size:
        return {"ok": False, "error": "Global vector has unused parameters"}
    model.load_state_dict(restored_state)

    dataset = prepare_local_dataset(DATA_PATH)
    test_loader = DataLoader(dataset["test"], batch_size=32, shuffle=False)
    metrics = evaluate_model(model, test_loader)
    test_samples = len(dataset["test"])
    report = client.submit_evaluation(
        {
            "client_id": CLIENT_ID,
            "round_id": round_id,
            "model_version": model_version,
            "test_samples": test_samples,
            "accuracy": metrics["accuracy"],
            "loss": metrics["loss"],
        }
    )
    if not report["ok"]:
        return {
            "ok": False,
            "error": report.get("error", "Evaluation submission failed"),
        }
    logger.info(
        "Global model v%s test accuracy %.4f over %s local test rows",
        model_version,
        metrics["accuracy"],
        test_samples,
    )
    return {"ok": True, "metrics": metrics, "test_samples": test_samples}


def run_client_loop():
    """Stay connected, join coordinator-started rounds, and evaluate new global models."""
    client = ServerClient()
    registration = authenticate_client()
    if not registration["ok"]:
        logger.error("Hospital 01 registration failed: %s", registration.get("error"))
        return

    current_round = 0
    current_model_version = 0
    participated_round = None
    last_heartbeat = 0.0
    while True:
        status = client.status()
        if not status["ok"]:
            logger.error("Coordinator status failed: %s", status.get("error"))
            time.sleep(2)
            continue

        payload = status["data"]
        server_round = int(payload.get("current_round", 0) or 0)
        model_version = int(payload.get("model_version", 0) or 0)
        running = payload.get("running") is True
        if current_round == 0 and not running:
            current_round = server_round
            current_model_version = model_version

        if time.monotonic() - last_heartbeat >= 10:
            heartbeat_result = client.heartbeat(
                current_round,
                "TRAINING" if running else "WAITING_FOR_ROUND",
            )
            if not heartbeat_result["ok"]:
                logger.warning(
                    "Coordinator heartbeat failed: %s",
                    heartbeat_result.get("error"),
                )
            last_heartbeat = time.monotonic()

        if running and server_round > current_round:
            result = run_hospital1_round(server_round)
            if result["ok"]:
                current_round = server_round
                current_model_version = int(result["model_version"])
                participated_round = server_round
            else:
                logger.error("Round %s failed: %s", server_round, result.get("error"))
        elif (
            not running
            and participated_round == server_round
            and model_version > current_model_version
        ):
            result = evaluate_hospital1_global_model(
                client,
                server_round,
                model_version,
            )
            if result["ok"]:
                current_model_version = model_version
            else:
                logger.error(
                    "Global model evaluation failed for round %s: %s",
                    server_round,
                    result.get("error"),
                )
        elif not running and server_round > current_round:
            current_round = server_round
            current_model_version = model_version

        time.sleep(2)


__all__ = [
    "run_hospital1_round",
    "evaluate_hospital1_global_model",
    "run_client_loop",
]
