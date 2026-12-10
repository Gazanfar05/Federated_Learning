/** Create a DOM node with optional class/text content; render functions use it to build safe text-based UI. */
export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

/** Append non-null nodes to a parent and return that parent for composing component trees. */
export function append(parent, ...children) {
  for (const child of children) {
    if (child) parent.append(child);
  }
  return parent;
}

/** Build a page title block from visible copy and an optional action, returned to the page renderer. */
export function sectionHeading(eyebrow, title, description, action) {
  const heading = element("div", "section-heading");
  const copy = element("div", "section-heading-copy");
  append(
    copy,
    element("div", "eyebrow", eyebrow),
    element("h1", "", title),
    element("p", "page-description", description),
  );
  append(heading, copy, action);
  return heading;
}

/** Create a titled panel and return its wrapper/header/body insertion points to the caller. */
export function panel(title, subtitle) {
  const wrapper = element("section", "panel");
  const header = element("div", "panel-header");
  const body = element("div", "panel-body");
  append(header, element("h2", "panel-title", title));
  if (subtitle) append(header, element("p", "panel-subtitle", subtitle));
  append(wrapper, header, body);
  return { wrapper, header, body };
}

/** Render label/value rows from the supplied tuples, with optional compact layout for page panels. */
export function definitionList(items, options = {}) {
  const list = element("dl", `definition-list${options.compact ? " compact" : ""}`);
  for (const [label, value, className] of items) {
    const row = element("div", "definition-row");
    append(row, element("dt", "", label), element("dd", className || "", value));
    list.append(row);
  }
  return list;
}

/** Render a labeled status pill with a visual variant selected by the calling page. */
export function statePill(label, variant = "neutral") {
  const pill = element("span", `state-pill ${variant}`);
  append(pill, element("span", "pill-dot"), element("span", "", label));
  return pill;
}

/** Render a value or a standard unavailable marker, preserving the requested presentation class. */
export function metadataValue(value, className = "") {
  if (value === undefined || value === null || value === "") {
    return element("span", "muted", "Unavailable");
  }
  return element("span", className, String(value));
}

/** Display coordinator-reported metadata with explicit unavailable/verification caveats; used by integrity view. */
export function renderModelManifest(metadata) {
  const manifest = panel("Coordinator model fields", "Public training status metadata; model weights remain on the authenticated mTLS route.");
  const rows = [
    ["Model version", metadata?.model_version === undefined ? null : `v${metadata.model_version}`],
    ["Round number", metadata?.round_id],
    ["Architecture", metadata?.architecture],
    ["Parameter count", metadata?.parameter_count?.toLocaleString?.()],
    ["Artifact delivery", "Authenticated mTLS client route"],
    ["Coordinator-reported model digest", metadata?.model_digest],
    ["Locally computed digest", "Not calculated in this browser"],
  ];
  manifest.body.append(definitionList(rows.map(([name, value]) => [
    name,
    value === null || value === undefined ? "Not reported" : String(value),
    name === "Coordinator-reported model digest" ? "mono digest-value" : "",
  ])));

  const note = element("div", "notice notice-amber");
  append(
    note,
    element("span", "notice-mark", "!"),
    element("p", "", "The digest is coordinator-reported metadata. This browser does not download the protected model bytes or claim independent signature verification."),
  );
  manifest.body.append(note);
  return manifest.wrapper;
}

/** Render supplied sourced events, or an evidence-aware empty state, then append known source availability cards. */
export function renderAuditTimeline(events = []) {
  const timeline = panel("Audit timeline", "Events below come from the coordinator monitoring endpoint; they are not OpenFL lifecycle evidence.");
  if (events.length) {
    const list = element("ol", "timeline-list");
    for (const event of events) list.append(renderAuditEvent(event));
    timeline.body.append(list);
  } else {
    const empty = element("div", "empty-state");
    const icon = element("div", "empty-mark", "—");
    icon.setAttribute("aria-hidden", "true");
    append(
      empty,
      icon,
      element("h3", "", "No audit events available"),
      element("p", "", "No coordinator events have been recorded for this hospital yet."),
    );
    timeline.body.append(empty);
  }

  const sources = element("div", "source-grid");
  sources.append(sourceCard(
    "Coordinator events",
    events.length ? "Available" : "No events yet",
    "Round, update, and evaluation events from the monitoring API.",
    events.length ? "success" : "neutral",
  ));
  sources.append(sourceCard("OpenFL lifecycle", "Unavailable", "No configured lifecycle JSONL source is exposed to this portal.", "unavailable"));
  sources.append(sourceCard("Model transfer evidence", "Not provided", "A lifecycle record alone would not establish transfer or broadcast success.", "neutral"));
  timeline.body.append(sources);
  return timeline.wrapper;
}

/** Turn one supplied event record into a timeline item with provenance and event details. */
function renderAuditEvent(event) {
  const item = element("li", "timeline-item");
  const marker = element("span", "timeline-marker");
  marker.setAttribute("aria-hidden", "true");
  const content = element("div", "timeline-event");
  const header = element("div", "timeline-event-header");
  const kind = event.source_type === "openfl_lifecycle"
    ? "OpenFL lifecycle"
    : event.source_type === "application"
      ? "Application-level"
      : "Event";
  append(header, element("strong", "timeline-event-type", event.event_type || "Unspecified event"), statePill(kind, "neutral"));

  const timestamp = element("time", "timeline-timestamp", formatEventTimestamp(event.timestamp));
  if (typeof event.timestamp === "string") timestamp.dateTime = event.timestamp;
  const message = element("p", "timeline-message", event.message || "No event message supplied.");
  const details = definitionList([
    ["Hospital identifier", event.hospital_id ?? "Not supplied", "mono"],
    ["Round number", event.round_number ?? "Not supplied", "mono"],
    ["Operation identifier", event.operation_id ?? "Not supplied", "mono"],
    ["Source / provenance", event.source ?? event.provenance ?? "Not supplied"],
  ]);
  append(content, header, timestamp, message, details);
  append(item, marker, content);
  return item;
}

/** Format parseable event timestamps through formatTimestamp while preserving invalid supplied text. */
function formatEventTimestamp(value) {
  if (!value) return "Timestamp not supplied";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : formatTimestamp(date);
}

/** Create one caller-supplied audit-source availability card for the timeline footer. */
function sourceCard(title, state, description, variant) {
  const card = element("div", "source-card");
  append(
    card,
    element("div", "source-card-top", title),
    statePill(state, variant),
    element("p", "", description),
  );
  return card;
}

/** Convert an app health/model snapshot into a status pill for overview and identity pages. */
export function renderConnectionStatus(snapshot) {
  const { data, error, updatedAt, loading } = snapshot;
  if (loading && !data) return statePill("Checking", "pending");
  if (error && !data) return statePill("Unavailable", "danger");
  if (error && data) return statePill("Stale", "warning");
  if (data) return statePill("Reachable", "success");
  return statePill("Not checked", "neutral");
}

/** Format a Date-like value for visible status copy, returning a stable fallback when no value exists. */
export function formatTimestamp(value) {
  if (!value) return "Never";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(value);
}
