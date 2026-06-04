/**
 * File purpose:
 * This module wraps the extension API object so the rest of the code can call
 * one `extensionApi` value in Brave, Chrome, Microsoft Edge, and Firefox-like
 * browsers that expose either `chrome` or `browser`.
 *
 * Function/convention notes:
 * - `getExtensionApi` is intentionally tiny and side-effect free.
 * - Runtime code imports the exported singleton instead of reading globals in
 *   every file, which keeps browser compatibility logic DRY.
 */

export function getExtensionApi() {
  if (globalThis.browser?.runtime) {
    return globalThis.browser;
  }

  return globalThis.chrome;
}

export const extensionApi = getExtensionApi();
