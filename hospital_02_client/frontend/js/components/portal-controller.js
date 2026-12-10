import { hospitalConfig } from "../config/hospital-config.js";
import {
  renderEmpty,
  renderError,
  renderLoading,
  renderMetricGrid,
  renderStatusCards,
  renderTimeline,
  renderValidationTable,
  renderStaleBadge
} from "./state-components.js";
import { renderLineChart, renderStackedBars } from "./charts.js";
import { createElement, formatTimestamp } from "../utils/dom.js";

/** Coordinate API loading and DOM rendering for the reporting portal. */
export class PortalController {
  /**
   * @param {Hospital02ApiService} apiService Routes requests to central/local endpoints.
   * @param {object} settings Initial browser settings from loadSettings.
   * @returns {PortalController} A controller holding API state and fixed dashboard DOM targets.
   * init calls refreshAll after the browser event handlers have been connected.
   */
  constructor(apiService, settings, localDashboard) {
    this.api = apiService;
    this.settings = settings;
    this.localDashboard = localDashboard;
    this.lastUpdatedMs = 0;
    this.trainingStatus = null;
    this.trainingActionPending = false;
    this.trainingActionMessage = "Start one shared round; all connected hospital workers train on their local partitions.";
    this.nodes = {
      overviewGrid: document.getElementById("overviewGrid"),
      latestEvalBlock: document.getElementById("latestEvalBlock"),
      validationHistoryBlock: document.getElementById("validationHistoryBlock"),
      trainingStatusBlock: document.getElementById("trainingStatusBlock"),
      trainingStatusFreshness: document.getElementById("trainingStatusFreshness"),
      startLocalTrainingBtn: document.getElementById("startLocalTrainingBtn"),
      trainingActionStatus: document.getElementById("trainingActionStatus"),
      predictionForm: document.getElementById("predictionForm"),
      predictionResult: document.getElementById("predictionResult"),
      predictDiabetesBtn: document.getElementById("predictDiabetesBtn"),
      coordinatorActivityLog: document.getElementById("coordinatorActivityLog"),
      validationWorkspace: document.getElementById("validationWorkspace"),
      featureQualityBlock: document.getElementById("featureQualityBlock"),
      featureQualityChart: document.getElementById("featureQualityChart"),
      evaluationLabSummary: document.getElementById("evaluationLabSummary"),
      evaluationHistoryChart: document.getElementById("evaluationHistoryChart"),
      comparisonBlock: document.getElementById("comparisonBlock"),
      comparisonChart: document.getElementById("comparisonChart"),
      timelineBlock: document.getElementById("timelineBlock"),
      staleBadge: document.getElementById("staleBadge")
    };
  }

  /**
   * Apply saved settings to both controller state and its API service.
   * @param {object} nextSettings Values supplied by the settings form.
   * @returns {void} Updates freshness display after updating the API base URLs/timeouts.
   */
  updateSettings(nextSettings) {
    this.settings = nextSettings;
    this.api.updateSettings(nextSettings);
    this.updateStaleBadge();
  }

  /**
   * Render whether the last successful overview refresh is absent, fresh, or stale.
   * @returns {void} Uses lastUpdatedMs and settings.staleDataMs; called after refreshes and settings changes.
   */
  updateStaleBadge() {
    if (!this.lastUpdatedMs) {
      renderStaleBadge(this.nodes.staleBadge, "No data loaded", "badge badge-neutral");
      return;
    }

    const ageMs = Date.now() - this.lastUpdatedMs;
    if (ageMs > this.settings.staleDataMs) {
      renderStaleBadge(this.nodes.staleBadge, `Stale data (${Math.floor(ageMs / 1000)}s)`, "badge badge-warn");
      return;
    }

    renderStaleBadge(this.nodes.staleBadge, `Fresh (${Math.floor(ageMs / 1000)}s)`, "badge badge-ok");
  }

