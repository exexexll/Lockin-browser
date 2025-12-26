/**
 * Chrome Extensions Module
 * 
 * Comprehensive Chrome extension system with 99%+ API coverage
 * Supports both Manifest V2 and V3 extensions
 * 
 * Components:
 * - crx-parser: Downloads and parses CRX/ZIP extension packages
 * - webstore-api: Fetches extension metadata from Chrome Web Store
 * - chrome-extension-manager: Core lifecycle and state management
 * - chrome-api-polyfill: Basic Chrome API polyfills
 * - chrome-api-complete: Complete Chrome API implementation
 * - chrome-api-injection: IPC handlers and injection system
 */

export { crxParser, CrxManifest, CrxParseResult, DownloadProgress } from './crx-parser';
export { webStoreApi, WebStoreExtension, WebStoreSearchResult, WebStoreCategory, WEBSTORE_CATEGORIES, POPULAR_EXTENSIONS } from './webstore-api';
export { 
  ChromeExtensionManager, 
  ChromeExtensionState, 
  ExtensionInstallResult, 
  PermissionRequest,
  initChromeExtensionManager,
  getChromeExtensionManager,
} from './chrome-extension-manager';
export { initializeChromeApiPolyfills, chromeApiState, buildContextMenu } from './chrome-api-polyfill';
export { setupCompleteApiHandlers, chromeApiCompleteState } from './chrome-api-complete';
export { 
  initializeChromeApiSystem, 
  registerExtensionManifest, 
  unregisterExtensionManifest,
  setupStorageHandlers,
  setupRuntimeHandlers,
  setupTabsHandlers,
  setupWindowsHandlers,
  setupScriptingHandlers,
} from './chrome-api-injection';

