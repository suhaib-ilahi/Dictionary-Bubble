/**
 * File purpose:
 * This Manifest V3 service worker is the extension's API coordinator. Content
 * scripts send selected words and requested actions here, then this worker loads
 * settings, delegates dictionary and translation work to provider modules, and
 * returns consistent payloads to caller pages.
 *
 * Function/convention notes:
 * - Runtime message handling is centralized in `handleRuntimeMessage`.
 * - Provider-specific API calls live in `translation-providers.js` and
 *   `dictionary-providers.js`.
 * - Response shaping uses helpers from `text-utils.js`, so UI code does not need
 *   to know provider-specific response formats.
 */

import { ACTIONS, MESSAGE_TYPES } from "../shared/constants.js";
import { extensionApi } from "../shared/browser-api.js";
import { loadSettings, saveSettings } from "../shared/settings.js";
import { buildErrorResult, cleanSelectionText } from "../shared/text-utils.js";
import { getMeaningResult } from "./dictionary-providers.js";
import { getTranslationResult } from "./translation-providers.js";

extensionApi.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleRuntimeMessage(message)
    .then(sendResponse)
    .catch((error) => {
      sendResponse({
        ok: false,
        message: error.message,
        results: [buildErrorResult(error.message)]
      });
    });

  return true;
});

async function handleRuntimeMessage(message = {}) {
  if (message.type === MESSAGE_TYPES.GET_SETTINGS) {
    return { ok: true, settings: await loadSettings() };
  }

  if (message.type === MESSAGE_TYPES.SAVE_SETTINGS) {
    return { ok: true, settings: await saveSettings(message.settings) };
  }

  if (message.type === MESSAGE_TYPES.PROCESS_SELECTION) {
    return processSelection(message);
  }

  return { ok: false, results: [buildErrorResult("Unknown extension message.")] };
}

async function processSelection(message) {
  const settings = await loadSettings();
  const text = cleanSelectionText(message.text);
  const action = message.action || settings.defaultAction;
  const results = [];

  if (!text) {
    return { ok: false, results: [buildErrorResult("Select one word first.")] };
  }

  if (shouldFetchMeaning(action, settings)) {
    results.push(await getMeaningResult(text));
  }

  if (shouldFetchTranslation(action, settings)) {
    results.push(await getTranslationResult(text, settings));
  }

  if (results.length === 0) {
    return {
      ok: false,
      results: [buildErrorResult("Meaning and translation are both disabled in settings.")]
    };
  }

  return { ok: true, results };
}

function shouldFetchMeaning(action, settings) {
  return settings.showMeaning && [ACTIONS.MEANING, ACTIONS.BOTH].includes(action);
}

function shouldFetchTranslation(action, settings) {
  return settings.showTranslation && [ACTIONS.TRANSLATE, ACTIONS.BOTH].includes(action);
}
