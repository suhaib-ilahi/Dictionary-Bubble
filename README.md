# Instant Meaning & Translate

Instant Meaning & Translate is a Manifest V3 browser extension for Brave, Google Chrome, and Microsoft Edge. Select one word on a webpage and a small toolbar appears above the selection. By default it only offers meaning; translation and combined actions appear only when enabled in settings.

## What It Does

- Shows a smooth floating toolbar when text is selected.
- Can show word meaning immediately on selection when enabled in settings.
- Shows only the actions enabled in settings.
- Opens online and local PDFs in an extension-owned PDF viewer so word selection can use the same floating popup experience.
- Translates the selected word with a free no-key translation provider when translation is enabled.
- Uses Google Cloud Translation only as an optional fallback if the free provider reaches its limit or becomes unavailable.
- Fetches simple word meanings with the free Dictionary API.
- Lets the user choose a target language, whether translation should be available, and whether meaning should open instantly from the extension settings.
- Reuses shared helpers for settings, browser APIs, messaging, and response formatting to keep the code DRY.

## Install In Brave, Chrome, Or Edge

1. Open the browser extensions page:
   - Brave: `brave://extensions`
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
2. Enable developer mode.
3. Choose `Load unpacked`.
4. Select this folder:
   `C:\Users\mohd naeem ansari\Documents\Codex\2026-05-12\build-an-extension-supporting-the-brave-2`
5. Open the extension settings to choose source language, target language, and whether translation should appear.

## Optional Google API Key

The extension works without a key by calling MyMemory's public translation endpoint first. MyMemory's documentation says public-memory search does not need a key, but anonymous usage has a daily character limit.

If that free limit is reached, you can optionally add a Google Cloud Translation API key. The Google fallback uses this endpoint:

`https://translation.googleapis.com/language/translate/v2`

Create an API key in Google Cloud Console, enable Cloud Translation API, then paste the key into the optional fallback section in extension settings. The key is stored in browser sync storage.

## File Map

- `manifest.json` registers the cross-browser Manifest V3 extension.
- `src/shared/browser-api.js` normalizes the `chrome` and `browser` extension APIs.
- `src/shared/constants.js` centralizes message names, defaults, language choices, and action identifiers.
- `src/shared/settings.js` reads, writes, and normalizes extension settings.
- `src/shared/text-utils.js` sanitizes selected words and formats displayed API responses.
- `src/background/service-worker.js` receives content-script requests and calls external APIs.
- `src/background/translation-providers.js` selects free or key-based translation providers.
- `src/background/dictionary-providers.js` fetches word definitions.
- `src/content/content-script.js` watches text selection, renders the toolbar, and displays results.
- `src/content/content-styles.css` styles the in-page toolbar and result card.
- `src/pdf-viewer/viewer.html` renders online PDFs in an extension-controlled page.
- `src/pdf-viewer/viewer.js` fetches permitted online PDFs, renders pages with PDF.js, and builds selectable text layers.
- `src/pdf-viewer/viewer.css` styles the PDF viewer surface and transparent text layer.
- `src/options/options.html` renders the settings UI.
- `src/options/options.js` loads and saves user settings.
- `src/options/options.css` styles the settings UI.

## Notes

Word definitions come from Dictionary API, while optional translation is powered by the configured translation provider. For production distribution, restrict the Google API key to the Translation API and your extension ID after publishing.
