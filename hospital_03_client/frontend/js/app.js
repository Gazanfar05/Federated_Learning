import { DEFAULT_API_BASE_URL, HOSPITAL_ID, HOSPITAL_NAME, getApiBaseUrl, saveApiBaseUrl } from "./config.js";
import {
  fetchHealth,
  fetchTrainingStatus,
  fetchMonitoringMetrics,
  fetchUpdateReviews,
  fetchMonitoringEvents,
  startLocalTrainingRound,
} from "./api.js?v=local-status-4";
import { LocalDashboard } from "./local-dashboard.js?v=local-status-4";
import {
  append,
  definitionList,
  element,
  formatTimestamp,
  metadataValue,
  panel,
  renderAuditTimeline,
  renderConnectionStatus,
  renderModelManifest,
  sectionHeading,
  statePill,
} from "./components.js?v=local-status-4";

// Page metadata drives navigation labels; each renderer below builds its matching section.
const pages = {
  overview: { label: "SECURITY OVERVIEW", title: "Security overview" },
  integrity: { label: "MODEL INTEGRITY", title: "Model integrity" },
  identity: { label: "IDENTITY & CONNECTIVITY", title: "Identity & connectivity" },
  updates: { label: "UPDATE REVIEW", title: "Update integrity review" },
  audit: { label: "AUDIT TIMELINE", title: "Audit timeline" },
  warnings: { label: "INTEGRITY WARNINGS", title: "Integrity warnings" },
  patients: { label: "PATIENT DATABASE", title: "Hospital 03 Patient Database" },
  training: { label: "LOCAL TRAINING", title: "Local Training" },
};

// Only health/model endpoint responses and transient UI state are retained; unsupported evidence is not inferred.
const state = {
  page: "overview",
  health: { loading: false, data: null, error: null, updatedAt: null },
  coordinatorStatus: { loading: false, data: null, error: null, updatedAt: null },
  model: { loading: false, data: null, error: null, updatedAt: null },
  metrics: { data: null, error: null, updatedAt: null },
  updateReviews: { data: null, error: null, updatedAt: null },
  events: { data: null, error: null, updatedAt: null },
  trainingActionPending: false,
  trainingActionMessage: "All connected hospital clients will train on their local partitions and send updates.",
  notice: "",
};

const pageContent = document.querySelector("#page-content");
const apiIndicator = document.querySelector("#api-indicator");
const apiIndicatorLabel = document.querySelector("#api-indicator-label");
const announcer = document.querySelector("#announcer");
const localDashboard = new LocalDashboard();

// Delegate navigation, form submission, and refresh actions from stable document containers.
document.querySelector("#refresh-button").addEventListener("click", refreshData);
document.querySelector(".nav-list").addEventListener("click", (event) => {
  const link = event.target.closest("[data-page]");
  if (!link) return;
  event.preventDefault();
  navigate(link.dataset.page);
});
pageContent.addEventListener("submit", (event) => {
  if (event.target.id !== "api-config-form") return;
  event.preventDefault();
  saveApiConfiguration(new FormData(event.target).get("api-url"));
});
pageContent.addEventListener("click", (event) => {
  if (event.target.closest("[data-action='refresh']")) refreshData();
  if (event.target.closest("[data-action='start-local-training']")) startLocalTraining();
});
window.addEventListener("hashchange", () => navigate(location.hash.slice(1), false));

