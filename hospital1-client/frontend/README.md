# Hospital 01 Frontend

This frontend is the Hospital 01 federated learning client dashboard. It preserves the existing portal and adds a browser-local patient table plus clearly labeled frontend-only training and transfer demonstrations.

## Purpose

The portal provides:
- overview and federation status
- global model metadata
- dataset readiness state
- Hospital 01 patient records loaded from `../data/hospital1.csv`
- browser-local additions saved in local storage (the source CSV is not changed)
- local training and central-server transfer demonstrations (no model is trained and no transfer is performed)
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

From `hospital1-client/`:

```bash
python3 -m http.server 8000
```

Then open:

```text
http://localhost:8000/frontend/
```

Optional API override:

```text
http://localhost:8000/frontend/?api=https://127.0.0.1:8443
```

The CSV is fetched from the Hospital 01 client directory. If the central server is not running, the existing portal displays unavailable states while the local patient table remains usable.

## Verified endpoints used

This frontend only calls routes that are already present in the existing project:

- `GET /health`
- `GET /training/status`
- `GET /training/model?client_id=hospital_01`
- `GET /monitoring/clients`
- `GET /monitoring/round`
- `GET /monitoring/metrics`
- `GET /monitoring/privacy`
- `GET /monitoring/anomalies`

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
- training and transfer animations are demonstrations only; they do not train a model, establish a secure connection, or contact the central server
- hospital identity is treated as a local identifier only, not proof of authentication
- no raw patient data is uploaded from the browser
