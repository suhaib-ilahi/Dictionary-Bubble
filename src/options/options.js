/**
 * File purpose:
 * This module powers the settings form. It loads saved values from browser
 * storage through the background worker, renders the language list, and saves
 * normalized settings when the user submits the form.
 *
 * Function/convention notes:
 * - UI functions are named by intent: `populateLanguageOptions`,
 *   `applySettingsToForm`, and `readSettingsFromForm`.
 * - Meaning, instant meaning, and translation toggles decide which in-page
 *   behavior is active; the form derives the internal fallback action from
 *   those toggles.
 * - The PDF viewer launcher requests site access for online PDFs or relies on
 *   browser file-URL access for local PDFs, then opens the extension-owned
 *   viewer so PDF selections behave like pages.
 * - Message sending is wrapped once in `sendExtensionMessage`, matching the
 *   content script convention and keeping Chromium callback handling DRY.
 */

import {
  ACTIONS,
  DEFAULT_SETTINGS,
  INSTANT_SELECTION_ACTIONS,
  LANGUAGE_OPTIONS,
  MESSAGE_TYPES
} from "../shared/constants.js";
import { extensionApi } from "../shared/browser-api.js";

const form = document.querySelector("#settings-form");
const statusElement = document.querySelector("#status");
const pdfStatusElement = document.querySelector("#pdfStatus");
const openPdfViewerButton = document.querySelector("#openPdfViewer");
const instantActionField = document.querySelector("#instantActionField");
const languageSelect = document.querySelector("#targetLanguage");
const sourceLanguageSelect = document.querySelector("#sourceLanguage");
let hasRenderedSettings = false;

populateLanguageOptions();
loadAndRenderSettings();
form.addEventListener("submit", handleSubmit);
form.showMeaning.addEventListener("change", handleBehaviorSettingChange);
form.showTranslation.addEventListener("change", handleBehaviorSettingChange);
form.autoShowMeaning.addEventListener("change", handleBehaviorSettingChange);
form.instantSelectionAction.addEventListener("change", handleBehaviorSettingChange);
openPdfViewerButton.addEventListener("click", handleOpenPdfViewer);

function populateLanguageOptions() {
  const options = LANGUAGE_OPTIONS.map((language) => {
    const option = document.createElement("option");
    option.value = language.code;
    option.textContent = language.label;
    return option;
  });

  languageSelect.replaceChildren(...options);
  sourceLanguageSelect.replaceChildren(...options.map((option) => option.cloneNode(true)));
}

async function loadAndRenderSettings() {
  const response = await sendExtensionMessage({ type: MESSAGE_TYPES.GET_SETTINGS });
  applySettingsToForm(response.settings || DEFAULT_SETTINGS);
}

async function handleSubmit(event) {
  event.preventDefault();
  await saveCurrentSettings("Settings saved.");
}

function applySettingsToForm(settings) {
  form.googleApiKey.value = settings.googleApiKey || "";
  form.sourceLanguage.value = settings.sourceLanguage;
  form.targetLanguage.value = settings.targetLanguage;
  form.showMeaning.checked = settings.showMeaning;
  form.showTranslation.checked = settings.showTranslation;
  form.autoShowMeaning.checked = settings.autoShowMeaning;
  form.instantSelectionAction.value = settings.instantSelectionAction;
  syncInstantMeaningAvailability();
  hasRenderedSettings = true;
}

function readSettingsFromForm() {
  const showMeaning = form.showMeaning.checked;
  const showTranslation = form.showTranslation.checked;
  const autoShowMeaning = showMeaning && form.autoShowMeaning.checked;

  return {
    googleApiKey: form.googleApiKey.value,
    sourceLanguage: form.sourceLanguage.value,
    targetLanguage: form.targetLanguage.value,
    defaultAction: getDefaultActionFromToggles(showMeaning, showTranslation),
    showMeaning,
    showTranslation,
    autoShowMeaning,
    instantSelectionAction: getInstantSelectionAction(showTranslation, autoShowMeaning)
  };
}

