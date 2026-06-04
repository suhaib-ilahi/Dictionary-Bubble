/**
 * File purpose:
 * This module owns translation provider selection. The service worker asks for
 * one translation result, while this file decides which provider to try first
 * and how to normalize provider-specific responses into the shared result shape.
 *
 * Function/convention notes:
 * - Provider functions are named `translateWith...` and return either a shared
 *   result object or `{ ok, text }` when used internally.
 * - `getTranslationResult` is the public orchestration function used by the
 *   service worker.
 * - To add DeepL, Microsoft Translator, LibreTranslate, Smartcat, or another
 *   key-based provider later, add a provider function here and include it in the
 *   fallback order after checking for the needed key in settings.
 */

import { API_ENDPOINTS } from "../shared/constants.js";
import {
  buildErrorResult,
  buildTranslationResult,
  truncateForFreeTranslation
} from "../shared/text-utils.js";

export async function getTranslationResult(text, settings) {
  const freeTranslation = await translateWithMyMemory(text, settings);

  if (freeTranslation.ok) {
    return buildTranslationResult(freeTranslation.text, settings.targetLanguage);
  }

  if (settings.googleApiKey) {
    return translateWithGoogle(text, settings);
  }

  return buildErrorResult(
    "The free translation service is unavailable or its daily limit was reached. Add a Google API key in settings to continue translating."
  );
}

async function translateWithMyMemory(text, settings) {
  const url = new URL(API_ENDPOINTS.MYMEMORY_TRANSLATE);
  const sourceLanguage = settings.sourceLanguage || "en";
  const textForFreeApi = truncateForFreeTranslation(text);

  url.searchParams.set("q", textForFreeApi);
  url.searchParams.set("langpair", `${sourceLanguage}|${settings.targetLanguage}`);

  try {
    const response = await fetch(url.toString());

    if (!response.ok) {
      return { ok: false };
    }

    const payload = await response.json();
    const translatedText = payload.responseData?.translatedText;
    const statusCode = Number(payload.responseStatus);
    const quotaMessage = String(payload.responseDetails || "").toLowerCase();

    if (statusCode >= 400 || quotaMessage.includes("quota") || quotaMessage.includes("limit")) {
      return { ok: false };
    }

    return { ok: Boolean(translatedText), text: decodeHtmlEntities(translatedText) };
  } catch (_error) {
    return { ok: false };
  }
}

async function translateWithGoogle(text, settings) {
  const url = new URL(API_ENDPOINTS.GOOGLE_TRANSLATE);
  url.searchParams.set("key", settings.googleApiKey);

  try {
    const response = await fetch(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildGoogleRequestBody(text, settings))
    });
    const payload = await readJsonSafely(response);

    if (!response.ok) {
      return buildErrorResult(formatGoogleError(response.status, payload));
    }

    const translatedText = payload?.data?.translations?.[0]?.translatedText;
    return buildTranslationResult(decodeHtmlEntities(translatedText), settings.targetLanguage);
  } catch (_error) {
    return buildErrorResult(
      "The Google fallback could not be reached. Check your connection, key restrictions, or use the free provider again later."
    );
  }
}

function buildGoogleRequestBody(text, settings) {
  const requestBody = {
    q: text,
    target: settings.targetLanguage,
    format: "text"
  };

  if (settings.sourceLanguage && settings.sourceLanguage !== settings.targetLanguage) {
    requestBody.source = settings.sourceLanguage;
  }

  return requestBody;
}

async function readJsonSafely(response) {
  try {
    return await response.json();
  } catch (_error) {
    return null;
  }
}

function formatGoogleError(status, payload) {
  const providerMessage = payload?.error?.message;

  if (providerMessage) {
    return `Google Translation API returned ${status}: ${providerMessage}`;
  }

  if (status === 400) {
    return "Google Translation API returned 400. The key may be invalid, restricted incorrectly, or the Translation API request is not accepted.";
  }

  if (status === 403) {
    return "Google Translation API returned 403. Enable Cloud Translation API, check billing, and make sure the API key is allowed to call Translation.";
  }

  return `Google Translation API returned ${status}. Check the optional fallback key settings.`;
}

function decodeHtmlEntities(text = "") {
  return String(text)
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'");
}
