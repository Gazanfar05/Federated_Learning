/**
 * Safely assign display text to an optional DOM node.
 * @param {HTMLElement|null} element Destination node, if present.
 * @param {unknown} value Text value; nullish values become an empty string.
 * @returns {void} Writes through textContent rather than parsing markup.
 */
export function setSafeText(element, value) {
  if (!element) {
    return;
  }
  element.textContent = value ?? "";
}

/**
 * Create an element with an optional CSS class and text-only content.
 * @param {string} tag HTML tag name.
 * @param {string} className Optional class; empty string leaves the class unset.
 * @param {string} text Optional text content.
 * @returns {HTMLElement} Newly created, unattached node for a renderer to append.
 */
export function createElement(tag, className, text) {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (typeof text === "string") {
    node.textContent = text;
  }
  return node;
}

/**
 * Remove every child from an optional node before a renderer repopulates it.
 * @param {HTMLElement|null} element Node whose children should be removed.
 * @returns {void}
 */
export function clearNode(element) {
  if (!element) {
    return;
  }
  while (element.firstChild) {
    element.removeChild(element.firstChild);
  }
}

/**
 * Format an API timestamp for the user's locale, with a stable unavailable fallback.
 * @param {string|number|Date|null|undefined} value Timestamp from an API record.
 * @returns {string} Locale-formatted date/time or "Unavailable" for absent/invalid input.
 */
export function formatTimestamp(value) {
  if (!value) {
    return "Unavailable";
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "Unavailable";
  }
  return parsed.toLocaleString();
}

/**
 * Map normalized API status values to the portal's badge CSS class.
 * @param {unknown} status Status value from report/check data.
 * @returns {string} Success, warning, error, or neutral badge class.
 * Used by state-components renderers when building status labels.
 */
export function toBadgeClass(status) {
  const normalized = String(status || "").toLowerCase();
  if (["ok", "healthy", "available", "ready", "valid"].includes(normalized)) {
    return "badge badge-ok";
  }
  if (["warning", "partial", "stale"].includes(normalized)) {
    return "badge badge-warn";
  }
  if (["error", "unavailable", "failed", "invalid"].includes(normalized)) {
    return "badge badge-err";
  }
  return "badge badge-neutral";
}
