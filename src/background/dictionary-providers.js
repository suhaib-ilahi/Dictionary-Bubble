/**
 * File purpose:
 * This module owns meaning and dictionary provider selection. The service
 * worker asks for one meaning result, and this file fetches a word definition
 * from the configured dictionary provider.
 *
 * Function/convention notes:
 * - Provider functions are named `defineWith...` and return normalized result
 *   objects.
 * - Dictionary responses are flattened into a capped list of definitions so the
 *   UI can show multiple useful meanings without overwhelming the popup.
 * - External dictionary calls use a short timeout so the in-page popup never
 *   freezes on the loading state when the provider is slow or blocked.
 * - To add WordsAPI, Wiktionary, or another dictionary provider later, add a
 *   provider function here and call it from `getMeaningResult`.
 */

import { API_ENDPOINTS, REQUEST_TIMEOUTS } from "../shared/constants.js";
import { buildMeaningResult, isSingleWord } from "../shared/text-utils.js";

const MAX_DEFINITIONS = 5;

export async function getMeaningResult(text) {
  if (!isSingleWord(text)) {
    return buildMeaningResult("Select one word to see its meaning.", "Meaning");
  }

  return defineWithFreeDictionary(text);
}

async function defineWithFreeDictionary(text) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUTS.DICTIONARY_MS);

  try {
    const response = await fetch(`${API_ENDPOINTS.DICTIONARY}/${encodeURIComponent(text)}`, {
      signal: controller.signal
    });

    if (!response.ok) {
      return buildFallbackMeaning(text);
    }

    const entries = await response.json();
    const definitions = getDefinitionList(entries);
    return buildMeaningResult(
      definitions.length ? definitions : buildLocalMeaning(text),
      definitions.length > 1 ? "Meanings" : "Meaning"
    );
  } catch (error) {
    return buildMeaningResult(buildLocalMeaning(text, error), "Meaning");
  } finally {
    clearTimeout(timeoutId);
  }
}

function getDefinitionList(entries) {
  const seenDefinitions = new Set();
  const definitions = [];

  for (const entry of entries || []) {
    for (const meaning of entry.meanings || []) {
      for (const item of meaning.definitions || []) {
        if (!item.definition || seenDefinitions.has(item.definition)) continue;

        seenDefinitions.add(item.definition);
        definitions.push({
          partOfSpeech: meaning.partOfSpeech || "meaning",
          definition: item.definition,
          example: item.example || ""
        });

        if (definitions.length >= MAX_DEFINITIONS) {
          return definitions;
        }
      }
    }
  }

  return definitions;
}

function buildFallbackMeaning(text) {
  return buildMeaningResult(buildLocalMeaning(text), "Meaning");
}

function buildLocalMeaning(text, error) {
  const timeoutNote = error?.name === "AbortError"
    ? " The online dictionary took too long to respond."
    : "";

  return `"${text}" is the selected word. A live dictionary definition was not available.${timeoutNote}`;
}
