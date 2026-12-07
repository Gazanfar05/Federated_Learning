"""Build private per-hospital training CSVs from the available local sources."""

from __future__ import annotations

import argparse
from pathlib import Path

import pandas as pd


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
COLUMNS = FEATURES + ["Outcome"]


def main() -> int:
    """Combine each hospital's expanded inputs into its configured training CSV.

    Command-line roots select ``datasets/expanded`` and
    ``data/federated_training`` by default. Schema checks precede writing each
    hospital file, which Compose mounts read-only for OpenFL collaborators.
    """
    parser = argparse.ArgumentParser()
    parser.add_argument("--expanded-root", type=Path, default=Path("datasets/expanded"))
    parser.add_argument("--output-root", type=Path, default=Path("data/federated_training"))
    args = parser.parse_args()

    args.output_root.mkdir(parents=True, exist_ok=True)
    for hospital in ("01", "02", "03"):
        sources = [
            args.expanded_root / f"hospital{int(hospital)}.csv",
            args.expanded_root / f"hospital_{hospital}.csv",
        ]
        missing = [str(path) for path in sources if not path.is_file()]
        if missing:
            raise FileNotFoundError(f"Missing training dataset(s): {', '.join(missing)}")
        frames = [pd.read_csv(path) for path in sources]
        for path, frame in zip(sources, frames):
            if list(frame.columns) != COLUMNS:
                raise ValueError(f"{path} does not match the required diabetes schema.")
        combined = pd.concat(frames, ignore_index=True)
        output = args.output_root / f"hospital_{hospital}.csv"
        combined.to_csv(output, index=False)
        print(f"{output}: {len(combined)} rows")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
