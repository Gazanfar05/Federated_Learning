import {
  append,
  definitionList,
  element,
  panel,
  sectionHeading,
  statePill,
} from "./components.js?v=local-status-4";
import { predictDiabetes } from "./api.js?v=local-status-4";

const STORAGE_KEY = "hospital_03_patient_records_v1";
// Column schema and value bounds are shared by CSV parsing, browser-record validation, and form creation.
const FIELDS = [
  { key: "pregnancies", header: "Pregnancies", min: 0, max: 20, integer: true },
  { key: "glucose", header: "Glucose", min: 0, max: 400, integer: true },
  { key: "bloodPressure", header: "BloodPressure", min: 0, max: 250, integer: true },
  { key: "skinThickness", header: "SkinThickness", min: 0, max: 100, integer: true },
  { key: "insulin", header: "Insulin", min: 0, max: 1000, integer: true },
  { key: "bmi", header: "BMI", min: 0, max: 100 },
  { key: "diabetesPedigreeFunction", header: "DiabetesPedigreeFunction", min: 0, max: 3 },
  { key: "age", header: "Age", min: 1, max: 120, integer: true },
  { key: "outcome", header: "Outcome", min: 0, max: 1, integer: true },
];

export class LocalDashboard {
  /** Maintain Hospital 03 CSV/browser records and local activity state. */
  constructor() {
    this.records = [];
    this.addedRecords = [];
    this.sourceRecordCount = null;
    this.datasetLoaded = false;
    this.activity = [];
  }

