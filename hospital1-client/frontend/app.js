const HospitalPortal = (() => {
  const config = window.HOSPITAL_CONFIG;

  // Mutable presentation state combines API responses, browser-local patient
  // records, and demo-only workflow progress; renderers below project it to DOM.
  const state = {
    health: null,
    trainingStatus: null,
    model: null,
    clientMonitor: null,
    roundStatus: null,
    metrics: null,
    privacy: null,
    anomalies: null,
    patientRecords: [],
    addedPatients: [],
    datasetLoaded: false,
    trainingRunning: false,
    trainingComplete: false,
    trainingRecordsUsed: 0,
    transferRunning: false,
    transferComplete: false,
    activityEvents: [],
    loading: {
      health: false,
      trainingStatus: false,
      model: false,
      secondary: false,
    },
    lastUpdated: null,
  };

  const patientStorageKey = 'hospital01-patient-records-v1';
  // This schema is shared by CSV parsing, browser storage validation, and form
  // entry; it intentionally contains the local diabetes dataset's nine fields.
  const patientFields = [
    { key: 'pregnancies', header: 'Pregnancies', min: 0, max: 20, integer: true },
    { key: 'glucose', header: 'Glucose', min: 0, max: 400, integer: true },
    { key: 'bloodPressure', header: 'BloodPressure', min: 0, max: 250, integer: true },
    { key: 'skinThickness', header: 'SkinThickness', min: 0, max: 100, integer: true },
    { key: 'insulin', header: 'Insulin', min: 0, max: 1000, integer: true },
    { key: 'bmi', header: 'BMI', min: 0, max: 100 },
    { key: 'diabetesPedigreeFunction', header: 'DiabetesPedigreeFunction', min: 0, max: 3 },
    { key: 'age', header: 'Age', min: 1, max: 120, integer: true },
    { key: 'outcome', header: 'Outcome', min: 0, max: 1, integer: true },
  ];

  const sections = {
    overview: document.getElementById('overview-section'),
    globalModel: document.getElementById('global-model-section'),
    dataset: document.getElementById('dataset-section'),
    training: document.getElementById('training-section'),
    evaluation: document.getElementById('evaluation-section'),
    updateReview: document.getElementById('update-review-section'),
    activityHistory: document.getElementById('activity-history-section'),
  };

  /**
   * Toggle a named loading indicator from a portal request lifecycle.
   * @param {string} key State/loading element key.
   * @param {boolean} value Whether the indicator should be visible.
   * @returns {void} Updates loading state and the matching DOM element.
   */
  function setLoading(key, value) {
    state.loading[key] = value;
    const target = document.getElementById(`loading-${key}`);
    if (!target) return;
    target.innerHTML = value
      ? '<span class="loading-box"><span class="spinner"></span>Loading…</span>'
      : '';
  }

  /**
   * Render dashboard cards, site/model summary, and recent portal activity.
   * Reads API results and local state; delegates activity items to UI helpers.
   * @returns {void} Writes the overview section in the document.
   */
  function renderOverview() {
    const health = state.health?.data || {};
    const model = state.model?.data || {};
    const training = state.trainingStatus?.data || {};
    const recentActivity = buildRecentActivity();

    const summaryCards = [
      {
        label: 'Server',
        value: health.status === 'healthy' ? 'Reachable' : 'Unavailable',
        detail: health.status === 'healthy' ? 'Central health probe succeeded' : 'Awaiting server response',
      },
      {
        label: 'Federation',
        value: training.status || 'Pending',
        detail: training.current_round ? `Round ${training.current_round}` : 'No active round reported',
      },
      {
        label: 'Model',
        value: model.model_version ? `v${model.model_version}` : 'Not available',
        detail: model.round_id ? `Round ${model.round_id}` : 'Metadata pending',
      },
      {
        label: 'Dataset',
        value: state.datasetStatus || 'Pending',
        detail: state.datasetStatus === 'Validated' ? 'Local validation completed' : 'Validation service not connected',
      }
    ];

    const cardsHtml = summaryCards.map((card) => `
      <article class="card stat-card">
        <span class="label">${card.label}</span>
        <span class="value">${HospitalApi.safeText(card.value)}</span>
        <span class="small">${HospitalApi.safeText(card.detail)}</span>
      </article>
    `).join('');

    const overviewPanel = document.getElementById('overview-grid');
    overviewPanel.innerHTML = cardsHtml;

    const info = document.getElementById('overview-info');
    info.innerHTML = `
      ${UI.infoRow('Hospital', config.hospitalName, false)}
      ${UI.infoRow('Institution', config.institutionLabel, false)}
      ${UI.infoRow('Central server', health.status === 'healthy' ? 'Connected' : 'Unavailable', false)}
      ${UI.infoRow('Federation status', training.status || 'Not reported', false)}
      ${UI.infoRow('Current model version', model.model_version ? `v${model.model_version}` : 'Not available', false)}
      ${UI.infoRow('Current round', model.round_id ? `Round ${model.round_id}` : 'Not available', false)}
      ${UI.infoRow('Dataset readiness', state.datasetStatus || 'Pending', false)}
      ${UI.infoRow('Most recent operation', state.lastOperation || 'No operation recorded', false)}
    `;

    const activityTarget = document.getElementById('overview-activity');
    if (!recentActivity.length) {
      activityTarget.innerHTML = UI.emptyState('No recent activity', 'Real operation history will appear here when the backend provides it.');
      return;
    }
    activityTarget.innerHTML = recentActivity.map(UI.timelineItem).join('');
  }

  /**
   * Render global-model metadata currently held in portal state.
   * @returns {void} Writes model version, round, architecture, and digest notes.
   */
  function renderGlobalModel() {
    const model = state.model?.data || {};
    const modelSection = document.getElementById('model-info');
    const artifactState = model.update_hash ? 'Metadata available' : 'Metadata unavailable';
    const integrityState = model.update_hash ? 'Not verified; digest present only in metadata' : 'Integrity not available';

    modelSection.innerHTML = `
      ${UI.infoRow('Model version', model.model_version ? `v${model.model_version}` : 'Unavailable')}
      ${UI.infoRow('Associated round', model.round_id ? `Round ${model.round_id}` : 'Unavailable')}
      ${UI.infoRow('Architecture', HospitalApi.safeText(model.architecture || 'Pending'))}
      ${UI.infoRow('Artifact availability', artifactState)}
      ${UI.infoRow('Integrity verification', integrityState)}
    `;
  }

  /**
   * Render validation details or the explicit not-connected placeholder.
   * @returns {void} Writes dataset status from state populated by fetchAll.
   */
  function renderDatasetSection() {
    const datasetTarget = document.getElementById('dataset-info');
    const dataset = state.datasetReport || {};
    const hasValidation = dataset && typeof dataset === 'object' && Object.keys(dataset).length > 0;

    if (!hasValidation) {
      datasetTarget.innerHTML = `
        ${UI.infoRow('Local dataset validation status', 'Dataset validation service not yet connected.')}
        ${UI.infoRow('Feature-schema validation', 'Not available')}
        ${UI.infoRow('Sample count', 'Unavailable')}
        ${UI.infoRow('Missing-value summary', 'Not implemented')}
        ${UI.infoRow('Validation warnings', 'None reported')}
      `;
      return;
    }

    datasetTarget.innerHTML = `
      ${UI.infoRow('Local dataset validation status', HospitalApi.safeText(dataset.status || 'Unknown'))}
      ${UI.infoRow('Feature-schema validation', HospitalApi.safeText(dataset.feature_schema_valid || 'Not available'))}
      ${UI.infoRow('Sample count', HospitalApi.safeText(dataset.sample_count || 'Unavailable'))}
      ${UI.infoRow('Missing-value summary', HospitalApi.safeText(dataset.missing_values || 'Not implemented'))}
      ${UI.infoRow('Validation warnings', HospitalApi.safeText(dataset.warnings || 'None'))}
    `;
  }

  /**
   * Render the backend-integration notice and browser-only workflow panel.
   * @returns {void} Updates training details and calls renderLocalWorkflow.
   */
  function renderTrainingSection() {
    const target = document.getElementById('training-info');
    target.innerHTML = `
      ${UI.infoRow('Training job ID', 'Pending backend integration', 'muted')}
      ${UI.infoRow('Current operation status', 'OpenFL training integration pending', 'muted')}
      ${UI.infoRow('Genuine training progress', 'Unavailable', 'muted')}
      ${UI.infoRow('Local loss and evaluation metrics', 'Unavailable', 'muted')}
      ${UI.infoRow('Failure messages', 'None reported', 'muted')}
      ${UI.infoRow('Operation timestamps', 'Unavailable', 'muted')}
    `;

    const note = document.getElementById('training-note');
    note.innerHTML = `
      <div class="note-panel">
        <strong>Training workspace status</strong>
        <p>The local OpenFL training pipeline is not connected to this hospital frontend. The workflow below is a frontend demonstration only; it does not train a model or contact the central server.</p>
      </div>
    `;
    renderLocalWorkflow();
  }

  /**
   * Render demo-only local training/transfer controls and progress.
   * State determines availability; button handlers launch the local demo flows.
   * @returns {void} Replaces workflow markup and binds its action buttons.
   */
  function renderLocalWorkflow() {
    const target = document.getElementById('local-workflow');
    const canStartTraining = state.datasetLoaded && state.patientRecords.length > 0 && !state.trainingRunning;
    const canTransfer = state.trainingComplete && !state.transferRunning;
    const trainingProgress = state.trainingProgress || { value: 0, message: '' };
    const transferProgress = state.transferProgress || { value: 0, message: '' };

    target.innerHTML = `
      <div class="workflow-banner">
        <span class="status-badge warning">Frontend demo</span>
        <p>Progress and outcomes are part of a frontend demonstration. No model is trained, no model parameters are created, and no server connection is opened.</p>
      </div>
      <div class="workflow-actions">
        <button class="primary-btn" id="start-local-training-btn" type="button" ${canStartTraining ? '' : 'disabled'}>Start Local Training</button>
        <button class="secondary-btn" id="send-model-update-btn" type="button" ${canTransfer ? '' : 'disabled'}>Send Model Update to Central Server</button>
      </div>
      ${state.trainingRunning ? `
        <div class="workflow-progress" aria-live="polite">
          <div class="progress-label"><strong>${HospitalApi.safeText(trainingProgress.message)}</strong><span>${trainingProgress.value}%</span></div>
          <div class="progress-track" role="progressbar" aria-label="Frontend training demonstration progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${trainingProgress.value}">
            <div class="progress-fill" style="width: ${trainingProgress.value}%"></div>
          </div>
        </div>
      ` : ''}
      ${state.trainingComplete ? `
        <div class="workflow-result">
          <div class="result-heading"><strong>LOCAL TRAINING SUCCESSFUL</strong><span class="status-badge warning">Frontend demonstration</span></div>
          <div class="result-grid">
            ${resultItem('Hospital ID', 'Hospital 01')}
            ${resultItem('Number of records used', state.trainingRecordsUsed)}
            ${resultItem('Local training epochs', 3)}
            ${resultItem('Model status', 'Not trained')}
            ${resultItem('Training status', 'Demonstration complete')}
          </div>
        </div>
      ` : ''}
      ${state.transferRunning ? `
        <div class="workflow-progress" aria-live="polite">
          <div class="progress-label"><strong>${HospitalApi.safeText(transferProgress.message)}</strong><span>${transferProgress.value}%</span></div>
          <div class="progress-track" role="progressbar" aria-label="Frontend model update transfer demonstration progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${transferProgress.value}">
            <div class="progress-fill" style="width: ${transferProgress.value}%"></div>
          </div>
        </div>
      ` : ''}
      ${state.transferComplete ? `
        <div class="workflow-result">
          <div class="result-heading"><strong>MODEL UPDATE TRANSFER DEMONSTRATION COMPLETE</strong><span class="status-badge warning">Frontend demonstration</span></div>
          <div class="note-panel transfer-result-note">
            <p>No model update was transmitted. The central server was not contacted, so delivery and acknowledgement are unconfirmed.</p>
          </div>
          <div class="result-grid">
            ${resultItem('Source', 'Hospital 01')}
            ${resultItem('Destination', 'Central Aggregation Server')}
            ${resultItem('Transfer status', 'Demonstration complete')}
            ${resultItem('Model update', 'Not received')}
            ${resultItem('Security', 'No secure connection opened')}
          </div>
        </div>
      ` : ''}
    `;

    target.querySelector('#start-local-training-btn')?.addEventListener('click', startLocalTraining);
    target.querySelector('#send-model-update-btn')?.addEventListener('click', sendModelUpdate);
  }

  /**
   * Build one label/value item for the demo result grid.
   * @param {string} label Item label from the renderer.
   * @param {*} value State or fixed demonstration value.
   * @returns {string} Result-item markup with display text normalized by API.
   */
  function resultItem(label, value) {
    return `<div class="result-item"><span>${HospitalApi.safeText(label)}</span><strong>${HospitalApi.safeText(value)}</strong></div>`;
  }

  /**
   * Render evaluation placeholders and the current model version.
   * @returns {void} Writes the evaluation panel from portal state.
   */
  function renderEvaluationSection() {
    const target = document.getElementById('evaluation-info');
    target.innerHTML = `
      ${UI.infoRow('Accuracy', 'Pending genuine evaluation output')}
      ${UI.infoRow('Loss', 'Pending genuine evaluation output')}
      ${UI.infoRow('Validation sample count', 'Unavailable')}
      ${UI.infoRow('Evaluation round', 'Not available')}
      ${UI.infoRow('Model version', state.model?.data?.model_version ? `v${state.model.data.model_version}` : 'Not available')}
    `;
  }

  /**
   * Render the read-only outbound update review placeholder.
   * @returns {void} Writes fixed backend-pending status rows.
   */
  function renderUpdateReview() {
    const target = document.getElementById('update-review-info');
    target.innerHTML = `
      ${UI.infoRow('Base-model version', 'Pending backend data')}
      ${UI.infoRow('Training-job identifier', 'Not available')}
      ${UI.infoRow('Update artifact status', 'Not yet transmitted')}
      ${UI.infoRow('Update digest', 'Unavailable')}
      ${UI.infoRow('Submission status', 'Read-only placeholder; submission not implemented')}
    `;
  }

  /**
   * Render event history, or its empty state, from state.activityEvents.
   * @returns {void} Delegates each event's markup to UI.timelineItem.
   */
  function renderActivityHistory() {
    const target = document.getElementById('activity-list');
    const events = state.activityEvents || [];

    if (!events.length) {
      target.innerHTML = UI.emptyState('No activity events available', 'The backend has not supplied real operation history for this hospital yet.');
      return;
    }

    target.innerHTML = events.map(UI.timelineItem).join('');
  }

  /**
   * Select the latest four local activity events for the overview summary.
   * @returns {Array<object>} Most recent events, already ordered newest first.
   */
  function buildRecentActivity() {
    const events = state.activityEvents || [];
    return events.slice(0, 4);
  }

  /**
   * Add a timestamped local event, cap history, and refresh activity views.
   * @param {string} title Event title supplied by the workflow.
   * @param {string} description Event detail supplied by the workflow.
   * @param {string} status Status label used for badge styling.
   * @returns {void} Updates state, then renders activity history and overview.
   */
  function appendActivity(title, description, status) {
    state.activityEvents.unshift({
      title,
      description,
      status,
      timestamp: new Date().toISOString(),
    });
    state.activityEvents = state.activityEvents.slice(0, 20);
    renderActivityHistory();
    renderOverview();
  }

  /**
   * Render all browser-local patient records into the patient table.
   * @returns {void} Updates table rows/count and enables adding when loaded.
   */
  function renderPatientTable() {
    const body = document.getElementById('patient-table-body');
    const count = document.getElementById('patient-count');
    const addButton = document.getElementById('add-patient-btn');
    count.textContent = `${state.patientRecords.length} patients`;
    addButton.disabled = !state.datasetLoaded;
    body.replaceChildren();

    state.patientRecords.forEach((patient) => {
      const row = document.createElement('tr');
      const cells = [
        patient.patientId,
        patient.pregnancies,
        patient.glucose,
        patient.bloodPressure,
        patient.skinThickness,
        patient.insulin,
        patient.bmi,
        patient.diabetesPedigreeFunction,
        patient.age,
        patient.outcome,
      ];
      cells.forEach((value) => {
        const cell = document.createElement('td');
        cell.textContent = String(value);
        row.appendChild(cell);
      });
      body.appendChild(row);
    });
  }

  /**
   * Show or hide the patient dataset load error next to its table.
   * @param {string} message Error text, or empty string to clear the message.
   * @returns {void} Updates the error element's text and hidden state.
   */
  function setPatientDatasetError(message) {
    const error = document.getElementById('patient-dataset-error');
    error.textContent = message;
    error.hidden = !message;
  }

  /**
   * Check each patient value against the shared schema bounds and types.
   * @param {object} patient Parsed CSV row, stored record, or form values.
   * @returns {boolean} True only when every schema field is valid.
   */
  function isValidPatient(patient) {
    return patientFields.every((field) => {
      const value = Number(patient[field.key]);
      return Number.isFinite(value) &&
        value >= field.min &&
        value <= field.max &&
        (!field.integer || Number.isInteger(value));
    });
  }

  /**
   * Fetch the static local CSV, validate its schema/rows and saved browser rows.
   * @returns {Promise<void>} On success populates state and renders table/workflow;
   *   on failure clears the table and exposes a readable error.
   */
  async function loadPatientDataset() {
    const body = document.getElementById('patient-table-body');
    try {
      const response = await fetch('../data/hospital1.csv');
      if (!response.ok) throw new Error(`Dataset request failed (${response.status}).`);

      const lines = (await response.text()).trim().split(/\r?\n/);
      const headers = lines.shift()?.split(',').map((header) => header.trim());
      const expectedHeaders = patientFields.map((field) => field.header);
      if (!headers || headers.length !== expectedHeaders.length ||
          expectedHeaders.some((header, index) => headers[index] !== header)) {
        throw new Error('The Hospital 01 dataset does not match the expected diabetes schema.');
      }

      const records = lines.filter(Boolean).map((line, index) => {
        const values = line.split(',').map(Number);
        if (values.length !== patientFields.length) {
          throw new Error(`Dataset row ${index + 2} has an unexpected number of fields.`);
        }
        const patient = { patientId: `H01-${String(index + 1).padStart(4, '0')}` };
        patientFields.forEach((field, fieldIndex) => {
          patient[field.key] = values[fieldIndex];
        });
        if (!isValidPatient(patient)) throw new Error(`Dataset row ${index + 2} contains an invalid value.`);
        return patient;
      });

      const savedPatients = JSON.parse(window.localStorage.getItem(patientStorageKey) || '[]');
      if (!Array.isArray(savedPatients) || savedPatients.some((patient) =>
        typeof patient.patientId !== 'string' || !/^H01-\d{4,}$/.test(patient.patientId) || !isValidPatient(patient))) {
        throw new Error('Saved Hospital 01 browser records are invalid. Clear this site’s local storage to recover.');
      }

      state.patientRecords = records.concat(savedPatients);
      state.addedPatients = savedPatients;
      state.datasetLoaded = true;
      setPatientDatasetError('');
      renderPatientTable();
      renderLocalWorkflow();
    } catch (error) {
      body.replaceChildren();
      const placeholder = document.createElement('tr');
      const cell = document.createElement('td');
      cell.colSpan = 10;
      cell.className = 'table-placeholder';
      cell.textContent = 'Hospital 01 dataset could not be loaded.';
      placeholder.appendChild(cell);
      body.appendChild(placeholder);
      document.getElementById('patient-count').textContent = 'Unavailable';
      setPatientDatasetError(`Could not load the local Hospital 01 dataset: ${error.message}`);
    }
  }

  /**
   * Find the next H01 record identifier after all currently loaded records.
   * @returns {string} Zero-padded patient ID used by addPatient.
   */
  function nextPatientId() {
    const highestId = state.patientRecords.reduce((highest, patient) => {
      const match = /^H01-(\d+)$/.exec(patient.patientId);
      return match ? Math.max(highest, Number(match[1])) : highest;
    }, 0);
    return `H01-${String(highestId + 1).padStart(4, '0')}`;
  }

  /**
   * Validate and save the patient form to browser localStorage.
   * @param {SubmitEvent} event Form submit event from bindActions.
   * @returns {void} On success updates records/table, closes and clears the form,
   *   then records a local activity event; validation/storage errors stay in UI.
   */
  function addPatient(event) {
    event.preventDefault();
    const form = document.getElementById('patient-form');
    const error = document.getElementById('patient-form-error');
    error.hidden = true;
    error.textContent = '';
    if (!form.reportValidity()) return;

    const formData = new FormData(form);
    const patient = { patientId: nextPatientId() };
    patientFields.forEach((field) => {
      patient[field.key] = Number(formData.get(field.key));
    });
    if (!isValidPatient(patient)) {
      error.textContent = 'Check that each value is within its allowed range.';
      error.hidden = false;
      return;
    }

    const updatedPatients = state.addedPatients.concat(patient);
    try {
      window.localStorage.setItem(patientStorageKey, JSON.stringify(updatedPatients));
    } catch (storageError) {
      error.textContent = `Could not save this record in browser storage: ${storageError.message}`;
      error.hidden = false;
      return;
    }

    state.addedPatients = updatedPatients;
    state.patientRecords.push(patient);
    renderPatientTable();
    document.getElementById('patient-dialog').close();
    form.reset();
    appendActivity('Patient record added', `${patient.patientId} was added to the Hospital 01 browser-local dataset.`, 'SUCCESS');
  }

  /**
   * Wait for a browser timer; used to pace frontend demonstration steps.
   * @param {number} milliseconds Delay requested by the calling demo.
   * @returns {Promise<void>} Resolves after window.setTimeout.
   */
  function sleep(milliseconds) {
    return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
  }

  /**
   * Play each supplied demonstration step and report its percentage.
   * @param {string[]} steps Messages displayed by the workflow renderer.
   * @param {number} interval Delay between messages in milliseconds.
   * @param {(message: string, value: number) => void} updateProgress State/UI
   *   callback provided by the active demo.
   * @returns {Promise<void>} Resolves after the final step; does no model/network work.
   */
  async function runDemoSteps(steps, interval, updateProgress) {
    for (let index = 0; index < steps.length; index += 1) {
      updateProgress(steps[index], Math.round(((index + 1) / steps.length) * 100));
      await sleep(interval);
    }
  }

  /**
   * Run the browser-only training animation when local records are ready.
   * @returns {Promise<void>} Updates demo progress/completion and activity state;
   *   it deliberately performs no training computation or server request.
   */
  async function startLocalTraining() {
    if (!state.datasetLoaded || !state.patientRecords.length || state.trainingRunning) return;
    state.trainingRunning = true;
    state.trainingComplete = false;
    state.trainingRecordsUsed = state.patientRecords.length;
    state.transferRunning = false;
    state.transferComplete = false;
    state.trainingProgress = { value: 0, message: 'Initializing local training...' };
    appendActivity('Local training started', 'Frontend demonstration started; no model computation is performed.', 'IN PROGRESS');
    renderLocalWorkflow();

    await runDemoSteps([
      'Initializing local training...',
      'Loading Hospital 01 dataset...',
      'Training local Diabetes Prediction Model...',
      'Updating local model parameters...',
    ], 1000, (message, value) => {
      state.trainingProgress = { message, value };
      renderLocalWorkflow();
    });

    state.trainingRunning = false;
    state.trainingComplete = true;
    renderLocalWorkflow();
    appendActivity('Local training completed', 'Training animation completed in demo mode; no model was trained.', 'DEMONSTRATION COMPLETE');
  }

  /**
   * Run the browser-only model-transfer animation after demo training.
   * @returns {Promise<void>} Updates transfer progress/completion and activity;
   *   no update payload is made and no backend request is sent.
   */
  async function sendModelUpdate() {
    if (!state.trainingComplete || state.transferRunning) return;
    state.transferRunning = true;
    state.transferComplete = false;
    state.transferProgress = { value: 0, message: 'Establishing secure connection with central server...' };
    appendActivity('Model update transfer initiated', 'Frontend-only transfer demonstration started; no server request was sent.', 'IN PROGRESS');
    renderLocalWorkflow();

    await runDemoSteps([
      'Establishing secure connection with central server...',
      'Preparing encrypted model parameters...',
      'Transferring model update...',
      'Waiting for server acknowledgement...',
    ], 750, (message, value) => {
      state.transferProgress = { message, value };
      renderLocalWorkflow();
    });

    state.transferRunning = false;
    state.transferComplete = true;
    renderLocalWorkflow();
    appendActivity('Transfer demonstration completed', 'No server acknowledgement was received because no request was sent.', 'INFO');
  }

  /**
   * Derive a brief last-operation label from the latest successful API state.
   * @returns {void} Stores the selected label in state.lastOperation for overview.
   */
  function updateLastOperation() {
    const operations = [
      state.health?.data && state.health.ok ? 'Server health check' : null,
      state.model?.data ? 'Model metadata request' : null,
      state.trainingStatus?.data ? 'Training status request' : null,
    ].filter(Boolean);

    state.lastOperation = operations[operations.length - 1] || 'No operation recorded';
  }

  /**
   * Fetch all dashboard API resources concurrently and refresh every section.
   * @returns {Promise<void>} Stores normalized API results, updates timestamps,
   *   then calls section renderers and clears loading indicators.
   */
  async function fetchAll() {
    setLoading('health', true);
    setLoading('trainingStatus', true);
    setLoading('model', true);
    setLoading('secondary', true);

    const [health, trainingStatus, model, clientMonitor, roundStatus, metrics, privacy, anomalies] = await Promise.all([
      HospitalApi.getHealth(),
      HospitalApi.getTrainingStatus(),
      HospitalApi.getModelMetadata(),
      HospitalApi.getMonitoringClients(),
      HospitalApi.getMonitoringRound(),
      HospitalApi.getMonitoringMetrics(),
      HospitalApi.getMonitoringPrivacy(),
      HospitalApi.getMonitoringAnomalies(),
    ]);

    state.health = health;
    state.trainingStatus = trainingStatus;
    state.model = model;
    state.clientMonitor = clientMonitor;
    state.roundStatus = roundStatus;
    state.metrics = metrics;
    state.privacy = privacy;
    state.anomalies = anomalies;
    state.lastUpdated = new Date().toISOString();

    state.datasetStatus = 'Dataset validation service not yet connected.';
    state.datasetReport = null;
    updateLastOperation();
    renderOverview();
    renderGlobalModel();
    renderDatasetSection();
    renderTrainingSection();
    renderEvaluationSection();
    renderUpdateReview();
    renderActivityHistory();

    setLoading('health', false);
    setLoading('trainingStatus', false);
    setLoading('model', false);
    setLoading('secondary', false);
  }

  /**
   * Attach retry, patient-form, and dialog events to page controls.
   * @returns {void} Event handlers call fetchAll/addPatient or operate the dialog.
   */
  function bindActions() {
    document.getElementById('retry-btn')?.addEventListener('click', fetchAll);
    document.getElementById('add-patient-btn')?.addEventListener('click', () => {
      document.getElementById('patient-form-error').hidden = true;
      document.getElementById('patient-dialog').showModal();
    });
    document.getElementById('patient-form')?.addEventListener('submit', addPatient);
    document.getElementById('close-patient-dialog')?.addEventListener('click', () => {
      document.getElementById('patient-dialog').close();
    });
    document.getElementById('cancel-patient-btn')?.addEventListener('click', () => {
      document.getElementById('patient-dialog').close();
    });
  }

  /**
   * Initialize event bindings and empty-state rendering, then load API/CSV data.
   * @returns {void} Called once after DOMContentLoaded; async loaders update state.
   */
  function init() {
    bindActions();
    renderOverview();
    renderGlobalModel();
    renderDatasetSection();
    renderTrainingSection();
    renderEvaluationSection();
    renderUpdateReview();
    renderActivityHistory();
    appendActivity('Portal initialized', 'Hospital 01 frontend loaded in local-only mode.', 'INFO');
    fetchAll();
    loadPatientDataset();
  }

  return {
    init,
  };
})();

document.addEventListener('DOMContentLoaded', () => {
  HospitalPortal.init();
});
