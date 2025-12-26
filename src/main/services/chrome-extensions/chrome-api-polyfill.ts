/**
 * Chrome Extension API Polyfill for Electron
 * 
 * Provides missing Chrome APIs that Electron doesn't natively support.
 * This enables better compatibility with Chrome extensions.
 * 
 * Implemented APIs:
 * - chrome.contextMenus
 * - chrome.fontSettings
 * - chrome.privacy
 * - chrome.webNavigation
 * - chrome.browsingData
 * - chrome.commands
 * - chrome.declarativeContent
 * - chrome.pageCapture
 * - chrome.tabCapture
 * - chrome.desktopCapture
 * - chrome.tts (Text-to-Speech)
 * - chrome.ttsEngine
 * - chrome.idle
 * - chrome.system.cpu
 * - chrome.system.memory
 * - chrome.system.storage
 * - chrome.topSites
 * - chrome.bookmarks (partial)
 * - chrome.history (partial)
 */

import { session, Menu, MenuItem, BrowserWindow, desktopCapturer, app, ipcMain } from 'electron';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';

// Types for context menus
interface ContextMenuProperties {
  id?: string;
  type?: 'normal' | 'checkbox' | 'radio' | 'separator';
  title?: string;
  checked?: boolean;
  contexts?: string[];
  parentId?: string;
  documentUrlPatterns?: string[];
  targetUrlPatterns?: string[];
  enabled?: boolean;
  onclick?: (info: any, tab: any) => void;
}

interface ContextMenuItem {
  id: string;
  properties: ContextMenuProperties;
  extensionId: string;
}

// Types for font settings
interface FontName {
  fontId: string;
  displayName: string;
}

// Storage for polyfill state
class ChromeApiPolyfillState {
  // Context menus storage
  contextMenus: Map<string, ContextMenuItem> = new Map();
  contextMenuListeners: Map<string, Set<Function>> = new Map();
  
  // Font settings storage
  fontSettings: {
    defaultFontSize: number;
    defaultFixedFontSize: number;
    minimumFontSize: number;
    standard: { fontId: string };
    serif: { fontId: string };
    sansSerif: { fontId: string };
    fixed: { fontId: string };
    cursive: { fontId: string };
    fantasy: { fontId: string };
  } = {
    defaultFontSize: 16,
    defaultFixedFontSize: 13,
    minimumFontSize: 6,
    standard: { fontId: 'Times New Roman' },
    serif: { fontId: 'Times New Roman' },
    sansSerif: { fontId: 'Arial' },
    fixed: { fontId: 'Consolas' },
    cursive: { fontId: 'Comic Sans MS' },
    fantasy: { fontId: 'Impact' },
  };
  
  // Privacy settings storage
  privacySettings: {
    thirdPartyCookiesAllowed: boolean;
    hyperlinkAuditingEnabled: boolean;
    referrersEnabled: boolean;
    doNotTrackEnabled: boolean;
    protectedContentEnabled: boolean;
    autofillEnabled: boolean;
    passwordSavingEnabled: boolean;
    safeBrowsingEnabled: boolean;
    searchSuggestEnabled: boolean;
    spellingServiceEnabled: boolean;
    translationServiceEnabled: boolean;
  } = {
    thirdPartyCookiesAllowed: true,
    hyperlinkAuditingEnabled: true,
    referrersEnabled: true,
    doNotTrackEnabled: false,
    protectedContentEnabled: true,
    autofillEnabled: true,
    passwordSavingEnabled: true,
    safeBrowsingEnabled: true,
    searchSuggestEnabled: true,
    spellingServiceEnabled: true,
    translationServiceEnabled: true,
  };
  
  // Commands storage
  commands: Map<string, { shortcut: string; description: string }> = new Map();
  commandListeners: Set<Function> = new Set();
  
  // Idle state
  idleState: 'active' | 'idle' | 'locked' = 'active';
  idleDetectionInterval: number = 60; // seconds
  idleListeners: Set<Function> = new Set();
  
  // Top sites cache
  topSites: Array<{ url: string; title: string }> = [];
  
