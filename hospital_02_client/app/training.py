from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import torch
from torch import nn

from .utils import flatten_state_dict


class DiabetesMLP(nn.Module):
    """Binary-classification MLP matching the configured eight-feature diabetes dataset."""

    def __init__(self, input_dim: int = 8, hidden_dim: int = 16) -> None:
        """Create a two-hidden-layer network ending in one binary logit.

        Args:
            input_dim: Feature count from PreprocessedData.
            hidden_dim: Width of each hidden linear layer.
        """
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
        """Map one batch of feature rows to binary-classification logits.

        Args:
            x: Float tensor shaped batch-by-feature, supplied by a DataLoader.
        Returns:
            One squeezed logit per row, consumed by BCEWithLogitsLoss.
        """
        return self.net(x).squeeze(-1)


def build_model(input_dim: int = 8) -> DiabetesMLP:
    """Construct the client model for the requested preprocessed feature width.

    Args:
        input_dim: Feature count from the local data pipeline or model metadata.
    Returns:
        A newly initialized DiabetesMLP used for local training.
    """
    return DiabetesMLP(input_dim=input_dim)


def state_dict_to_vector(model: nn.Module) -> np.ndarray:
    """Flatten model parameters in the stable sorted-key order used by the protocol.

    Args:
        model: PyTorch model whose state is being represented.
    Returns:
        Float32 parameter vector from flatten_state_dict.
    Flow:
        Used to compare a locally trained model with the global model baseline.
    """
    return flatten_state_dict(model.state_dict())


def vector_to_state_dict(model: nn.Module, vector: np.ndarray) -> dict[str, torch.Tensor]:
    """Rebuild a model state mapping from the protocol's flattened parameter vector.

    Args:
        model: Model whose sorted state keys and tensor shapes define the layout.
        vector: Global parameter vector received from the server.
    Returns:
        Tensor mapping suitable for model.load_state_dict.
    Raises:
        ValueError if the vector runs out before a tensor is fully reconstructed.
    Flow:
        Hospital2Client loads the returned state before computing its local model delta.
    """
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
    """Calculate local-minus-global parameter differences as one flat vector.

    Args:
        global_model: Baseline model before local optimization.
        local_model: Model after local optimization.
    Returns:
        Difference vector in the shared sorted-key parameter order.
    """
    return state_dict_to_vector(local_model) - state_dict_to_vector(global_model)


@dataclass
class TrainingResult:
    """Model and validation/training-size summary returned after local optimization."""

    model: nn.Module
    loss: float
    accuracy: float
    num_samples: int


def _evaluate(model: nn.Module, loader: torch.utils.data.DataLoader) -> tuple[float, float]:
    """Evaluate binary logits on a validation loader without tracking gradients.

    Args:
        model: Trained model to score.
        loader: Validation batches produced by preprocessing.
    Returns:
        Sample-weighted mean BCE loss and threshold-0.5 accuracy.
    Flow:
        Called at the end of train_local_model to build the result metrics.
    """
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
    """Optimize model parameters locally and evaluate the final model.

    Args:
        model: Initialized model, optionally loaded with the current global weights.
        train_loader: Shuffled local training batches from prepare_data.
        val_loader: Held-out local validation batches.
        epochs: Number of local passes configured by ClientConfig.
        learning_rate: Adam optimizer step size from ClientConfig.
    Returns:
        TrainingResult with the updated model, validation loss/accuracy, and train sample count.
    Flow:
        Called by Hospital2Client's standalone training and round-participation paths; the
        round path then flattens the updated state for submission.
    """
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
