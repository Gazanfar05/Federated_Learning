import { clearNode, createElement, toBadgeClass } from "../utils/dom.js";

/**
 * Replace a panel's contents with a titled explanatory state.
 * @param {HTMLElement} element Portal DOM destination.
 * @param {string} title State heading.
 * @param {string} detail State explanation from the controller.
 * @param {string} className Styling class for the state wrapper.
 * @returns {void} Uses clearNode/createElement and appends the composed panel.
 */
function panel(element, title, detail, className = "state-block") {
  clearNode(element);
  const wrapper = createElement("div", className);
  wrapper.append(createElement("strong", "", title), createElement("p", "", detail));
  element?.append(wrapper);
}

/**
 * Render a loading message for a controller-owned panel.
 * @param {HTMLElement} element Destination panel; content is replaced.
 * @param {string} message Loading detail from the corresponding controller request.
 * @returns {void} Delegates to panel with loading-state styling.
 */
export function renderLoading(element, message) {
  panel(element, "Loading", message, "state-block loading-state");
}

/**
 * Render an empty-data explanation for a controller-owned panel.
 * @param {HTMLElement} element Destination panel; content is replaced.
 * @param {string} title Heading selected by the controller.
 * @param {string} detail Explanation selected by the controller.
 * @returns {void} Delegates to panel with empty-state styling.
 */
export function renderEmpty(element, title, detail) {
  panel(element, title, detail, "state-block empty-state");
}

/**
 * Render an error explanation for a controller-owned panel.
 * @param {HTMLElement} element Destination panel; content is replaced.
 * @param {string} title Heading selected by the controller.
 * @param {string} detail Request or processing error text.
 * @returns {void} Delegates to panel with error-state styling.
 */
export function renderError(element, title, detail) {
  panel(element, title, detail, "state-block error-state");
}

/**
 * Replace a freshness badge's text and class using controller status values.
 * @param {HTMLElement|null} element Badge node captured by PortalController.
 * @param {string} text Fresh/stale status assembled by updateStaleBadge.
 * @param {string} className Badge class selected by the same controller method.
 * @returns {void} Clears then writes the badge; missing nodes are ignored.
 */
export function renderStaleBadge(element, text, className) {
  if (!element) return;
  clearNode(element);
  element.className = className;
  element.textContent = text;
}

/**
 * Render status-card records supplied by PortalController into a target container.
 * @param {HTMLElement} element Overview card grid.
 * @param {Array<{title: string, status: string, statusLabel: string, note: string}>} cards
 * @returns {void} Converts status values to badge classes through toBadgeClass.
 */
export function renderStatusCards(element, cards) {
  clearNode(element);
  cards.forEach((card) => {
    const item = createElement("article", "status-card");
    item.append(
      createElement("h3", "", card.title),
      createElement("span", toBadgeClass(card.status), card.statusLabel),
      createElement("p", "", card.note)
    );
    element?.append(item);
  });
}

/**
 * Render label/value records as a metric grid in a controller-selected panel.
 * @param {HTMLElement} element Destination container.
 * @param {Array<{label: string, value: string}>} metrics API-derived display values.
 * @returns {void} Builds rows with createElement and replaces prior contents.
 */
export function renderMetricGrid(element, metrics) {
  clearNode(element);
  const grid = createElement("div", "metric-grid");
  metrics.forEach((metric) => {
    const item = createElement("div", "metric");
    item.append(createElement("span", "metric-label", metric.label), createElement("strong", "metric-value", metric.value));
    grid.append(item);
  });
  element?.append(grid);
}

/**
 * Render named validation checks as a three-column table.
 * @param {HTMLElement} element Validation workspace node.
 * @param {Array<{name: string, status: string, statusLabel: string, detail: string}>} checks
 * @returns {void} Maps each status through toBadgeClass before appending the table.
 */
export function renderValidationTable(element, checks) {
  clearNode(element);
  const table = createElement("table", "validation-table");
  const body = createElement("tbody");
  checks.forEach((check) => {
    const row = createElement("tr");
    row.append(
      createElement("td", "", check.name),
      createElement("td", toBadgeClass(check.status), check.statusLabel),
      createElement("td", "", check.detail)
    );
    body.append(row);
  });
  table.append(body);
  element?.append(table);
}

/**
 * Render normalized event objects as timeline entries.
 * @param {HTMLElement} element Timeline panel node.
 * @param {Array<object>} events API events normalized by PortalController.refreshHistory.
 * @returns {void} Clears the destination and appends text-only event cards.
 */
export function renderTimeline(element, events) {
  clearNode(element);
  const list = createElement("div", "timeline-list");
  events.forEach((event) => {
    const item = createElement("article", "timeline-item");
    item.append(
      createElement("strong", "", event.title || event.event_type || "Event"),
      createElement("time", "", event.timestamp || "Unknown"),
      createElement("p", "", event.description || event.message || "No details supplied.")
    );
    list.append(item);
  });
  element?.append(list);
}
