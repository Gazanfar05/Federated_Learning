import { element, append, panel, sectionHeading } from "./components.js";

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

const TRAINING_STEPS = [
  ["Initializing Hospital 03...", "Training initialization"],
  ["Accessing local patient dataset...", "Dataset loading"],
  ["Preparing local training environment...", null],
  ["Training Diabetes Prediction Model...", "Local model training"],
  ["Calculating updated model parameters...", null],
];

// These are display-only progress messages; this dashboard does not execute or transmit model operations.
const TRANSFER_STEPS = [
  "Connecting to central aggregation server...",
  "Preparing trained model update...",
  "Securing model parameters...",
  "Transferring model update...",
  "Awaiting central server confirmation...",
];

export class LocalDashboard {
  /** Maintain CSV/browser records and transient training-demo state for the patients and training pages. */
  /** Initialize empty local data and idle demo flags; loadDataset fills records after page startup. */
  constructor() {
    this.records = [];
    this.addedRecords = [];
    this.datasetLoaded = false;
    this.trainingInProgress = false;
    this.trainingComplete = false;
    this.trainingRecordCount = 0;
    this.transferInProgress = false;
    this.transferComplete = false;
    this.trainingProgress = { message: "", value: 0 };
    this.transferProgress = { message: "", value: 0 };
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
      this.datasetLoaded = true;
    } catch (error) {
      this.datasetError = error.message;
    }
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
    addButton.disabled = !this.datasetLoaded || this.trainingInProgress || this.transferInProgress;
    addButton.addEventListener("click", () => this.openPatientDialog(target));
    append(toolbar, count, addButton);
    database.body.append(toolbar);

    const localityNote = element("div", "notice notice-amber");
    append(localityNote,
      element("span", "notice-mark", "!"),
      element("p", "", "Browser storage is for synthetic demonstration records only. Do not enter identifiable patient data. Added records are not sent to any server and do not modify the source CSV."),
    );
    database.body.append(localityNote);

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
    this.trainingComplete = false;
    this.trainingRecordCount = 0;
    this.transferComplete = false;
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

  /** Build a clearly labeled frontend-only training/transfer demonstration and its activity history in target. */
  renderTraining(target) {
    target.replaceChildren();
    target.append(sectionHeading(
      "HOSPITAL 03 · LOCAL OPERATIONS",
      "Local Training",
      "Run a timed frontend demonstration of the Hospital 03 training and model-update sequence.",
    ));

    const training = panel("Local training and server communication", "Demonstration sequence only.");
    const disclaimer = element("div", "notice notice-amber");
    append(disclaimer,
      element("span", "notice-mark", "!"),
      element("p", "", "This frontend demonstration does not execute model training, encrypt parameters, or open a secure connection. It does not submit a model update. The existing update API requires the Hospital 03 mTLS client identity and a genuine protected update; this browser demo has neither."),
    );
    training.body.append(disclaimer);

    const actions = element("div", "workflow-actions");
    const startButton = element("button", "button button-primary", "Start Local Training");
    startButton.id = "start-local-training-button";
    startButton.type = "button";
    startButton.disabled = !this.datasetLoaded || !this.records.length || this.trainingInProgress || this.transferInProgress;
    startButton.addEventListener("click", () => this.startTraining());
    const transferButton = element("button", "button", "Send Model Update to Central Server");
    transferButton.id = "send-model-update-button";
    transferButton.type = "button";
    transferButton.disabled = !this.trainingComplete || this.transferInProgress || this.transferComplete;
    transferButton.addEventListener("click", () => this.transferUpdate());
    append(actions, startButton, transferButton);
    training.body.append(actions);

    const trainingProgress = this.progressPanel("training-progress", "training-message", "training-progress-value", "Hospital 03 frontend training demonstration progress");
    trainingProgress.hidden = !this.trainingInProgress;
    training.body.append(trainingProgress);
    training.body.append(this.trainingResultPanel());
    const transferProgress = this.progressPanel("transfer-progress", "transfer-message", "Hospital 03 frontend transfer demonstration progress");
    transferProgress.hidden = !this.transferInProgress;
    training.body.append(transferProgress);
    training.body.append(this.transferResultPanel());
    target.append(training.wrapper);
    if (this.trainingInProgress) this.updateProgress("training", this.trainingProgress.message, this.trainingProgress.value);
    if (this.transferInProgress) this.updateProgress("transfer", this.transferProgress.message, this.transferProgress.value);

    const history = panel("Training and Transfer History", "Chronological local browser activity.");
    history.body.append(element("div", "local-activity-list"));
    history.body.lastElementChild.id = "training-activity";
    this.renderActivity(history.body.lastElementChild);
    target.append(history.wrapper);
  }

