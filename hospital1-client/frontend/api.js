const HospitalApi = (() => {
  // Shared browser API layer: endpoint methods below return the normalized
  // request result consumed by portal state updates and renderers.
  const config = window.HOSPITAL_CONFIG;

  /**
   * Join the configured API base URL to a relative or absolute-path endpoint.
   * @param {string} endpoint Route passed by request or an endpoint helper.
   * @returns {string} Fully qualified URL consumed by request's fetch call.
   */
  function buildUrl(endpoint) {
    const normalizedBase = config.apiBaseUrl.replace(/\/+$/, '');
    const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    return `${normalizedBase}${normalizedEndpoint}`;
  }

  /**
   * Send a timed fetch request and normalize HTTP/network failures.
   * @param {string} endpoint API route passed by a named endpoint helper.
   * @param {object} options Optional method, headers, body, and timeout.
   * @returns {Promise<object>} Result with ok/status/data or error/endpoint;
   *   callers store the result in portal state and render it.
   */
  async function request(endpoint, options = {}) {
    const timeoutMs = options.timeoutMs ?? config.timeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(buildUrl(endpoint), {
        method: options.method || 'GET',
        headers: {
          'Accept': 'application/json',
          ...(options.headers || {})
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      const contentType = response.headers.get('content-type') || '';
      const payload = contentType.includes('application/json') ? await response.json() : await response.text();

      if (!response.ok) {
        const detail = typeof payload === 'object' && payload ? payload.detail || payload.message || 'Request failed.' : payload;
        return {
          ok: false,
          status: response.status,
          error: detail,
          data: null,
          endpoint,
        };
      }

      return {
        ok: true,
        status: response.status,
        data: payload,
        endpoint,
      };
    } catch (error) {
      const message = error?.name === 'AbortError' ? 'Request timed out.' : (error?.message || 'Network request failed.');
      return {
        ok: false,
        status: 0,
        error: message,
        data: null,
        endpoint,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Convert a display value to text, stripping angle brackets from strings.
   * @param {*} value Backend or UI value to render.
   * @param {string} fallback Replacement for empty or stripped values.
   * @returns {string} Display-safe text used by UI templates.
   */
  function safeText(value, fallback = 'Not available') {
    if (value === null || value === undefined || value === '') return fallback;
    if (typeof value === 'string') {
      const cleaned = value.replace(/[<>]/g, '');
      return cleaned || fallback;
    }
    return String(value);
  }

  /**
   * Format a backend timestamp for human-readable timeline display.
   * @param {*} value Timestamp string/date-compatible value from API events.
   * @returns {string} Localized date, original invalid value, or "Unknown".
   */
  function timestampLabel(value) {
    if (!value) return 'Unknown';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString([], {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  /** Request /health; return its normalized result to fetchAll for state.health. */
  async function getHealth() {
    return request('/health');
  }

  /** Request training status; fetchAll stores the normalized result in state. */
  async function getTrainingStatus() {
    return request('/training/status');
  }

  /** Request Hospital 01 model metadata; fetchAll stores the normalized result. */
  async function getModelMetadata() {
    return request('/training/model?client_id=hospital_01');
  }

  /** Request client monitoring data; fetchAll stores the normalized result. */
  async function getMonitoringClients() {
    return request('/monitoring/clients');
  }

  /** Request round monitoring data; fetchAll stores the normalized result. */
  async function getMonitoringRound() {
    return request('/monitoring/round');
  }

  /** Request monitoring metrics; fetchAll stores the normalized result. */
  async function getMonitoringMetrics() {
    return request('/monitoring/metrics');
  }

  /** Request sanitized update reviews for this hospital only. */
  async function getMonitoringUpdates() {
    return request('/monitoring/updates?client_id=hospital_01');
  }

  /** Request coordinator-sourced event history for this hospital only. */
  async function getMonitoringEvents() {
    return request('/monitoring/events?client_id=hospital_01');
  }

  /** Request privacy monitoring data; fetchAll stores the normalized result. */
  async function getMonitoringPrivacy() {
    return request('/monitoring/privacy');
  }

  /** Request anomaly data; fetchAll stores the normalized result. */
  async function getMonitoringAnomalies() {
    return request('/monitoring/anomalies');
  }

  /** Request a transient prediction from the current global model using feature-only inputs. */
  async function predictDiabetes(features) {
    return request('/training/predict', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: features,
    });
  }

  return {
    request,
    safeText,
    timestampLabel,
    getHealth,
    getTrainingStatus,
    getModelMetadata,
    getMonitoringClients,
    getMonitoringRound,
    getMonitoringMetrics,
    getMonitoringUpdates,
    getMonitoringEvents,
    getMonitoringPrivacy,
    getMonitoringAnomalies,
    predictDiabetes,
  };
})();
