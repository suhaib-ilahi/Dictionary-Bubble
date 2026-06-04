/**
 * File purpose:
 * This module keeps shared constants in one place so the content script,
 * background service worker, and settings page use the same action names,
 * message types, defaults, language list, and API limits.
 *
 * Function/convention notes:
 * - Constant objects use UPPER_SNAKE_CASE names to signal immutable shared values.
 * - Action ids are short lowercase strings because they are stored in settings
 *   and sent through browser runtime messages.
 * - New features should add ids here first, then import them elsewhere, which
 *   keeps the codebase DRY and avoids repeated string literals.
 */

export const MESSAGE_TYPES = Object.freeze({
  PROCESS_SELECTION: "PROCESS_SELECTION",
  GET_SETTINGS: "GET_SETTINGS",
  SAVE_SETTINGS: "SAVE_SETTINGS"
});

export const ACTIONS = Object.freeze({
  MEANING: "meaning",
  TRANSLATE: "translate",
  BOTH: "both"
});

export const INSTANT_SELECTION_ACTIONS = Object.freeze({
  MEANING: ACTIONS.MEANING,
  BOTH: ACTIONS.BOTH
});

export const DEFAULT_SETTINGS = Object.freeze({
  googleApiKey: "",
  sourceLanguage: "en",
  targetLanguage: "en",
  defaultAction: ACTIONS.MEANING,
  showMeaning: true,
  showTranslation: false,
  autoShowMeaning: false,
  instantSelectionAction: INSTANT_SELECTION_ACTIONS.MEANING
});

export const LANGUAGE_OPTIONS = Object.freeze([
  { code: "en", label: "English" },
  { code: "hi", label: "Hindi" },
  { code: "ur", label: "Urdu" },
  { code: "ar", label: "Arabic" },
  { code: "bn", label: "Bengali" },
  { code: "ta", label: "Tamil" },
  { code: "te", label: "Telugu" },
  { code: "mr", label: "Marathi" },
  { code: "gu", label: "Gujarati" },
  { code: "pa", label: "Punjabi" },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "zh-CN", label: "Chinese (Simplified)" },
  { code: "ja", label: "Japanese" }
]);

export const SELECTION_LIMITS = Object.freeze({
  MIN_LENGTH: 1,
  MAX_LENGTH: 900,
  FREE_TRANSLATION_MAX_BYTES: 480
});

export const REQUEST_TIMEOUTS = Object.freeze({
  DICTIONARY_MS: 4500,
  CONTENT_MESSAGE_MS: 6500
});

export const API_ENDPOINTS = Object.freeze({
  MYMEMORY_TRANSLATE: "https://api.mymemory.translated.net/get",
  GOOGLE_TRANSLATE: "https://translation.googleapis.com/language/translate/v2",
  DICTIONARY: "https://api.dictionaryapi.dev/api/v2/entries/en"
});
