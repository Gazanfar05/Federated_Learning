# OpenFL diabetes experiment

This workspace is separate from `secure-federated-learning`. The FastAPI dashboard and its `.venv` remain a demonstration/monitoring app; OpenFL performs the real federated training.

## Participants

One aggregator and three collaborators: `hospital_01`, `hospital_02`, and `hospital_03`.

Each collaborator keeps its own CSV locally. It needs a header, eight numeric feature columns, and a binary target column named `Outcome`. No CSV is committed, exported, or uploaded to the aggregator.

## Run OpenFL in Linux

The host macOS Python environment is not usable for OpenFL 1.9 because its supported gRPC and SciPy native dependencies fail to load on this macOS release. `Dockerfile` supplies a separate Linux/Python 3.10 environment; it does not modify the FastAPI project or its `.venv`.

Build and initialize the experiment with:

```bash
docker compose build
docker compose run --rm tools fx plan initialize
```

The compose file reserves one aggregator and three collaborators. Do not start the `federation` profile until certificates are generated and each collaborator has registered its own local CSV. Every hospital must retain its CSV locally; no patient data belongs in this repository or image.

## Prepare and test the global model

The additional hospital files are combined with the original expanded files
into private runtime inputs:

```bash
python scripts/prepare_federated_data.py
```

Testing data belongs in `datasets/testing/` as
`hospital_01_test.csv`, `hospital_02_test.csv`, and `hospital_03_test.csv`.
Keep it separate from all training files. After adding those files, evaluate
the saved global model with:

```bash
python scripts/evaluate_global_model.py
```

The evaluator tunes a separate threshold per hospital from the training
validation split and saves them under `save/`. It never uses the held-out
testing labels to choose thresholds.

The actual one-round OpenFL run produces `save/last.pbuf` and the converted
testable model `save/openfl_round_1.pt`. A local weighted FedAvg simulation is
also retained as `save/one_round_fedavg.pt`. To run another actual OpenFL
network round, start Docker Desktop and then run:

Training now oversamples the minority class in each collaborator's training
split only. Validation and testing rows are not oversampled or changed.

```bash
docker compose build
docker compose run --rm tools fx plan initialize
docker compose --profile federation up
```
