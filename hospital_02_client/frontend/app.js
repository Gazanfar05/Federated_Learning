import { hospitalConfig } from "./js/config/hospital-config.js";
import { Hospital02ApiService } from "./js/services/api-service.js";
import { PortalController } from "./js/components/portal-controller.js";
import { LocalDashboard } from "./js/components/local-dashboard.js";

/**
 * Read saved browser settings, falling back field-by-field to deployment defaults.
 * @returns {{centralApiBaseUrl: string, localAgentApiBaseUrl: string, requestTimeoutMs: number, staleDataMs: number}}
 * Settings come from localStorage; init passes them to the API service and controller.
 */
function loadSettings() {
  const raw = localStorage.getItem(hospitalConfig.storageKey);
  if (!raw) {
    return {
      centralApiBaseUrl: hospitalConfig.centralApiBaseUrl,
      localAgentApiBaseUrl: hospitalConfig.localAgentApiBaseUrl,
      requestTimeoutMs: hospitalConfig.requestTimeoutMs,
      staleDataMs: hospitalConfig.staleDataMs
    };
  }

  try {
    const parsed = JSON.parse(raw);
    return {
      centralApiBaseUrl: parsed.centralApiBaseUrl || hospitalConfig.centralApiBaseUrl,
      localAgentApiBaseUrl: parsed.localAgentApiBaseUrl || hospitalConfig.localAgentApiBaseUrl,
      requestTimeoutMs: Number(parsed.requestTimeoutMs) || hospitalConfig.requestTimeoutMs,
      staleDataMs: Number(parsed.staleDataMs) || hospitalConfig.staleDataMs
    };
  } catch {
    return {
      centralApiBaseUrl: hospitalConfig.centralApiBaseUrl,
      localAgentApiBaseUrl: hospitalConfig.localAgentApiBaseUrl,
      requestTimeoutMs: hospitalConfig.requestTimeoutMs,
      staleDataMs: hospitalConfig.staleDataMs
    };
  }
}

/**
 * Persist the validated values currently represented by the settings form.
 * @param {object} settings Values assembled by wireSettings from the form and config defaults.
 * @returns {void} Stores JSON under the hospital-specific localStorage key.
 * Called before updating the controller and refreshing dashboard data.
 */
function saveSettings(settings) {
  localStorage.setItem(hospitalConfig.storageKey, JSON.stringify(settings));
}

/**
 * Connect sidebar page buttons to the matching page section.
 * @returns {void} Reads button data-page values and toggles active classes in the DOM.
 * Called by init before dashboard data loading.
 */
function bindNavigation() {
  const nav = document.getElementById("sideNav");
  if (!nav) {
    return;
  }

  nav.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-page]");
    if (!button) {
      return;
    }

    const page = button.dataset.page;
    document.querySelectorAll(".nav-btn").forEach((node) => node.classList.remove("active"));
    button.classList.add("active");

    document.querySelectorAll(".page").forEach((section) => section.classList.remove("active"));
    const nextPage = document.getElementById(`page-${page}`);
    if (nextPage) {
      nextPage.classList.add("active");
    }
  });
}

/**
 * Populate and activate the settings panel controls.
 * @param {PortalController} controller Receives updated settings and refresh requests.
 * @param {object} settings Initial values loaded by loadSettings.
 * @returns {void} Registers settings toggle/save handlers; saving persists, updates, then refreshes.
 */
function wireSettings(controller, settings) {
  const panel = document.getElementById("settingsPanel");
  const toggleBtn = document.getElementById("toggleSettingsBtn");
  const saveBtn = document.getElementById("saveSettingsBtn");

  const centralApiInput = document.getElementById("centralApiInput");
  const localAgentInput = document.getElementById("localAgentInput");
  const timeoutInput = document.getElementById("timeoutInput");
  const staleInput = document.getElementById("staleInput");

  centralApiInput.value = settings.centralApiBaseUrl;
  localAgentInput.value = settings.localAgentApiBaseUrl;
  timeoutInput.value = String(settings.requestTimeoutMs);
  staleInput.value = String(settings.staleDataMs);

  toggleBtn.addEventListener("click", () => {
    panel.classList.toggle("hidden");
  });

  saveBtn.addEventListener("click", () => {
    const nextSettings = {
      centralApiBaseUrl: centralApiInput.value.trim(),
      localAgentApiBaseUrl: localAgentInput.value.trim(),
      requestTimeoutMs: Number(timeoutInput.value) || hospitalConfig.requestTimeoutMs,
      staleDataMs: Number(staleInput.value) || hospitalConfig.staleDataMs
    };

    saveSettings(nextSettings);
    controller.updateSettings(nextSettings);
    controller.refreshAll();
  });
}

/**
 * Attach refresh/retry buttons to the corresponding controller data loaders.
 * @param {PortalController} controller Handles dashboard requests and rendering.
 * @returns {void} Reads comparison versions from the inputs when those actions are requested.
 */
function bindRetryButtons(controller) {
  document.getElementById("refreshAllBtn")?.addEventListener("click", () => controller.refreshAll());
  document.getElementById("startLocalTrainingBtn")?.addEventListener("click", () => controller.startLocalTraining());
  document.getElementById("predictionForm")?.addEventListener("submit", (event) => controller.predictDiabetes(event));
  document.getElementById("retryLatestEval")?.addEventListener("click", () => controller.refreshOverview());
  document.getElementById("retryValidationHistory")?.addEventListener("click", () => controller.refreshOverview());
  document.getElementById("retryValidationBtn")?.addEventListener("click", () => controller.refreshValidation());
  document.getElementById("retryFeatureBtn")?.addEventListener("click", () => controller.refreshFeatureQuality());
  document.getElementById("retryEvaluationBtn")?.addEventListener("click", () => controller.refreshEvaluation());
  document.getElementById("retryComparisonBtn")?.addEventListener("click", () => {
    const left = document.getElementById("leftModelInput")?.value.trim();
    const right = document.getElementById("rightModelInput")?.value.trim();
    controller.refreshComparison(left, right);
  });
  document.getElementById("retryHistoryBtn")?.addEventListener("click", () => controller.refreshHistory());

  document.getElementById("loadComparisonBtn")?.addEventListener("click", () => {
    const left = document.getElementById("leftModelInput")?.value.trim();
    const right = document.getElementById("rightModelInput")?.value.trim();
    controller.refreshComparison(left, right);
  });
}

/**
 * Initialize the local demo and central/local reporting portal.
 * @returns {Promise<void>} Creates the dashboard, loads settings, wires handlers, then refreshes.
 * This is the browser entry point; the controller continues updating its stale-data badge by timer.
 */
async function init() {
  bindNavigation();
  const localDashboard = new LocalDashboard();
  await localDashboard.init();

  const settings = loadSettings();
  const api = new Hospital02ApiService(settings);
  const controller = new PortalController(api, settings, localDashboard);

  wireSettings(controller, settings);
  bindRetryButtons(controller);

  await controller.refreshAll();

  setInterval(() => {
    controller.updateStaleBadge();
  }, 1000);
}

// Start the browser application after its module dependencies have loaded.
init();
