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

/** Browser-only Hospital 02 patient table and record-entry controls. */
export class LocalDashboard {
  /**
   * @returns {LocalDashboard} A fresh browser-local state holder with no loaded records.
   * init then attaches controls and loads records from the static CSV/browser storage.
   */
  constructor() {
    this.records = [];
    this.addedRecords = [];
    this.sourceRecordCount = null;
    this.datasetError = null;
    this.datasetLoaded = false;
    this.activityEvents = [];
  }

  /**
   * Bind page controls, render initial state, and begin loading the local CSV dataset.
   * @returns {void} Attaches event handlers to the frontend DOM, then calls loadDataset.
   */
  async init() {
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
    this.renderActivityLog();
    this.renderButtons();
    await this.loadDataset();
  }

  getDatasetSummary() {
    return {
      ready: this.datasetLoaded,
      sampleCount: this.sourceRecordCount,
      featureCount: PATIENT_HEADERS.length - 1,
      error: this.datasetError,
    };
  }

  getQualitySummary() {
    if (!this.datasetLoaded) {
      return { ready: false, error: this.datasetError };
    }

    const missingValueCount = this.records.reduce((count, record) =>
      count + PATIENT_HEADERS.filter((field) =>
        record[field.key] === null || record[field.key] === undefined || record[field.key] === "").length, 0);
    const invalidRows = this.records.filter((record) => !this.isValidPatient(record)).length;
    const classCounts = this.records.reduce((counts, record) => {
      const label = String(record.outcome);
      counts[label] = (counts[label] || 0) + 1;
      return counts;
    }, {});
    const featureQuality = PATIENT_HEADERS.map((field) => {
      const validCount = this.records.filter((record) => {
        const value = record[field.key];
        return typeof value === "number" &&
          Number.isFinite(value) &&
          value >= field.min &&
          value <= field.max &&
          (!field.integer || Number.isInteger(value));
      }).length;

      return {
        name: field.header,
        validPercent: this.records.length ? (validCount / this.records.length) * 100 : 0,
      };
    });

    return {
      ready: true,
      sampleCount: this.sourceRecordCount,
      rowCount: this.records.length,
      featureCount: PATIENT_HEADERS.length - 1,
      missingValueCount,
      invalidRows,
      classCounts,
      featureQuality,
    };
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
      this.sourceRecordCount = localRecords.length;
      this.datasetError = null;
      this.datasetLoaded = true;
      this.renderPatientTable();
      this.renderButtons();
    } catch (error) {
      this.datasetLoaded = false;
      this.sourceRecordCount = null;
      this.datasetError = error.message;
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
   * Enable patient entry only after the local records have passed validation.
   * @returns {void} Updates the browser-local add-patient button state.
   * Called after initialization and state transitions.
   */
  renderButtons() {
    const addPatientButton = document.getElementById("addPatientBtn");
    if (addPatientButton) addPatientButton.disabled = !this.datasetLoaded;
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
      empty.textContent = "Browser-local patient record changes will appear here.";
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

}
