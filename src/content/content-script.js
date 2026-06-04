/**
 * File purpose:
 * This content script runs on webpages and owns the in-page experience. It
 * watches selected words, places a compact toolbar above the selection, and
 * renders meaning/translation results returned by the background service
 * worker. The toolbar only shows actions enabled in extension settings, while
 * the optional instant-meaning setting skips the toolbar and fetches directly.
 *
 * Function/convention notes:
 * - DOM functions start with `create`, `render`, `show`, or `hide` to make their
 *   side effects obvious.
 * - Browser messages go through `sendExtensionMessage`, keeping the callback API
 *   wrapped in one Promise-based helper.
 * - Toolbar actions reuse the shared action ids from `constants.js`.
 * - Result panels stay anchored while scrolling because the root is absolutely
 *   positioned in document coordinates near the selected word.
 * - Chromium does not load content scripts as static ES modules, so `bootstrap`
 *   tries dynamic imports from extension URLs and falls back to local minimal
 *   helpers if a strict page blocks that path.
 * - `applyPageTheme` reads the current page colors and maps them to extension
 *   CSS variables so the popup feels native on light and dark websites.
 */

const ROOT_ID = "imt-selection-root";
const state = {
  selectedText: "",
  selectionRect: null,
  selectionElement: null,
  hideTimerId: null,
  lastAutoMeaningKey: ""
};

let ACTIONS;
let INSTANT_SELECTION_ACTIONS;
let MESSAGE_TYPES;
let REQUEST_TIMEOUTS;
let extensionApi;
let cleanSelectionText;
let isMeaningfulSelection;
let isSingleWord;
let root;
let cachedSettings = {
  defaultAction: "meaning",
  showMeaning: true,
  showTranslation: false,
  autoShowMeaning: false
};

bootstrap();

async function bootstrap() {
  await loadSharedHelpers();

  root = createRoot();
  document.documentElement.append(root);

  document.addEventListener("selectionchange", handleSelectionChange);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hideToolbar();
  });
}

async function loadSharedHelpers() {
  ACTIONS = {
    MEANING: "meaning",
    TRANSLATE: "translate",
    BOTH: "both"
  };
  INSTANT_SELECTION_ACTIONS = {
    MEANING: "meaning",
    BOTH: "both"
  };
  MESSAGE_TYPES = {
    PROCESS_SELECTION: "PROCESS_SELECTION",
    GET_SETTINGS: "GET_SETTINGS"
  };
  REQUEST_TIMEOUTS = {
    CONTENT_MESSAGE_MS: 6500
  };
  extensionApi = getExtensionApi();
  cleanSelectionText = cleanSelectionTextFallback;
  isMeaningfulSelection = (text) => cleanSelectionTextFallback(text).length > 0;
  isSingleWord = isSingleWordFallback;

  try {
    const constantsModule = await import(getExtensionUrl("src/shared/constants.js"));
    const browserApiModule = await import(getExtensionUrl("src/shared/browser-api.js"));
    const textUtilsModule = await import(getExtensionUrl("src/shared/text-utils.js"));

    ACTIONS = constantsModule.ACTIONS;
    INSTANT_SELECTION_ACTIONS = constantsModule.INSTANT_SELECTION_ACTIONS;
    MESSAGE_TYPES = constantsModule.MESSAGE_TYPES;
    REQUEST_TIMEOUTS = constantsModule.REQUEST_TIMEOUTS;
    cachedSettings = constantsModule.DEFAULT_SETTINGS;
    extensionApi = browserApiModule.extensionApi;
    cleanSelectionText = textUtilsModule.cleanSelectionText;
    isMeaningfulSelection = textUtilsModule.isMeaningfulSelection;
    isSingleWord = textUtilsModule.isSingleWord;
  } catch (_error) {
    // Keep the content UI alive even if a page/browser blocks dynamic imports.
  }
}

function getExtensionUrl(path) {
  const runtime = getExtensionApi().runtime;
  return runtime.getURL(path);
}

