# Global model testing data

Place held-out CSV files here. The evaluator accepts either naming style:

- `hospital_01_test.csv`
- `hospital_02_test.csv`
- `hospital_03_test.csv`
- `testing_dataset_01.csv`
- `testing_dataset_02.csv`
- `testing_dataset_03.csv`

Each file must contain the eight feature columns and `Outcome`. Do not copy
rows from the federated training datasets into these files. The evaluator
expects `Outcome` so it can calculate accuracy. The evaluator uses the
corresponding federated training CSV to reproduce its imputation and
standardization statistics; it does not fit preprocessing on the test data.

After adding the files, run from `openfl-diabetes-workspace`:

```bash
python scripts/evaluate_global_model.py
```