  /**
   * Fetch central status/model/client data plus local evaluation and validation history.
   * @returns {Promise<void>} Renders overview cards, latest evaluation, and history into captured nodes.
   * API errors become explanatory UI states; a completed refresh records the freshness timestamp.
   */
  async refreshOverview() {
    renderLoading(this.nodes.overviewGrid, "Loading core status...");
    renderLoading(this.nodes.latestEvalBlock, "Loading latest evaluation...");
    renderLoading(this.nodes.validationHistoryBlock, "Loading coordinator activity...");

    const cards = [];

    let health;
    let trainingStatus = null;
    let trainingStatusError = "";
    try {
      health = await this.api.getHealth();
      cards.push({ title: "Central API Connectivity", status: "ok", statusLabel: "Healthy", note: `Round ${health.round}, model version ${health.model_version}` });
    } catch (error) {
      cards.push({ title: "Central API Connectivity", status: "error", statusLabel: "Unavailable", note: error.message });
    }

    try {
      trainingStatus = await this.api.getTrainingStatus();
    } catch (error) {
      trainingStatusError = error.message;
    }

    const modelVersion = trainingStatus?.model_version ?? health?.model_version;
    const currentRound = trainingStatus?.current_round ?? health?.round;
    const trainingActivity = trainingStatus
      ? trainingStatus.running ? "Training is active." : "No training is currently active."
      : `Training activity unavailable: ${trainingStatusError}.`;
    cards.push({
      title: "Coordinator Model State",
      status: modelVersion !== undefined && currentRound !== undefined ? "ok" : "unavailable",
      statusLabel: modelVersion !== undefined && currentRound !== undefined ? `v${modelVersion} · Round ${currentRound}` : "Unavailable",
      note: `${trainingActivity} Model version and round are coordinator-reported; weights and full metadata require hospital authentication.`,
    });

    const dataset = this.localDashboard.getDatasetSummary();
    const datasetNote = dataset.ready
      ? `${dataset.sampleCount} browser CSV preview rows passed required-column, numeric, and range checks. Records stay in this browser; federated training uses the separate expanded split.`
      : dataset.error || "Checking the Hospital 02 local CSV.";
    cards.push({
      title: "Local Dataset Readiness",
      status: dataset.ready ? "ok" : "unavailable",
      statusLabel: dataset.ready ? "Ready" : "Not ready",
      note: datasetNote,
    });
    cards.push({
      title: "Feature Schema",
      status: dataset.ready ? "ok" : "unavailable",
      statusLabel: dataset.ready ? `${dataset.featureCount} features valid` : "Unavailable",
      note: dataset.ready ? "Required columns and row values passed local checks." : "Local schema checks have not passed.",
    });

    renderStatusCards(this.nodes.overviewGrid, cards);

    try {
      const evaluation = await this.api.getEvaluationLatest();
      if (!evaluation.available) {
        renderEmpty(
          this.nodes.latestEvalBlock,
          "Awaiting first completed round",
          evaluation.reason || "Hospital 02 reports metrics after evaluating the aggregated global model on its local test split."
        );
      } else {
        renderMetricGrid(this.nodes.latestEvalBlock, [
          { label: "Accuracy", value: `${(evaluation.accuracy * 100).toFixed(2)}%` },
          { label: "Loss", value: String(evaluation.loss) },
          { label: "Local test samples", value: String(evaluation.validation_sample_count) },
          { label: "Model Version", value: `v${evaluation.model_version}` },
          { label: "Round", value: String(evaluation.round_number) },
          { label: "Timestamp", value: formatTimestamp(evaluation.evaluation_timestamp) }
        ]);
      }
    } catch (error) {
      renderEmpty(
        this.nodes.latestEvalBlock,
        "Coordinator evaluation unavailable",
        error.message
      );
    }

    try {
      const history = await this.api.getTimelineEvents();
      if (!history.events || !history.events.length) {
        renderEmpty(this.nodes.validationHistoryBlock, "No coordinator events recorded yet", "Round, update, and evaluation events appear here after Hospital 02 participates.");
      } else {
        renderTimeline(this.nodes.validationHistoryBlock, history.events.slice(0, 8).map((event) => ({
          title: event.type || event.event_type || "Coordinator event",
          timestamp: formatTimestamp(event.timestamp),
          message: event.message || event.type || "No event details supplied.",
        })));
      }
    } catch (error) {
      renderEmpty(
        this.nodes.validationHistoryBlock,
        "Coordinator activity unavailable",
        error.message
      );
    }

    this.lastUpdatedMs = Date.now();
    this.updateStaleBadge();
  }