function getExtensionApi() {
  return globalThis.browser?.runtime ? globalThis.browser : globalThis.chrome;
}

function cleanSelectionTextFallback(rawText) {
  return String(rawText || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 900);
}

function isSingleWordFallback(text) {
  return /^[\p{L}\p{M}'-]+$/u.test(cleanSelectionTextFallback(text));
}

function handleSelectionChange() {
  window.clearTimeout(state.hideTimerId);
  window.setTimeout(() => {
    const selection = window.getSelection();
    const selectedText = cleanSelectionText(selection?.toString());

    if (!selection || !isMeaningfulSelection(selectedText) || !isSingleWord(selectedText) || selection.rangeCount === 0) {
      state.lastAutoMeaningKey = "";
      hideToolbarSoon();
      return;
    }

    const range = selection.getRangeAt(0);
    const rect = range.getBoundingClientRect();

    if (rect.width === 0 && rect.height === 0) {
      hideToolbarSoon();
      return;
    }

    state.selectedText = selectedText;
    state.selectionRect = rect;
    state.selectionElement = getSelectionElement(range);
    showToolbar(rect);
  }, 90);
}

function getSelectionElement(range) {
  const candidate = range.commonAncestorContainer;
  return candidate.nodeType === Node.ELEMENT_NODE ? candidate : candidate.parentElement;
}

function createRoot() {
  const rootElement = document.createElement("div");
  rootElement.id = ROOT_ID;
  rootElement.addEventListener("mousedown", (event) => event.preventDefault());
  return rootElement;
}

async function showToolbar(rect) {
  cachedSettings = await loadToolbarSettings();

  if (cachedSettings.showMeaning && cachedSettings.autoShowMeaning) {
    await showInstantResult(rect);
    return;
  }

  const actions = getEnabledToolbarActions(cachedSettings);

  if (actions.length === 0) {
    hideToolbar();
    return;
  }

  applyPageTheme();
  root.replaceChildren(renderToolbar(actions));
  positionRoot(rect);
  root.hidden = false;
}

async function showInstantResult(rect) {
  const autoMeaningKey = `${state.selectedText}:${Math.round(rect.left)}:${Math.round(rect.top)}`;

  if (state.lastAutoMeaningKey === autoMeaningKey) {
    return;
  }

  state.lastAutoMeaningKey = autoMeaningKey;
  applyPageTheme();
  root.hidden = false;
  await handleAction(getInstantAction());
}

function getInstantAction() {
  const canFetchBoth = cachedSettings.showTranslation
    && cachedSettings.instantSelectionAction === INSTANT_SELECTION_ACTIONS.BOTH;

  return canFetchBoth ? ACTIONS.BOTH : ACTIONS.MEANING;
}

function renderToolbar(actions) {
  const toolbar = document.createElement("div");
  toolbar.className = "imt-toolbar";
  toolbar.setAttribute("role", "toolbar");
  toolbar.append(...actions.map((action) => createActionButton(action.label, action.value, action.icon)));
  return toolbar;
}

function getEnabledToolbarActions(settings) {
  const actions = [];

  if (settings.showMeaning) {
    actions.push({ label: "Meaning", value: ACTIONS.MEANING, icon: "Aa" });
  }

  if (settings.showTranslation) {
    actions.push({ label: "Translate", value: ACTIONS.TRANSLATE, icon: "Tr" });
  }

  if (settings.showMeaning && settings.showTranslation) {
    actions.push({ label: "Both", value: ACTIONS.BOTH, icon: "+" });
  }

  return actions;
}

function createActionButton(label, action, iconText) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "imt-button";
  button.dataset.action = action;
  button.title = label;
  button.setAttribute("aria-label", label);
  button.append(createButtonIcon(iconText), document.createTextNode(label));
  button.addEventListener("click", () => handleAction(action));
  return button;
}

function createButtonIcon(iconText) {
  const icon = document.createElement("span");
  icon.className = "imt-button-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = iconText;
  return icon;
}

