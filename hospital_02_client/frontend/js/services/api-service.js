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

/** Central and hospital-local read-only endpoint client. */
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

  /**
   * Fetch current central model metadata for the configured hospital identity.
   * @returns {Promise<object>} Model version/round response used by refreshOverview.
   */
  async getModelCurrent() {
    return getJson(
      this.centralUrl(`/training/model?client_id=${encodeURIComponent(hospitalConfig.hospitalId)}`),
      this.settings.requestTimeoutMs
    );
  }

  /**
   * Fetch the central monitoring client list.
   * @returns {Promise<object>} Client collection examined by refreshOverview for local readiness.
   */
  async getMonitoringClients() {
    return getJson(this.centralUrl("/monitoring/clients"), this.settings.requestTimeoutMs);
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
    const url = this.localUrl("/evaluation/latest");
    if (!url) {
      throw new Error("Local validation agent URL is not configured");
    }
    return getJson(url, this.settings.requestTimeoutMs);
  }

  /**
   * Fetch local evaluation history for charting.
   * @returns {Promise<object>} History records consumed by refreshEvaluation.
   */
  async getEvaluationHistory() {
    const url = this.localUrl("/evaluation/history");
    if (!url) {
      throw new Error("Local validation agent URL is not configured");
    }
    return getJson(url, this.settings.requestTimeoutMs);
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
    const url = this.localUrl("/timeline/events");
    if (!url) {
      throw new Error("Local validation agent URL is not configured");
    }
    return getJson(url, this.settings.requestTimeoutMs);
  }
}