  /** Render live coordinator round status, local evaluation, update receipt, and sourced activity. */
  async refreshTrainingStatus() {
    renderLoading(this.nodes.trainingStatusBlock, "Loading coordinator round status...");
    renderLoading(this.nodes.coordinatorActivityLog, "Loading coordinator activity...");

    try {
      const status = await this.api.getTrainingStatus();
      this.trainingStatus = status;
      this.updateTrainingAction();
      const progress = status.training_progress || {};
      const rows = [
        { label: "Round status", value: status.running ? "Training active" : status.round_status || "Idle" },
        { label: "Training job", value: status.training_job_id || "No active job" },
        { label: "Current round", value: String(status.current_round ?? "Not started") },
        { label: "Global model", value: status.model_version === undefined ? "Not reported" : `v${status.model_version}` },
        { label: "Accepted hospital updates", value: `${progress.submitted_updates ?? 0} / ${progress.required_updates ?? 0}` },
        { label: "Round progress", value: `${progress.percent ?? 0}%` },
      ];

      const [evaluationResult, updatesResult, eventsResult] = await Promise.allSettled([
        this.api.getEvaluationLatest(),
        this.api.getUpdateReviews(),
        this.api.getTimelineEvents(),
      ]);
      if (evaluationResult.status === "fulfilled") {
        const evaluation = evaluationResult.value;
        rows.push(
          { label: "Hospital 02 test accuracy", value: evaluation.available ? `${(evaluation.accuracy * 100).toFixed(2)}%` : "Awaiting first completed round" },
          { label: "Hospital 02 local test rows", value: evaluation.available ? String(evaluation.validation_sample_count) : "Not reported yet" },
        );
      } else {
        rows.push({ label: "Hospital 02 evaluation", value: `Request failed: ${evaluationResult.reason.message}` });
      }

      const latestUpdate = updatesResult.status === "fulfilled" ? updatesResult.value.updates?.[0] : null;
      rows.push({
        label: "Latest update receipt",
        value: latestUpdate ? `${latestUpdate.status} · round ${latestUpdate.round_id}` : "No update receipt yet",
      });
      if (updatesResult.status === "rejected") {
        rows.push({ label: "Update review", value: `Request failed: ${updatesResult.reason.message}` });
      }

      renderMetricGrid(this.nodes.trainingStatusBlock, rows);
      this.nodes.trainingStatusFreshness.textContent = "Fresh";
      this.nodes.trainingStatusFreshness.className = "badge badge-ok";

      if (eventsResult.status === "fulfilled" && eventsResult.value.events?.length) {
        renderTimeline(this.nodes.coordinatorActivityLog, eventsResult.value.events.map((event) => ({
          title: event.type || event.event_type || "Coordinator event",
          timestamp: formatTimestamp(event.timestamp),
          message: event.message || event.type || "No event details supplied.",
        })));
      } else if (eventsResult.status === "fulfilled") {
        renderEmpty(
          this.nodes.coordinatorActivityLog,
          "No coordinator events recorded yet",
          "Round, update, and evaluation events appear here after Hospital 02 participates.",
        );
      } else {
        renderError(this.nodes.coordinatorActivityLog, "Coordinator activity unavailable", eventsResult.reason.message);
      }
    } catch (error) {
      this.trainingStatus = null;
      this.updateTrainingAction();
      renderError(this.nodes.trainingStatusBlock, "Coordinator status unavailable", error.message);
      this.nodes.trainingStatusFreshness.textContent = "Unavailable";
      this.nodes.trainingStatusFreshness.className = "badge badge-error";
    }
  }

  /** Reflect coordinator/pending state in the shared-round action without simulating progress. */
  updateTrainingAction() {
    const active = Boolean(this.trainingStatus?.running);
    this.nodes.startLocalTrainingBtn.disabled = this.trainingActionPending || active || !this.trainingStatus;
    this.nodes.trainingActionStatus.textContent = active
      ? `Shared round ${this.trainingStatus.current_round} is running. Connected hospital clients are training locally and submitting updates.`
      : this.trainingActionMessage;
  }