  /** Build an accessible hidden progress bar whose elements updateProgress addresses by the supplied IDs. */
  progressPanel(id, messageId, progressId, label) {
    const wrapper = element("div", "workflow-progress");
    wrapper.id = id;
    wrapper.hidden = true;
    const line = element("div", "workflow-progress-heading");
    const message = element("strong", "", "");
    message.id = messageId;
    const percent = element("span", "mono", "0%");
    percent.id = progressId;
    append(line, message, percent);
    const track = element("div", "progress-track");
    track.setAttribute("role", "progressbar");
    track.setAttribute("aria-label", label);
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", "100");
    track.setAttribute("aria-valuenow", "0");
    const fill = element("div", "progress-fill");
    fill.id = `${id}-fill`;
    track.append(fill);
    append(wrapper, line, track);
    return wrapper;
  }

  /** Create the local training completion summary, shown only after the timed demonstration finishes. */
  trainingResultPanel() {
    const result = panel("LOCAL TRAINING COMPLETED SUCCESSFULLY", "Frontend demonstration complete; no model was trained.");
    result.wrapper.id = "training-result";
    result.wrapper.hidden = !this.trainingComplete;
    const fields = [
      ["Hospital ID", "Hospital 03"],
      ["Records used for training", this.trainingComplete ? String(this.trainingRecordCount) : "—"],
      ["Local epochs", "3"],
      ["Training status", "Demonstration complete"],
      ["Model status", "Not trained"],
    ];
    const grid = this.resultGrid(fields);
    grid.querySelectorAll(".workflow-result-item")[1].lastElementChild.id = "training-record-count";
    result.body.append(grid);
    return result.wrapper;
  }

  /** Create the transfer-demo summary with explicit non-delivery status for the training page. */
  transferResultPanel() {
    const result = panel(
      "MODEL UPDATE TRANSFER DEMONSTRATION COMPLETE",
      "Frontend sequence complete; no server confirmation was received.",
    );
    result.wrapper.id = "transfer-result";
    result.wrapper.hidden = !this.transferComplete;
    const notice = element("div", "notice notice-amber");
    append(notice,
      element("span", "notice-mark", "!"),
      element("p", "", "No model update was transmitted. The central server was not contacted, so delivery and acknowledgement are unconfirmed."),
    );
    result.body.append(notice);
    result.body.append(this.resultGrid([
      ["Source", "Hospital 03"],
      ["Destination", "Central Aggregation Server"],
      ["Transfer status", "Demonstration complete"],
      ["Server acknowledgement", "Not received"],
    ]));
    return result.wrapper;
  }

  /** Render label/value result tuples into a reusable grid for training and transfer summaries. */
  resultGrid(rows) {
    const grid = element("div", "workflow-result-grid");
    rows.forEach(([label, value]) => {
      const item = element("div", "workflow-result-item");
      append(item, element("span", "", label), element("strong", "", value));
      grid.append(item);
    });
    return grid;
  }

