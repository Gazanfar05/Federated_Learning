# Hospital 02 Frontend Endpoint Inventory

This document distinguishes verified endpoints from proposed contracts.

## Verified central endpoints (implemented in secure-federated-learning server)

- `GET /health`
- `GET /training/status`
- `GET /training/model?client_id=hospital_02`
- `GET /monitoring/clients`

These routes are currently used by this frontend and are considered verified.

## Existing client API not used by the browser demo

- `POST /training/update` is an existing central client endpoint. The server requires an authenticated Hospital 02 client identity and a valid protected update payload; the Hospital 02 Python client supplies its mTLS certificate.
- The browser demonstration neither has access to that private client key nor creates a genuine protected update, so it deliberately does not call this endpoint or report a real transfer.

## Proposed local-agent endpoints (not currently implemented in this repository)

These routes are contracts for a future hospital-local validation/evaluation agent:

- `GET /dataset/validation/latest`
- `GET /dataset/validation/history`
- `GET /dataset/features/quality/latest`
- `GET /evaluation/latest`
- `GET /evaluation/history`
- `GET /evaluation/comparison?left_version=<x>&right_version=<y>`
- `GET /timeline/events`

The frontend treats these endpoints as optional. If unavailable, the UI shows explicit empty/unavailable states.

## Explicit non-goals in this frontend

- No raw patient record retrieval.
- No CSV upload from browser to central server.
- No real training trigger, model update submission, or federation control operations from this frontend.
- No fabricated local quality or evaluation metrics.