  /** Start and monitor the coordinator round initiated from Hospital 02. */
  async startLocalTraining() {
    if (this.trainingActionPending || this.trainingStatus?.running) return;
    this.trainingActionPending = true;
    this.trainingActionMessage = "Starting a shared federated round...";
    this.updateTrainingAction();
    try {
      const started = await this.api.startLocalTrainingRound();
      const roundId = Number(started.round_id);
      if (!Number.isInteger(roundId) || roundId < 1) {
        throw new Error("Coordinator returned an invalid round identifier.");
      }
      this.trainingActionMessage = `Round ${roundId} started. All connected hospital clients train locally and send updates.`;
      this.updateTrainingAction();
      const deadline = Date.now() + 150000;
      while (Date.now() < deadline) {
        await this.refreshTrainingStatus();
        if (this.trainingStatus?.current_round === roundId && this.trainingStatus.round_status === "COMPLETED") {
          this.trainingActionMessage = `Round ${roundId} completed; the global model was aggregated and distributed to hospital clients.`;
          await this.refreshAll();
          return;
        }
        if (this.trainingStatus?.current_round === roundId && this.trainingStatus.round_status === "FAILED") {
          throw new Error(`Round ${roundId} failed. Check coordinator activity for details.`);
        }
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
      }
      this.trainingActionMessage = `Round ${roundId} is still in progress. Refresh the page to check coordinator status.`;
    } catch (error) {
      this.trainingActionMessage = `Training could not start or complete: ${error.message}`;
    } finally {
      this.trainingActionPending = false;
      this.updateTrainingAction();
    }
  }

