from __future__ import annotations

import os
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from sklearn.model_selection import train_test_split
from torch.utils.data import DataLoader, TensorDataset

from client.config import DATA_PATH, DATA_SPLIT_SEED, TEST_DATA_PATH


EXPECTED_COLUMNS = [
    "Pregnancies",
    "Glucose",
    "BloodPressure",
    "SkinThickness",
    "Insulin",
    "BMI",
    "DiabetesPedigreeFunction",
    "Age",
    "Outcome",
]
FEATURE_SCALES = np.array([20, 250, 150, 120, 1000, 80, 3, 120], dtype=np.float32)


def load_hospital1_csv(path: str | None = None) -> pd.DataFrame:
    """Load the configured Hospital 01 CSV and require the expected schema.

    Args:
        path: Optional CSV path; otherwise ``DATA_PATH`` from client config.

    Returns:
        DataFrame with all required feature and outcome columns. Missing columns
        raise ``ValueError``; the caller proceeds to local preprocessing.
    """
    csv_path = path or DATA_PATH
    df = pd.read_csv(csv_path)
    missing = [c for c in EXPECTED_COLUMNS if c not in df.columns]
    if missing:
        raise ValueError(f"Dataset missing required columns: {missing}")
    return df


def prepare_local_dataset(
    path: str | None = None,
    test_path: str | None = None,
    test_size: float = 0.2,
    val_size: float = 0.2,
):
    """Split and tensorize local records with shared feature scaling.

    Args:
        path: Optional training CSV path, falling back to ``DATA_PATH``.
        test_path: Optional held-out test CSV path, falling back to ``TEST_DATA_PATH``.
        test_size, val_size: Fractions used for deterministic stratified splits
            only when no separate test file exists; split randomness is fixed by
            ``DATA_SPLIT_SEED``.

    Returns:
        Mapping of train/validation/test ``TensorDataset`` objects and sample counts.
    """
    data = load_hospital1_csv(path)
    X = data.drop(columns=["Outcome"]).to_numpy(dtype=np.float32)
    y = data["Outcome"].to_numpy(dtype=np.float32)
    actual_test_path = test_path or TEST_DATA_PATH

    if actual_test_path and os.path.isfile(actual_test_path):
        test_data = load_hospital1_csv(actual_test_path)
        X_train, y_train = X, y
        X_test = test_data.drop(columns=["Outcome"]).to_numpy(dtype=np.float32)
        y_test = test_data["Outcome"].to_numpy(dtype=np.float32)
        X_val, y_val = None, None
    else:
        X_train, X_test, y_train, y_test = train_test_split(
            X,
            y,
            test_size=test_size,
            random_state=DATA_SPLIT_SEED,
            stratify=y if len(np.unique(y)) > 1 else None,
        )
        X_train, X_val, y_train, y_val = train_test_split(
            X_train,
            y_train,
            test_size=val_size / (1.0 - test_size),
            random_state=DATA_SPLIT_SEED,
            stratify=y_train if len(np.unique(y_train)) > 1 else None,
        )

    def transform(features: np.ndarray, labels: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        if np.isinf(features).any() or not np.isfinite(labels).all():
            raise ValueError("Dataset contains infinite feature values or invalid labels.")
        features = np.where(np.isnan(features), 0.0, features) / FEATURE_SCALES
        if not np.isin(labels, [0.0, 1.0]).all():
            raise ValueError("Outcome must contain only binary 0/1 labels.")
        return features.astype(np.float32), labels.astype(np.float32)

    X_train, y_train = transform(X_train, y_train)
    X_test, y_test = transform(X_test, y_test)

    train_ds = TensorDataset(torch.tensor(X_train), torch.tensor(y_train))
    val_ds = (
        TensorDataset(torch.tensor(X_val), torch.tensor(y_val))
        if X_val is not None and y_val is not None
        else None
    )
    test_ds = TensorDataset(torch.tensor(X_test), torch.tensor(y_test))

    return {
        "train": train_ds,
        "val": val_ds,
        "test": test_ds,
        "feature_scales": FEATURE_SCALES.copy(),
        "sample_counts": {
            "train": len(train_ds),
            "val": len(val_ds) if val_ds is not None else 0,
            "test": len(test_ds),
        },
    }


def get_data_loader(dataset, batch_size: int = 32, shuffle: bool = True):
    """Wrap a dataset in a PyTorch DataLoader with caller-selected batching.

    Args:
        dataset: PyTorch dataset, normally one returned by
            ``prepare_local_dataset``.
        batch_size: Number of examples per batch.
        shuffle: Whether the loader randomizes example order.

    Returns:
        DataLoader consumed by a training or evaluation function.
    """
    return DataLoader(dataset, batch_size=batch_size, shuffle=shuffle)


__all__ = ["EXPECTED_COLUMNS", "load_hospital1_csv", "prepare_local_dataset", "get_data_loader"]
