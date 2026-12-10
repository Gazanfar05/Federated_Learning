# Hospital 01 Frontend

This frontend is the Hospital 01 federated learning client dashboard. It includes a browser-local patient table, a real shared-round control, and feature-only diabetes prediction against the current global model.

## Purpose

The portal provides:
- overview and federation status
- global model metadata
- dataset readiness state
- Hospital 01 patient records loaded from `../data/hospital1.csv`
- browser-local additions saved in local storage (the source CSV is not changed)
- a control to start a shared round; all connected hospital workers train on their local partitions and submit updates
- a feature-only diabetes prediction form using the aggregated global model
- evaluation readiness
- update review placeholder
- activity history

## Folder structure

- `index.html` — application shell
- `styles.css` — medical research styling
- `config.js` — fixed hospital identity and API base URL
- `api.js` — centralized API client
- `components.js` — reusable UI helpers
- `app.js` — initialization and view rendering

## How to run locally

From `hospital1-client/frontend/`:

```bash
python3 serve.py --port 8080
```

Then open:

```text
http://localhost:8080/
```

Optional API override:

```text
http://localhost:8080/?api=http://localhost:8443
```

The frontend server exposes the local CSV at `/data/hospital1.csv` for the browser preview. If the central server is not running, the existing portal displays unavailable states while the local patient table remains usable.
Dataset readiness is computed in this browser from the local CSV's required columns, numeric values, and configured ranges. The row data is not sent to the server. Current model version and round are read from public coordinator health/status responses; full model metadata remains certificate-protected.

## Verified endpoints used

This frontend only calls routes that are already present in the existing project:

- `GET /health`
- `GET /training/status`
- `GET /monitoring/clients`
- `GET /monitoring/round`
- `GET /monitoring/metrics`
- `GET /monitoring/privacy`
- `GET /monitoring/anomalies`
- `POST /training/local/start-round` (loopback-only demo control; requires all three hospital workers connected)
- `POST /training/predict` (loopback-only, transient feature-only inference)

The browser does not call the certificate-protected model-weight or update routes. Prediction values are sent to the coordinator for inference but are not stored. Use synthetic values only; predictions are not medical advice.

## Future endpoints required for full integration

These are placeholders for real backend work that does not exist yet:

- dataset validation status endpoint
- dataset schema validation result endpoint
- local evaluation metrics endpoint
- OpenFL training job metadata endpoint
- model artifact download endpoint
- model artifact digest verification endpoint
- operation history endpoint for real events
- update review metadata endpoint

## Design notes

- White and off-white surfaces with deep navy, teal, and blue accents
- clinical research interface with professional spacing and clear hierarchy
- modular, easy to extend for real API contracts
- read-only placeholder states instead of fake training data

## Security caveats

- no certificates, private keys, passwords, or patient records are embedded in frontend code
- the patient table reads only Hospital 01's CSV; new entries are stored in this browser and are not written to the source file
- browser storage is for synthetic demonstration records only; do not enter identifiable patient data
- the round-start action requires the three live hospital client workers; they perform local training and submit model updates over mTLS
- the prediction form sends only its eight feature values to the local coordinator; it does not persist inputs or add them to the patient database
- hospital identity is treated as a local identifier only, not proof of authentication
- no raw patient data is uploaded from the browser
