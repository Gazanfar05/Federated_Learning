import { hospitalConfig } from "../config/hospital-config.js";

/**
 * Reject or forward a promise after the requested timeout.
 * @param {Promise<any>} promise In-flight fetch operation.
 * @param {number} timeoutMs Request bound from browser settings.
 * @returns {Promise<any>} Original promise result, or a timeout/network rejection.
 */
function withTimeout(promise, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Request timed out")), timeoutMs);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

/**
 * Fetch a GET endpoint, enforce its timeout/status, and decode its JSON body.
 * @param {string} url Fully composed central or local API URL.
 * @param {number} timeoutMs Timeout from the current settings object.
 * @returns {Promise<any>} Decoded response JSON.
 * Called by the typed endpoint methods below; failures propagate to PortalController renderers.
 */
async function getJson(url, timeoutMs) {
  const response = await withTimeout(fetch(url, { method: "GET" }), timeoutMs);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

/** Send a timed JSON POST and expose coordinator error details to the caller. */
async function postJson(url, timeoutMs, body) {
  const response = await withTimeout(fetch(url, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }), timeoutMs);
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.detail || `HTTP ${response.status}`);
  }
  return payload;
}

/** Central and hospital-local API client. */
export class Hospital02ApiService {
  /**
   * @param {object} settings Browser settings loaded from localStorage/configuration.
   * @returns {Hospital02ApiService} Client used by PortalController to call configured endpoints.
   */
  constructor(settings) {
    this.settings = settings;
  }

  /**
   * Replace the active URLs and timeout after a settings form save.
   * @param {object} settings Values assembled by loadSettings/wireSettings.
   * @returns {void} Subsequent endpoint calls use the replacement settings.
   */
  updateSettings(settings) {
    this.settings = settings;
  }

  /**
   * Join a central API path to the base URL in current browser settings.
   * @param {string} path Endpoint suffix used by an API wrapper.
   * @returns {string} Fully composed central URL passed to getJson.
   */
  centralUrl(path) {
    return `${this.settings.centralApiBaseUrl}${path}`;
  }

  /**
   * Join a local-agent path to its configured base URL.
   * @param {string} path Endpoint suffix used by a local API wrapper.
   * @returns {string} Full local URL, or an empty string when the agent base is unset.
   */
  localUrl(path) {
    if (!this.settings.localAgentApiBaseUrl) {
      return "";
    }
    return `${this.settings.localAgentApiBaseUrl}${path}`;
  }

  /**
   * Fetch central service health from GET /health.
   * @returns {Promise<object>} Decoded health response used by refreshOverview's status cards.
   */
  async getHealth() {
    return getJson(this.centralUrl("/health"), this.settings.requestTimeoutMs);
  }

  /**
   * Fetch central training status from GET /training/status.
   * @returns {Promise<object>} Decoded status payload for caller polling/context.
   */
  async getTrainingStatus() {
    return getJson(this.centralUrl("/training/status"), this.settings.requestTimeoutMs);
  }

  /** Start one shared round that requires all configured hospital clients. */
  async startLocalTrainingRound() {
    return postJson(this.centralUrl("/training/local/start-round"), this.settings.requestTimeoutMs, {});
  }

  /** Send feature-only synthetic input for transient global-model inference. */
  async predictDiabetes(features) {
    return postJson(this.centralUrl("/training/predict"), this.settings.requestTimeoutMs, features);
  }

  /**
   * Fetch current central model metadata for the configured hospital identity.
   * @returns {Promise<object>} Model version/round response used by refreshOverview.
   */
  async getModelCurrent() {
    return this.getTrainingStatus();
  }

  /**
   * Fetch the central monitoring client list.
   * @returns {Promise<object>} Client collection examined by refreshOverview for local readiness.
   */
  async getMonitoringClients() {
    return getJson(this.centralUrl("/monitoring/clients"), this.settings.requestTimeoutMs);
  }

  /**
   * Fetch sanitized update receipts for this hospital from the coordinator.
   * @returns {Promise<object>} Review metadata without model vectors.
   */
  async getUpdateReviews() {
    return getJson(
      this.centralUrl(`/monitoring/updates?client_id=${encodeURIComponent(hospitalConfig.hospitalId)}`),
      this.settings.requestTimeoutMs
    );
  }

