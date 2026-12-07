# Hospital 03 — Federated Learning Client

A standalone browser frontend for **Hospital 03 – Federated Learning Client**. It preserves the existing zero-build, vanilla JavaScript dashboard and adds a local patient table plus clearly labeled frontend-only training and transfer demonstrations.

## Run locally

From `hospital_03_client/frontend`, run the local static server:

```bash
python3 serve.py
```

Open <http://127.0.0.1:4173>. The server serves only Hospital 03's own `data/hospital3.csv` at `/data/hospital3.csv`. The page uses the coordinator URL in frontend configuration for existing read-only dashboard requests. Do not enter URL credentials or secrets.

The coordinator must allow browser CORS requests from the frontend origin. Existing API requests remain unauthenticated GET requests and do not perform client-certificate authentication.

## Current endpoint inventory

| Method | Endpoint | Portal use | What the response establishes |
| --- | --- | --- | --- |
| `GET` | `/health` | Coordinator health and last successful check | The API returned its health response; it does not establish an authenticated browser session, certificate validation, or OpenFL participation. |
| `GET` | `/model/current?client_id=hospital_03` | Current model metadata | The coordinator returned its model snapshot fields. The `update_hash` value is displayed as untrusted metadata, not as a trusted digest. |

The existing read-only dashboard does not call registration, heartbeat, training join, model update, completion, or administrative routes.

## Hospital 03 patient data

- The patient table loads only Hospital 03's `data/hospital3.csv`.
- Added records are stored in browser local storage under `hospital_03_patient_records_v1`; the CSV is not changed and records are not sent to any server.
- Browser storage is for synthetic demonstration records only. Do not enter identifiable patient data.
- Hospital 01 and Hospital 02 datasets are not accessed.

## Local training and transfer demonstration

The Local Training page presents a timed sequence and browser-local activity timestamps. It does not train a model, encrypt parameters, open a secure connection, or submit an update. Although the server implements `POST /training/update`, the endpoint requires an authenticated Hospital 03 mTLS client and a genuine protected update; this browser frontend does not have the client key or create that payload. The transfer result is labeled as a demonstration and reports that no update or server acknowledgement was received.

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
- Existing central dashboard operations remain read-only; the new training and transfer UI makes no API requests.
- Server-provided values are inserted as text; they are not interpreted as HTML.
- The patient database displays Hospital 03's local synthetic dataset only. Certificates, private keys, credentials, and other hospitals' data are not accessed.
- New patient records remain local to this browser and are not written to the source dataset.
- The model endpoint currently returns a placeholder-like `update_hash` (`sha256:global_model_v...`) and does not provide model bytes. The portal labels this as reported metadata and always leaves artifact verification unverified.
- No session, certificate, collaborator, update-review, or structured audit endpoint is currently available. These are shown as unavailable, not as incidents or successful checks.
- Failed reads display the error and preserve any prior successful response with a stale-data indicator. Refresh controls only repeat read-only GET requests.