async function handleAction(action) {
  renderLoading(action);

  const response = await sendExtensionMessageWithTimeout({
    type: MESSAGE_TYPES.PROCESS_SELECTION,
    action,
    text: state.selectedText
  });

  renderResults(response.results?.length ? response.results : [{
    title: "Could not complete request",
    body: "The extension background worker did not return a result.",
    meta: "Reload the page or check extension permissions"
  }]);
}

function renderLoading(action) {
  const loadingText = action === ACTIONS.TRANSLATE
    ? "Getting translation."
    : action === ACTIONS.BOTH
      ? "Getting meaning and translation."
      : "Getting word meaning.";

  applyPageTheme();
  root.replaceChildren(createPanel("Working...", loadingText, ""));
  positionRoot(state.selectionRect);
}

function renderResults(results) {
  applyPageTheme();
  const panel = document.createElement("div");
  panel.className = "imt-panel";

  for (const result of results) {
    panel.append(createResultBlock(result));
  }

  appendResultActions(panel, results);
  panel.append(createCloseButton());
  root.replaceChildren(panel);
  positionRoot(state.selectionRect);
}

function appendResultActions(panel, results) {
  const alreadyHasTranslation = results.some((result) => result.title === "Translation");

  if (
    cachedSettings.autoShowMeaning
    && cachedSettings.showTranslation
    && !alreadyHasTranslation
  ) {
    const actions = document.createElement("div");
    actions.className = "imt-result-actions";
    actions.append(createInlineActionButton("Translate this word", ACTIONS.TRANSLATE));
    panel.append(actions);
  }
}

function createInlineActionButton(label, action) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "imt-secondary-button";
  button.dataset.action = action;
  button.textContent = label;
  button.addEventListener("click", () => handleAction(action));
  return button;
}

function createResultBlock(result) {
  const block = document.createElement("section");
  block.className = "imt-result";

  const title = document.createElement("h2");
  title.textContent = result.title;

  const body = document.createElement("p");
  body.textContent = result.body;

  const meta = document.createElement("small");
  meta.textContent = result.meta || "";

  block.append(title);

  if (Array.isArray(result.items) && result.items.length) {
    block.append(createMeaningPager(result.items));
  } else {
    block.append(body);
  }

  block.append(meta);
  return block;
}

function createMeaningPager(items) {
  let activeIndex = 0;
  const container = document.createElement("div");
  container.className = "imt-meaning-pager";

  const definition = document.createElement("p");
  const example = document.createElement("small");
  const counter = document.createElement("small");
  counter.className = "imt-meaning-counter";

  const nextButton = document.createElement("button");
  nextButton.type = "button";
  nextButton.className = "imt-secondary-button";
  nextButton.textContent = items.length > 1 ? "Load another meaning" : "No other meaning";
  nextButton.disabled = items.length < 2;
  nextButton.addEventListener("click", () => {
    if (items.length < 2) return;

    activeIndex = (activeIndex + 1) % items.length;
    renderMeaningItem();
  });

  function renderMeaningItem() {
    const item = items[activeIndex] || {};
    definition.replaceChildren();

    if (item.partOfSpeech) {
      const partOfSpeech = document.createElement("strong");
      partOfSpeech.textContent = `${item.partOfSpeech}: `;
      definition.append(partOfSpeech);
    }

    definition.append(document.createTextNode(item.definition || "No definition returned."));
    example.textContent = item.example ? `Example: ${item.example}` : "";
    example.hidden = !item.example;
    counter.textContent = `Meaning ${activeIndex + 1} of ${items.length}`;
  }

  renderMeaningItem();
  container.append(definition, example, counter, nextButton);
  return container;
}

function createPanel(titleText, bodyText, metaText) {
  const panel = document.createElement("div");
  panel.className = "imt-panel";
  panel.append(createResultBlock({ title: titleText, body: bodyText, meta: metaText }));
  return panel;
}

function createCloseButton() {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "imt-close";
  button.textContent = "Close";
  button.addEventListener("click", hideToolbar);
  return button;
}

