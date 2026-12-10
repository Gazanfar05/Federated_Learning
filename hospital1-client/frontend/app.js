const HospitalPortal = (() => {
  const config = window.HOSPITAL_CONFIG;

  // Mutable presentation state combines coordinator responses and browser-local patient records.
  const state = {
    health: null,
    trainingStatus: null,
    model: null,
    clientMonitor: null,
    roundStatus: null,
    metrics: null,
    updateReviews: null,
    privacy: null,
    anomalies: null,
    patientRecords: [],
    addedPatients: [],
    datasetLoaded: false,
    datasetStatus: 'Checking local dataset',
    datasetReport: null,
    activityEvents: [],
    startRoundPending: false,
    startRoundMessage: 'Start one shared round; all connected hospital workers train on their local partitions.',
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

  function getCoordinatorModelState() {
    const model = state.model?.data || {};
    const training = state.trainingStatus?.data || {};
    const health = state.health?.data || {};
    return {
      ...model,
      model_version: model.model_version ?? training.model_version ?? health.model_version,
      round_id: model.round_id ?? training.current_round ?? health.round,
    };
  }

  /**
   * Render dashboard cards, site/model summary, and recent portal activity.
   * Reads API results and local state; delegates activity items to UI helpers.
   * @returns {void} Writes the overview section in the document.
   */
  function renderOverview() {
    const health = state.health?.data || {};
    const model = getCoordinatorModelState();
    const training = state.trainingStatus?.data || {};
    const dataset = state.datasetReport;
    const recentActivity = buildRecentActivity();

    const summaryCards = [
      {
        label: 'Server',
        value: health.status === 'healthy' ? 'Reachable' : 'Unavailable',
        detail: health.status === 'healthy' ? 'Central health probe succeeded' : 'Awaiting server response',
      },
      {
        label: 'Federation',
        value: training.running ? 'Training' : training.status ? 'Idle' : 'Pending',
        detail: model.round_id !== undefined
          ? `Current round ${model.round_id}${training.running ? ' is active' : ' · no active training'}`
          : 'Current round unavailable',
      },
      {
        label: 'Model',
        value: model.model_version !== undefined ? `v${model.model_version}` : 'Not available',
        detail: model.round_id !== undefined ? `Round ${model.round_id} · coordinator status` : 'Coordinator status unavailable',
      },
      {
        label: 'Browser CSV preview',
        value: dataset?.status || state.datasetStatus,
        detail: dataset?.sample_count !== undefined
          ? `${dataset.sample_count} local preview rows passed schema and range checks`
          : dataset?.warnings || 'Checking the hospital-local CSV',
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
      ${UI.infoRow('Federation status', training.running ? 'Training' : training.status ? 'Idle' : 'Not reported', false)}
      ${UI.infoRow('Current model version', model.model_version !== undefined ? `v${model.model_version}` : 'Not available', false)}
      ${UI.infoRow('Current round', model.round_id !== undefined ? `Round ${model.round_id}` : 'Not available', false)}
      ${UI.infoRow('Browser CSV preview', dataset?.sample_count !== undefined ? `Ready · ${dataset.sample_count} rows` : state.datasetStatus, false)}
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
    const model = getCoordinatorModelState();
    const modelSection = document.getElementById('model-info');
    const artifactState = model.model_digest ? 'Coordinator metadata available' : 'Digest not reported';
    const integrityState = model.model_digest ? 'Not independently verified' : 'No digest reported';

    modelSection.innerHTML = `
      ${UI.infoRow('Model version', model.model_version !== undefined ? `v${model.model_version}` : 'Unavailable')}
      ${UI.infoRow('Associated round', model.round_id !== undefined ? `Round ${model.round_id}` : 'Unavailable')}
      ${UI.infoRow('Architecture', HospitalApi.safeText(model.architecture || 'Pending'))}
      ${UI.infoRow('Model delivery', 'Authenticated mTLS hospital-client route')}
      ${UI.infoRow('Integrity verification', integrityState)}
      ${UI.infoRow('Coordinator-reported model digest', model.model_digest || 'Not reported')}
    `;
  }

  /**
   * Render the locally calculated preview dataset checks.
   * @returns {void} Writes dataset status from state populated by fetchAll.
   */
  function renderDatasetSection() {
    const datasetTarget = document.getElementById('dataset-info');
    const dataset = state.datasetReport || {};
    const hasValidation = Object.keys(dataset).length > 0;

    if (!hasValidation) {
      datasetTarget.innerHTML = `
        ${UI.infoRow('Browser CSV preview validation', state.datasetStatus)}
        ${UI.infoRow('Feature-schema validation', 'Checking local CSV')}
        ${UI.infoRow('Preview sample count', 'Checking local CSV')}
        ${UI.infoRow('Missing-value summary', 'Checking local CSV')}
        ${UI.infoRow('Validation warnings', 'Checking local CSV')}
      `;
      return;
    }

    datasetTarget.innerHTML = `
      ${UI.infoRow('Browser CSV preview validation', HospitalApi.safeText(dataset.status || 'Unknown'))}
      ${UI.infoRow('Feature-schema validation', HospitalApi.safeText(dataset.feature_schema_valid || 'Not available'))}
      ${UI.infoRow('Preview sample count', HospitalApi.safeText(dataset.sample_count ?? 'Unavailable'))}
      ${UI.infoRow('Missing-value summary', HospitalApi.safeText(dataset.missing_values || 'Not checked'))}
      ${UI.infoRow('Local validation notes', HospitalApi.safeText(dataset.warnings || 'None'))}
    `;
  }

  /** Render coordinator-reported round progress, local evaluation, and latest update receipt. */
  function renderTrainingSection() {
    const target = document.getElementById('training-info');
    const training = state.trainingStatus?.data || {};
    const progress = training.training_progress || {};
    const evaluation = state.metrics?.data?.per_hospital?.hospital_01;
    const latestUpdate = state.updateReviews?.data?.updates?.[0];
    const progressText = Number.isFinite(progress.submitted_updates)
      ? `${progress.submitted_updates}/${progress.required_updates} updates accepted (${progress.percent || 0}%)`
      : 'Waiting for coordinator progress';
    target.innerHTML = `
      ${UI.infoRow('Training job ID', training.training_job_id || 'No active job')}
      ${UI.infoRow('Current operation status', training.running ? `Training · round ${training.current_round}` : training.round_status === 'COMPLETED' ? `Round ${training.current_round} completed` : 'Idle · ready for coordinator start')}
      ${UI.infoRow('Genuine training progress', progressText)}
      ${UI.infoRow('Last accepted training samples', latestUpdate?.num_samples ?? 'No update receipt yet')}
      ${UI.infoRow('Global-model test metrics', evaluation ? `Accuracy ${(evaluation.accuracy * 100).toFixed(1)}% · loss ${evaluation.loss.toFixed(4)} · ${evaluation.test_samples} local test rows` : 'Waiting for the first completed round evaluation')}
      ${UI.infoRow('Failure messages', latestUpdate?.status === 'REJECTED' ? latestUpdate.reason : 'No rejected update reported')}
      ${UI.infoRow('Last operation timestamp', evaluation?.evaluated_at || latestUpdate?.received_at || 'No operation recorded')}
    `;

    const note = document.getElementById('training-note');
    const startButton = document.getElementById('start-local-training-btn');
    const actionStatus = document.getElementById('training-action-status');
    if (startButton) startButton.disabled = state.startRoundPending || Boolean(training.running) || !state.trainingStatus?.ok;
    if (actionStatus) actionStatus.textContent = training.running
      ? `Shared round ${training.current_round} is running. Connected hospital clients are training locally and submitting updates.`
      : state.startRoundMessage;
    note.innerHTML = `
      <div class="note-panel">
        <strong>Coordinator-connected client status</strong>
        <p>Click the training button to start one shared round. All connected hospital client processes train on their local train splits and submit model updates; test rows remain local.</p>
      </div>
    `;
  }

  async function startLocalTrainingRound() {
    const training = state.trainingStatus?.data || {};
    if (state.startRoundPending || training.running) return;

    state.startRoundPending = true;
    state.startRoundMessage = 'Starting a shared federated round...';
    renderTrainingSection();
    try {
      const start = await HospitalApi.request('/training/local/start-round', { method: 'POST' });
      if (!start.ok) throw new Error(start.error || 'The coordinator rejected the round request.');
      const roundId = Number(start.data?.round_id);
      if (!Number.isInteger(roundId) || roundId < 1) throw new Error('Coordinator returned an invalid round identifier.');
      state.startRoundMessage = `Round ${roundId} started. All connected hospital clients train locally and send updates.`;
      renderTrainingSection();

      const deadline = Date.now() + 150000;
      while (Date.now() < deadline) {
        await fetchAll();
        const status = state.trainingStatus?.data || {};
        if (status.current_round === roundId && status.round_status === 'COMPLETED') {
          state.startRoundMessage = `Round ${roundId} completed; the global model was aggregated and distributed to the hospital clients.`;
          await fetchAll();
          return;
        }
        if (status.current_round === roundId && status.round_status === 'FAILED') {
          throw new Error(`Round ${roundId} failed. Check coordinator activity for details.`);
        }
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
      }
      state.startRoundMessage = `Round ${roundId} is still in progress. Refresh the page to check coordinator status.`;
    } catch (error) {
      state.startRoundMessage = `Training could not start or complete: ${error.message}`;
    } finally {
      state.startRoundPending = false;
      renderTrainingSection();
    }
  }

  async function predictDiabetes(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;

    const button = document.getElementById('predict-diabetes-btn');
    const result = document.getElementById('prediction-result');
    button.disabled = true;
    result.textContent = 'Scoring this synthetic example with the current global model...';
    const fields = new FormData(form);
    const features = Object.fromEntries([...fields].map(([key, value]) => [key, Number(value)]));
    try {
      const response = await HospitalApi.predictDiabetes(features);
      if (!response.ok) throw new Error(response.error || `Prediction failed (HTTP ${response.status}).`);
      const prediction = response.data;
      result.textContent = `${prediction.label} · probability ${(prediction.probability * 100).toFixed(1)}% · model v${prediction.model_version}, round ${prediction.round_id}. Demo prediction only; not a medical diagnosis.`;
    } catch (error) {
      result.textContent = `Prediction unavailable: ${error.message}`;
    } finally {
      button.disabled = false;
    }
  }

  /**
   * Render evaluation placeholders and the current model version.
   * @returns {void} Writes the evaluation panel from portal state.
   */
  function renderEvaluationSection() {
    const target = document.getElementById('evaluation-info');
    const evaluation = state.metrics?.data?.per_hospital?.hospital_01;
    target.innerHTML = `
      ${UI.infoRow('Accuracy', evaluation ? `${(evaluation.accuracy * 100).toFixed(1)}%` : 'Waiting for global-model evaluation')}
      ${UI.infoRow('Loss', evaluation ? evaluation.loss.toFixed(4) : 'Waiting for global-model evaluation')}
      ${UI.infoRow('Local test sample count', evaluation?.test_samples ?? 'Not evaluated yet')}
      ${UI.infoRow('Evaluation round', evaluation?.round_id ?? 'No completed evaluation')}
      ${UI.infoRow('Model version', evaluation?.model_version !== undefined ? `v${evaluation.model_version}` : getCoordinatorModelState().model_version !== undefined ? `v${getCoordinatorModelState().model_version}` : 'Not reported')}
      ${UI.infoRow('Evaluated at', evaluation?.evaluated_at || 'Not evaluated yet')}
    `;
  }

  /**
   * Render the read-only outbound update review placeholder.
   * @returns {void} Writes fixed backend-pending status rows.
   */
  function renderUpdateReview() {
    const target = document.getElementById('update-review-info');
    const latestUpdate = state.updateReviews?.data?.updates?.[0];
    target.innerHTML = `
      ${UI.infoRow('Base-model version', latestUpdate?.model_version !== undefined ? `v${latestUpdate.model_version}` : 'No update submitted yet')}
      ${UI.infoRow('Training-job identifier', latestUpdate?.training_job_id || 'No update submitted yet')}
      ${UI.infoRow('Update artifact status', latestUpdate?.artifact_status || 'No update submitted yet')}
      ${UI.infoRow('Training samples', latestUpdate?.num_samples ?? 'No update submitted yet')}
      ${UI.infoRow('Submitted update digest', latestUpdate?.update_hash || 'No update submitted yet')}
      ${UI.infoRow('Digest verification', latestUpdate?.digest_status || 'Not independently verified')}
      ${UI.infoRow('Submission status', latestUpdate?.status || 'No update submitted yet')}
      ${UI.infoRow('Server decision', latestUpdate?.reason || 'No server decision recorded')}
      ${UI.infoRow('Server receipt time', latestUpdate?.received_at || 'No submission recorded')}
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
        const rawValues = line.split(',').map((value) => value.trim());
        if (rawValues.length !== patientFields.length || rawValues.some((value) => value === '')) {
          throw new Error(`Dataset row ${index + 2} has an unexpected number of fields.`);
        }
        const values = rawValues.map(Number);
        if (values.some((value) => !Number.isFinite(value))) {
          throw new Error(`Dataset row ${index + 2} contains a non-numeric value.`);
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
      state.datasetStatus = 'Ready';
      state.datasetReport = {
        status: 'Ready',
        feature_schema_valid: 'Valid',
        sample_count: records.length,
        missing_values: '0 missing fields',
        warnings: 'All local rows passed required-field, type, and range checks.',
      };
      setPatientDatasetError('');
      renderPatientTable();
      renderOverview();
      renderDatasetSection();
    } catch (error) {
      state.datasetLoaded = false;
      state.datasetStatus = 'Not ready';
      state.datasetReport = {
        status: 'Not ready',
        feature_schema_valid: 'Failed',
        warnings: error.message,
      };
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
      renderOverview();
      renderDatasetSection();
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
   * Derive a brief last-operation label from the latest successful API state.
   * @returns {void} Stores the selected label in state.lastOperation for overview.
   */
  function updateLastOperation() {
    const operations = [
      state.health?.data && state.health.ok ? 'Server health check' : null,
      state.model?.data ? 'Coordinator model status' : null,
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

    const [health, trainingStatus, clientMonitor, roundStatus, metrics, privacy, anomalies, updateReviews, events] = await Promise.all([
      HospitalApi.getHealth(),
      HospitalApi.getTrainingStatus(),
      HospitalApi.getMonitoringClients(),
      HospitalApi.getMonitoringRound(),
      HospitalApi.getMonitoringMetrics(),
      HospitalApi.getMonitoringPrivacy(),
      HospitalApi.getMonitoringAnomalies(),
      HospitalApi.getMonitoringUpdates(),
      HospitalApi.getMonitoringEvents(),
    ]);

    state.health = health;
    state.trainingStatus = trainingStatus;
    state.model = {
      ok: Boolean(trainingStatus.ok || health.ok),
      status: trainingStatus.status || health.status,
      data: {
        ...trainingStatus.data,
        model_version: trainingStatus.data?.model_version ?? health.data?.model_version,
        round_id: trainingStatus.data?.current_round ?? health.data?.round,
      },
    };
    state.clientMonitor = clientMonitor;
    state.roundStatus = roundStatus;
    state.metrics = metrics;
    state.updateReviews = updateReviews;
    state.privacy = privacy;
    state.anomalies = anomalies;
    state.activityEvents = (events.data?.events || []).map((event) => ({
      title: event.event_type || 'Coordinator event',
      description: [event.client_id, event.reason, event.update_hash].filter(Boolean).join(' · ') || 'Coordinator recorded an operation.',
      status: event.event_type === 'update_accepted' ? 'SUCCESS' : 'INFO',
      timestamp: event.timestamp,
    }));
    state.lastUpdated = new Date().toISOString();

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
    document.getElementById('start-local-training-btn')?.addEventListener('click', startLocalTrainingRound);
    document.getElementById('prediction-form')?.addEventListener('submit', predictDiabetes);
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
