from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from sklearn.model_selection import train_test_split
from torch.utils.data import DataLoader, TensorDataset


FEATURE_COLUMNS = [
    "Pregnancies",
    "Glucose",
    "BloodPressure",
    "SkinThickness",
    "Insulin",
    "BMI",
    "DiabetesPedigreeFunction",
    "Age",
]
# The order here is also the model input-vector order used by the round protocol.
LABEL_COLUMN = "Outcome"
FEATURE_SCALES = np.array([20, 250, 150, 120, 1000, 80, 3, 120], dtype=np.float32)


@dataclass
class PreprocessedData:
    """Prepared loaders, arrays, and fitted transforms for one local dataset split."""

    feature_names: list[str]
    input_dim: int
    train_loader: DataLoader
    val_loader: DataLoader
    x_train: np.ndarray
    y_train: np.ndarray
    x_val: np.ndarray
    y_val: np.ndarray
    feature_scales: np.ndarray


def load_dataset(path: str | Path) -> pd.DataFrame:
    """Read the client CSV and require all configured feature and outcome columns.

    Args:
        path: Dataset path resolved by ClientConfig.
    Returns:
        Raw pandas frame with the expected diabetes columns.
    Flow:
        Called first by prepare_data before splitting and fitting transforms.
    """
    frame = pd.read_csv(path)
    missing = [column for column in FEATURE_COLUMNS + [LABEL_COLUMN] if column not in frame.columns]
    if missing:
        raise ValueError(f"Dataset is missing required columns: {missing}")
    return frame


def prepare_data(
    path: str | Path,
    batch_size: int,
    test_path: str | Path | None = None,
    validation_ratio: float = 0.2,
    seed: int = 42,
) -> PreprocessedData:
    """Prepare a fixed per-hospital train/test split using shared feature scaling.

    Args:
        path: Local training CSV path from ClientConfig.
        test_path: Optional separate local test CSV; omitted callers get a deterministic split.
        batch_size: Number of examples per DataLoader batch.
        validation_ratio: Fraction reserved for validation.
        seed: Random split seed supplied by client configuration.
    Returns:
        PreprocessedData with loaders, transformed arrays, feature order, and shared scales.
    Flow:
        Hospital2Client caches this result and supplies its loaders to train_local_model.
    """
    train_frame = load_dataset(path)

    def transform(frame: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
        features = frame[FEATURE_COLUMNS].to_numpy(dtype=np.float32)
        labels = frame[LABEL_COLUMN].to_numpy(dtype=np.float32)
        if np.isinf(features).any() or not np.isfinite(labels).all():
            raise ValueError("Dataset contains infinite feature values or invalid labels.")
        features = np.where(np.isnan(features), 0.0, features)
        if not np.isin(labels, [0.0, 1.0]).all():
            raise ValueError("Outcome must contain only binary 0/1 labels.")
        return features / FEATURE_SCALES, labels

    x_train, y_train = transform(train_frame)
    if test_path is None:
        x_train, x_val, y_train, y_val = train_test_split(
            x_train,
            y_train,
            test_size=validation_ratio,
            random_state=seed,
            stratify=y_train if len(np.unique(y_train)) > 1 else None,
        )
    else:
        x_val, y_val = transform(load_dataset(test_path))

    train_dataset = TensorDataset(
        torch.tensor(x_train, dtype=torch.float32),
        torch.tensor(y_train, dtype=torch.float32),
    )
    val_dataset = TensorDataset(
        torch.tensor(x_val, dtype=torch.float32),
        torch.tensor(y_val, dtype=torch.float32),
    )

    train_loader = DataLoader(train_dataset, batch_size=batch_size, shuffle=True)
    val_loader = DataLoader(val_dataset, batch_size=batch_size, shuffle=False)
    return PreprocessedData(
        feature_names=FEATURE_COLUMNS,
        input_dim=len(FEATURE_COLUMNS),
        train_loader=train_loader,
        val_loader=val_loader,
        x_train=x_train,
        y_train=y_train,
        x_val=x_val,
        y_val=y_val,
        feature_scales=FEATURE_SCALES.copy(),
    )
