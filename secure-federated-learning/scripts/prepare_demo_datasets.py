from __future__ import annotations

import argparse
from pathlib import Path

import pandas as pd
from sklearn.model_selection import train_test_split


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
REPO_ROOT = Path(__file__).resolve().parents[2]
HOSPITALS = {
    "01": ("hospital1-client", "hospital1.csv", "hospital_01.csv"),
    "02": ("hospital_02_client", "hospital2.csv", "hospital_02.csv"),
    "03": ("hospital_03_client", "hospital3.csv", "hospital_03.csv"),
}


def prepare_hospital_split(
    expanded_root: Path,
    output_root: Path,
    hospital_id: str,
    test_size: float = 0.2,
    seed: int = 42,
) -> tuple[int, int]:
    """Combine one hospital's expanded inputs and create a stratified local split."""
    client_dir, *filenames = HOSPITALS[hospital_id]
    frames = []
    for filename in filenames:
        path = expanded_root / filename
        if not path.is_file():
            raise FileNotFoundError(f"Missing expanded dataset: {path}")
        frame = pd.read_csv(path)
        if list(frame.columns) != COLUMNS:
            raise ValueError(f"{path} does not match the required diabetes schema.")
        if frame.empty or not frame.apply(pd.to_numeric, errors="coerce").notna().all().all():
            raise ValueError(f"{path} contains empty or non-numeric data.")
        if not frame["Outcome"].isin([0, 1]).all():
            raise ValueError(f"{path} contains non-binary Outcome values.")
        frames.append(frame)

    combined = pd.concat(frames, ignore_index=True)
    train, test = train_test_split(
        combined,
        test_size=test_size,
        random_state=seed + int(hospital_id),
        stratify=combined["Outcome"],
    )
    train = train.reset_index(drop=True)
    test = test.reset_index(drop=True)

    if not set(map(tuple, train.to_numpy())).isdisjoint(set(map(tuple, test.to_numpy()))):
        raise ValueError(f"Hospital {hospital_id} train/test split contains duplicate rows.")

    output_dir = output_root / client_dir / "data" / "federated"
    output_dir.mkdir(parents=True, exist_ok=True)
    train.to_csv(output_dir / "train.csv", index=False)
    test.to_csv(output_dir / "test.csv", index=False)
    return len(train), len(test)


def main() -> int:
    parser = argparse.ArgumentParser(description="Prepare expanded per-hospital train/test datasets.")
    parser.add_argument(
        "--expanded-root",
        type=Path,
        default=REPO_ROOT / "openfl-diabetes-workspace" / "datasets" / "expanded",
    )
    parser.add_argument("--output-root", type=Path, default=REPO_ROOT)
    parser.add_argument("--test-size", type=float, default=0.2)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    if not 0 < args.test_size < 1:
        raise ValueError("--test-size must be between 0 and 1.")

    for hospital_id in HOSPITALS:
        train_rows, test_rows = prepare_hospital_split(
            args.expanded_root,
            args.output_root,
            hospital_id,
            test_size=args.test_size,
            seed=args.seed,
        )
        print(f"Hospital {hospital_id}: {train_rows} train rows, {test_rows} test rows")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
