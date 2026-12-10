from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import torch
from torch import nn

from .utils import flatten_state_dict


class DiabetesMLP(nn.Module):
    """Binary-classification MLP whose input width matches the prepared feature schema."""

    def __init__(self, input_dim: int = 8, hidden_dim: int = 16) -> None:
        """Build the hidden-layer network from feature and hidden dimensions supplied by build_model."""
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(input_dim, hidden_dim),
            nn.ReLU(),
            nn.Dropout(0.1),
            nn.Linear(hidden_dim, hidden_dim),
            nn.ReLU(),
            nn.Linear(hidden_dim, 1),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        """Map a feature batch to one logit per row for BCEWithLogitsLoss and evaluation."""
        return self.net(x).squeeze(-1)


def build_model(input_dim: int = 8) -> DiabetesMLP:
    """Create the client's MLP with the current preprocessed input width for training or model loading."""
    return DiabetesMLP(input_dim=input_dim)


def state_dict_to_vector(model: nn.Module) -> np.ndarray:
    """Flatten model parameters in deterministic key order for update arithmetic and transmission."""
    return flatten_state_dict(model.state_dict())


def vector_to_state_dict(model: nn.Module, vector: np.ndarray) -> dict[str, torch.Tensor]:
    """Reshape a coordinator vector into the model's tensor layout for loading a global starting model."""
    vector = np.asarray(vector, dtype=np.float32).ravel()
    state = model.state_dict()
    offset = 0
    restored: dict[str, torch.Tensor] = {}
    for key in sorted(state):
        tensor = state[key]
        count = int(np.prod(tensor.shape))
        slice_ = vector[offset : offset + count]
        if slice_.size != count:
            raise ValueError(f"Insufficient values for tensor {key!r}.")
        restored[key] = torch.tensor(slice_.reshape(tensor.shape), dtype=tensor.dtype)
        offset += count
    return restored


def model_update_vector(global_model: nn.Module, local_model: nn.Module) -> np.ndarray:
    """Compute local-minus-global flattened parameters for a federated round update."""
    return state_dict_to_vector(local_model) - state_dict_to_vector(global_model)


@dataclass
class TrainingResult:
    """Return the trained model, validation metrics, and number of training examples to the client."""

    model: nn.Module
    loss: float
    accuracy: float
    num_samples: int


def _evaluate(model: nn.Module, loader: torch.utils.data.DataLoader) -> tuple[float, float]:
    """Evaluate logits against the validation loader and return mean BCE loss and threshold accuracy."""
    criterion = nn.BCEWithLogitsLoss()
    model.eval()
    total_loss = 0.0
    correct = 0
    total = 0
    with torch.no_grad():
        for features, labels in loader:
            logits = model(features)
            loss = criterion(logits, labels)
            total_loss += float(loss.item()) * len(features)
            predictions = (torch.sigmoid(logits) >= 0.5).float()
            correct += int((predictions == labels).sum().item())
            total += len(features)
    average_loss = total_loss / max(total, 1)
    accuracy = correct / max(total, 1)
    return average_loss, accuracy


def evaluate_model(model: nn.Module, loader: torch.utils.data.DataLoader) -> tuple[float, float]:
    """Evaluate the current model on the supplied held-out local dataset."""
    return _evaluate(model, loader)


def train_local_model(model: nn.Module, train_loader: torch.utils.data.DataLoader, val_loader: torch.utils.data.DataLoader, epochs: int, learning_rate: float) -> TrainingResult:
    """Optimize model weights over training batches, evaluate on validation data, and return metrics to the round workflow."""
    optimizer = torch.optim.Adam(model.parameters(), lr=learning_rate)
    criterion = nn.BCEWithLogitsLoss()
    model.train()
    for _ in range(epochs):
        for features, labels in train_loader:
            optimizer.zero_grad(set_to_none=True)
            logits = model(features)
            loss = criterion(logits, labels)
            loss.backward()
            optimizer.step()
    val_loss, val_accuracy = _evaluate(model, val_loader)
    return TrainingResult(model=model, loss=val_loss, accuracy=val_accuracy, num_samples=len(train_loader.dataset))