function positionRoot(rect) {
  if (!rect) return;

  const margin = 10;
  const top = Math.max(margin, rect.top + window.scrollY - root.offsetHeight - margin);
  const center = rect.left + window.scrollX + rect.width / 2;
  const left = Math.min(
    window.scrollX + window.innerWidth - root.offsetWidth - margin,
    Math.max(window.scrollX + margin, center - root.offsetWidth / 2)
  );

  root.style.top = `${top}px`;
  root.style.left = `${left}px`;
}

function applyPageTheme() {
  const sourceElement = state.selectionElement || document.body;
  const backgroundColor = findReadableBackground(sourceElement);
  const textColor = findReadableTextColor(sourceElement);
  const accentColor = findAccentColor(sourceElement, textColor);
  const darkSurface = getLuminance(backgroundColor) < 0.46;
  const tintedSurface = mixColors(backgroundColor, darkSurface ? "#000000" : "#ffffff", 0.2);
  const panelColor = toRgba(tintedSurface, 0.94);
  const foregroundColor = ensureContrast(textColor, tintedSurface, darkSurface ? "#f3f7fb" : "#17202a");
  const mutedColor = mixColors(foregroundColor, tintedSurface, 0.42);
  const buttonColor = toRgba(mixColors(accentColor, tintedSurface, 0.78), darkSurface ? 0.36 : 0.18);
  const readableAccent = ensureContrast(accentColor, tintedSurface, darkSurface ? "#7dd3c7" : "#2563eb", 3.4);

  root.style.setProperty("--imt-panel", panelColor);
  root.style.setProperty("--imt-text", foregroundColor);
  root.style.setProperty("--imt-muted", mutedColor);
  root.style.setProperty("--imt-button", buttonColor);
  root.style.setProperty("--imt-button-hover", toRgba(readableAccent, darkSurface ? 0.24 : 0.14));
  root.style.setProperty("--imt-accent", readableAccent);
  root.style.setProperty("--imt-accent-text", getBestTextOn(readableAccent));
  root.style.setProperty("--imt-border", toRgba(mixColors(foregroundColor, tintedSurface, 0.78), darkSurface ? 0.2 : 0.16));
  root.style.setProperty("--imt-shadow", darkSurface ? "rgba(0, 0, 0, 0.42)" : "rgba(18, 27, 39, 0.24)");
}

function findReadableBackground(element) {
  let currentElement = element;

  while (currentElement && currentElement !== document.documentElement) {
    const color = window.getComputedStyle(currentElement).backgroundColor;

    if (isVisibleColor(color)) {
      return color;
    }

    currentElement = currentElement.parentElement;
  }

  return pickVisibleColor(
    window.getComputedStyle(document.body).backgroundColor,
    window.getComputedStyle(document.documentElement).backgroundColor,
    "#ffffff"
  );
}

function findReadableTextColor(element) {
  let currentElement = element;

  while (currentElement && currentElement !== document.documentElement) {
    const color = window.getComputedStyle(currentElement).color;

    if (isVisibleColor(color)) {
      return color;
    }

    currentElement = currentElement.parentElement;
  }

  return pickVisibleColor(window.getComputedStyle(document.body).color, "#17202a", "#17202a");
}

function findAccentColor(element, fallbackColor) {
  const accentCandidate = element?.closest("a, button, [role='button'], [class*='primary'], [class*='brand']");
  const nearbyAccent = accentCandidate ? window.getComputedStyle(accentCandidate).color : "";
  const pageAccent = window.getComputedStyle(document.documentElement).accentColor;
  const linkElement = document.querySelector("a[href]");
  const linkColor = linkElement ? window.getComputedStyle(linkElement).color : "";

  return pickVisibleColor(nearbyAccent, pageAccent, linkColor, fallbackColor);
}

function pickVisibleColor(...colors) {
  return colors.find(isVisibleColor) || "#ffffff";
}

function isVisibleColor(color) {
  const colorText = String(color || "").trim();
  const isTransparent = !colorText || colorText === "transparent" || colorText.endsWith(", 0)");
  return !isTransparent && Boolean(parseRgb(colorText));
}

