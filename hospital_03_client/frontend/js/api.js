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

/** Request coordinator health; refreshData stores the response for connectivity panels. */
export function fetchHealth() {
  return getJson("/health");
}

/** Request metadata for the fixed Hospital 03 identity; refreshData stores it for integrity views. */
export function fetchModelMetadata() {
  const params = new URLSearchParams({ client_id: HOSPITAL_ID });
  return getJson(`/model/current?${params.toString()}`);
}
