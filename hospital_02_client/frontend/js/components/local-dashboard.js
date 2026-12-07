import { hospitalConfig } from "../config/hospital-config.js";

// Browser-local records are kept separate from API settings and never leave this demo flow.
const PATIENT_STORAGE_KEY = "hospital_02_patient_records_v1";
// UI field names, CSV headers, and basic numeric bounds share one validation schema.
const PATIENT_HEADERS = [
  { key: "pregnancies", header: "Pregnancies", min: 0, max: 20, integer: true },
  { key: "glucose", header: "Glucose", min: 0, max: 400, integer: true },
  { key: "bloodPressure", header: "BloodPressure", min: 0, max: 250, integer: true },
  { key: "skinThickness", header: "SkinThickness", min: 0, max: 100, integer: true },
  { key: "insulin", header: "Insulin", min: 0, max: 1000, integer: true },
  { key: "bmi", header: "BMI", min: 0, max: 100 },
  { key: "diabetesPedigreeFunction", header: "DiabetesPedigreeFunction", min: 0, max: 3 },
  { key: "age", header: "Age", min: 1, max: 120, integer: true },
  { key: "outcome", header: "Outcome", min: 0, max: 1, integer: true }
];

// These messages drive the timed demo sequence; they do not represent real training or transfer.
const TRAINING_STEPS = [
  "Initializing Hospital 02 local environment...",
  "Loading Hospital 02 patient dataset...",
  "Preparing training batches...",
  "Training local Diabetes Prediction Model...",
  "Updating local model weights..."
];

const TRANSFER_STEPS = [
  "Establishing secure connection...",
  "Preparing local model parameters...",
  "Encrypting model update...",
  "Sending update to central aggregation server...",
  "Receiving server acknowledgement..."
];

/** Browser-only patient table and demonstration controls for the local Hospital 02 page. */
export class LocalDashboard {
  /**
   * @returns {LocalDashboard} A fresh browser-local state holder with no loaded records.
   * init then attaches controls and loads records from the static CSV/browser storage.
   */
  constructor() {
    this.records = [];
    this.addedRecords = [];
    this.datasetLoaded = false;
    this.trainingInProgress = false;
    this.trainingComplete = false;
    this.trainingRecordsUsed = 0;
    this.transferInProgress = false;
    this.transferComplete = false;
    this.activityEvents = [];
  }

  /**
   * Bind page controls, render initial state, and begin loading the local CSV dataset.
   * @returns {void} Attaches event handlers to the frontend DOM, then calls loadDataset.
   */
  init() {
    document.getElementById("addPatientBtn")?.addEventListener("click", () => {
      document.getElementById("patientFormError").hidden = true;
      document.getElementById("patientDialog").showModal();
    });
    document.getElementById("patientForm")?.addEventListener("submit", (event) => this.addPatient(event));
    document.getElementById("closePatientDialogBtn")?.addEventListener("click", () => this.closePatientDialog());
    document.getElementById("cancelPatientBtn")?.addEventListener("click", () => this.closePatientDialog());
    document.getElementById("patientDialog")?.addEventListener("close", () => {
      document.getElementById("patientForm").reset();
      document.getElementById("patientFormError").hidden = true;
    });
    document.getElementById("startTrainingBtn")?.addEventListener("click", () => this.startTraining());
    document.getElementById("sendUpdateBtn")?.addEventListener("click", () => this.sendModelUpdate());
    this.renderActivityLog();
    this.renderButtons();
    this.loadDataset();
  }