function syncInstantMeaningAvailability() {
  form.autoShowMeaning.disabled = !form.showMeaning.checked;

  if (!form.showMeaning.checked) {
    form.autoShowMeaning.checked = false;
  }

  const canConfigureInstantAction = form.showMeaning.checked
    && form.autoShowMeaning.checked
    && form.showTranslation.checked;

  instantActionField.hidden = !canConfigureInstantAction;
  form.instantSelectionAction.disabled = !canConfigureInstantAction;

  if (!canConfigureInstantAction) {
    form.instantSelectionAction.value = INSTANT_SELECTION_ACTIONS.MEANING;
  }
}

async function handleBehaviorSettingChange() {
  syncInstantMeaningAvailability();

  if (!hasRenderedSettings) {
    return;
  }

  await saveCurrentSettings("Behavior saved.");
}

function getInstantSelectionAction(showTranslation, autoShowMeaning) {
  if (!showTranslation || !autoShowMeaning) {
    return INSTANT_SELECTION_ACTIONS.MEANING;
  }

  return form.instantSelectionAction.value === INSTANT_SELECTION_ACTIONS.BOTH
    ? INSTANT_SELECTION_ACTIONS.BOTH
    : INSTANT_SELECTION_ACTIONS.MEANING;
}

function getDefaultActionFromToggles(showMeaning, showTranslation) {
  if (showMeaning && showTranslation) {
    return ACTIONS.BOTH;
  }

  return showTranslation ? ACTIONS.TRANSLATE : ACTIONS.MEANING;
}

function setStatus(message) {
  statusElement.textContent = message;
  window.clearTimeout(setStatus.timerId);
  setStatus.timerId = window.setTimeout(() => {
    statusElement.textContent = "";
  }, 2400);
}

async function handleOpenPdfViewer() {
  setPdfStatus("Checking current tab...");
  const tab = await getActiveTab();
  const pdfUrl = tab?.url || "";

  if (!isSupportedPdfUrl(pdfUrl)) {
    setPdfStatus("Open an online or local PDF tab first.");
    return;
  }

  const granted = await ensurePdfPermission(pdfUrl);

  if (!granted) {
    setPdfStatus(getPermissionHelpText(pdfUrl));
    return;
  }

  const viewerUrl = extensionApi.runtime.getURL(`src/pdf-viewer/viewer.html?url=${encodeURIComponent(pdfUrl)}`);
  await extensionApi.tabs.create({ url: viewerUrl });
  setPdfStatus("Opened in viewer.");
}

async function saveCurrentSettings(successMessage) {
  setStatus("Saving...");

  const response = await sendExtensionMessage({
    type: MESSAGE_TYPES.SAVE_SETTINGS,
    settings: readSettingsFromForm()
  });

  if (response.ok === false) {
    setStatus(response.message || "Settings could not be saved.");
    return null;
  }

  applySettingsToForm(response.settings || DEFAULT_SETTINGS);
  setStatus(successMessage);
  return response.settings || DEFAULT_SETTINGS;
}

function getActiveTab() {
  return new Promise((resolve) => {
    extensionApi.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
      resolve(tab || null);
    });
  });
}

async function ensurePdfPermission(pdfUrl) {
  const parsedUrl = new URL(pdfUrl);

  if (parsedUrl.protocol === "file:") {
    return true;
  }

  const originPattern = `${parsedUrl.origin}/*`;

  return new Promise((resolve) => {
    extensionApi.permissions.request({ origins: [originPattern] }, resolve);
  });
}

function isSupportedPdfUrl(url) {
  try {
    const parsedUrl = new URL(url);
    return ["http:", "https:", "file:"].includes(parsedUrl.protocol);
  } catch (_error) {
    return false;
  }
}

function getPermissionHelpText(pdfUrl) {
  const protocol = new URL(pdfUrl).protocol;

  if (protocol === "file:") {
    return "Enable Allow access to file URLs for this extension, then try again.";
  }

  return "Site permission is needed to fetch this PDF.";
}

function setPdfStatus(message) {
  pdfStatusElement.textContent = message;
  window.clearTimeout(setPdfStatus.timerId);
  setPdfStatus.timerId = window.setTimeout(() => {
    pdfStatusElement.textContent = "";
  }, 3200);
}

function sendExtensionMessage(message) {
  return new Promise((resolve) => {
    extensionApi.runtime.sendMessage(message, (response) => {
      if (extensionApi.runtime.lastError) {
        resolve({ ok: false, message: extensionApi.runtime.lastError.message });
        return;
      }

      resolve(response || {});
    });
  });
}
