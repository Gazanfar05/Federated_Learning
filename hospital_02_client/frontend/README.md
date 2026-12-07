# Hospital 02 Frontend - Federated Learning Client

Hospital identity:

- `hospital_02`
- `Hospital 02 – Federated Learning Client`

This frontend preserves the existing dataset-quality and evaluation dashboard and adds a Hospital 02-only patient database and clearly labeled local training/communication demonstrations.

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

- Central API base URL (default `https://127.0.0.1:8443`)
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
- Added records are stored in browser local storage under the Hospital 02-specific key `hospital_02_patient_records_v1`; the source CSV is not changed.
- Browser storage is for synthetic demonstration records only. Do not enter identifiable patient data.
- The patient table does not read or write Hospital 01 or Hospital 03 data.

## Local training and communication demonstration

The Local Training page animates progress and records browser-local activity timestamps. It does not execute model training or send a model update. The existing central `POST /training/update` endpoint requires the Hospital 02 mTLS identity and a genuine protected update; this browser workflow has neither and makes no request to it.

## Privacy and safety behavior

- Raw rows are displayed only in the Hospital 02 patient database page.
- No CSV upload or patient-data API request is made.
- Existing central/local aggregate dashboards remain unchanged and show explicit unavailable states when their data sources are absent.

## Current integration status

Central status/model metadata is supported through verified server endpoints.

Local dataset validation and local evaluation require a future hospital-local agent exposing approved aggregate summaries.

See:

- `INTEGRATION_GAPS.md`