  /**
   * Fetch the local agent's latest validation report.
   * @returns {Promise<object>} Validation checks rendered by refreshValidation; rejects if unset.
   */
  async getDatasetValidationReport() {
    const url = this.localUrl("/dataset/validation/latest");
    if (!url) {
      throw new Error("Local validation agent URL is not configured");
    }
    return getJson(url, this.settings.requestTimeoutMs);
  }

  /**
   * Fetch validation history from the local agent.
   * @returns {Promise<object>} History records consumed by refreshOverview.
   */
  async getDatasetValidationHistory() {
    const url = this.localUrl("/dataset/validation/history");
    if (!url) {
      throw new Error("Local validation agent URL is not configured");
    }
    return getJson(url, this.settings.requestTimeoutMs);
  }

  /**
   * Fetch feature-level quality aggregates from the local agent.
   * @returns {Promise<object>} Feature metrics consumed by refreshFeatureQuality.
   */
  async getFeatureQualityReport() {
    const url = this.localUrl("/dataset/features/quality/latest");
    if (!url) {
      throw new Error("Local validation agent URL is not configured");
    }
    return getJson(url, this.settings.requestTimeoutMs);
  }

  /**
   * Fetch the latest local evaluation metrics.
   * @returns {Promise<object>} Evaluation summary consumed by refreshOverview/refreshEvaluation.
   */
  async getEvaluationLatest() {
    const metrics = await getJson(this.centralUrl("/monitoring/metrics"), this.settings.requestTimeoutMs);
    const evaluation = metrics.per_hospital?.[hospitalConfig.hospitalId];
    return evaluation
      ? {
          accuracy: evaluation.accuracy,
          loss: evaluation.loss,
          validation_sample_count: evaluation.test_samples,
          model_version: evaluation.model_version,
          round_number: evaluation.round_id,
          evaluation_timestamp: evaluation.evaluated_at,
          available: true,
        }
      : {
          accuracy: null,
          loss: null,
          validation_sample_count: null,
          model_version: metrics.model_version,
          round_number: metrics.round_id,
          evaluation_timestamp: null,
          available: false,
          reason: metrics.reason || "Waiting for this hospital's first completed-round evaluation.",
        };
  }

  /**
   * Fetch local evaluation history for charting.
   * @returns {Promise<object>} History records consumed by refreshEvaluation.
   */
  async getEvaluationHistory() {
    const metrics = await getJson(this.centralUrl("/monitoring/metrics"), this.settings.requestTimeoutMs);
    const records = (metrics.history || [])
      .map((round) => round.per_hospital?.[hospitalConfig.hospitalId])
      .filter(Boolean)
      .map((evaluation) => ({
        accuracy: evaluation.accuracy,
        loss: evaluation.loss,
        validation_sample_count: evaluation.test_samples,
        model_version: evaluation.model_version,
        round_number: evaluation.round_id,
        evaluation_timestamp: evaluation.evaluated_at,
      }));
    return { records };
  }

  /**
   * Fetch a local-agent comparison for the supplied model identifiers.
   * @param {string} leftVersion First version/round from the comparison form.
   * @param {string} rightVersion Second version/round from the comparison form.
   * @returns {Promise<any>} Comparison response JSON; rejects if local service is unset or fails.
   */
  async getModelComparison(leftVersion, rightVersion) {
    const url = this.localUrl(
      `/evaluation/comparison?left_version=${encodeURIComponent(leftVersion)}&right_version=${encodeURIComponent(rightVersion)}`
    );
    if (!this.settings.localAgentApiBaseUrl) {
      throw new Error("Local validation agent URL is not configured");
    }
    return getJson(url, this.settings.requestTimeoutMs);
  }

  /**
   * Fetch verified event history from the local agent.
   * @returns {Promise<object>} Event collection consumed by refreshHistory.
   */
  async getTimelineEvents() {
    const payload = await getJson(
      this.centralUrl(`/monitoring/events?client_id=${encodeURIComponent(hospitalConfig.hospitalId)}`),
      this.settings.requestTimeoutMs
    );
    return {
      events: (payload.events || []).map((event) => ({
        type: event.event_type,
        status: event.event_type === "update_accepted" ? "Accepted" : "Recorded",
        timestamp: event.timestamp,
        message: [event.client_id, event.reason, event.update_hash].filter(Boolean).join(" · "),
      })),
    };
  }
}