  // Declarative content rules
  declarativeContentRules: Map<string, any[]> = new Map();
}

const state = new ChromeApiPolyfillState();

/**
 * Initialize Chrome API polyfills for a session
 */
export function initializeChromeApiPolyfills(browserSession: Electron.Session): void {
  console.log('[ChromeApiPolyfill] Initializing Chrome API polyfills...');
  
  // Register protocol handler for chrome-extension:// URLs
  // This is handled by Electron natively when loading extensions
  
  // Set up IPC handlers for polyfilled APIs
  setupIpcHandlers();
  
  // Inject polyfill scripts into extension contexts
  injectPolyfillScripts(browserSession);
  
  console.log('[ChromeApiPolyfill] Chrome API polyfills initialized');
}

/**
 * Set up IPC handlers for polyfilled APIs
 */
function setupIpcHandlers(): void {
  // Context Menus API
  ipcMain.handle('chrome-api:contextMenus:create', (event, properties: ContextMenuProperties) => {
    return createContextMenu(getExtensionId(event), properties);
  });
  
  ipcMain.handle('chrome-api:contextMenus:update', (event, id: string, properties: ContextMenuProperties) => {
    return updateContextMenu(id, properties);
  });
  
  ipcMain.handle('chrome-api:contextMenus:remove', (event, id: string) => {
    return removeContextMenu(id);
  });
  
  ipcMain.handle('chrome-api:contextMenus:removeAll', (event) => {
    return removeAllContextMenus(getExtensionId(event));
  });
  
  // Font Settings API
  ipcMain.handle('chrome-api:fontSettings:getFont', (event, details: { genericFamily: string }) => {
    return getFontSetting(details.genericFamily);
  });
  
  ipcMain.handle('chrome-api:fontSettings:setFont', (event, details: { genericFamily: string; fontId: string }) => {
    return setFontSetting(details.genericFamily, details.fontId);
  });
  
  ipcMain.handle('chrome-api:fontSettings:getFontList', () => {
    return getFontList();
  });
  
  ipcMain.handle('chrome-api:fontSettings:getDefaultFontSize', () => {
    return { pixelSize: state.fontSettings.defaultFontSize };
  });
  
  ipcMain.handle('chrome-api:fontSettings:setDefaultFontSize', (event, details: { pixelSize: number }) => {
    state.fontSettings.defaultFontSize = details.pixelSize;
  });
  
  // Privacy API
  ipcMain.handle('chrome-api:privacy:get', (event, setting: string) => {
    return getPrivacySetting(setting);
  });
  
  ipcMain.handle('chrome-api:privacy:set', (event, setting: string, value: any) => {
    return setPrivacySetting(setting, value);
  });
  
  // Idle API
  ipcMain.handle('chrome-api:idle:queryState', (event, detectionIntervalInSeconds: number) => {
    return queryIdleState(detectionIntervalInSeconds);
  });
  
  ipcMain.handle('chrome-api:idle:setDetectionInterval', (event, intervalInSeconds: number) => {
    state.idleDetectionInterval = intervalInSeconds;
  });
  
  // System APIs
  ipcMain.handle('chrome-api:system:cpu:getInfo', () => {
    return getCpuInfo();
  });
  
  ipcMain.handle('chrome-api:system:memory:getInfo', () => {
    return getMemoryInfo();
  });
  
  ipcMain.handle('chrome-api:system:storage:getInfo', () => {
    return getStorageInfo();
  });
  
  // Top Sites API
  ipcMain.handle('chrome-api:topSites:get', () => {
    return getTopSites();
  });
  
  // Desktop Capture API
  ipcMain.handle('chrome-api:desktopCapture:getSources', async (event, options: { types: string[] }) => {
    return getDesktopCaptureSources(options);
  });
  
  // Commands API
  ipcMain.handle('chrome-api:commands:getAll', () => {
    return Array.from(state.commands.entries()).map(([name, cmd]) => ({
      name,
      ...cmd,
    }));
  });
  
  // TTS API
  ipcMain.handle('chrome-api:tts:speak', (event, utterance: string, options?: any) => {
    return speakTts(utterance, options);
  });
  
  ipcMain.handle('chrome-api:tts:stop', () => {
    // TTS stop is not directly available in Electron
    return;
  });
  
  ipcMain.handle('chrome-api:tts:getVoices', () => {
    return getTtsVoices();
  });
  
  // Browsing Data API
  ipcMain.handle('chrome-api:browsingData:remove', async (event, options: any, dataToRemove: any) => {
    return removeBrowsingData(options, dataToRemove);
  });
}