  /**
   * Play configured training-demo steps and update progress/activity; no model training occurs.
   * Button handlers call this and the rendered result remains local to the page.
   */
  async startTraining() {
    if (!this.datasetLoaded || this.trainingInProgress || !this.records.length) return;
    this.trainingInProgress = true;
    this.trainingComplete = false;
    this.trainingRecordCount = this.records.length;
    this.transferInProgress = false;
    this.transferComplete = false;
    const startButton = document.getElementById("start-local-training-button");
    const sendButton = document.getElementById("send-model-update-button");
    const trainingResult = document.getElementById("training-result");
    const transferResult = document.getElementById("transfer-result");
    if (startButton) startButton.disabled = true;
    if (sendButton) sendButton.disabled = true;
    if (trainingResult) trainingResult.hidden = true;
    if (transferResult) transferResult.hidden = true;
    this.updateProgress("training", "", 0);
    this.appendActivity("Training initialization", "Hospital 03 local training demonstration initialized.");

    for (let index = 0; index < TRAINING_STEPS.length; index += 1) {
      const [message, activityTitle] = TRAINING_STEPS[index];
      const progress = Math.round(((index + 1) / TRAINING_STEPS.length) * 100);
      this.trainingProgress = { message, value: progress };
      this.updateProgress("training", message, progress);
      if (activityTitle) this.appendActivity(activityTitle, message);
      await new Promise((resolve) => window.setTimeout(resolve, 750));
    }

    this.trainingInProgress = false;
    this.trainingComplete = true;
    const progressPanel = document.getElementById("training-progress");
    const resultPanel = document.getElementById("training-result");
    const recordsCount = document.getElementById("training-record-count");
    if (progressPanel) progressPanel.hidden = true;
    if (resultPanel) resultPanel.hidden = false;
    if (recordsCount) recordsCount.textContent = String(this.trainingRecordCount);
    if (startButton) startButton.disabled = false;
    if (sendButton) sendButton.disabled = true;
    this.appendActivity("Training completion", "Training animation completed; no model was trained.");
  }

  /**
   * Play configured transfer-demo steps and report that no request was sent; called by the page's transfer button.
   */
  async transferUpdate() {
    if (!this.trainingComplete || this.transferInProgress || this.transferComplete) return;
    this.transferInProgress = true;
    const sendButton = document.getElementById("send-model-update-button");
    if (sendButton) sendButton.disabled = true;
    this.updateProgress("transfer", "", 0);
    this.appendActivity("Transfer initiation", "Secure communication demonstration started; no server connection was opened.");

    for (let index = 0; index < TRANSFER_STEPS.length; index += 1) {
      const message = TRANSFER_STEPS[index];
      const progress = Math.round(((index + 1) / TRANSFER_STEPS.length) * 100);
      this.transferProgress = { message, value: progress };
      this.updateProgress("transfer", message, progress);
      if (index === 3) this.appendActivity("Model update transfer", "The transfer step was shown in the frontend demonstration; no model update was transmitted.");
      await new Promise((resolve) => window.setTimeout(resolve, 600));
    }

    this.transferInProgress = false;
    this.transferComplete = true;
    const progressPanel = document.getElementById("transfer-progress");
    const resultPanel = document.getElementById("transfer-result");
    if (progressPanel) progressPanel.hidden = true;
    if (resultPanel) resultPanel.hidden = false;
    this.appendActivity("Transfer demonstration completed", "No server acknowledgement was received because no request was sent.");
  }

  /** Update the progress message, percentage, fill width, and ARIA value for the requested workflow kind. */
  updateProgress(kind, message, progress) {
    const wrapper = document.getElementById(`${kind}-progress`);
    if (!wrapper) return;
    wrapper.hidden = false;
    document.getElementById(`${kind}-message`).textContent = message;
    document.getElementById(`${kind}-progress-value`).textContent = `${progress}%`;
    document.getElementById(`${kind}-progress-fill`).style.width = `${progress}%`;
    wrapper.querySelector('[role="progressbar"]').setAttribute("aria-valuenow", String(progress));
  }
}
