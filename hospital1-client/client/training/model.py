from __future__ import annotations

import torch
from torch import nn


class DiabetesMLP(nn.Module):
    """Small feed-forward binary classifier for the eight local input features.

    ``forward`` maps feature batches to one logit per row. The coordinator uses
    the matching sorted state-dict weights to restore global server parameters.
    """

    def __init__(self, input_dim: int = 8):
        """Create the sequential MLP with a configurable feature width.

        Args:
            input_dim: Number of standardized dataset features supplied by the
                training pipeline (eight by default).

        Returns:
            None; initializes the layers used by ``forward``.
        """
        super().__init__()
        self.network = nn.Sequential(
            nn.Linear(input_dim, 16),
            nn.ReLU(),
            nn.Dropout(p=0.1),
            nn.Linear(16, 16),
            nn.ReLU(),
            nn.Linear(16, 1),
        )

    def forward(self, x):
        """Map a feature batch through the MLP to binary-classification logits.

        Args:
            x: Tensor whose final dimension matches ``input_dim``; supplied by
                the local training DataLoader.

        Returns:
            One raw logit per input row, consumed by the loss/evaluation code.
        """
        return self.network(x)

    def get_flattened_parameters(self):
        """Return detached model parameters concatenated in module order.

        Returns:
            One flat tensor; available to callers needing a vector form.
        """
        return torch.cat([p.detach().flatten() for p in self.parameters()])


def create_model(input_dim: int = 8) -> DiabetesMLP:
    """Construct the project's standard DiabetesMLP for the requested width.

    Args:
        input_dim: Feature count from the local dataset/model protocol.

    Returns:
        A new model instance used by the round coordinator.
    """
    return DiabetesMLP(input_dim=input_dim)


__all__ = ["DiabetesMLP", "create_model"]