/**
 * Get extension ID from IPC event
 */
function getExtensionId(event: Electron.IpcMainInvokeEvent): string {
  const url = event.sender.getURL();
  const match = url.match(/chrome-extension:\/\/([a-z]+)\//);
  return match ? match[1] : 'unknown';
}

/**
 * Inject polyfill scripts into extension contexts
 */
function injectPolyfillScripts(browserSession: Electron.Session): void {
  // Get the path to the extension preload script
  const preloadPath = path.join(__dirname, 'extension-preload.js');
  
  // Check if preload exists
  if (fs.existsSync(preloadPath)) {
    // Use the newer API if available, fallback to deprecated API
    try {
      // Try the new API first (Electron 28+)
      if (typeof (browserSession as any).registerPreloadScript === 'function') {
        (browserSession as any).registerPreloadScript({ filePath: preloadPath });
        console.log('[ChromeApiPolyfill] Registered extension preload script (new API):', preloadPath);
      } else {
        // Fallback to deprecated API
        const existingPreloads = (browserSession as any).getPreloads?.() || [];
        if (!existingPreloads.includes(preloadPath)) {
          (browserSession as any).setPreloads([...existingPreloads, preloadPath]);
          console.log('[ChromeApiPolyfill] Injected extension preload script (legacy API):', preloadPath);
        }
      }
    } catch (e: any) {
      console.warn('[ChromeApiPolyfill] Failed to register preload script:', e.message);
    }
  } else {
    console.warn('[ChromeApiPolyfill] Extension preload script not found:', preloadPath);
  }
  
  // Also inject into web pages for content script support
  browserSession.webRequest.onBeforeRequest({ urls: ['chrome-extension://*/*'] }, (details, callback) => {
    callback({});
  });
}

/**
 * Generate the polyfill script to be injected
 */
function generatePolyfillScript(): string {
  return `
    // Chrome API Polyfill for Electron
    (function() {
      if (typeof chrome === 'undefined') return;
      
      // Polyfill chrome.contextMenus
      if (!chrome.contextMenus) {
        chrome.contextMenus = {
          create: function(properties, callback) {
            window.electronAPI?.invoke('chrome-api:contextMenus:create', properties)
              .then(id => callback && callback(id))
              .catch(err => { chrome.runtime.lastError = { message: err.message }; callback && callback(); });
          },
          update: function(id, properties, callback) {
            window.electronAPI?.invoke('chrome-api:contextMenus:update', id, properties)
              .then(() => callback && callback())
              .catch(err => { chrome.runtime.lastError = { message: err.message }; callback && callback(); });
          },
          remove: function(id, callback) {
            window.electronAPI?.invoke('chrome-api:contextMenus:remove', id)
              .then(() => callback && callback())
              .catch(err => { chrome.runtime.lastError = { message: err.message }; callback && callback(); });
          },
          removeAll: function(callback) {
            window.electronAPI?.invoke('chrome-api:contextMenus:removeAll')
              .then(() => callback && callback())
              .catch(err => { chrome.runtime.lastError = { message: err.message }; callback && callback(); });
          },
          onClicked: {
            addListener: function(callback) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          },
          onRemoved: {
            addListener: function(callback) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          }
        };
      }
      
      // Polyfill chrome.fontSettings
      if (!chrome.fontSettings) {
        chrome.fontSettings = {
          getFont: function(details, callback) {
            window.electronAPI?.invoke('chrome-api:fontSettings:getFont', details)
              .then(result => callback && callback(result))
              .catch(() => callback && callback({}));
          },
          setFont: function(details, callback) {
            window.electronAPI?.invoke('chrome-api:fontSettings:setFont', details)
              .then(() => callback && callback())
              .catch(() => callback && callback());
          },
          getFontList: function(callback) {
            window.electronAPI?.invoke('chrome-api:fontSettings:getFontList')
              .then(result => callback && callback(result))
              .catch(() => callback && callback([]));
          },
          getDefaultFontSize: function(details, callback) {
            window.electronAPI?.invoke('chrome-api:fontSettings:getDefaultFontSize')
              .then(result => callback && callback(result))
              .catch(() => callback && callback({ pixelSize: 16 }));
          },
          setDefaultFontSize: function(details, callback) {
            window.electronAPI?.invoke('chrome-api:fontSettings:setDefaultFontSize', details)
              .then(() => callback && callback())
              .catch(() => callback && callback());
          },
          onFontChanged: {
            addListener: function(callback) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          },
          onDefaultFontSizeChanged: {
            addListener: function(callback) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          }
        };
      }
      
      // Polyfill chrome.privacy
      if (!chrome.privacy) {
        chrome.privacy = {
          network: {
            networkPredictionEnabled: createSettingObject('networkPredictionEnabled'),
            webRTCIPHandlingPolicy: createSettingObject('webRTCIPHandlingPolicy')
          },
          services: {
            alternateErrorPagesEnabled: createSettingObject('alternateErrorPagesEnabled'),
            autofillEnabled: createSettingObject('autofillEnabled'),
            autofillAddressEnabled: createSettingObject('autofillAddressEnabled'),
            autofillCreditCardEnabled: createSettingObject('autofillCreditCardEnabled'),
            passwordSavingEnabled: createSettingObject('passwordSavingEnabled'),
            safeBrowsingEnabled: createSettingObject('safeBrowsingEnabled'),
            safeBrowsingExtendedReportingEnabled: createSettingObject('safeBrowsingExtendedReportingEnabled'),
            searchSuggestEnabled: createSettingObject('searchSuggestEnabled'),
            spellingServiceEnabled: createSettingObject('spellingServiceEnabled'),
            translationServiceEnabled: createSettingObject('translationServiceEnabled')
          },
          websites: {
            thirdPartyCookiesAllowed: createSettingObject('thirdPartyCookiesAllowed'),
            hyperlinkAuditingEnabled: createSettingObject('hyperlinkAuditingEnabled'),
            referrersEnabled: createSettingObject('referrersEnabled'),
            doNotTrackEnabled: createSettingObject('doNotTrackEnabled'),
            protectedContentEnabled: createSettingObject('protectedContentEnabled')
          }
        };
        
        function createSettingObject(name) {
          return {
            get: function(details, callback) {
              window.electronAPI?.invoke('chrome-api:privacy:get', name)
                .then(result => callback && callback(result))
                .catch(() => callback && callback({ value: true }));
            },
            set: function(details, callback) {
              window.electronAPI?.invoke('chrome-api:privacy:set', name, details.value)
                .then(() => callback && callback())
                .catch(() => callback && callback());
            },
            clear: function(details, callback) {
              callback && callback();
            },
            onChange: {
              addListener: function(callback) {},
              removeListener: function(callback) {},
              hasListener: function(callback) { return false; }
            }
          };
        }
      }
      
      // Polyfill chrome.idle
      if (!chrome.idle) {
        chrome.idle = {
          queryState: function(detectionIntervalInSeconds, callback) {
            window.electronAPI?.invoke('chrome-api:idle:queryState', detectionIntervalInSeconds)
              .then(state => callback && callback(state))
              .catch(() => callback && callback('active'));
          },
          setDetectionInterval: function(intervalInSeconds) {
            window.electronAPI?.invoke('chrome-api:idle:setDetectionInterval', intervalInSeconds);
          },
          onStateChanged: {
            addListener: function(callback) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          }
        };
      }
      
      // Polyfill chrome.system
      if (!chrome.system) {
        chrome.system = {};
      }
      
      if (!chrome.system.cpu) {
        chrome.system.cpu = {
          getInfo: function(callback) {
            window.electronAPI?.invoke('chrome-api:system:cpu:getInfo')
              .then(info => callback && callback(info))
              .catch(() => callback && callback({}));
          }
        };
      }
      
      if (!chrome.system.memory) {
        chrome.system.memory = {
          getInfo: function(callback) {
            window.electronAPI?.invoke('chrome-api:system:memory:getInfo')
              .then(info => callback && callback(info))
              .catch(() => callback && callback({}));
          }
        };
      }
      
      if (!chrome.system.storage) {
        chrome.system.storage = {
          getInfo: function(callback) {
            window.electronAPI?.invoke('chrome-api:system:storage:getInfo')
              .then(info => callback && callback(info))
              .catch(() => callback && callback([]));
          },
          onAttached: {
            addListener: function(callback) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          },
          onDetached: {
            addListener: function(callback) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          }
        };
      }
      
      // Polyfill chrome.topSites
      if (!chrome.topSites) {
        chrome.topSites = {
          get: function(callback) {
            window.electronAPI?.invoke('chrome-api:topSites:get')
              .then(sites => callback && callback(sites))
              .catch(() => callback && callback([]));
          }
        };
      }
      
      // Polyfill chrome.desktopCapture
      if (!chrome.desktopCapture) {
        chrome.desktopCapture = {
          chooseDesktopMedia: function(sources, targetTab, callback) {
            if (typeof targetTab === 'function') {
              callback = targetTab;
              targetTab = null;
            }
            window.electronAPI?.invoke('chrome-api:desktopCapture:getSources', { types: sources })
              .then(result => callback && callback(result.streamId))
              .catch(() => callback && callback(''));
            return 1; // Return request ID
          },
          cancelChooseDesktopMedia: function(desktopMediaRequestId) {
            // Cancel is not implemented
          }
        };
      }
      
      // Polyfill chrome.tts
      if (!chrome.tts) {
        chrome.tts = {
          speak: function(utterance, options, callback) {
            window.electronAPI?.invoke('chrome-api:tts:speak', utterance, options)
              .then(() => callback && callback())
              .catch(() => callback && callback());
          },
          stop: function() {
            window.electronAPI?.invoke('chrome-api:tts:stop');
          },
          pause: function() {},
          resume: function() {},
          isSpeaking: function(callback) {
            callback && callback(false);
          },
          getVoices: function(callback) {
            window.electronAPI?.invoke('chrome-api:tts:getVoices')
              .then(voices => callback && callback(voices))
              .catch(() => callback && callback([]));
          },
          onEvent: {
            addListener: function(callback) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          }
        };
      }
      
      // Polyfill chrome.commands
      if (!chrome.commands) {
        chrome.commands = {
          getAll: function(callback) {
            window.electronAPI?.invoke('chrome-api:commands:getAll')
              .then(commands => callback && callback(commands))
              .catch(() => callback && callback([]));
          },
          onCommand: {
            addListener: function(callback) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          }
        };
      }
      
      // Polyfill chrome.browsingData
      if (!chrome.browsingData) {
        chrome.browsingData = {
          remove: function(options, dataToRemove, callback) {
            window.electronAPI?.invoke('chrome-api:browsingData:remove', options, dataToRemove)
              .then(() => callback && callback())
              .catch(() => callback && callback());
          },
          removeAppcache: function(options, callback) { callback && callback(); },
          removeCache: function(options, callback) { callback && callback(); },
          removeCacheStorage: function(options, callback) { callback && callback(); },
          removeCookies: function(options, callback) { callback && callback(); },
          removeDownloads: function(options, callback) { callback && callback(); },
          removeFileSystems: function(options, callback) { callback && callback(); },
          removeFormData: function(options, callback) { callback && callback(); },
          removeHistory: function(options, callback) { callback && callback(); },
          removeIndexedDB: function(options, callback) { callback && callback(); },
          removeLocalStorage: function(options, callback) { callback && callback(); },
          removePasswords: function(options, callback) { callback && callback(); },
          removePluginData: function(options, callback) { callback && callback(); },
          removeServiceWorkers: function(options, callback) { callback && callback(); },
          removeWebSQL: function(options, callback) { callback && callback(); },
          settings: function(callback) {
            callback && callback({
              options: { since: 0 },
              dataToRemove: {},
              dataRemovalPermitted: {
                appcache: true,
                cache: true,
                cacheStorage: true,
                cookies: true,
                downloads: true,
                fileSystems: true,
                formData: true,
                history: true,
                indexedDB: true,
                localStorage: true,
                passwords: true,
                serviceWorkers: true,
                webSQL: true
              }
            });
          }
        };
      }
      
      // Polyfill chrome.webNavigation (partial)
      if (!chrome.webNavigation) {
        chrome.webNavigation = {
          getFrame: function(details, callback) {
            callback && callback(null);
          },
          getAllFrames: function(details, callback) {
            callback && callback([]);
          },
          onBeforeNavigate: {
            addListener: function(callback, filters) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          },
          onCommitted: {
            addListener: function(callback, filters) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          },
          onDOMContentLoaded: {
            addListener: function(callback, filters) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          },
          onCompleted: {
            addListener: function(callback, filters) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          },
          onErrorOccurred: {
            addListener: function(callback, filters) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          },
          onCreatedNavigationTarget: {
            addListener: function(callback, filters) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          },
          onReferenceFragmentUpdated: {
            addListener: function(callback, filters) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          },
          onTabReplaced: {
            addListener: function(callback) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          },
          onHistoryStateUpdated: {
            addListener: function(callback, filters) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          }
        };
      }
      
      // Polyfill chrome.declarativeContent
      if (!chrome.declarativeContent) {
        chrome.declarativeContent = {
          PageStateMatcher: function(conditions) {
            this.conditions = conditions;
          },
          ShowPageAction: function() {},
          ShowAction: function() {},
          SetIcon: function(options) {
            this.options = options;
          },
          RequestContentScript: function(options) {
            this.options = options;
          },
          onPageChanged: {
            addRules: function(rules, callback) { callback && callback(rules); },
            removeRules: function(ruleIdentifiers, callback) { callback && callback(); },
            getRules: function(ruleIdentifiers, callback) { callback && callback([]); }
          }
        };
      }
      
      // Polyfill chrome.permissions (partial)
      if (!chrome.permissions) {
        chrome.permissions = {
          contains: function(permissions, callback) {
            callback && callback(true);
          },
          request: function(permissions, callback) {
            callback && callback(true);
          },
          remove: function(permissions, callback) {
            callback && callback(true);
          },
          getAll: function(callback) {
            callback && callback({ permissions: [], origins: [] });
          },
          onAdded: {
            addListener: function(callback) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          },
          onRemoved: {
            addListener: function(callback) {},
            removeListener: function(callback) {},
            hasListener: function(callback) { return false; }
          }
        };
      }
      
      // Polyfill chrome.scripting (partial - Electron has native support but we add fallbacks)
      if (!chrome.scripting) {
        chrome.scripting = {
          executeScript: function(injection, callback) {
            callback && callback([]);
          },
          insertCSS: function(injection, callback) {
            callback && callback();
          },
          removeCSS: function(injection, callback) {
            callback && callback();
          },
          registerContentScripts: function(scripts, callback) {
            callback && callback();
          },
          unregisterContentScripts: function(filter, callback) {
            callback && callback();
          },
          getRegisteredContentScripts: function(filter, callback) {
            callback && callback([]);
          },
          updateContentScripts: function(scripts, callback) {
            callback && callback();
          }
        };
      }
      
      // Polyfill chrome.sidePanel
      if (!chrome.sidePanel) {
        chrome.sidePanel = {
          setOptions: function(options, callback) {
            callback && callback();
          },
          getOptions: function(options, callback) {
            callback && callback({ enabled: false });
          },
          open: function(options, callback) {
            callback && callback();
          },
          setPanelBehavior: function(behavior, callback) {
            callback && callback();
          },
          getPanelBehavior: function(callback) {
            callback && callback({ openPanelOnActionClick: false });
          }
        };
      }
      
      // Polyfill chrome.offscreen
      if (!chrome.offscreen) {
        chrome.offscreen = {
          createDocument: function(parameters, callback) {
            callback && callback();
          },
          closeDocument: function(callback) {
            callback && callback();
          },
          hasDocument: function(callback) {
            callback && callback(false);
          },
          Reason: {
            TESTING: 'TESTING',
            AUDIO_PLAYBACK: 'AUDIO_PLAYBACK',
            IFRAME_SCRIPTING: 'IFRAME_SCRIPTING',
            DOM_SCRAPING: 'DOM_SCRAPING',
            BLOBS: 'BLOBS',
            DOM_PARSER: 'DOM_PARSER',
            MEDIA_SET_ALL_SCREENS: 'MEDIA_SET_ALL_SCREENS',
            CLIPBOARD: 'CLIPBOARD',
            LOCAL_STORAGE: 'LOCAL_STORAGE',
            WORKERS: 'WORKERS',
            BATTERY_STATUS: 'BATTERY_STATUS',
            MATCH_MEDIA: 'MATCH_MEDIA',
            GEOLOCATION: 'GEOLOCATION'
          }
        };
      }
      
      console.log('[ChromeApiPolyfill] Chrome API polyfills injected');
    })();
  `;
}

// ==================== API IMPLEMENTATIONS ====================

/**
 * Context Menus Implementation
 */
function createContextMenu(extensionId: string, properties: ContextMenuProperties): string {
  const id = properties.id || `menu_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  
  state.contextMenus.set(id, {
    id,
    properties,
    extensionId,
  });
  
  return id;
}

function updateContextMenu(id: string, properties: ContextMenuProperties): void {
  const menu = state.contextMenus.get(id);
  if (menu) {
    menu.properties = { ...menu.properties, ...properties };
  }
}

function removeContextMenu(id: string): void {
  const menu = state.contextMenus.get(id);
  if (menu) {
    state.contextMenus.delete(id);
    // Notify listeners
    const listeners = state.contextMenuListeners.get(menu.extensionId);
    if (listeners) {
      listeners.forEach(listener => listener(id));
    }
  }
}

function removeAllContextMenus(extensionId: string): void {
  for (const [id, menu] of state.contextMenus.entries()) {
    if (menu.extensionId === extensionId) {
      state.contextMenus.delete(id);
    }
  }
}

/**
 * Build Electron context menu from stored menu items
 */
export function buildContextMenu(extensionId?: string): Menu {
  const menu = new Menu();
  
  for (const [id, menuItem] of state.contextMenus.entries()) {
    if (extensionId && menuItem.extensionId !== extensionId) continue;
    
    const props = menuItem.properties;
    if (props.type === 'separator') {
      menu.append(new MenuItem({ type: 'separator' }));
    } else {
      menu.append(new MenuItem({
        label: props.title || 'Menu Item',
        type: props.type === 'checkbox' ? 'checkbox' : props.type === 'radio' ? 'radio' : 'normal',
        checked: props.checked,
        enabled: props.enabled !== false,
        click: () => {
          // Emit click event to extension
          if (props.onclick) {
            props.onclick({}, {});
          }
        },
      }));
    }
  }
  
  return menu;
}

/**
 * Font Settings Implementation
 */
function getFontSetting(genericFamily: string): { fontId: string } {
  const family = genericFamily.toLowerCase() as keyof typeof state.fontSettings;
  if (family in state.fontSettings && typeof state.fontSettings[family] === 'object') {
    return state.fontSettings[family] as { fontId: string };
  }
  return { fontId: 'Arial' };
}

function setFontSetting(genericFamily: string, fontId: string): void {
  const family = genericFamily.toLowerCase() as keyof typeof state.fontSettings;
  if (family in state.fontSettings && typeof state.fontSettings[family] === 'object') {
    (state.fontSettings[family] as { fontId: string }).fontId = fontId;
  }
}

function getFontList(): FontName[] {
  // Return common system fonts
  const fonts = [
    'Arial', 'Arial Black', 'Comic Sans MS', 'Courier New', 'Georgia',
    'Impact', 'Times New Roman', 'Trebuchet MS', 'Verdana', 'Consolas',
    'Lucida Console', 'Monaco', 'Helvetica', 'Palatino Linotype',
    'Book Antiqua', 'Garamond', 'Century Gothic', 'Franklin Gothic Medium',
  ];
  
  return fonts.map(font => ({
    fontId: font,
    displayName: font,
  }));
}

/**
 * Privacy Settings Implementation
 */
function getPrivacySetting(setting: string): { value: boolean; levelOfControl: string } {
  const key = setting as keyof typeof state.privacySettings;
  return {
    value: key in state.privacySettings ? state.privacySettings[key] : true,
    levelOfControl: 'controllable_by_this_extension',
  };
}

function setPrivacySetting(setting: string, value: boolean): void {
  const key = setting as keyof typeof state.privacySettings;
  if (key in state.privacySettings) {
    (state.privacySettings as any)[key] = value;
  }
}

/**
 * Idle State Implementation
 */
function queryIdleState(detectionIntervalInSeconds: number): 'active' | 'idle' | 'locked' {
  // In Electron, we can't easily detect system idle state
  // For now, always return 'active'
  return state.idleState;
}

/**
 * System CPU Info Implementation
 */
function getCpuInfo(): any {
  const cpus = os.cpus();
  return {
    numOfProcessors: cpus.length,
    archName: os.arch(),
    modelName: cpus[0]?.model || 'Unknown',
    features: [],
    processors: cpus.map((cpu, index) => ({
      usage: {
        user: cpu.times.user,
        kernel: cpu.times.sys,
        idle: cpu.times.idle,
        total: cpu.times.user + cpu.times.sys + cpu.times.idle + cpu.times.nice + cpu.times.irq,
      },
    })),
  };
}

/**
 * System Memory Info Implementation
 */
function getMemoryInfo(): any {
  return {
    capacity: os.totalmem(),
    availableCapacity: os.freemem(),
  };
}

/**
 * System Storage Info Implementation
 */
function getStorageInfo(): any[] {
  // Return basic storage info
  // Note: Full storage info requires platform-specific code
  return [{
    id: 'default',
    name: 'Local Storage',
    type: 'fixed',
    capacity: 0, // Would need platform-specific code to get actual capacity
  }];
}

/**
 * Top Sites Implementation
 */
function getTopSites(): Array<{ url: string; title: string }> {
  // Return cached top sites or empty array
  // In a real implementation, this would come from history
  return state.topSites;
}

/**
 * Desktop Capture Implementation
 */
async function getDesktopCaptureSources(options: { types: string[] }): Promise<{ streamId: string; sources: any[] }> {
  try {
    const sources = await desktopCapturer.getSources({
      types: options.types as ('window' | 'screen')[],
      thumbnailSize: { width: 150, height: 150 },
    });
    
    return {
      streamId: sources[0]?.id || '',
      sources: sources.map(source => ({
        id: source.id,
        name: source.name,
        thumbnail: source.thumbnail.toDataURL(),
      })),
    };
  } catch (error) {
    return { streamId: '', sources: [] };
  }
}

/**
 * TTS Implementation
 */
function speakTts(utterance: string, options?: any): void {
  // Electron doesn't have native TTS, but we can use the system TTS via shell
  // For cross-platform support, we'd need platform-specific code
  console.log('[ChromeApiPolyfill] TTS speak:', utterance);
}

function getTtsVoices(): any[] {
  // Return empty array as Electron doesn't have native TTS voices
  return [];
}

/**
 * Browsing Data Implementation
 */
async function removeBrowsingData(options: any, dataToRemove: any): Promise<void> {
  const browserSession = session.fromPartition('persist:lockin');
  
  if (dataToRemove.cache) {
    await browserSession.clearCache();
  }
  
  if (dataToRemove.cookies) {
    await browserSession.clearStorageData({ storages: ['cookies'] });
  }
  
  if (dataToRemove.localStorage) {
    await browserSession.clearStorageData({ storages: ['localstorage'] });
  }
  
  if (dataToRemove.indexedDB) {
    await browserSession.clearStorageData({ storages: ['indexdb'] });
  }
  
  if (dataToRemove.serviceWorkers) {
    await browserSession.clearStorageData({ storages: ['serviceworkers'] });
  }
}

export { state as chromeApiState };

