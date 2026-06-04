/**
 * File purpose:
 * This module contains text helpers used across the extension: sanitizing page
 * selections before sending them to APIs, detecting single words, and shaping
 * API responses into display-friendly result objects.
 *
 * Function/convention notes:
 * - Pure helpers use noun-like parameters and return new values without mutating
 *   inputs, which makes them easy to reuse and test.
 * - Result objects use `{ title, body, items, meta }` so content UI can render
 *   either a simple string or multiple structured meanings with the same
 *   component.
 */

import { SELECTION_LIMITS } from "./constants.js";

export function cleanSelectionText(rawText) {
  return String(rawText || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, SELECTION_LIMITS.MAX_LENGTH);
}

export function isMeaningfulSelection(text) {
  const cleanedText = cleanSelectionText(text);
  return cleanedText.length >= SELECTION_LIMITS.MIN_LENGTH;
}

export function isSingleWord(text) {
  return /^[\p{L}\p{M}'-]+$/u.test(cleanSelectionText(text));
}

export function truncateForFreeTranslation(text) {
  const cleanedText = cleanSelectionText(text);
  const encoder = new TextEncoder();

  if (encoder.encode(cleanedText).length <= SELECTION_LIMITS.FREE_TRANSLATION_MAX_BYTES) {
    return cleanedText;
  }

  let truncated = "";

  for (const character of cleanedText) {
    const nextValue = `${truncated}${character}`;

    if (encoder.encode(nextValue).length > SELECTION_LIMITS.FREE_TRANSLATION_MAX_BYTES) {
      break;
    }

    truncated = nextValue;
  }

  return `${truncated.trim()}...`;
}

export function buildTranslationResult(translatedText, targetLanguage) {
  return {
    title: "Translation",
    body: translatedText || "No translation returned.",
    meta: `Target language: ${targetLanguage}`
  };
}

export function buildMeaningResult(definition, sourceLabel = "Meaning") {
  if (Array.isArray(definition)) {
    return {
      title: sourceLabel,
      body: "",
      items: definition,
      meta: `${definition.length} meaning${definition.length === 1 ? "" : "s"} found`
    };
  }

  return {
    title: sourceLabel,
    body: definition || "No simple meaning found.",
    meta: "Simplified explanation"
  };
}

export function buildErrorResult(message) {
  return {
    title: "Could not complete request",
    body: message,
    meta: "Check settings or network access"
  };
}