  /**
   * Fetch the static local CSV, validate its schema/rows, and append saved browser records.
   * @returns {Promise<void>} Reads /data/hospital2.csv and localStorage, validates via isValidPatient,
   * then updates records/table/buttons; failures replace the table with an error state.
   */
  async loadDataset() {
    const body = document.getElementById("patientTableBody");
    try {
      const response = await fetch("/data/hospital2.csv");
      if (!response.ok) {
        throw new Error(`Hospital 02 dataset request failed (HTTP ${response.status}).`);
      }

      const lines = (await response.text()).trim().split(/\r?\n/);
      const headers = lines.shift()?.split(",").map((header) => header.trim());
      const expectedHeaders = PATIENT_HEADERS.map((field) => field.header);
      if (!headers || headers.length !== expectedHeaders.length ||
          expectedHeaders.some((header, index) => headers[index] !== header)) {
        throw new Error("The Hospital 02 dataset does not match the expected diabetes schema.");
      }

      const localRecords = lines.filter(Boolean).map((line, index) => {
        const values = line.split(",").map((value) => value.trim());
        if (values.length !== PATIENT_HEADERS.length || values.some((value) => value === "")) {
          throw new Error(`Dataset row ${index + 2} has missing or unexpected fields.`);
        }

        const record = { patientId: `H02-${String(index + 1).padStart(4, "0")}` };
        PATIENT_HEADERS.forEach((field, fieldIndex) => {
          record[field.key] = Number(values[fieldIndex]);
        });
        if (!this.isValidPatient(record)) {
          throw new Error(`Dataset row ${index + 2} contains an invalid value.`);
        }
        return record;
      });

      const savedRecords = JSON.parse(window.localStorage.getItem(PATIENT_STORAGE_KEY) || "[]");
      if (!Array.isArray(savedRecords) || savedRecords.some((record) =>
        typeof record.patientId !== "string" ||
        !/^H02-\d{4,}$/.test(record.patientId) ||
        !this.isValidPatient(record))) {
        throw new Error("Saved Hospital 02 browser records are invalid. Clear this site's local storage to recover.");
      }

      this.records = localRecords.concat(savedRecords);
      this.addedRecords = savedRecords;
      this.datasetLoaded = true;
      this.renderPatientTable();
      this.renderButtons();
    } catch (error) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 10;
      cell.className = "table-placeholder";
      cell.textContent = "Hospital 02 dataset could not be loaded.";
      row.appendChild(cell);
      body.replaceChildren(row);
      document.getElementById("patientCount").textContent = "Unavailable";
      this.showDatasetError(`Could not load the local Hospital 02 dataset: ${error.message}`);
    }
  }

  /**
   * Check a patient record against the shared field range and integer constraints.
   * @param {object} patient Record assembled from CSV fields or the add-patient form.
   * @returns {boolean} True only when every required field is finite and in range.
   * Used by CSV loading, browser-storage validation, and form submission.
   */
  isValidPatient(patient) {
    return PATIENT_HEADERS.every((field) => {
      const value = patient[field.key];
      return typeof value === "number" &&
        Number.isFinite(value) &&
        value >= field.min &&
        value <= field.max &&
        (!field.integer || Number.isInteger(value));
    });
  }

  /** Display a dataset-load error in the local table's error panel. */
  showDatasetError(message) {
    const error = document.getElementById("patientDataError");
    error.textContent = message;
    error.hidden = false;
  }

  /**
   * Rebuild the table body from the in-memory local record list.
   * @returns {void} Updates the total count and writes each field as text to the table.
   * Called after loading records and after a successful patient addition.
   */
  renderPatientTable() {
    const body = document.getElementById("patientTableBody");
    const count = document.getElementById("patientCount");
    count.textContent = `${this.records.length} total patient records`;
    body.replaceChildren();

    this.records.forEach((patient) => {
      const row = document.createElement("tr");
      [
        patient.patientId,
        patient.pregnancies,
        patient.glucose,
        patient.bloodPressure,
        patient.skinThickness,
        patient.insulin,
        patient.bmi,
        patient.diabetesPedigreeFunction,
        patient.age,
        patient.outcome
      ].forEach((value) => {
        const cell = document.createElement("td");
        cell.textContent = String(value);
        row.appendChild(cell);
      });
      body.appendChild(row);
    });
  }

  /**
   * Allocate the next monotonically increasing H02 patient identifier.
   * @returns {string} ID based on the largest identifier currently in this.records.
   * Called by addPatient before validating and persisting a new record.
   */
  nextPatientId() {
    const highestId = this.records.reduce((highest, patient) => {
      const match = /^H02-(\d+)$/.exec(patient.patientId);
      return match ? Math.max(highest, Number(match[1])) : highest;
    }, 0);
    return `H02-${String(highestId + 1).padStart(4, "0")}`;
  }

  /**
   * Validate form data, persist it in browser storage, and update local UI state.
   * @param {SubmitEvent} event Submit event from the patient form.
   * @returns {void} Prevents native submission; on success adds to addedRecords/records, refreshes
   * table/buttons, closes the dialog, and appends an activity entry.
   */
  addPatient(event) {
    event.preventDefault();
    const form = document.getElementById("patientForm");
    const error = document.getElementById("patientFormError");
    error.hidden = true;
    error.textContent = "";
    if (!form.reportValidity()) return;

    const formData = new FormData(form);
    const patient = { patientId: this.nextPatientId() };
    PATIENT_HEADERS.forEach((field) => {
      patient[field.key] = Number(formData.get(field.key));
    });
    if (!this.isValidPatient(patient)) {
      error.textContent = "Check that every value is within its allowed range.";
      error.hidden = false;
      return;
    }

    const updatedRecords = this.addedRecords.concat(patient);
    try {
      window.localStorage.setItem(PATIENT_STORAGE_KEY, JSON.stringify(updatedRecords));
    } catch (storageError) {
      error.textContent = `Could not save this record in Hospital 02 browser storage: ${storageError.message}`;
      error.hidden = false;
      return;
    }

    this.addedRecords = updatedRecords;
    this.records.push(patient);
    this.trainingComplete = false;
    this.transferComplete = false;
    this.trainingRecordsUsed = 0;
    document.getElementById("trainingResult").hidden = true;
    document.getElementById("transferResult").hidden = true;
    this.renderPatientTable();
    this.renderButtons();
    document.getElementById("patientDialog").close();
    this.appendActivity("Patient record added", "A Hospital 02 record was added to the browser-local dataset.");
  }

  /** Close the patient form dialog through the browser dialog API. */
  closePatientDialog() {
    document.getElementById("patientDialog").close();
  }

  /**
   * Enable or disable local actions according to dataset and demo-operation state.
   * @returns {void} Updates add, train, and send-update button disabled flags.
   * Called after initialization and state transitions.
   */
  renderButtons() {
    document.getElementById("addPatientBtn").disabled =
      !this.datasetLoaded || this.trainingInProgress || this.transferInProgress;
    document.getElementById("startTrainingBtn").disabled =
      !this.datasetLoaded || !this.records.length || this.trainingInProgress;
    document.getElementById("sendUpdateBtn").disabled =
      !this.trainingComplete || this.transferInProgress || this.transferComplete;
  }

  /**
   * Append a timestamped event and redraw the activity list.
   * @param {string} title Short event heading supplied by the UI flow.
   * @param {string} description Human-readable explanation of the local/demo action.
   * @returns {void} Stores the event in memory and calls renderActivityLog.
   */
  appendActivity(title, description) {
    this.activityEvents.push({
      title,
      description,
      timestamp: new Date()
    });
    this.renderActivityLog();
  }

  /**
   * Render timestamped activity events, or the initial empty prompt, in the activity panel.
   * @returns {void} Replaces the log contents using DOM text nodes.
   */
  renderActivityLog() {
    const log = document.getElementById("trainingActivityLog");
    log.replaceChildren();
    if (!this.activityEvents.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "Training and communication activity will appear here.";
      log.appendChild(empty);
      return;
    }

    this.activityEvents.forEach((event) => {
      const item = document.createElement("article");
      item.className = "activity-log-item";
      const heading = document.createElement("div");
      heading.className = "activity-log-heading";
      const title = document.createElement("strong");
      title.textContent = event.title;
      const time = document.createElement("time");
      time.dateTime = event.timestamp.toISOString();
      time.textContent = event.timestamp.toLocaleString();
      const description = document.createElement("p");
      description.textContent = event.description;
      heading.append(title, time);
      item.append(heading, description);
      log.appendChild(item);
    });
  }

  /**
   * Run UI-only progress steps with equal delays and report each step to a callback.
   * @param {string[]} steps Messages defined by the training/transfer sequences.
   * @param {number} durationMs Total demonstration duration.
   * @param {Function} onStep Receives message, zero-based index, and rounded percent complete.
   * @returns {Promise<void>} Resolves after the final timed step; callers then show completion state.
   */
  async runSequence(steps, durationMs, onStep) {
    const interval = durationMs / steps.length;
    for (let index = 0; index < steps.length; index += 1) {
      onStep(steps[index], index, Math.round(((index + 1) / steps.length) * 100));
      await new Promise((resolve) => window.setTimeout(resolve, interval));
    }
  }

  /**
   * Animate the local-training demo and mark its record count as ready for the next demo action.
   * @returns {Promise<void>} Uses this.records and TRAINING_STEPS; does not execute model training.
   * Calls runSequence, updates progress/result nodes, then enables sendModelUpdate.
   */
  async startTraining() {
    if (!this.datasetLoaded || this.trainingInProgress || !this.records.length) return;

    this.trainingInProgress = true;
    this.trainingComplete = false;
    this.trainingRecordsUsed = this.records.length;
    this.transferInProgress = false;
    this.transferComplete = false;
    document.getElementById("trainingResult").hidden = true;
    document.getElementById("transferProgress").hidden = true;
    document.getElementById("transferResult").hidden = true;
    document.getElementById("trainingProgress").hidden = false;
    this.renderButtons();
    this.appendActivity("Local training initialization", "Hospital 02 local training demonstration started; no model computation is performed.");

    await this.runSequence(TRAINING_STEPS, 3500, (message, _index, progress) => {
      document.getElementById("trainingMessage").textContent = message;
      document.getElementById("trainingPercent").textContent = `${progress}%`;
      document.getElementById("trainingProgressFill").style.width = `${progress}%`;
      document.querySelector("#trainingProgress [role='progressbar']").setAttribute("aria-valuenow", String(progress));
    });

    document.getElementById("trainingProgress").hidden = true;
    document.getElementById("trainingRecordCount").textContent = String(this.trainingRecordsUsed);
    document.getElementById("trainingResult").hidden = false;
    this.trainingInProgress = false;
    this.trainingComplete = true;
    this.renderButtons();
    this.appendActivity("Training completion", "Local training animation completed in demo mode; no model was trained.");
  }

  /**
   * Animate the transfer demonstration after local demo training has completed.
   * @returns {Promise<void>} Uses TRANSFER_STEPS and runSequence; no request is sent to any server.
   * Updates progress/activity UI and marks the demonstration complete.
   */
  async sendModelUpdate() {
    if (!this.trainingComplete || this.transferInProgress || this.transferComplete) return;

    this.transferInProgress = true;
    document.getElementById("transferResult").hidden = true;
    document.getElementById("transferProgress").hidden = false;
    this.renderButtons();
    this.appendActivity("Secure communication initiation", "Frontend demonstration started; no secure server connection was opened.");

    await this.runSequence(TRANSFER_STEPS, 3000, (message, index, progress) => {
      document.getElementById("transferMessage").textContent = message;
      document.getElementById("transferPercent").textContent = `${progress}%`;
      document.getElementById("transferProgressFill").style.width = `${progress}%`;
      document.querySelector("#transferProgress [role='progressbar']").setAttribute("aria-valuenow", String(progress));
      if (index === 3) {
        this.appendActivity("Model update transfer", "The update transfer is part of the frontend demonstration; no request was sent to the central server.");
      }
    });

    document.getElementById("transferProgress").hidden = true;
    document.getElementById("transferResult").hidden = false;
    this.transferInProgress = false;
    this.transferComplete = true;
    this.renderButtons();
    this.appendActivity("Transfer demonstration completed", "No server acknowledgement was received because no request was sent.");
  }
}