/** Normalize the requested route, synchronize navigation/hash state, and render the selected page. */
function navigate(page, updateHash = true) {
  const nextPage = pages[page] ? page : "overview";
  state.page = nextPage;
  if (updateHash && location.hash !== `#${nextPage}`) location.hash = nextPage;
  document.querySelectorAll(".nav-link").forEach((link) => {
    const active = link.dataset.page === nextPage;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  document.querySelector("#current-section").textContent = pages[nextPage].label;
  render();
}

/** Clear and compose the active page from current state, then update status and announce any notice. */
function render() {
  pageContent.replaceChildren();
  if (state.page === "overview") renderOverview();
  if (state.page === "integrity") renderIntegrity();
  if (state.page === "identity") renderIdentity();
  if (state.page === "updates") renderUpdates();
  if (state.page === "audit") renderAudit();
  if (state.page === "warnings") renderWarnings();
  if (state.page === "patients") localDashboard.renderPatients(pageContent);
  if (state.page === "training") {
    localDashboard.renderTraining(
      pageContent,
      state.coordinatorStatus.data,
      state.metrics.data,
      state.updateReviews.data?.updates || [],
      state.events.data?.events || [],
      state.trainingActionPending,
      state.trainingActionMessage,
    );
  }
  updateApiIndicator();
  if (state.notice) {
    announcer.textContent = state.notice;
    state.notice = "";
  }
}

/** Build the read-only dashboard from health/model snapshots, linking to detailed metadata and audit views. */
function renderOverview() {
  const headingAction = makeRefreshButton();
  pageContent.append(sectionHeading(
    "HOSPITAL 03 · SECURITY OPERATIONS",
    "Security overview",
    "Coordinator connectivity, round progress, local-test metrics, and update receipts reported by the backend.",
    headingAction,
  ));

  const summary = element("div", "summary-grid");
  summary.append(summaryCard("Central API", renderConnectionStatus(state.health), healthDetail()));
  const modelVersion = state.model.data?.model_version;
  const currentRound = state.model.data?.round_id;
  const modelState = modelVersion !== undefined && currentRound !== undefined
    ? `v${modelVersion} · Round ${currentRound}`
    : "Waiting for coordinator";
  const activityState = state.coordinatorStatus.data
    ? state.coordinatorStatus.data.running ? "Training is active." : "No training is currently active."
    : "Training activity is unavailable.";
  summary.append(summaryCard(
    "Coordinator Model",
    statePill(modelState, modelVersion === undefined ? "neutral" : "success"),
    `${activityState} Version and round are coordinator-reported; this is not model-weight delivery.`,
  ));
  const progress = state.coordinatorStatus.data?.training_progress || {};
  summary.append(summaryCard(
    "Round progress",
    statePill(
      state.coordinatorStatus.data?.running
        ? `${progress.submitted_updates || 0}/${progress.required_updates || 0} updates`
        : "Idle",
      state.coordinatorStatus.data?.running ? "pending" : "neutral",
    ),
    state.coordinatorStatus.data?.running
      ? `${progress.percent || 0}% of required hospital updates accepted.`
      : `No active job · current round ${currentRound ?? 0}.`,
  ));
  const localEvaluation = state.metrics.data?.per_hospital?.[HOSPITAL_ID];
  summary.append(summaryCard(
    "Global model evaluation",
    statePill(
      localEvaluation ? `${(localEvaluation.accuracy * 100).toFixed(1)}% accuracy` : "Awaiting first completed round",
      localEvaluation ? "success" : "neutral",
    ),
    localEvaluation
      ? `Model v${localEvaluation.model_version} · ${localEvaluation.test_samples} local test rows.`
      : "This hospital evaluates the aggregated model using its local test split.",
  ));
  const dataset = localDashboard.getDatasetSummary();
  summary.append(summaryCard(
    "Browser CSV Preview",
    statePill(dataset.ready ? "Ready" : dataset.error ? "Not ready" : "Checking", dataset.ready ? "success" : "neutral"),
    dataset.ready
      ? `${dataset.sampleCount} browser CSV preview rows passed schema, numeric, and range checks; records stay in this browser.`
      : dataset.error || "Checking the Hospital 03 local CSV.",
  ));
  summary.append(summaryCard("OpenFL collaborator", statePill("No evidence", "neutral"), "No genuine OpenFL runtime status is exposed."));
  summary.append(summaryCard("Artifact verification", statePill("Not verified", "warning"), "No artifact bytes or trusted digest are available."));
  pageContent.append(summary);

  const layout = element("div", "content-grid overview-grid");
  const modelPanel = panel("Coordinator-reported model state", "Public status includes model metadata; weights remain on the authenticated mTLS route.");
  const data = {
    ...state.model.data,
    model_version: state.model.data?.model_version ?? state.health.data?.model_version,
    round_id: state.model.data?.round_id ?? state.health.data?.round,
  };
  modelPanel.body.append(definitionList([
    ["Model version", data?.model_version === undefined ? "Unavailable" : `v${data.model_version}`],
    ["Round number", data?.round_id ?? "Unavailable"],
    ["Architecture", data?.architecture ?? "Unavailable"],
    ["Reported model digest", data?.model_digest ?? "Not reported", "mono digest-value"],
  ]));
  if (state.model.error) modelPanel.body.append(errorBox(state.model.error, state.model.updatedAt));
  append(modelPanel.body, metadataLink("View complete manifest", "integrity"));
  layout.append(modelPanel.wrapper);

  const warningsPanel = panel("Current checks", "Observed state only; unsupported checks remain unavailable.");
  warningsPanel.body.append(checkList([
    ["Central API health", checkState(state.health), healthDetail()],
    ["Coordinator model state", checkState(state.model), modelDetail()],
    ["Session status", "Unavailable", "No session endpoint."],
    ["Audit event source", state.events.data ? "Available" : "Waiting", "Coordinator monitoring events."],
  ]));
  layout.append(warningsPanel.wrapper);
  pageContent.append(layout);

  const timelinePanel = panel("Most recent audit events", "Only sourced events can appear here.");
  const recentEvents = state.events.data?.events || [];
  if (recentEvents.length) {
    timelinePanel.body.append(renderAuditTimeline(recentEvents.slice(0, 3).map((event) => ({
      event_type: event.event_type,
      timestamp: event.timestamp,
      hospital_id: event.client_id || "Coordinator",
      round_number: event.round_id,
      operation_id: event.training_job_id,
      message: [event.client_id, event.reason, event.update_hash].filter(Boolean).join(" · ") || event.event_type,
      source: "Coordinator monitoring API",
    }))));
  } else {
    const eventEmpty = element("div", "compact-empty");
    append(eventEmpty, element("span", "compact-empty-mark", "—"), element("p", "", "No coordinator events recorded yet."));
    timelinePanel.body.append(eventEmpty);
  }
  append(timelinePanel.body, metadataLink("Open audit timeline", "audit"));
  pageContent.append(timelinePanel.wrapper);
}

/** Present reported model metadata and list the independent evidence still needed for verification. */
function renderIntegrity() {
  const coordinatorModel = {
    ...state.model.data,
    model_version: state.model.data?.model_version ?? state.health.data?.model_version,
    round_id: state.model.data?.round_id ?? state.health.data?.round,
  };
  pageContent.append(sectionHeading(
    "MODEL PROVENANCE",
    "Model integrity",
    "Inspect what the coordinator reports without treating metadata as cryptographic verification.",
  ));
  pageContent.append(renderModelManifest(coordinatorModel));
  if (state.model.error) pageContent.append(errorBox(state.model.error, state.model.updatedAt));

  const notes = panel("Verification requirements", "A verified state requires all of the following.");
  notes.body.append(checkList([
    ["Artifact delivery", "mTLS client route", "The hospital client downloads weights through the authenticated route; the browser is not given model vectors."],
    ["Coordinator-reported digest", coordinatorModel.model_digest ? "Available" : "Not reported", "Metadata digest; no independent signature is asserted."],
    ["Independent digest calculation", "Not performed", "The browser does not retrieve the protected model bytes."],
    ["Digest comparison", "Not performed", "No separately trusted expected digest is available."],
  ]));
  pageContent.append(notes.wrapper);

  const dataset = localDashboard.getDatasetSummary();
  const datasetPanel = panel("Hospital 03 browser CSV preview", "Basic validation runs locally; these preview rows are separate from the expanded federated train/test splits. No patient rows are sent to the coordinator.");
  datasetPanel.body.append(definitionList([
    ["Readiness", dataset.ready ? "Ready" : dataset.error ? "Not ready" : "Checking"],
    ["Validated preview rows", dataset.sampleCount ?? "Unavailable"],
    ["Features checked", dataset.ready ? dataset.featureCount : "Unavailable"],
    ["Required columns and row ranges", dataset.ready ? "Passed" : "Unavailable"],
  ]));
  pageContent.append(datasetPanel.wrapper);
}

/** Show the fixed hospital identifier, API health/configuration, and endpoint form without exposing credentials. */
function renderIdentity() {
  pageContent.append(sectionHeading(
    "CONFIGURATION & HEALTH",
    "Identity & connectivity",
    "The hospital identifier is fixed in this frontend. It is configuration, not authentication or proof of certificate validation.",
    makeRefreshButton(),
  ));

  const grid = element("div", "content-grid");
  const identityPanel = panel("Configured identity", "No credentials or private key material are stored in the browser.");
  identityPanel.body.append(definitionList([
    ["Hospital identifier", HOSPITAL_ID, "mono"],
    ["Display name", HOSPITAL_NAME],
    ["Browser session", "Not exposed by backend"],
    ["Certificate status", "Not exposed by backend"],
    ["Client certificate validation", "Not asserted by this portal"],
  ]));
  grid.append(identityPanel.wrapper);

  const healthPanel = panel("Central API health", "GET /health — read-only coordinator health check.");
  const healthContent = element("div", "connection-summary");
  append(
    healthContent,
    renderConnectionStatus(state.health),
    definitionList([
      ["Configured API URL", getApiBaseUrl(), "mono break-word"],
      ["Last successful check", formatTimestamp(state.health.updatedAt)],
      ["Observed status", state.health.data?.status ?? "Unavailable"],
      ["Reported service", state.health.data?.service ?? "Unavailable"],
      ["Current model version", state.model.data?.model_version === undefined ? "Unavailable" : `v${state.model.data.model_version}`],
      ["Current round", state.model.data?.round_id === undefined ? "Unavailable" : String(state.model.data.round_id)],
      ["Round activity", state.coordinatorStatus.data ? state.coordinatorStatus.data.running ? "Training active" : "Idle" : "Unavailable"],
      ["Last health failure", state.health.error ?? "None observed"],
    ]),
  );
  if (state.health.error) healthContent.append(errorBox(state.health.error, state.health.updatedAt));
  healthPanel.body.append(healthContent);
  grid.append(healthPanel.wrapper);
  pageContent.append(grid);

  const configPanel = panel("API endpoint", "Stored in this browser only. Do not include credentials or secrets in the URL.");
  const form = element("form", "api-config-form");
  form.id = "api-config-form";
  const label = element("label", "field-label", "Central API base URL");
  label.htmlFor = "api-url";
  const input = element("input", "text-input");
  input.id = "api-url";
  input.name = "api-url";
  input.type = "url";
  input.required = true;
  input.autocomplete = "url";
  input.value = getApiBaseUrl();
  input.placeholder = DEFAULT_API_BASE_URL;
  const help = element("p", "field-help", "Example: http://127.0.0.1:8000. Browser requests do not include credentials.");
  const save = element("button", "button button-primary", "Save endpoint");
  save.type = "submit";
  append(form, label, input, help, element("div", "form-actions"));
  form.querySelector(".form-actions").append(save);
  configPanel.body.append(form);
  pageContent.append(configPanel.wrapper);
}

/** Show sanitized update-review receipts supplied by the coordinator. */
function renderUpdates() {
  pageContent.append(sectionHeading(
    "READ-ONLY REVIEW",
    "Update integrity review",
    "Coordinator receipts show whether Hospital 03's locally trained model update was accepted for aggregation.",
  ));

  const updates = state.updateReviews.data?.updates || [];
  const latest = updates[0];
  const updatePanel = panel("Update artifact record", "Metadata only; model vectors are not returned to browser clients.");
  updatePanel.body.append(definitionList(latest ? [
    ["Update identifier", latest.update_id],
    ["Training job", latest.training_job_id || "Not associated"],
    ["Base-model version", latest.model_version === undefined ? "Not reported" : `v${latest.model_version}`],
    ["Round identifier", latest.round_id],
    ["Submitted digest", latest.update_hash || "Not provided"],
    ["Digest verification", latest.digest_status],
    ["Artifact status", latest.artifact_status],
    ["Submission status", latest.status],
    ["Acceptance / rejection reason", latest.reason],
    ["Server receipt time", formatTimestamp(new Date(latest.received_at))],
  ] : [
    ["Update status", "No update has been recorded for Hospital 03 yet"],
    ["Coordinator connection", state.updateReviews.error || "Monitoring endpoint connected"],
    ["Next step", "The client submits an update after the central server starts a round."],
  ]));
  if (state.updateReviews.error) updatePanel.body.append(errorBox(state.updateReviews.error, state.updateReviews.updatedAt));
  const note = element("div", "notice notice-slate");
  append(note, element("span", "notice-mark", "i"), element("p", "", "Digest values are client-submitted and are not independently verified. Accepted update vectors are retained in coordinator memory for aggregation; patient rows remain at each hospital."));
  updatePanel.body.append(note);
  pageContent.append(updatePanel.wrapper);
}

/** Render coordinator-sourced events without representing them as OpenFL lifecycle evidence. */
function renderAudit() {
  pageContent.append(sectionHeading(
    "EVENT PROVENANCE",
    "Audit timeline",
    "Coordinator round, update, and evaluation events are sourced from the monitoring API. They are not represented as OpenFL lifecycle events.",
  ));
  const events = (state.events.data?.events || []).map((event) => ({
    event_type: event.event_type,
    timestamp: event.timestamp,
    hospital_id: event.client_id || "Coordinator",
    round_number: event.round_id,
    operation_id: event.training_job_id,
    message: [event.client_id, event.reason, event.update_hash].filter(Boolean).join(" · ") || event.event_type,
    source: "Coordinator monitoring API",
  }));
  pageContent.append(renderAuditTimeline(events));
  if (state.events.error) pageContent.append(errorBox(state.events.error, state.events.updatedAt));
}

/** Separate response-backed incidents from future checks that cannot currently be verified. */
function renderWarnings() {
  pageContent.append(sectionHeading(
    "OBSERVED VS. UNAVAILABLE",
    "Integrity warnings",
    "An incident is reported only when returned data supports it. Future checks are documented separately.",
  ));
  const observed = panel("Observed incidents", "Warnings supported by current endpoint responses.");
  const incidentState = state.health.error || state.model.error
    ? (state.health.error ? state.health : state.model)
    : null;
  if (incidentState) {
    observed.body.append(errorBox(incidentState.error, incidentState.updatedAt));
  } else {
    const none = element("div", "empty-state compact");
    append(none, element("h3", "", "No observed incidents"), element("p", "", "This does not imply that artifact integrity, authentication, or OpenFL operation has been verified."));
    observed.body.append(none);
  }
  pageContent.append(observed.wrapper);

  const documented = panel("Checks requiring future evidence", "These are capabilities or unavailable checks, not current incidents.");
  documented.body.append(checkList([
    ["Missing model artifact", "Unavailable check", "No artifact retrieval contract."],
    ["Digest mismatch", "Unavailable check", "No trusted expected digest or artifact bytes."],
    ["Stale model version", "Unavailable check", "No freshness policy or trusted version reference."],
    ["Invalid manifest", "Unavailable check", "No signed manifest is exposed."],
    ["Coordinator event source", state.events.data ? "Available" : "Waiting", "Monitoring events endpoint."],
    ["Update review source", state.updateReviews.data ? "Available" : "Waiting", "Sanitized update receipts endpoint."],
  ]));
  pageContent.append(documented.wrapper);
}

/** Assemble a compact overview card from caller-supplied title, status node, and explanatory text. */
function summaryCard(title, status, detail) {
  const card = element("section", "summary-card");
  append(card, element("div", "summary-label", title), status, element("p", "summary-detail", detail));
  return card;
}

/** Render titled status/detail tuples, mapping each status to the shared visual variant helper. */
function checkList(rows) {
  const list = element("div", "check-list");
  for (const [title, status, detail] of rows) {
    const row = element("div", "check-row");
    const copy = element("div", "check-copy");
    append(copy, element("strong", "", title), element("span", "", detail));
    append(row, copy, statePill(status, variantForStatus(status)));
    list.append(row);
  }
  return list;
}

/** Display a request error and, when available, the timestamp of the last successful response. */
function errorBox(message, lastSuccess) {
  const box = element("div", "error-box");
  const title = lastSuccess ? "Connection issue — showing last successful response" : "Data unavailable";
  append(box, element("strong", "", title), element("p", "", message));
  if (lastSuccess) append(box, element("span", "stale-label", `Last successful response: ${formatTimestamp(lastSuccess)}`));
  return box;
}

/** Create a refresh action disabled while either API snapshot is loading. */
function makeRefreshButton() {
  const button = element("button", "button button-quiet", "Refresh data");
  button.type = "button";
  button.dataset.action = "refresh";
  button.disabled = state.health.loading || state.model.loading;
  return button;
}

/** Build an in-app link that routes through navigate rather than relying on a full page load. */
function metadataLink(label, page) {
  const link = element("a", "text-link", label);
  link.href = `#${page}`;
  link.addEventListener("click", (event) => {
    event.preventDefault();
    navigate(page);
  });
  return link;
}

/** Start one real coordinator round and refresh status until the aggregate completes or times out. */
async function startLocalTraining() {
  if (state.trainingActionPending || state.coordinatorStatus.data?.running) return;
  state.trainingActionPending = true;
  state.trainingActionMessage = "Starting a shared federated round...";
  render();
  try {
    const started = await startLocalTrainingRound();
    const roundId = Number(started.round_id);
    if (!Number.isInteger(roundId) || roundId < 1) {
      throw new Error("Coordinator returned an invalid round identifier.");
    }
    state.trainingActionMessage = `Round ${roundId} started. All connected hospital clients train locally and send updates.`;
    const deadline = Date.now() + 150000;
    while (Date.now() < deadline) {
      const status = await fetchTrainingStatus();
      state.coordinatorStatus = { loading: false, data: status, error: null, updatedAt: new Date() };
      render();
      if (status.current_round === roundId && status.round_status === "COMPLETED") {
        state.trainingActionMessage = `Round ${roundId} completed; the global model was aggregated and distributed to hospital clients.`;
        await refreshData();
        return;
      }
      if (status.current_round === roundId && status.round_status === "FAILED") {
        throw new Error(`Round ${roundId} failed. Check coordinator activity for details.`);
      }
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
    }
    state.trainingActionMessage = `Round ${roundId} is still in progress. Refresh the page to check coordinator status.`;
  } catch (error) {
    state.trainingActionMessage = `Training could not start or complete: ${error.message}`;
  } finally {
    state.trainingActionPending = false;
    render();
  }
}

/** Derive overview copy from the health snapshot, retaining stale-success context when requests fail. */
function healthDetail() {
  if (state.health.error) return state.health.updatedAt
    ? `Stale response · last success ${formatTimestamp(state.health.updatedAt)}`
    : state.health.error;
  if (state.health.data) return `Last checked ${formatTimestamp(state.health.updatedAt)}`;
  return state.health.loading ? "Read-only health check in progress." : "Waiting for a health check.";
}

/** Derive metadata availability copy from the model snapshot without implying artifact verification. */
function modelDetail() {
  if (state.model.data?.model_version !== undefined && state.model.data?.round_id !== undefined) {
    const activity = state.coordinatorStatus.data
      ? state.coordinatorStatus.data.running ? "A round is active." : "No training is currently active."
      : "Round activity is unavailable.";
    return `${activity} Version and round are coordinator-reported; authenticated model metadata is not exposed to browser clients.`;
  }
  if (state.model.error) return state.model.updatedAt
    ? `Stale coordinator state · last success ${formatTimestamp(state.model.updatedAt)}`
    : state.model.error;
  return "Waiting for coordinator health.";
}

/** Reduce one API snapshot into the status labels shown in read-only check lists. */
function checkState(snapshot) {
  if (snapshot.error) return snapshot.updatedAt ? "Stale" : "Unavailable";
  if (snapshot.data) return "Available";
  if (snapshot.loading) return "Checking";
  return "Not checked";
}

/** Map shared status text to pill styling used by checkList. */
function variantForStatus(status) {
  if (["Available", "Reachable"].includes(status)) return "success";
  if (["Stale", "Unavailable check"].includes(status)) return "warning";
  if (["Unavailable", "No evidence", "Not exposed", "Not verified", "Not performed"].includes(status)) return "neutral";
  return "neutral";
}

/** Update the persistent API banner from current health success, failure, or unchecked state. */
function updateApiIndicator() {
  const current = state.health;
  const status = current.error ? (current.data ? "stale" : "unavailable") : current.data ? "reachable" : "unknown";
  apiIndicator.dataset.state = status;
  apiIndicatorLabel.textContent = {
    stale: "API DATA STALE",
    unavailable: "API UNAVAILABLE",
    reachable: "API REACHABLE",
    unknown: "API STATUS UNKNOWN",
  }[status];
}

/** Fetch public coordinator health and expose only its reported model version/round to the browser. */
async function refreshData() {
  if (state.health.loading || state.model.loading) return;
  state.health.loading = true;
  state.coordinatorStatus.loading = true;
  state.model.loading = true;
  state.health.error = null;
  state.model.error = null;
  state.notice = "Refreshing read-only coordinator health and model metadata.";
  render();

  const results = await Promise.allSettled([
    fetchHealth(),
    fetchTrainingStatus(),
    fetchMonitoringMetrics(),
    fetchUpdateReviews(),
    fetchMonitoringEvents(),
  ]);
  const timestamp = new Date();
  const [healthResult, statusResult, metricsResult, updatesResult, eventsResult] = results;
  state.health.loading = false;
  state.coordinatorStatus.loading = false;
  state.model.loading = false;
  if (healthResult.status === "fulfilled") {
    state.health.data = healthResult.value;
    state.health.error = null;
    state.health.updatedAt = timestamp;
  } else {
    state.health.error = healthResult.reason instanceof Error ? healthResult.reason.message : "Request failed.";
  }
  if (statusResult.status === "fulfilled") {
    state.coordinatorStatus.data = statusResult.value;
    state.coordinatorStatus.error = null;
    state.coordinatorStatus.updatedAt = timestamp;
  } else {
    state.coordinatorStatus.error = statusResult.reason instanceof Error ? statusResult.reason.message : "Request failed.";
  }
  for (const [result, target] of [
    [metricsResult, state.metrics],
    [updatesResult, state.updateReviews],
    [eventsResult, state.events],
  ]) {
    if (result.status === "fulfilled") {
      target.data = result.value;
      target.error = null;
      target.updatedAt = timestamp;
    } else {
      target.error = result.reason instanceof Error ? result.reason.message : "Request failed.";
    }
  }
  const health = state.health.data || {};
  const coordinator = state.coordinatorStatus.data || {};
  const modelVersion = coordinator.model_version ?? health.model_version;
  const currentRound = coordinator.current_round ?? health.round;
  state.model.data = modelVersion === undefined && currentRound === undefined
    ? null
    : {
        ...coordinator,
        model_version: modelVersion,
        round_id: currentRound,
        model_digest: coordinator.model_digest || health.model_digest,
      };
  state.model.error = state.model.data ? null : state.health.error || state.coordinatorStatus.error;
  state.model.updatedAt = state.model.data ? timestamp : state.model.updatedAt;
  state.notice = "Refresh complete.";
  render();
}

/** Validate/persist a form URL, clear stale snapshots, and initiate refresh; surface validation errors in the form. */
function saveApiConfiguration(value) {
  try {
    saveApiBaseUrl(String(value || "").trim());
    state.notice = "API endpoint saved. Refreshing read-only data.";
    state.health.data = null;
    state.health.updatedAt = null;
    state.model.data = null;
    state.model.updatedAt = null;
    render();
    refreshData();
  } catch (error) {
    state.notice = error instanceof Error ? error.message : "The API endpoint could not be saved.";
    render();
    const message = element("p", "form-error", state.notice);
    pageContent.querySelector("#api-config-form")?.append(message);
  }
}

// Load browser-local patient data independently of API refresh; repaint local pages when it becomes available.
localDashboard.loadDataset().then(() => {
  render();
});
navigate(location.hash.slice(1) || "overview", false);
refreshData();
