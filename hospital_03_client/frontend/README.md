# Hospital 03 — Federated Learning Client

A standalone browser frontend for **Hospital 03 – Federated Learning Client**. It preserves the existing zero-build, vanilla JavaScript dashboard and includes a local patient table, shared-round action, and feature-only diabetes prediction.

## Run locally

From `hospital_03_client/frontend`, run the local static server:

```bash
python3 serve.py
```

Open <http://localhost:4173>. The server serves only Hospital 03's own `data/hospital3.csv` at `/data/hospital3.csv`. The page uses the coordinator URL in frontend configuration for read-only health requests. Do not enter URL credentials or secrets.

The coordinator must allow browser CORS requests from the frontend origin. The local demo control and prediction endpoints accept only configured loopback portal origins and loopback callers; model updates and model delivery continue over hospital mTLS workers.

## Current endpoint inventory

| Method | Endpoint | Portal use | What the response establishes |
| --- | --- | --- | --- |
| `GET` | `/health` | Coordinator health, model version, current round | These are coordinator-reported fields; they do not establish an authenticated browser session, certificate validation, model delivery, or OpenFL participation. |
| `GET` | `/training/status` | Round and model status | Reports coordinator state, not hospital authentication or local model delivery. |
| `GET` | `/monitoring/metrics` | Local/central evaluation summaries | Contains aggregate metrics only. |
| `GET` | `/monitoring/updates` | Sanitized update receipts | Does not expose model vectors. |
| `GET` | `/monitoring/events` | Coordinator event timeline | Reports recorded coordinator activity. |
| `POST` | `/training/local/start-round` | Start one shared round from this loopback portal | Requires all three connected hospital workers; workers perform local training and submit updates over mTLS. |
| `POST` | `/training/predict` | Run transient feature-only prediction on the current aggregated model | Sends only entered feature values to the loopback coordinator; values are not persisted. |

The browser does not call certificate-protected model-weight, registration, heartbeat, or update-submission routes.

## Hospital 03 patient data

- The patient table loads only Hospital 03's `data/hospital3.csv`.
- Dataset readiness is computed locally from required columns and row type/range checks; raw records are not sent to the coordinator.
- Added records are stored in browser local storage under `hospital_03_patient_records_v1`; the CSV is not changed and records are not sent to any server.
- The diabetes-check form sends only its eight entered feature values to the coordinator for inference; it does not store them or attach a patient identifier. Use synthetic values only.
- Browser storage is for synthetic demonstration records only. Do not enter identifiable patient data.
- Hospital 01 and Hospital 02 datasets are not accessed.

## Federated training and prediction

The Local Training page starts a real all-hospital coordinator round. Connected workers train only on their own partitions, submit updates over mTLS, and fetch the aggregated model for local evaluation. The browser displays coordinator status and sanitized update receipts; it never receives model weights or submits updates itself.

## Unavailable contracts and required backend work

The following are not currently exposed as read-only portal data. Add and document authenticated contracts before presenting these as observed states:

- **Application session and hospital identity:** a genuine session-status API returning authenticated principal, hospital identifier, issuance/expiry data, and authorization scope. Never accept a browser-supplied hospital ID as identity proof.
- **Certificate status:** a server-side contract that reports certificate identity, trust/expiry state, and validation outcome without disclosing private keys or sensitive TLS settings. Keep certificate authentication in the backend or trusted local agent, not browser JavaScript.
- **Artifact integrity:** a trusted, versioned/signed manifest with algorithm and expected digest, plus a safe artifact retrieval operation returning the exact bytes. A browser or trusted local agent must independently hash those bytes and compare against the trusted expected digest before declaring verification.
- **OpenFL collaborator state:** evidence from the actual OpenFL runtime, clearly separated from application coordinator state.
- **Structured audit events:** a read-only event contract with `event_type`, `timestamp`, `source_type` (`application` or `openfl_lifecycle`), message, trusted source/provenance, and optional `hospital_id`, `round_number`, and `operation_id`. Application and OpenFL lifecycle records must be identified separately. Lifecycle records do not prove model transfer or broadcast success.
- **Update review:** a read-only update record contract with update ID, base version, round, artifact digest, verification and validation states, receipt ID, and acceptance/rejection reason. This portal intentionally does not submit updates.
- **Integrity checks:** backend or agent-backed freshness policy, manifest validation, digest comparison, artifact availability, and update-rejection evidence.

## Security and behavior notes

- `hospital_03` is fixed in frontend configuration. Its presence is configuration only, never proof of authentication.
- Hospital client updates and model delivery remain mTLS-protected; browser controls use only the loopback demo routes.
- Server-provided values are inserted as text; they are not interpreted as HTML.
- The patient database displays Hospital 03's local synthetic dataset only. Certificates, private keys, credentials, and other hospitals' data are not accessed.
- New patient records remain local to this browser and are not written to the source dataset.
- The model endpoint currently returns a placeholder-like `update_hash` (`sha256:global_model_v...`) and does not provide model bytes. The portal labels this as reported metadata and always leaves artifact verification unverified.
- Prediction output is a model demonstration, not a medical diagnosis. Run a completed federated round before using the prediction control.
- Failed reads display the error and preserve any prior successful response with a stale-data indicator. Refresh controls only repeat read-only GET requests.
