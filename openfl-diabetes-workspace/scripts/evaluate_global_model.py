"""Evaluate a saved global model on held-out hospital testing CSVs."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from torch import nn


FEATURES = [
    "Pregnancies",
    "Glucose",
    "BloodPressure",
    "SkinThickness",
    "Insulin",
    "BMI",
    "DiabetesPedigreeFunction",
    "Age",
]


def build_model() -> nn.Sequential:
    """Build the same eight-feature MLP topology used by the OpenFL task runner."""
    return nn.Sequential(
        nn.Linear(8, 16),
        nn.ReLU(),
        nn.Dropout(0.1),
        nn.Linear(16, 16),
        nn.ReLU(),
        nn.Linear(16, 1),
    )


def classification_metrics(labels: np.ndarray, predictions: np.ndarray) -> dict[str, float | int]:
    """Compute binary classification metrics from aligned labels and predictions.

    Evaluation and threshold-tuning helpers pass arrays of zero/one values; the
    returned confusion counts and derived metrics feed threshold selection and
    the final per-hospital JSON results.
    """
    true_positive = int(np.sum((labels == 1) & (predictions == 1)))
    true_negative = int(np.sum((labels == 0) & (predictions == 0)))
    false_positive = int(np.sum((labels == 0) & (predictions == 1)))
    false_negative = int(np.sum((labels == 1) & (predictions == 0)))
    precision = true_positive / max(true_positive + false_positive, 1)
    recall = true_positive / max(true_positive + false_negative, 1)
    specificity = true_negative / max(true_negative + false_positive, 1)
    f1 = 2 * precision * recall / max(precision + recall, 1e-12)
    return {
        "accuracy": float((true_positive + true_negative) / len(labels)),
        "balanced_accuracy": float((recall + specificity) / 2),
        "precision": float(precision),
        "recall": float(recall),
        "f1": float(f1),
        "true_positive": true_positive,
        "true_negative": true_negative,
        "false_positive": false_positive,
        "false_negative": false_negative,
    }


def load_preprocessed_split(path: Path, validation_fraction: float = 0.2) -> tuple[np.ndarray, ...]:
    """Prepare a deterministic training-file validation split for threshold tuning.

    The path comes from the selected hospital's training root. Training-only
    medians and standardization statistics are applied to held-out rows; those
    features and labels are consumed by ``main`` to tune a threshold.
    """
    frame = pd.read_csv(path)
    features = frame[FEATURES].to_numpy(dtype=np.float32)
    labels = frame["Outcome"].to_numpy(dtype=np.float32)
    order = np.random.default_rng(42).permutation(len(features))
    split_at = int(len(features) * (1 - validation_fraction))
    train_idx, valid_idx = order[:split_at], order[split_at:]
    medians = np.nanmedian(features[train_idx], axis=0)
    features = np.where(np.isnan(features), medians, features)
    mean = features[train_idx].mean(axis=0)
    scale = features[train_idx].std(axis=0)
    scale[scale == 0] = 1.0
    valid_features = (features[valid_idx] - mean) / scale
    return valid_features.astype(np.float32), labels[valid_idx]


def tune_threshold(labels: np.ndarray, probabilities: np.ndarray) -> tuple[float, dict[str, float | int]]:
    """Choose the threshold with best balanced accuracy, preferring 0.5 on ties.

    Validation labels/probabilities come from the loaded global model and
    ``load_preprocessed_split``; the chosen threshold and its metrics are stored
    by ``main`` and applied to each hospital's held-out testing file.
    """
    candidates = np.unique(np.concatenate(([0.05, 0.5, 0.95], probabilities)))
    best_threshold = 0.5
    best_metrics: dict[str, float | int] | None = None
    for threshold in candidates:
        metrics = classification_metrics(labels, (probabilities >= threshold).astype(np.float32))
        score = (float(metrics["balanced_accuracy"]), -abs(float(threshold) - 0.5))
        if best_metrics is None or score > (
            float(best_metrics["balanced_accuracy"]),
            -abs(best_threshold - 0.5),
        ):
            best_threshold = float(threshold)
            best_metrics = metrics
    assert best_metrics is not None
    return best_threshold, best_metrics


def main() -> int:
    """Load the saved global model, evaluate hospital test files, and emit JSON.

    CLI paths select the checkpoint, training/testing roots, and threshold file.
    The model is reconstructed with ``build_model``; missing thresholds are tuned
    using training splits, then metrics from each test set are printed and
    thresholds are persisted for subsequent evaluation runs.
    """
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", type=Path, default=Path("save/one_round_fedavg.pt"))
    parser.add_argument("--testing-root", type=Path, default=Path("datasets/testing"))
    parser.add_argument("--training-root", type=Path, default=Path("data/federated_training"))
    parser.add_argument(
        "--thresholds",
        type=Path,
        default=Path("save/openfl_balanced_round_1_thresholds.json"),
    )
    args = parser.parse_args()
    if not args.model.is_file():
        raise FileNotFoundError(f"Global model does not exist: {args.model}")

    payload = torch.load(args.model, map_location="cpu", weights_only=False)
    model = build_model()
    state = payload["model_state_dict"]
    if any(key.startswith("model.") for key in state):
        state = {
            key.removeprefix("model."): value
            for key, value in state.items()
        }
    model.load_state_dict(state)
    model.eval()
    thresholds = {}
    if args.thresholds.is_file():
        thresholds = json.loads(args.thresholds.read_text(encoding="utf-8"))
    results = []
    for hospital in ("01", "02", "03"):
        candidates = [
            args.testing_root / f"hospital_{hospital}_test.csv",
            args.testing_root / f"testing_dataset_{hospital}.csv",
        ]
        path = next((candidate for candidate in candidates if candidate.is_file()), None)
        if path is None:
            raise FileNotFoundError(
                f"Missing testing dataset; expected one of: {', '.join(map(str, candidates))}"
            )
        frame = pd.read_csv(path)
        required = FEATURES + ["Outcome"]
        missing = [column for column in required if column not in frame.columns]
        if missing:
            raise ValueError(f"{path} is missing columns: {missing}")
        training = pd.read_csv(args.training_root / f"hospital_{hospital}.csv")
        training_features = training[FEATURES].to_numpy(dtype=np.float32)
        medians = np.nanmedian(training_features, axis=0)
        training_features = np.where(np.isnan(training_features), medians, training_features)
        mean, scale = training_features.mean(axis=0), training_features.std(axis=0)
        scale[scale == 0] = 1.0
        features = frame[FEATURES].to_numpy(dtype=np.float32)
        features = np.where(np.isnan(features), medians, features)
        features = (features - mean) / scale
        labels = frame["Outcome"].to_numpy(dtype=np.float32)
        if hospital not in thresholds:
            validation_features, validation_labels = load_preprocessed_split(
                args.training_root / f"hospital_{hospital}.csv"
            )
            with torch.no_grad():
                validation_probabilities = torch.sigmoid(
                    model(torch.from_numpy(validation_features))
                ).numpy().reshape(-1)
            thresholds[hospital], _ = tune_threshold(
                validation_labels, validation_probabilities
            )
        with torch.no_grad():
            probabilities = torch.sigmoid(model(torch.from_numpy(features))).numpy().reshape(-1)
        threshold = float(thresholds[hospital])
        predictions = (probabilities >= threshold).astype(np.float32)
        metrics = classification_metrics(labels, predictions)
        results.append({
            "hospital": hospital,
            "rows": len(frame),
            "threshold": threshold,
            **metrics,
            "predicted_positive": int(predictions.sum()),
            "actual_positive": int(labels.sum()),
        })
    args.thresholds.write_text(json.dumps(thresholds, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"model": str(args.model), "thresholds": thresholds, "results": results}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