  /** Request a transient prediction from the global model; never include identifiers or outcome labels. */
  async predictDiabetes(event) {
    event.preventDefault();
    const form = this.nodes.predictionForm;
    if (!form.reportValidity()) return;
    this.nodes.predictDiabetesBtn.disabled = true;
    this.nodes.predictionResult.textContent = "Scoring this synthetic example with the current global model...";
    const features = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, Number(value)]));
    try {
      const prediction = await this.api.predictDiabetes(features);
      this.nodes.predictionResult.textContent = `${prediction.label} · probability ${(prediction.probability * 100).toFixed(1)}% · model v${prediction.model_version}, round ${prediction.round_id}. Demo prediction only; not a medical diagnosis.`;
    } catch (error) {
      this.nodes.predictionResult.textContent = `Prediction unavailable: ${error.message}`;
    } finally {
      this.nodes.predictDiabetesBtn.disabled = false;
    }
  }

  /** Render checks from the browser-local dataset and verified federated receipts. */
  async refreshValidation() {
    renderLoading(this.nodes.validationWorkspace, "Loading dataset validation workspace...");

    const dataset = this.localDashboard.getQualitySummary();
    const [updatesResult, evaluationResult] = await Promise.allSettled([
      this.api.getUpdateReviews(),
      this.api.getEvaluationLatest(),
    ]);
    const latestUpdate = updatesResult.status === "fulfilled"
      ? updatesResult.value.updates?.[0]
      : null;
    const evaluation = evaluationResult.status === "fulfilled" ? evaluationResult.value : null;
    const classBalance = dataset.ready
      ? Object.entries(dataset.classCounts).map(([label, count]) => `Outcome ${label}: ${count}`).join("; ") || "No rows"
      : dataset.error || "Local dataset is not loaded.";
    const checks = [
      {
        name: "Hospital 02 browser CSV preview",
        status: dataset.ready ? "ok" : "error",
        statusLabel: dataset.ready ? "Loaded" : "Not ready",
        detail: dataset.ready
          ? `${dataset.sampleCount} local preview rows; no patient rows were uploaded.`
          : dataset.error || "Local dataset is not loaded.",
      },
      {
        name: "Required columns and numeric ranges",
        status: dataset.ready && dataset.invalidRows === 0 ? "ok" : dataset.ready ? "warning" : "error",
        statusLabel: dataset.ready && dataset.invalidRows === 0 ? "Passed" : dataset.ready ? "Warnings" : "Not checked",
        detail: dataset.ready
          ? `${dataset.featureCount} features and target checked across ${dataset.rowCount} rows; ${dataset.invalidRows} invalid rows.`
          : "Local schema and range checks did not complete.",
      },
      {
        name: "Missing values",
        status: dataset.ready && dataset.missingValueCount === 0 ? "ok" : dataset.ready ? "warning" : "error",
        statusLabel: dataset.ready ? String(dataset.missingValueCount) : "Not checked",
        detail: dataset.ready ? `Missing cells across the loaded local records: ${dataset.missingValueCount}.` : "Local dataset is not loaded.",
      },
      {
        name: "Outcome class balance",
        status: dataset.ready ? "ok" : "error",
        statusLabel: dataset.ready ? "Calculated" : "Not checked",
        detail: classBalance,
      },
      {
        name: "Last federated training update",
        status: latestUpdate ? "ok" : "pending",
        statusLabel: latestUpdate ? "Verified" : updatesResult.status === "rejected" ? "Request failed" : "Awaiting update",
        detail: latestUpdate
          ? `Round ${latestUpdate.round_id}: ${latestUpdate.num_samples} training samples (${latestUpdate.status}).`
          : updatesResult.status === "rejected" ? `Coordinator request failed: ${updatesResult.reason.message}` : "No training update receipt is available yet.",
      },
      {
        name: "Held-out test evaluation",
        status: evaluation?.available ? "ok" : "pending",
        statusLabel: evaluation?.available ? "Verified" : evaluationResult.status === "rejected" ? "Request failed" : "Awaiting evaluation",
        detail: evaluation?.available
          ? `${evaluation.validation_sample_count} test samples reported for round ${evaluation.round_number}.`
          : evaluationResult.status === "rejected" ? `Coordinator request failed: ${evaluationResult.reason.message}` : "No completed-round evaluation is available yet.",
      },
    ];
    renderValidationTable(this.nodes.validationWorkspace, checks);
  }

  /** Render per-feature quality calculated from the browser-local Hospital 02 dataset. */
  async refreshFeatureQuality() {
    const dataset = this.localDashboard.getQualitySummary();
    if (!dataset.ready) {
      renderEmpty(
        this.nodes.featureQualityBlock,
        "Hospital 02 dataset not loaded",
        dataset.error || "The local CSV preview is not available."
      );
      renderStackedBars(this.nodes.featureQualityChart, [], {
        emptyText: "Load the local CSV preview to calculate feature quality."
      });
      return;
    }

    const validRows = dataset.rowCount - dataset.invalidRows;
    renderMetricGrid(this.nodes.featureQualityBlock, [
      { label: "Dataset scope", value: `${dataset.sampleCount} browser CSV preview rows` },
      { label: "Feature completeness", value: `${dataset.featureQuality.length ? (dataset.featureQuality.reduce((sum, item) => sum + item.validPercent, 0) / dataset.featureQuality.length).toFixed(1) : "0.0"}%` },
      { label: "Valid vs invalid rows", value: `${validRows} / ${dataset.invalidRows}` },
      { label: "Missing values", value: String(dataset.missingValueCount) },
      { label: "Schema compatibility", value: "Passed" },
      { label: "Validation summary", value: dataset.invalidRows === 0 && dataset.missingValueCount === 0 ? "Passed" : "Warnings" },
    ]);
    renderStackedBars(this.nodes.featureQualityChart, dataset.featureQuality, {
      emptyText: "No local dataset rows are available for feature quality checks."
    });
  }

  /**
   * Load latest evaluation metrics and accuracy history for the evaluation view.
   * @returns {Promise<void>} Calls local API methods and renders metrics and a line chart;
   * request failures are displayed as empty states rather than escaping to the caller.
   */
  async refreshEvaluation() {
    renderLoading(this.nodes.evaluationLabSummary, "Loading evaluation summary...");
    renderLoading(this.nodes.evaluationHistoryChart, "Loading evaluation history...");

    try {
      const latest = await this.api.getEvaluationLatest();
      if (!latest.available) {
        renderEmpty(
          this.nodes.evaluationLabSummary,
          "Awaiting first completed round",
          latest.reason || "Hospital 02 will report its local held-out test metrics after the global model is aggregated."
        );
      } else {
        renderMetricGrid(this.nodes.evaluationLabSummary, [
          { label: "Accuracy", value: `${(latest.accuracy * 100).toFixed(2)}%` },
          { label: "Loss", value: String(latest.loss) },
          { label: "Local test samples", value: String(latest.validation_sample_count) },
          { label: "Model version", value: `v${latest.model_version}` },
          { label: "Round number", value: String(latest.round_number) },
          { label: "Evaluation timestamp", value: formatTimestamp(latest.evaluation_timestamp) }
        ]);
      }
    } catch (error) {
      renderEmpty(this.nodes.evaluationLabSummary, "Coordinator evaluation unavailable", error.message);
    }

    try {
      const history = await this.api.getEvaluationHistory();
      const points = Array.isArray(history.records)
        ? history.records
            .filter((item) => Number.isFinite(item.accuracy))
            .map((item) => ({ label: formatTimestamp(item.evaluation_timestamp), value: item.accuracy }))
        : [];
      renderLineChart(this.nodes.evaluationHistoryChart, points, {
        emptyText: "No verified evaluation history records available for charting."
      });
    } catch (error) {
      renderLineChart(this.nodes.evaluationHistoryChart, [], {
        emptyText: `Evaluation history unavailable: ${error.message}`
      });
    }
  }

  /**
   * Request and display a verified comparison between two model versions/rounds.
   * @param {string} leftVersion Identifier entered in the left comparison field.
   * @param {string} rightVersion Identifier entered in the right comparison field.
   * @returns {Promise<void>} Calls getModelComparison and renders values/chart; missing identifiers
   * or request errors are shown in the comparison panels.
   */
  async refreshComparison(leftVersion, rightVersion) {
    renderLoading(this.nodes.comparisonBlock, "Loading comparison...");
    renderLoading(this.nodes.comparisonChart, "Loading comparison chart...");

    if (!leftVersion || !rightVersion) {
      renderEmpty(this.nodes.comparisonBlock, "Comparison unavailable", "Enter two model versions or rounds to request a verified comparison.");
      renderLineChart(this.nodes.comparisonChart, [], {
        emptyText: "No verified comparison data available."
      });
      return;
    }

    try {
      const response = await this.api.getModelComparison(leftVersion, rightVersion);
      renderMetricGrid(this.nodes.comparisonBlock, [
        { label: "Left version", value: String(response.left_version ?? leftVersion) },
        { label: "Right version", value: String(response.right_version ?? rightVersion) },
        { label: "Left accuracy", value: String(response.left_accuracy ?? "Unavailable") },
        { label: "Right accuracy", value: String(response.right_accuracy ?? "Unavailable") },
        { label: "Left loss", value: String(response.left_loss ?? "Unavailable") },
        { label: "Right loss", value: String(response.right_loss ?? "Unavailable") }
      ]);

      const chartSeries = [];
      if (Number.isFinite(response.left_accuracy)) {
        chartSeries.push({ label: "left", value: response.left_accuracy });
      }
      if (Number.isFinite(response.right_accuracy)) {
        chartSeries.push({ label: "right", value: response.right_accuracy });
      }
      renderLineChart(this.nodes.comparisonChart, chartSeries, {
        emptyText: "No chartable comparison metrics in the verified response."
      });
    } catch (error) {
      renderEmpty(
        this.nodes.comparisonBlock,
        "Comparison data unavailable",
        `Unavailable: ${error.message}. This panel stays read-only until two genuine model summaries can be queried.`
      );
      renderLineChart(this.nodes.comparisonChart, [], {
        emptyText: "No verified comparison data available."
      });
    }
  }

  /**
   * Fetch verified event history and display it as a timeline.
   * @returns {Promise<void>} Maps API events to display fields and calls renderTimeline;
   * empty or failed requests are rendered as explanatory empty states.
   */
  async refreshHistory() {
    renderLoading(this.nodes.timelineBlock, "Loading timeline...");

    try {
      const payload = await this.api.getTimelineEvents();
      if (!Array.isArray(payload.events) || payload.events.length === 0) {
        renderEmpty(
          this.nodes.timelineBlock,
          "No coordinator events recorded yet",
          "Round, update, and evaluation events appear here after the hospital participates in a training round."
        );
        return;
      }

      const events = payload.events.map((event) => ({
        type: event.type || "Unknown",
        status: event.status || "Unknown",
        timestamp: formatTimestamp(event.timestamp),
        message: event.message || "No details provided."
      }));
      renderTimeline(this.nodes.timelineBlock, events);
    } catch (error) {
      renderEmpty(
        this.nodes.timelineBlock,
        "Coordinator event history unavailable",
        error.message
      );
    }
  }

  /**
   * Refresh all portal sections sequentially in overview-to-history order.
   * @returns {Promise<void>} Delegates to each section loader; invoked at startup, after settings
   * changes, and by the refresh-all button.
   */
  async refreshAll() {
    await this.refreshOverview();
    await this.refreshTrainingStatus();
    await this.refreshValidation();
    await this.refreshFeatureQuality();
    await this.refreshEvaluation();
    await this.refreshHistory();
  }
}
