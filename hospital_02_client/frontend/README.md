# Hospital 02 Frontend - Federated Learning Client

Hospital identity:

- `hospital_02`
- `Hospital 02 – Federated Learning Client`

This frontend preserves the existing dataset-quality and evaluation dashboard and adds a Hospital 02-only patient database, a real shared-round control, and feature-only global-model prediction.

## Design profile

- Dark navy analytical interface with cyan/blue accents
- Technical typography with compact research-oriented panels
- Strong empty/error/loading handling
- No fabricated training or evaluation metrics
- No patient-level record display

## What this portal includes

Pages:

- Data Intelligence Overview
- Dataset Validation
- Feature Quality
- Evaluation Laboratory
- Model Comparison (read-only)
- Dataset and Model History (timeline)
- Local Training (coordinator-backed round status and shared-round action)
- Patient Database (local records and transient diabetes prediction)

Architecture modules:

- `js/config/hospital-config.js`: Hospital identity and runtime defaults
- `js/services/api-service.js`: Centralized API service
- `js/components/portal-controller.js`: Page orchestration and data refresh logic
- `js/components/local-dashboard.js`: Hospital 02 patient table, browser-local additions, and demo workflows
- `js/components/state-components.js`: Reusable rendering for loading/empty/error and metric blocks
- `js/components/charts.js`: Lightweight chart rendering
- `js/utils/dom.js`: Safe text and DOM utilities

## Run locally

```bash
cd /Users/aman/Federated_Learning/hospital_02_client/frontend
python3 serve.py --port 3002 --open
```

Then open:

- `http://localhost:3002`

## Configuration

Use the in-app API Settings panel to configure:

- Central API base URL (default `http://localhost:8443`)
- Local agent API base URL (optional; required for dataset/evaluation reports)
- Request timeout
- Stale-data threshold

Settings are saved in browser local storage under `hospital_02_frontend_settings`.

## Verified vs proposed endpoints

See:

- `ENDPOINT_INVENTORY.md`

The portal only assumes central endpoints that are verified in the current server code. All local-agent routes are treated as proposed contracts.

## Hospital 02 local dataset

- The patient table reads only `data/hospital2.csv`, served at `/data/hospital2.csv` by `serve.py`.
- Dataset readiness and basic schema/numeric/range checks are computed locally from that CSV; patient rows are not sent to the central server.
- Added records are stored in browser local storage under the Hospital 02-specific key `hospital_02_patient_records_v1`; the source CSV is not changed.
- Browser storage is for synthetic demonstration records only. Do not enter identifiable patient data.
- The patient table does not read or write Hospital 01 or Hospital 03 data.

## Federated training and prediction

The Local Training page's **Start Local Training & Send Update** action starts one shared round through `POST /training/local/start-round`. All three connected hospital workers independently join, train on their local partitions, and submit mTLS-protected updates; starting one client alone cannot produce a complete round.

The Patient Database's diabetes check sends only eight numeric feature values to `POST /training/predict`, which runs the current aggregated global model and does not persist the request. Use synthetic values only; the result is a classroom demo and not a medical diagnosis.

## Privacy and safety behavior

- Raw rows are displayed only in the Hospital 02 patient database page.
- CSV records and added patient rows are not uploaded. The explicit prediction form sends its entered feature values to the coordinator and does not save them.
- Existing central/local aggregate dashboards remain unchanged and show explicit unavailable states when their data sources are absent.

## Current integration status

The overview reads the coordinator-reported model version and round from `GET /health`. Full model metadata remains protected by hospital mTLS and is not fetched by the browser.

Basic dataset readiness is verified locally. Advanced validation history and local evaluation still require a hospital-local agent exposing approved aggregate summaries.

See:

- `INTEGRATION_GAPS.md`