function ensureContrast(color, backgroundColor, fallbackColor, minimumRatio = 4.5) {
  if (getContrastRatio(color, backgroundColor) >= minimumRatio) {
    return color;
  }

  if (getContrastRatio(fallbackColor, backgroundColor) >= minimumRatio) {
    return fallbackColor;
  }

  return getBestTextOn(backgroundColor);
}

function getBestTextOn(backgroundColor) {
  return getContrastRatio("#ffffff", backgroundColor) >= getContrastRatio("#111827", backgroundColor)
    ? "#ffffff"
    : "#111827";
}

function getContrastRatio(firstColor, secondColor) {
  const lightest = Math.max(getLuminance(firstColor), getLuminance(secondColor));
  const darkest = Math.min(getLuminance(firstColor), getLuminance(secondColor));
  return (lightest + 0.05) / (darkest + 0.05);
}

function getLuminance(color) {
  const [red, green, blue] = parseRgb(color) || [255, 255, 255];
  const values = [red, green, blue].map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * values[0] + 0.7152 * values[1] + 0.0722 * values[2];
}

function parseRgb(color) {
  const hexMatch = String(color).trim().match(/^#([a-f\d]{3}|[a-f\d]{6})$/i);

  if (hexMatch) {
    const hexValue = hexMatch[1].length === 3
      ? hexMatch[1].split("").map((character) => `${character}${character}`).join("")
      : hexMatch[1];

    return [
      Number.parseInt(hexValue.slice(0, 2), 16),
      Number.parseInt(hexValue.slice(2, 4), 16),
      Number.parseInt(hexValue.slice(4, 6), 16)
    ];
  }

  const match = String(color).match(/rgba?\((\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)/i);

  if (!match) {
    return null;
  }

  return match.slice(1, 4).map(Number);
}

function mixColors(firstColor, secondColor, secondWeight) {
  const firstRgb = parseRgb(firstColor) || [255, 255, 255];
  const secondRgb = parseRgb(secondColor) || [255, 255, 255];
  const firstWeight = 1 - secondWeight;
  const mixed = firstRgb.map((channel, index) => Math.round(channel * firstWeight + secondRgb[index] * secondWeight));
  return `rgb(${mixed[0]}, ${mixed[1]}, ${mixed[2]})`;
}

function toRgba(color, alpha) {
  const [red, green, blue] = parseRgb(color) || [255, 255, 255];
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function hideToolbarSoon() {
  state.hideTimerId = window.setTimeout(hideToolbar, 180);
}

function hideToolbar() {
  root.hidden = true;
  root.replaceChildren();
}

async function loadToolbarSettings() {
  const response = await sendExtensionMessageWithTimeout({ type: MESSAGE_TYPES.GET_SETTINGS });
  return {
    ...cachedSettings,
    ...(response.settings || {})
  };
}

function sendExtensionMessageWithTimeout(message) {
  const timeoutResponse = {
    ok: false,
    results: [{
      title: "Meaning is taking too long",
      body: "The extension did not receive a response in time. Try again after reloading the page or extension.",
      meta: "Request timed out"
    }]
  };

  return Promise.race([
    sendExtensionMessage(message),
    new Promise((resolve) => {
      window.setTimeout(resolve, REQUEST_TIMEOUTS.CONTENT_MESSAGE_MS, timeoutResponse);
    })
  ]);
}

function sendExtensionMessage(message) {
  return new Promise((resolve) => {
    try {
      extensionApi.runtime.sendMessage(message, (response) => {
        if (extensionApi.runtime.lastError) {
          resolve(buildMessageFailureResponse(extensionApi.runtime.lastError.message));
          return;
        }

        resolve(response || { ok: false, results: [] });
      });
    } catch (error) {
      resolve(buildMessageFailureResponse(error.message));
    }
  });
}

function buildMessageFailureResponse(message) {
  return {
    ok: false,
    results: [{
      title: "Could not reach extension worker",
      body: message || "The extension context is no longer active.",
      meta: "Reload the page or extension"
    }]
  };
}
