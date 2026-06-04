/**
 * File purpose:
 * This module powers the extension PDF viewer. It fetches online or local PDF
 * bytes with extension host/file permissions, renders pages with bundled PDF.js,
 * and builds a selectable text layer so the existing content script can show
 * the same word popup used on normal webpages.
 *
 * Function/convention notes:
 * - Rendering functions use `render...` names because they create visible DOM.
 * - PDF bytes are fetched directly from this extension page after the options
 *   popup grants host permission, or after the user enables file URL access.
 * - Text layers are rendered by PDF.js `TextLayer` instead of hand-positioned
 *   spans, keeping selection geometry aligned with the visible PDF glyphs.
 */

import * as pdfjsLib from "../vendor/pdfjs/pdf.mjs";
import { extensionApi } from "../shared/browser-api.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = extensionApi.runtime.getURL("src/vendor/pdfjs/pdf.worker.mjs");

const viewerElement = document.querySelector("#viewer");
const statusElement = document.querySelector("#status");

loadPdf().catch((error) => {
  setStatus(error.message || "The PDF could not be loaded.");
});

async function loadPdf() {
  const pdfUrl = getPdfUrl();

  if (!pdfUrl) {
    throw new Error("No PDF URL was provided.");
  }

  setStatus("Fetching PDF...");
  const pdfBytes = await fetchPdfBytes(pdfUrl);
  setStatus("Rendering PDF...");

  const pdf = await pdfjsLib.getDocument({ data: pdfBytes }).promise;
  viewerElement.replaceChildren();

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    await renderPage(page, pageNumber);
  }

  setStatus(`Ready. ${pdf.numPages} page${pdf.numPages === 1 ? "" : "s"}.`);
}

function getPdfUrl() {
  const params = new URLSearchParams(window.location.search);
  return params.get("url") || "";
}

async function fetchPdfBytes(url) {
  try {
    const response = await fetch(url, { credentials: "include" });

    if (!response.ok) {
      throw new Error(`The PDF request returned ${response.status}. The file may require a login or site permission.`);
    }

    return new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    if (isFileUrl(url)) {
      throw new Error(
        "The local PDF could not be opened. Enable 'Allow access to file URLs' for this extension, reload the extension, then try again."
      );
    }

    throw error;
  }
}

function isFileUrl(url) {
  try {
    return new URL(url).protocol === "file:";
  } catch (_error) {
    return false;
  }
}

async function renderPage(page, pageNumber) {
  const scale = getPageScale();
  const viewport = page.getViewport({ scale });
  const pageElement = createPageElement(viewport, pageNumber);
  const canvas = pageElement.querySelector("canvas");
  const context = canvas.getContext("2d");

  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  canvas.style.width = `${viewport.width}px`;
  canvas.style.height = `${viewport.height}px`;

  viewerElement.append(pageElement);

  await page.render({ canvasContext: context, viewport }).promise;
  await renderTextLayer(page, viewport, pageElement.querySelector(".textLayer"));
}

function getPageScale() {
  return Math.min(1.4, Math.max(0.9, (window.innerWidth - 52) / 820));
}

function createPageElement(viewport, pageNumber) {
  const pageElement = document.createElement("section");
  pageElement.className = "pdf-page";
  pageElement.setAttribute("aria-label", `Page ${pageNumber}`);
  pageElement.style.width = `${viewport.width}px`;
  pageElement.style.height = `${viewport.height}px`;
  pageElement.style.setProperty("--total-scale-factor", viewport.scale);

  const canvas = document.createElement("canvas");
  const textLayer = document.createElement("div");
  textLayer.className = "textLayer";

  pageElement.append(canvas, textLayer);
  return pageElement;
}

async function renderTextLayer(page, viewport, textLayer) {
  const textContent = await page.getTextContent({ includeMarkedContent: true });

  if (!hasSelectableText(textContent)) {
    textLayer.dataset.empty = "true";
    textLayer.append(createNoTextNotice());
    return;
  }

  const layer = new pdfjsLib.TextLayer({
    textContentSource: textContent,
    container: textLayer,
    viewport
  });

  await layer.render();
}

function hasSelectableText(textContent) {
  return textContent.items.some((item) => typeof item.str === "string" && item.str.trim());
}

function createNoTextNotice() {
  const notice = document.createElement("p");
  notice.className = "no-text-notice";
  notice.textContent = "No selectable text layer was found on this page.";
  return notice;
}

function setStatus(message) {
  statusElement.textContent = message;
}
