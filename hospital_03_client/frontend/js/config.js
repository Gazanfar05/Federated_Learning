export const HOSPITAL_ID = "hospital_03";
export const HOSPITAL_NAME = "Hospital 03 — Integrity & Audit Unit";
export const DEFAULT_API_BASE_URL = "https://10.250.3.162:8443";
const API_URL_STORAGE_KEY = "hospital03.apiBaseUrl";

/** Read the browser-saved API base URL, falling back to the configured default if storage is unavailable. */
export function getApiBaseUrl() {
  try {
    return localStorage.getItem(API_URL_STORAGE_KEY) || DEFAULT_API_BASE_URL;
  } catch {
    return DEFAULT_API_BASE_URL;
  }
}

/**
 * Validate and persist a credential-free HTTP(S) base URL.
 * @param {string} value URL entered in the identity settings form.
 * @returns {string} Normalized URL subsequently used by the API module.
 */
export function saveApiBaseUrl(value) {
  const parsed = new URL(value);
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Use an http:// or https:// API URL.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Credentials must not be included in the API URL.");
  }
  const normalized = parsed.toString().replace(/\/+$/, "");
  localStorage.setItem(API_URL_STORAGE_KEY, normalized);
  return normalized;
}