  /**
   * Fetch the static Hospital 03 CSV, validate its schema/rows and localStorage records, then populate this.records.
   * Errors are retained as datasetError for renderPatients; app.js calls this at startup.
   */
  async loadDataset() {
    try {
      const response = await fetch("/data/hospital3.csv");
      if (!response.ok) throw new Error(`Dataset request failed (HTTP ${response.status}).`);

      const lines = (await response.text()).trim().split(/\r?\n/);
      const headers = lines.shift()?.split(",").map((header) => header.trim());
      const expected = FIELDS.map((field) => field.header);
      if (!headers || headers.length !== expected.length ||
          expected.some((header, index) => headers[index] !== header)) {
        throw new Error("Hospital 03 dataset does not match the expected diabetes schema.");
      }

      const sourceRecords = lines.filter(Boolean).map((line, index) => {
        const values = line.split(",").map((value) => value.trim());
        if (values.length !== FIELDS.length || values.some((value) => value === "")) {
          throw new Error(`Dataset row ${index + 2} has missing or unexpected fields.`);
        }
        const record = { patientId: `H03-${String(index + 1).padStart(4, "0")}` };
        FIELDS.forEach((field, fieldIndex) => {
          record[field.key] = Number(values[fieldIndex]);
        });
        if (!this.isValidPatient(record)) throw new Error(`Dataset row ${index + 2} contains an invalid value.`);
        return record;
      });

      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]");
      if (!Array.isArray(saved) || saved.some((record) =>
        typeof record.patientId !== "string" ||
        !/^H03-\d{4,}$/.test(record.patientId) ||
        !this.isValidPatient(record))) {
        throw new Error("Saved Hospital 03 browser records are invalid. Clear this site's local storage to recover.");
      }

      this.records = sourceRecords.concat(saved);
      this.addedRecords = saved;
      this.sourceRecordCount = sourceRecords.length;
      this.datasetLoaded = true;
    } catch (error) {
      this.datasetLoaded = false;
      this.sourceRecordCount = null;
      this.datasetError = error.message;
    }
  }

  getDatasetSummary() {
    return {
      ready: this.datasetLoaded,
      sampleCount: this.sourceRecordCount,
      featureCount: FIELDS.length - 1,
      error: this.datasetError || null,
    };
  }

  /** Check a CSV or form/localStorage record against FIELDS bounds and integer requirements. */
  isValidPatient(record) {
    return FIELDS.every((field) => {
      const value = record[field.key];
      return typeof value === "number" &&
        Number.isFinite(value) &&
        value >= field.min &&
        value <= field.max &&
        (!field.integer || Number.isInteger(value));
    });
  }

  /** Replace target with the local-record table and add-patient entry point, using loaded state for empty/error UI. */
  renderPatients(target) {
    target.replaceChildren();
    target.append(sectionHeading(
      "HOSPITAL 03 · LOCAL DATA",
      "Hospital 03 Patient Database",
      "Patient records are loaded only from Hospital 03's local diabetes dataset. New records remain in this browser.",
    ));

    const database = panel("Hospital 03 Patient Database", "Hospital 03 records only; no other hospital dataset is accessed.");
    const toolbar = element("div", "patient-toolbar");
    const count = element("span", "patient-count");
    count.textContent = this.datasetLoaded ? `${this.records.length} total records` : "Records unavailable";
    const addButton = element("button", "button button-primary", "Add New Patient");
    addButton.type = "button";
    addButton.disabled = !this.datasetLoaded;
    addButton.addEventListener("click", () => this.openPatientDialog(target));
    append(toolbar, count, addButton);
    database.body.append(toolbar);

    const localityNote = element("div", "notice notice-amber");
    append(localityNote,
      element("span", "notice-mark", "!"),
      element("p", "", "Browser storage is for synthetic demonstration records only. Do not enter identifiable patient data. Added records are not sent to any server and do not modify the source CSV."),
    );
    database.body.append(localityNote);
    database.body.append(this.predictionPanel());

    if (this.datasetError) {
      const error = element("div", "error-box");
      append(error, element("strong", "", "Hospital 03 dataset unavailable"), element("p", "", this.datasetError));
      database.body.append(error);
    }

    const tableScroll = element("div", "patient-table-scroll");
    tableScroll.tabIndex = 0;
    tableScroll.setAttribute("aria-label", "Scrollable Hospital 03 patient records");
    const table = element("table", "patient-table");
    const head = element("thead");
    const headingRow = element("tr");
    ["Patient ID", ...FIELDS.map((field) => {
      const labels = {
        BloodPressure: "Blood Pressure",
        SkinThickness: "Skin Thickness",
        DiabetesPedigreeFunction: "Diabetes Pedigree Function",
      };
      return labels[field.header] || field.header;
    })].forEach((label) => {
      const th = element("th", "", label);
      th.scope = "col";
      headingRow.append(th);
    });
    head.append(headingRow);

    const body = element("tbody");
    if (this.datasetLoaded) {
      this.records.forEach((record) => {
        const row = element("tr");
        [
          record.patientId,
          ...FIELDS.map((field) => record[field.key]),
        ].forEach((value) => row.append(element("td", "", value)));
        body.append(row);
      });
    } else {
      const row = element("tr");
      const cell = element("td", "table-placeholder", "Patient records could not be loaded.");
      cell.colSpan = 10;
      row.append(cell);
      body.append(row);
    }

    table.append(head, body);
    tableScroll.append(table);
    database.body.append(tableScroll);
    target.append(database.wrapper);
  }

  /** Build a feature-only inference form for synthetic inputs; no patient identifier or outcome is sent. */
  predictionPanel() {
    const result = panel("New Patient Diabetes Check", "Current federated global model · demonstration only.");
    const note = element("p", "page-description", "Enter the eight clinical features to get a positive/negative result. The values are sent to the coordinator API for inference and are not saved. Use synthetic data only; this is not a medical diagnosis.");
    const form = element("form", "patient-form-grid");
    const fields = [
      ["pregnancies", "Pregnancies", 0, 20, "1"],
      ["glucose", "Glucose", 0, 400, "1"],
      ["blood_pressure", "Blood Pressure", 0, 250, "1"],
      ["skin_thickness", "Skin Thickness", 0, 100, "1"],
      ["insulin", "Insulin", 0, 1000, "1"],
      ["bmi", "BMI", 0, 100, "0.1"],
      ["diabetes_pedigree_function", "Diabetes Pedigree Function", 0, 3, "0.001"],
      ["age", "Age", 1, 120, "1"],
    ];
    fields.forEach(([name, labelText, min, max, step]) => {
      const label = element("label", "patient-field", labelText);
      const input = element("input", "patient-input");
      input.name = name;
      input.type = "number";
      input.min = String(min);
      input.max = String(max);
      input.step = step;
      input.required = true;
      label.append(input);
      form.append(label);
    });
    const button = element("button", "button button-primary", "Check Diabetes");
    button.type = "submit";
    const status = element("p", "page-description", "");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    form.append(button);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      button.disabled = true;
      status.textContent = "Scoring this synthetic example with the current global model...";
      const features = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, Number(value)]));
      try {
        const prediction = await predictDiabetes(features);
        status.textContent = `${prediction.label} · probability ${(prediction.probability * 100).toFixed(1)}% · model v${prediction.model_version}, round ${prediction.round_id}. Demo prediction only; not a medical diagnosis.`;
      } catch (error) {
        status.textContent = `Prediction unavailable: ${error.message}`;
      } finally {
        button.disabled = false;
      }
    });
    result.body.append(note, form, status);
    return result.wrapper;
  }

  /** Create and display the patient form inside target; submit delegates validation/persistence to addPatient. */
  openPatientDialog(target) {
    target.querySelector(".patient-dialog")?.remove();
    const dialog = element("dialog", "patient-dialog");
    dialog.setAttribute("aria-labelledby", "patient-dialog-title");
    const form = element("form");
    form.id = "patient-registration-form";
    form.noValidate = true;
    const header = element("div", "patient-dialog-header");
    const heading = element("h2", "", "Add New Patient");
    heading.id = "patient-dialog-title";
    const description = element("p", "page-description", "Enter a Hospital 03 diabetes record. All fields are required.");
    const close = element("button", "button button-quiet", "×");
    close.type = "button";
    close.setAttribute("aria-label", "Close form");
    close.addEventListener("click", () => dialog.close());
    header.replaceChildren(heading, close);
    form.append(header, description);

    const error = element("div", "error-box");
    error.hidden = true;
    error.setAttribute("role", "alert");
    form.append(error);

    const grid = element("div", "patient-form-grid");
    const inputLabels = {
      pregnancies: "Pregnancies",
      glucose: "Glucose",
      bloodPressure: "Blood Pressure",
      skinThickness: "Skin Thickness",
      insulin: "Insulin",
      bmi: "BMI",
      diabetesPedigreeFunction: "Diabetes Pedigree Function",
      age: "Age",
      outcome: "Outcome",
    };
    FIELDS.forEach((field) => {
      const label = element("label", "patient-field", inputLabels[field.key]);
      let input;
      if (field.key === "outcome") {
        input = element("select", "patient-input");
        input.append(
          new Option("Select outcome", ""),
          new Option("0 — No diabetes", "0"),
          new Option("1 — Diabetes", "1"),
        );
      } else {
        input = element("input", "patient-input");
        input.type = "number";
        input.min = String(field.min);
        input.max = String(field.max);
        input.step = field.integer ? "1" : field.key === "bmi" ? "0.1" : "0.001";
      }
      input.name = field.key;
      input.required = true;
      label.append(input);
      grid.append(label);
    });
    form.append(grid);

    const actions = element("div", "patient-dialog-actions");
    const cancel = element("button", "button button-quiet", "Cancel");
    cancel.type = "button";
    cancel.addEventListener("click", () => dialog.close());
    const save = element("button", "button button-primary", "Save Patient");
    save.type = "submit";
    append(actions, cancel, save);
    form.append(actions);
    form.addEventListener("submit", (event) => this.addPatient(event, form, error, dialog, target));
    dialog.append(form);
    target.append(dialog);
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.showModal();
  }

  /** Validate submitted form data, persist it in browser storage, then refresh the table and local activity. */
  addPatient(event, form, error, dialog, target) {
    event.preventDefault();
    error.hidden = true;
    if (!form.reportValidity()) return;

    const data = new FormData(form);
    const patient = { patientId: this.nextPatientId() };
    FIELDS.forEach((field) => {
      patient[field.key] = Number(data.get(field.key));
    });
    if (!this.isValidPatient(patient)) {
      error.replaceChildren(element("strong", "", "Invalid patient values"), element("p", "", "Check that each value is within its allowed range."));
      error.hidden = false;
      return;
    }

    const nextAddedRecords = this.addedRecords.concat(patient);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextAddedRecords));
    } catch (storageError) {
      error.replaceChildren(element("strong", "", "Record could not be saved"), element("p", "", storageError.message));
      error.hidden = false;
      return;
    }

    this.addedRecords = nextAddedRecords;
    this.records.push(patient);
    dialog.close();
    this.renderPatients(target);
    this.appendActivity("Patient record added", "A Hospital 03 record was saved in this browser's local dataset.");
  }

  /** Choose the next H03 identifier after existing CSV and saved records for addPatient. */
  nextPatientId() {
    const highestId = this.records.reduce((highest, record) => {
      const match = /^H03-(\d+)$/.exec(record.patientId);
      return match ? Math.max(highest, Number(match[1])) : highest;
    }, 0);
    return `H03-${String(highestId + 1).padStart(4, "0")}`;
  }

  /** Add a timestamped local activity entry and immediately refresh the training-history display. */
  appendActivity(title, description) {
    this.activity.push({ title, description, timestamp: new Date() });
    this.renderActivity();
  }

  /** Render transient activity entries into the provided/default history container, or show its empty state. */
  renderActivity(container = document.querySelector("#training-activity")) {
    if (!container) return;
    container.replaceChildren();
    if (!this.activity.length) {
      container.append(element("div", "empty-state compact", "Training and transfer activity will appear here."));
      return;
    }
    this.activity.forEach((entry) => {
      const item = element("article", "local-activity-item");
      const heading = element("div", "local-activity-heading");
      const time = element("time", "mono", entry.timestamp.toLocaleString());
      time.dateTime = entry.timestamp.toISOString();
      append(heading, element("strong", "", entry.title), time);
      append(item, heading, element("p", "", entry.description));
      container.append(item);
    });
  }

  /** Show real coordinator round status, hospital-local evaluation, update review, and sourced events. */
  renderTraining(target, coordinator = null, metrics = null, updates = [], events = [], startPending = false, actionMessage = "") {
    target.replaceChildren();
    target.append(sectionHeading(
      "HOSPITAL 03 · LOCAL OPERATIONS",
      "Federated training status",
      "The hospital client service trains on its local split and submits updates over mTLS; this portal displays coordinator-reported progress.",
    ));

    const progress = coordinator?.training_progress || {};
    const active = Boolean(coordinator?.running);
    const round = coordinator?.current_round ?? metrics?.round_id;
    const trainingAction = panel("Start local training", "One click starts a shared round for all connected hospitals.");
    const startButton = element("button", "button button-primary", active ? "Shared Round In Progress" : "Start Local Training & Send Update");
    startButton.type = "button";
    startButton.dataset.action = "start-local-training";
    startButton.disabled = startPending || active || !coordinator;
    const actionStatus = element("p", "page-description", active
      ? `Round ${round} is active. Connected hospital clients are training locally and submitting updates.`
      : actionMessage || "All connected hospital clients will train on their local partitions and send updates to the coordinator.");
    actionStatus.setAttribute("role", "status");
    actionStatus.setAttribute("aria-live", "polite");
    append(trainingAction.body, startButton, actionStatus);
    target.append(trainingAction.wrapper);

    const roundPanel = panel("Coordinator round", "Live status from GET /training/status.");
    roundPanel.body.append(definitionList([
      ["Round status", active ? "Collecting hospital updates" : coordinator?.round_status || "Idle"],
      ["Training job", coordinator?.training_job_id || "No active job"],
      ["Current round", round ?? "Not started"],
      ["Global model version", coordinator?.model_version === undefined ? "Not reported" : `v${coordinator.model_version}`],
      ["Accepted updates", `${progress.submitted_updates ?? 0} / ${progress.required_updates ?? 0}`],
      ["Round progress", `${progress.percent ?? 0}%`],
    ]));
    const progressNotice = element(`div`, `notice ${active ? "notice-amber" : "notice-slate"}`);
    append(
      progressNotice,
      element("span", "notice-mark", active ? "…" : "i"),
      element("p", "", active
        ? "The coordinator is waiting for participating hospital clients to submit their local updates."
        : "The coordinator requires all three connected hospitals before it starts a round."),
    );
    roundPanel.body.append(progressNotice);
    target.append(roundPanel.wrapper);

    const localEvaluation = metrics?.per_hospital?.hospital_03;
    const centralEvaluation = metrics?.central;
    const evaluationPanel = panel("Global model evaluation", "Each hospital evaluates the aggregated model using its own held-out test split.");
    evaluationPanel.body.append(definitionList([
      ["Hospital 03 accuracy", localEvaluation ? `${(localEvaluation.accuracy * 100).toFixed(2)}%` : "Awaiting first completed round"],
      ["Hospital 03 loss", localEvaluation?.loss ?? "Not reported"],
      ["Hospital 03 test rows", localEvaluation?.test_samples ?? "Not reported"],
      ["Evaluated model", localEvaluation?.model_version ? `v${localEvaluation.model_version}` : "Not reported"],
      ["Central weighted accuracy", centralEvaluation?.available ? `${(centralEvaluation.accuracy * 100).toFixed(2)}%` : "Awaiting all hospitals"],
      ["Central test rows", centralEvaluation?.test_samples ?? "Not reported"],
    ]));
    target.append(evaluationPanel.wrapper);

    const latestUpdate = updates[0];
    const updatePanel = panel("Latest Hospital 03 update", "Sanitized coordinator receipt; model vectors are not shown in the browser.");
    updatePanel.body.append(definitionList(latestUpdate ? [
      ["Update status", latestUpdate.status],
      ["Round", latestUpdate.round_id],
      ["Base model", latestUpdate.model_version === undefined ? "Not reported" : `v${latestUpdate.model_version}`],
      ["Local samples", latestUpdate.num_samples ?? "Not reported"],
      ["Digest status", latestUpdate.digest_status],
      ["Receipt", latestUpdate.received_at],
    ] : [
      ["Update status", "No submission recorded yet"],
      ["Next step", "Start a shared round from any connected hospital portal."],
    ]));
    target.append(updatePanel.wrapper);

    const activityPanel = panel("Coordinator activity", "Sourced events for Hospital 03 and coordinator round lifecycle.");
    const relevantEvents = events.filter((event) => !event.client_id || event.client_id === "hospital_03");
    if (relevantEvents.length) {
      const list = element("div", "local-activity-list");
      relevantEvents.slice(0, 10).forEach((event) => {
        const item = element("article", "local-activity-item");
        const heading = element("div", "local-activity-heading");
        append(heading, element("strong", "", event.event_type), element("time", "mono", event.timestamp || "Time not reported"));
        append(item, heading, element("p", "", [event.client_id, event.reason, event.update_hash].filter(Boolean).join(" · ") || event.event_type));
        list.append(item);
      });
      activityPanel.body.append(list);
    } else {
      activityPanel.body.append(statePill("Waiting for coordinator events", "neutral"));
    }
    target.append(activityPanel.wrapper);
  }

}
