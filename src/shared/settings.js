/**
 * File purpose:
 * This module owns loading, saving, and normalizing extension settings. Keeping
 * settings logic here prevents the options page, background worker, and content
 * script from each inventing their own defaults or storage behavior.
 *
 * Function/convention notes:
 * - Public functions are verbs: `loadSettings`, `saveSettings`, `normalizeSettings`.
 * - Normalization is pure, while load/save are async because browser storage is
 *   callback-based in Chromium browsers.
 * - The code uses browser sync storage so settings follow the user when browser
 *   sync is enabled.
 */

import { ACTIONS, DEFAULT_SETTINGS, INSTANT_SELECTION_ACTIONS, LANGUAGE_OPTIONS } from "./constants.js";
import { extensionApi } from "./browser-api.js";

const VALID_ACTIONS = new Set(Object.values(ACTIONS));
const VALID_INSTANT_ACTIONS = new Set(Object.values(INSTANT_SELECTION_ACTIONS));
const VALID_LANGUAGES = new Set(LANGUAGE_OPTIONS.map((language) => language.code));

export function normalizeSettings(candidate = {}) {
  const merged = { ...DEFAULT_SETTINGS, ...candidate };

  return {
    googleApiKey: String(merged.googleApiKey || "").trim(),
    sourceLanguage: VALID_LANGUAGES.has(merged.sourceLanguage)
      ? merged.sourceLanguage
      : DEFAULT_SETTINGS.sourceLanguage,
    targetLanguage: VALID_LANGUAGES.has(merged.targetLanguage)
      ? merged.targetLanguage
      : DEFAULT_SETTINGS.targetLanguage,
    defaultAction: VALID_ACTIONS.has(merged.defaultAction)
      ? merged.defaultAction
      : DEFAULT_SETTINGS.defaultAction,
    showMeaning: Boolean(merged.showMeaning),
    showTranslation: Boolean(merged.showTranslation),
    autoShowMeaning: Boolean(merged.autoShowMeaning),
    instantSelectionAction: normalizeInstantSelectionAction(merged)
  };
}

function normalizeInstantSelectionAction(settings) {
  const action = VALID_INSTANT_ACTIONS.has(settings.instantSelectionAction)
    ? settings.instantSelectionAction
    : DEFAULT_SETTINGS.instantSelectionAction;

  if (action === INSTANT_SELECTION_ACTIONS.BOTH && !settings.showTranslation) {
    return INSTANT_SELECTION_ACTIONS.MEANING;
  }

  return action;
}

export async function loadSettings() {
  const storedSettings = await readSyncStorage(DEFAULT_SETTINGS);
  return normalizeSettings(storedSettings);
}

export async function saveSettings(nextSettings) {
  const normalized = normalizeSettings(nextSettings);
  await writeSyncStorage(normalized);
  return normalized;
}

function readSyncStorage(defaults) {
  return new Promise((resolve) => {
    extensionApi.storage.sync.get(defaults, (items) => {
      if (extensionApi.runtime.lastError) {
        resolve(defaults);
        return;
      }

      resolve(items || defaults);
    });
  });
}

function writeSyncStorage(values) {
  return new Promise((resolve, reject) => {
    extensionApi.storage.sync.set(values, () => {
      if (extensionApi.runtime.lastError) {
        reject(new Error(extensionApi.runtime.lastError.message));
        return;
      }

      resolve();
    });
  });
}
