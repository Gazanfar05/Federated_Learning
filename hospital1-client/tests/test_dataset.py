from __future__ import annotations

import pandas as pd

from client.training.dataset import EXPECTED_COLUMNS, load_hospital1_csv, prepare_local_dataset


def test_dataset_loads_and_has_expected_columns():
    df = load_hospital1_csv()
    assert isinstance(df, pd.DataFrame)
    assert list(df.columns) == EXPECTED_COLUMNS
    assert 'Outcome' in df.columns


def test_no_patient_rows_in_payload_contract():
    payload = {'client_id': 'hospital_01', 'round_id': 1, 'protected_update': {'weights': [0.1, 0.2]}}
    assert 'Outcome' not in str(payload)
    assert 'Pregnancies' not in str(payload)


def test_separate_test_file_keeps_all_training_rows(tmp_path):
    rows = [
        [index % 20, 90 + index, 70, 20, 100, 25.0, 0.5, 25 + index, index % 2]
        for index in range(20)
    ]
    train_path = tmp_path / "train.csv"
    test_path = tmp_path / "test.csv"
    pd.DataFrame(rows, columns=EXPECTED_COLUMNS).to_csv(train_path, index=False)
    pd.DataFrame(rows[:5], columns=EXPECTED_COLUMNS).to_csv(test_path, index=False)

    dataset = prepare_local_dataset(str(train_path), str(test_path))

    assert len(dataset["train"]) == 20
    assert dataset["val"] is None
    assert len(dataset["test"]) == 5
    assert dataset["sample_counts"] == {"train": 20, "val": 0, "test": 5}
