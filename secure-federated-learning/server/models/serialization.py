from __future__ import annotations

import numpy as np
import torch


def state_dict_to_serialized_bytes(state_dict: dict[str, torch.Tensor]) -> bytes:
    """Flatten a tensor state dictionary into deterministic float32 bytes.

    The client/server serialization caller supplies tensors; sorted keys define
    the byte order, and the result can be transported as binary or base64.
    """
    flat = []
    for key in sorted(state_dict):
        flat.append(state_dict[key].detach().cpu().numpy().ravel())
    full = np.concatenate(flat) if flat else np.array([], dtype=np.float32)
    return full.astype(np.float32).tobytes()


def serialized_bytes_to_state_dict(raw: bytes, template: dict[str, torch.Tensor]) -> dict[str, torch.Tensor]:
    """Rebuild ordered tensors from bytes using a model template.

    The byte payload and matching template come from the update protocol; the
    result is a state dictionary for a model loader.
    """
    flat = np.frombuffer(raw, dtype=np.float32)
    result: dict[str, torch.Tensor] = {}
    offset = 0
    for key in sorted(template):
        tensor = template[key]
        count = int(np.prod(tensor.shape))
        slice_ = flat[offset : offset + count]
        if slice_.size != count:
            raise ValueError(f"Insufficient data for tensor {key!r}.")
        result[key] = torch.tensor(slice_.reshape(tensor.shape), dtype=tensor.dtype)
        offset += count
    return result


def tensor_to_flat_list(tensor: torch.Tensor) -> list[float]:
    """Convert one model tensor to a CPU-backed flattened JSON-ready list."""
    return tensor.detach().cpu().numpy().astype(float).ravel().tolist()


def flat_list_to_tensor(values: list[float], shape: tuple[int, ...]) -> torch.Tensor:
    """Reshape protocol values to the requested tensor shape for model loading."""
    arr = np.asarray(values, dtype=np.float32).reshape(shape)
    return torch.tensor(arr)
