from __future__ import annotations

import numpy as np
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score


def compute_classification_metrics(y_true, y_pred, y_prob=None):
    """Compute binary classification metrics from evaluation labels/predictions.

    Args:
        y_true: Ground-truth labels from a local evaluation batch.
        y_pred: Thresholded predictions corresponding to ``y_true``.
        y_prob: Optional probabilities for adding ROC-AUC when computable.

    Returns:
        Dictionary with accuracy, precision, recall, F1, and optional ROC-AUC.
    """
    metrics = {
        "accuracy": float(accuracy_score(y_true, y_pred)),
        "precision": float(precision_score(y_true, y_pred, zero_division=0)),
        "recall": float(recall_score(y_true, y_pred, zero_division=0)),
        "f1": float(f1_score(y_true, y_pred, zero_division=0)),
    }
    if y_prob is not None:
        try:
            from sklearn.metrics import roc_auc_score

            metrics["roc_auc"] = float(roc_auc_score(y_true, y_prob))
        except Exception:
            pass
    return metrics


def update_norm(parameters):
    """Compute the L2 norm of a tensor-like or array-like parameter collection.

    Args:
        parameters: Model/update values from a caller; tensors are detached and
            moved to CPU before flattening.

    Returns:
        Scalar Euclidean norm used by update diagnostics.
    """
    if hasattr(parameters, "detach"):
        flat = parameters.detach().cpu().numpy().ravel()
    else:
        flat = np.asarray(parameters, dtype=float).ravel()
    return float(np.linalg.norm(flat))


__all__ = ["compute_classification_metrics", "update_norm"]
