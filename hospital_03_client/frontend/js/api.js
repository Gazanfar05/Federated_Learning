import { HOSPITAL_ID, getApiBaseUrl } from "./config.js";

const REQUEST_TIMEOUT_MS = 8000;

/**
 * Fetch a JSON API path using the saved base URL; normalize HTTP, timeout, and reachability failures for the page state.
 * @param {string} path Endpoint suffix appended to the configured API base URL.
 * @returns {Promise<object>} Parsed JSON consumed by refreshData in app.js.
 */
async function getJson(path) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${getApiBaseUrl()}${path}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "omit",
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Request failed with HTTP ${response.status}.`);
    }

    return await response.json();
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error(`Request timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds.`);
    }
    if (error instanceof TypeError) {
      throw new Error("The API could not be reached. Check the URL, server, and browser CORS settings.");
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

/** POST JSON to the local demo coordinator and surface its structured errors. */
async function postJson(path, body) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${getApiBaseUrl()}${path}`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      credentials: "omit",
      cache: "no-store",
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.detail || `Request failed with HTTP ${response.status}.`);
    return payload;
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error(`Request timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds.`);
    }
    if (error instanceof TypeError) {
      throw new Error("The API could not be reached. Check the URL, server, and browser CORS settings.");
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

/** Request coordinator health; refreshData stores the response for connectivity panels. */
export function fetchHealth() {
  return getJson("/health");
}

/** Request public coordinator round activity; this does not authenticate a hospital client. */
export function fetchTrainingStatus() {
  return getJson("/training/status");
}

/** Request public coordinator model metadata; weights remain on the authenticated mTLS route. */
export function fetchModelMetadata() {
  return fetchTrainingStatus();
}

/** Request locally measured hospital/global evaluation aggregates. */
export function fetchMonitoringMetrics() {
  return getJson("/monitoring/metrics");
}

/** Request sanitized update review records for the fixed hospital identity. */
export function fetchUpdateReviews() {
  const params = new URLSearchParams({ client_id: HOSPITAL_ID });
  return getJson(`/monitoring/updates?${params.toString()}`);
}

/** Request coordinator-sourced activity for the fixed hospital identity. */
export function fetchMonitoringEvents() {
  const params = new URLSearchParams({ client_id: HOSPITAL_ID });
  return getJson(`/monitoring/events?${params.toString()}`);
}

/** Start an all-hospital coordinator round from the loopback portal. */
export function startLocalTrainingRound() {
  return postJson("/training/local/start-round", {});
}

/** Request transient prediction using only the supplied synthetic feature values. */
export function predictDiabetes(features) {
  return postJson("/training/predict", features);
}
