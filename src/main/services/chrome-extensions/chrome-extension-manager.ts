/**
 * Chrome Extension Manager
 * Main service for managing Chrome extensions in Lockin Browser
 * 
 * Handles:
 * - Installing extensions from Chrome Web Store
 * - Loading/unloading extensions in Electron
 * - Managing extension state (enabled/disabled/quick toggle)
 * - Extension permissions
 * - Extension updates
 */

import { session, app, BrowserWindow, ipcMain, dialog, Session } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { crxParser, CrxManifest, CrxParseResult, DownloadProgress } from './crx-parser';
import { webStoreApi, WebStoreExtension, WEBSTORE_CATEGORIES, POPULAR_EXTENSIONS } from './webstore-api';
import { DatabaseService } from '../database';
import { initializeChromeApiPolyfills } from './chrome-api-polyfill';

export interface ChromeExtensionState {
  id: string;                         // Extension ID (Chrome Web Store ID or generated)
  webStoreId?: string;                // Original Chrome Web Store ID if from store
  name: string;
  version: string;
  description: string;
  author: string;
  iconPath?: string;                  // Local path to icon file
  iconBase64?: string;                // Base64 encoded icon for UI
  manifestVersion: 2 | 3;
  
  // Installation state
  source: 'webstore' | 'local' | 'url';
  installedAt: string;
  updatedAt: string;
  localPath: string;
  
  // Runtime state
  enabled: boolean;
  loaded: boolean;                    // Currently loaded in Electron session
  quickToggle: boolean;               // Show in quick toggle bar
  
  // Permissions
  permissions: string[];
  hostPermissions: string[];
  permissionsGranted: boolean;
  
  // Web Store metadata (if from store)
  webStoreUrl?: string;
  rating?: number;
  userCount?: string;
  
  // Features
  hasPopup: boolean;
  hasOptions: boolean;
  hasBackground: boolean;
  hasContentScripts: boolean;
}

export interface ExtensionInstallResult {
  success: boolean;
  extension?: ChromeExtensionState;
  error?: string;
  requiresPermission?: boolean;
  permissions?: string[];
}

export interface PermissionRequest {
  extensionId: string;
  extensionName: string;
  permissions: string[];
  hostPermissions: string[];
  iconBase64?: string;
}

// Permission descriptions for user-friendly display
const PERMISSION_DESCRIPTIONS: Record<string, string> = {
  'activeTab': 'Access the current tab when you click the extension',
  'tabs': 'Read your browsing activity (URLs, titles)',
  'history': 'Read and clear your browsing history',
  'bookmarks': 'Read and modify your bookmarks',
  'cookies': 'Read and modify cookies on websites you visit',
  'storage': 'Store data on your computer',
  'unlimitedStorage': 'Store unlimited data on your computer',
  'webRequest': 'View and modify network requests',
  'webRequestBlocking': 'Block network requests',
  'webNavigation': 'Monitor your browsing activity',
  'downloads': 'Manage your downloads',
  'notifications': 'Show desktop notifications',
  'clipboardRead': 'Read data you copy to the clipboard',
  'clipboardWrite': 'Modify data you copy to the clipboard',
  'geolocation': 'Access your physical location',
  'identity': 'Know your email address',
  'management': 'Manage other extensions',
  'nativeMessaging': 'Communicate with programs outside the browser',
  'privacy': 'Change privacy-related settings',
  'proxy': 'Manage proxy settings',
  'system.cpu': 'Read your computer\'s CPU information',
  'system.memory': 'Read your computer\'s memory usage',
  'system.storage': 'Read your computer\'s storage devices',
  'topSites': 'Read your most visited sites',
  'tts': 'Use text-to-speech',
  'contextMenus': 'Add items to the right-click menu',
  'alarms': 'Schedule tasks',
  'background': 'Run in the background',
  'declarativeContent': 'Read content on pages you visit',
  'declarativeNetRequest': 'Block or modify network requests',
  'declarativeNetRequestWithHostAccess': 'Block or modify network requests on specific sites',
  'declarativeNetRequestFeedback': 'Get information about blocked requests',
  'desktopCapture': 'Capture your screen',
  'tabCapture': 'Capture tab content',
  'pageCapture': 'Save pages as files',
  'scripting': 'Run scripts on websites',
  'search': 'Search with installed search engines',
  'sessions': 'Access recently closed tabs and devices',
  'sidePanel': 'Use the browser sidebar',
  '<all_urls>': 'Access all websites you visit',
  'http://*/*': 'Access all HTTP websites',
  'https://*/*': 'Access all HTTPS websites',
  '*://*/*': 'Access all websites',
};

export class ChromeExtensionManager {
  private db: DatabaseService;
  private extensions: Map<string, ChromeExtensionState> = new Map();
  private loadedElectronExtensions: Map<string, Electron.Extension> = new Map();
  private mainWindow: BrowserWindow | null = null;
  private permissionCallbacks: Map<string, { resolve: (granted: boolean) => void; reject: (error: Error) => void }> = new Map();
  private initialized = false;
  // Track installations in progress to prevent duplicate installs
  private installationsInProgress: Set<string> = new Set();
  
  // The session used by BrowserViews - extensions must be loaded here to work on web pages
  private readonly BROWSER_SESSION_PARTITION = 'persist:lockin';

  constructor(db: DatabaseService) {
    this.db = db;
    this.initDatabase();
  }

  /**
   * Get the session used by BrowserViews where extensions need to be loaded
   */
  private getBrowserSession(): Session {
    return session.fromPartition(this.BROWSER_SESSION_PARTITION);
  }

  /**
   * Initialize database tables for extensions
   */
  private initDatabase(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS chrome_extensions (
        id TEXT PRIMARY KEY,
        web_store_id TEXT,
        name TEXT NOT NULL,
        version TEXT NOT NULL,
        description TEXT,
        author TEXT,
        icon_path TEXT,
        manifest_version INTEGER DEFAULT 3,
        source TEXT DEFAULT 'webstore',
        installed_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        local_path TEXT NOT NULL,
        enabled INTEGER DEFAULT 0,
        quick_toggle INTEGER DEFAULT 0,
        permissions TEXT DEFAULT '[]',
        host_permissions TEXT DEFAULT '[]',
        permissions_granted INTEGER DEFAULT 0,
        web_store_url TEXT,
        rating REAL,
        user_count TEXT,
        has_popup INTEGER DEFAULT 0,
        has_options INTEGER DEFAULT 0,
        has_background INTEGER DEFAULT 0,
        has_content_scripts INTEGER DEFAULT 0
      )
    `);

    // Migration: add new columns if they don't exist (check first to avoid errors)
    this.safeAddColumn('chrome_extensions', 'quick_toggle', 'INTEGER DEFAULT 0');
    this.safeAddColumn('chrome_extensions', 'web_store_id', 'TEXT');
    this.safeAddColumn('chrome_extensions', 'permissions_granted', 'INTEGER DEFAULT 0');
  }
  
  /**
   * Safely add a column to a table if it doesn't exist
   */
  private safeAddColumn(table: string, column: string, type: string): void {
    try {
      // Check if column exists by querying table info
      const tableInfo = this.db.all<{ name: string }>(`PRAGMA table_info(${table})`);
      const columnExists = tableInfo.some(col => col.name === column);
      
      if (!columnExists) {
        this.db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      }
    } catch (e) {
      // Silently ignore - column likely already exists
    }
  }

  /**
   * Set main window reference for IPC
   */
  setMainWindow(window: BrowserWindow): void {
    this.mainWindow = window;
  }

  /**
   * Initialize extension manager and load enabled extensions
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    console.log('[ChromeExtManager] Initializing...');
    
    // Initialize Chrome API polyfills for better extension compatibility
    const browserSession = this.getBrowserSession();
    initializeChromeApiPolyfills(browserSession);
    
    // Initialize complete Chrome API system for 99%+ extension compatibility
    try {
      const { initializeChromeApiSystem } = require('./chrome-api-injection');
      initializeChromeApiSystem();
      console.log('[ChromeExtManager] Complete Chrome API system initialized');
    } catch (e) {
      console.error('[ChromeExtManager] Failed to initialize complete Chrome API system:', e);
    }
    
    // Load extensions from database
    this.loadExtensionsFromDb();
    
    // Log extension states for debugging
    for (const ext of this.extensions.values()) {
      console.log(`[ChromeExtManager] Extension: ${ext.name} (${ext.id}) - enabled: ${ext.enabled}, permissionsGranted: ${ext.permissionsGranted}, path: ${ext.localPath}`);
    }
    
    // Load enabled extensions into Electron session
    let loadedCount = 0;
    for (const ext of this.extensions.values()) {
      if (ext.enabled && ext.permissionsGranted) {
        try {
          await this.loadExtensionIntoSession(ext.id);
          loadedCount++;
        } catch (error: any) {
          console.error(`[ChromeExtManager] Failed to load ${ext.name}:`, error.message);
          // Mark as not loaded but keep enabled state
          ext.loaded = false;
        }
      }
    }

    this.initialized = true;
    console.log(`[ChromeExtManager] Initialized with ${this.extensions.size} extensions, ${loadedCount} loaded into session`);
  }

  /**
   * Load extensions from database into memory
   */
  private loadExtensionsFromDb(): void {
    const rows = this.db.all<any>(`SELECT * FROM chrome_extensions`);
    
    for (const row of rows) {
      let name = row.name;
      let description = row.description || '';
      
      // Fix __MSG_*__ placeholders by re-reading manifest from disk
      if (name && name.includes('__MSG_') && row.local_path) {
        try {
          // Read manifest directly from local_path since that's where the extension is stored
          const manifestPath = path.join(row.local_path, 'manifest.json');
          if (fs.existsSync(manifestPath)) {
            const rawManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
            
            // Load i18n messages
            const messages = this.loadI18nMessages(row.local_path, rawManifest.default_locale);
            
            if (messages) {
              // Resolve name
              if (rawManifest.name && rawManifest.name.includes('__MSG_')) {
                const key = rawManifest.name.replace(/__MSG_(\w+)__/gi, '$1');
                const messageObj = messages[key] || messages[key.toLowerCase()];
                if (messageObj && messageObj.message) {
                  name = messageObj.message;
                }
              }
              
              // Resolve description
              if (rawManifest.description && rawManifest.description.includes('__MSG_')) {
                const key = rawManifest.description.replace(/__MSG_(\w+)__/gi, '$1');
                const messageObj = messages[key] || messages[key.toLowerCase()];
                if (messageObj && messageObj.message) {
                  description = messageObj.message;
                }
              }
              
              // Update database with resolved names
              if (name !== row.name || description !== row.description) {
                this.db.run(
                  `UPDATE chrome_extensions SET name = ?, description = ? WHERE id = ?`,
                  [name, description.substring(0, 500), row.id]
                );
                console.log(`[ChromeExtManager] Fixed i18n name: ${row.name} -> ${name}`);
              }
            }
          }
        } catch (e: any) {
          console.warn(`[ChromeExtManager] Failed to resolve i18n for ${row.id}:`, e.message);
        }
      }
      
      const ext: ChromeExtensionState = {
        id: row.id,
        webStoreId: row.web_store_id || undefined,
        name,
        version: row.version,
        description,
        author: row.author || '',
        iconPath: row.icon_path || undefined,
        manifestVersion: row.manifest_version as 2 | 3,
        source: row.source as 'webstore' | 'local' | 'url',
        installedAt: row.installed_at,
        updatedAt: row.updated_at,
        localPath: row.local_path,
        enabled: !!row.enabled,
        loaded: false,
        quickToggle: !!row.quick_toggle,
        permissions: JSON.parse(row.permissions || '[]'),
        hostPermissions: JSON.parse(row.host_permissions || '[]'),
        permissionsGranted: !!row.permissions_granted,
        webStoreUrl: row.web_store_url || undefined,
        rating: row.rating || undefined,
        userCount: row.user_count || undefined,
        hasPopup: !!row.has_popup,
        hasOptions: !!row.has_options,
        hasBackground: !!row.has_background,
        hasContentScripts: !!row.has_content_scripts,
      };

      // Load icon as base64 if available
      if (ext.iconPath && fs.existsSync(ext.iconPath)) {
        try {
          ext.iconBase64 = fs.readFileSync(ext.iconPath).toString('base64');
        } catch (e) {
          // Ignore icon load errors
        }
      }

      this.extensions.set(ext.id, ext);
    }
  }

  /**
   * Load i18n messages from _locales directory
   */
  private loadI18nMessages(extensionPath: string, defaultLocale?: string): Record<string, { message: string }> | null {
    const localesPath = path.join(extensionPath, '_locales');
    
    if (!fs.existsSync(localesPath)) {
      return null;
    }

    // Try locales in order of preference
    const localesToTry = [
      defaultLocale,
      'en',
      'en_US',
      'en_GB',
    ].filter(Boolean) as string[];

    // Add first available locale as fallback
    try {
      const availableLocales = fs.readdirSync(localesPath);
      if (availableLocales.length > 0) {
        localesToTry.push(availableLocales[0]);
      }
    } catch (e) {
      // Ignore
    }

    for (const locale of localesToTry) {
      const messagesPath = path.join(localesPath, locale, 'messages.json');
      
      if (fs.existsSync(messagesPath)) {
        try {
          return JSON.parse(fs.readFileSync(messagesPath, 'utf-8'));
        } catch (e) {
          continue;
        }
      }
    }

    return null;
  }

  /**
   * Save extension to database
   */
  private saveExtensionToDb(ext: ChromeExtensionState): void {
    this.db.run(`
      INSERT OR REPLACE INTO chrome_extensions (
        id, web_store_id, name, version, description, author, icon_path,
        manifest_version, source, installed_at, updated_at, local_path,
        enabled, quick_toggle, permissions, host_permissions, permissions_granted,
        web_store_url, rating, user_count, has_popup, has_options,
        has_background, has_content_scripts
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      ext.id,
      ext.webStoreId || null,
      ext.name,
      ext.version,
      ext.description,
      ext.author,
      ext.iconPath || null,
      ext.manifestVersion,
      ext.source,
      ext.installedAt,
      ext.updatedAt,
      ext.localPath,
      ext.enabled ? 1 : 0,
      ext.quickToggle ? 1 : 0,
      JSON.stringify(ext.permissions),
      JSON.stringify(ext.hostPermissions),
      ext.permissionsGranted ? 1 : 0,
      ext.webStoreUrl || null,
      ext.rating || null,
      ext.userCount || null,
      ext.hasPopup ? 1 : 0,
      ext.hasOptions ? 1 : 0,
      ext.hasBackground ? 1 : 0,
      ext.hasContentScripts ? 1 : 0,
    ]);
  }

  /**
   * Install extension from Chrome Web Store
   */
  async installFromWebStore(
    extensionId: string,
    onProgress?: (progress: DownloadProgress) => void
  ): Promise<ExtensionInstallResult> {
    console.log(`[ChromeExtManager] Installing from Web Store: ${extensionId}`);

    // Validate extension ID format
    if (!/^[a-z]{32}$/.test(extensionId)) {
      return {
        success: false,
        error: 'Invalid extension ID format',
      };
    }

    // Check for concurrent installation
    if (this.installationsInProgress.has(extensionId)) {
      return {
        success: false,
        error: 'Installation already in progress for this extension',
      };
    }

    // Mark as in progress
    this.installationsInProgress.add(extensionId);

    try {
      // Check if already installed
      if (this.extensions.has(extensionId)) {
        return {
          success: false,
          error: 'Extension is already installed',
        };
      }

      // Fetch Web Store metadata
      const webStoreInfo = await webStoreApi.getExtensionDetails(extensionId);
      
      // Download and extract CRX
      const parseResult = await crxParser.downloadAndInstall(extensionId, onProgress);
      
      if (!parseResult.success) {
        return {
          success: false,
          error: parseResult.error || 'Failed to install extension',
        };
      }

      // Create extension state
      const ext = this.createExtensionState(parseResult, 'webstore', webStoreInfo);
      ext.webStoreId = extensionId;

      // Check if permissions need approval
      const allPermissions = [...ext.permissions, ...ext.hostPermissions];
      const needsPermission = allPermissions.length > 0;

      if (needsPermission) {
        // Store extension but don't enable until permissions granted
        this.extensions.set(ext.id, ext);
        this.saveExtensionToDb(ext);

        // Emit complete (requires permission)
        onProgress?.({ phase: 'complete', progress: 100, message: 'Installed - requires permissions' });

        return {
          success: true,
          extension: ext,
          requiresPermission: true,
          permissions: allPermissions,
        };
      }

      // No permissions needed, enable immediately
      ext.permissionsGranted = true;
      ext.enabled = true;
      
      this.extensions.set(ext.id, ext);
      this.saveExtensionToDb(ext);

      // Load into Electron session
      await this.loadExtensionIntoSession(ext.id);

      // Emit complete
      onProgress?.({ phase: 'complete', progress: 100, message: 'Installed successfully!' });

      return {
        success: true,
        extension: ext,
      };

    } catch (error: any) {
      console.error(`[ChromeExtManager] Install failed:`, error);
      onProgress?.({ phase: 'error', progress: 0, message: error.message || 'Installation failed' });
      return {
        success: false,
        error: error.message || 'Installation failed',
      };
    } finally {
      // Always clear the in-progress flag
      this.installationsInProgress.delete(extensionId);
    }
  }

  /**
   * Install extension from local unpacked directory
   */
  async installFromLocal(directoryPath: string): Promise<ExtensionInstallResult> {
    console.log(`[ChromeExtManager] Installing from local: ${directoryPath}`);

    try {
      const parseResult = await crxParser.loadUnpacked(directoryPath);
      
      if (!parseResult.success) {
        return {
          success: false,
          error: parseResult.error || 'Failed to load extension',
        };
      }

      // Check if already installed (by comparing manifest name and version)
      for (const existing of this.extensions.values()) {
        if (existing.name === parseResult.manifest.name && 
            existing.version === parseResult.manifest.version) {
          return {
            success: false,
            error: 'Extension with same name and version is already installed',
          };
        }
      }

      const ext = this.createExtensionState(parseResult, 'local');
      
      // Local extensions get permissions granted by default (developer mode)
      ext.permissionsGranted = true;
      ext.enabled = true;
      
      this.extensions.set(ext.id, ext);
      this.saveExtensionToDb(ext);

      await this.loadExtensionIntoSession(ext.id);

      return {
        success: true,
        extension: ext,
      };

    } catch (error: any) {
      console.error(`[ChromeExtManager] Local install failed:`, error);
      return {
        success: false,
        error: error.message || 'Installation failed',
      };
    }
  }

  /**
   * Create extension state from parse result
   */
  private createExtensionState(
    parseResult: CrxParseResult,
    source: 'webstore' | 'local' | 'url',
    webStoreInfo?: WebStoreExtension | null
  ): ChromeExtensionState {
    const manifest = parseResult.manifest;
    const now = new Date().toISOString();

    // Extract permissions
    const permissions: string[] = [];
    const hostPermissions: string[] = [];

    if (manifest.permissions) {
      for (const perm of manifest.permissions) {
        if (perm.includes('://') || perm === '<all_urls>') {
          hostPermissions.push(perm);
        } else {
          permissions.push(perm);
        }
      }
    }
    if (manifest.host_permissions) {
      hostPermissions.push(...manifest.host_permissions);
    }
    if (manifest.optional_permissions) {
      // Optional permissions are noted but not required upfront
    }

    // Determine features
    const hasPopup = !!(manifest.action?.default_popup || 
                        manifest.browser_action?.default_popup ||
                        manifest.page_action?.default_popup);
    const hasOptions = !!(manifest.options_page || manifest.options_ui?.page);
    const hasBackground = !!(manifest.background?.scripts || 
                             manifest.background?.service_worker);
    const hasContentScripts = !!(manifest.content_scripts && manifest.content_scripts.length > 0);

    // Load icon as base64
    let iconBase64: string | undefined;
    if (parseResult.iconPath && fs.existsSync(parseResult.iconPath)) {
      try {
        iconBase64 = fs.readFileSync(parseResult.iconPath).toString('base64');
      } catch (e) {
        // Ignore
      }
    }

    return {
      id: parseResult.extensionId,
      name: manifest.name,
      version: manifest.version,
      description: manifest.description || webStoreInfo?.description || '',
      author: manifest.author || webStoreInfo?.author || 'Unknown',
      iconPath: parseResult.iconPath,
      iconBase64,
      manifestVersion: manifest.manifest_version,
      source,
      installedAt: now,
      updatedAt: now,
      localPath: parseResult.extractedPath,
      enabled: false,
      loaded: false,
      quickToggle: false,
      permissions,
      hostPermissions,
      permissionsGranted: false,
      webStoreUrl: webStoreInfo?.webStoreUrl,
      rating: webStoreInfo?.rating,
      userCount: webStoreInfo?.userCount,
      hasPopup,
      hasOptions,
      hasBackground,
      hasContentScripts,
    };
  }

  /**
   * Load extension into Electron session using the new extensions API
   */
  private async loadExtensionIntoSession(extensionId: string): Promise<void> {
    const ext = this.extensions.get(extensionId);
    if (!ext) {
      throw new Error(`Extension not found: ${extensionId}`);
    }

    if (!fs.existsSync(ext.localPath)) {
      throw new Error(`Extension directory not found: ${ext.localPath}`);
    }

    try {
      // Load into the BrowserView session (persist:lockin) so extensions work on web pages
      const browserSession = this.getBrowserSession();
      
      // Use the new extensions API if available, fallback to deprecated API
      let electronExt: Electron.Extension;
      if (browserSession.extensions && typeof browserSession.extensions.loadExtension === 'function') {
        electronExt = await browserSession.extensions.loadExtension(ext.localPath, {
          allowFileAccess: true,
        });
      } else {
        // Fallback to deprecated API for older Electron versions
        electronExt = await (browserSession as any).loadExtension(ext.localPath, {
          allowFileAccess: true,
        });
      }

      this.loadedElectronExtensions.set(extensionId, electronExt);
      ext.loaded = true;
      
      // Register manifest with Chrome API system for complete API compatibility
      try {
        const manifestPath = path.join(ext.localPath, 'manifest.json');
        if (fs.existsSync(manifestPath)) {
          const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
          const { registerExtensionManifest } = require('./chrome-api-injection');
          registerExtensionManifest(electronExt.id, manifest);
          console.log(`[ChromeExtManager] Registered manifest for: ${ext.name} (${electronExt.id})`);
        }
      } catch (e) {
        console.warn(`[ChromeExtManager] Failed to register manifest for ${ext.name}:`, e);
      }
      
      console.log(`[ChromeExtManager] Loaded: ${ext.name} (${electronExt.id}) into session: ${this.BROWSER_SESSION_PARTITION}`);
    } catch (error: any) {
      console.error(`[ChromeExtManager] Failed to load ${ext.name}:`, error.message);
      ext.loaded = false;
      throw error;
    }
  }

  /**
   * Unload extension from Electron session using the new extensions API
   */
  private async unloadExtensionFromSession(extensionId: string): Promise<void> {
    console.log(`[ChromeExtManager] Attempting to unload extension: ${extensionId}`);
    console.log(`[ChromeExtManager] Loaded extensions map keys: ${Array.from(this.loadedElectronExtensions.keys()).join(', ')}`);
    
    const electronExt = this.loadedElectronExtensions.get(extensionId);
    if (!electronExt) {
      console.warn(`[ChromeExtManager] Extension not in loadedElectronExtensions map: ${extensionId}`);
      // Try to find by iterating (in case of ID mismatch)
      for (const [key, ext] of this.loadedElectronExtensions.entries()) {
        console.log(`[ChromeExtManager] Checking loaded extension: key=${key}, ext.id=${ext.id}, ext.name=${ext.name}`);
      }
      return;
    }

    try {
      const browserSession = this.getBrowserSession();
      
      console.log(`[ChromeExtManager] Removing extension ${electronExt.name} (${electronExt.id}) from session`);
      
      // Use the new extensions API if available, fallback to deprecated API
      if (browserSession.extensions && typeof browserSession.extensions.removeExtension === 'function') {
        await browserSession.extensions.removeExtension(electronExt.id);
        console.log(`[ChromeExtManager] Successfully removed via extensions.removeExtension`);
      } else {
        // Fallback to deprecated API for older Electron versions
        await (browserSession as any).removeExtension(electronExt.id);
        console.log(`[ChromeExtManager] Successfully removed via deprecated removeExtension`);
      }
      
      // Unregister manifest from Chrome API system
      try {
        const { unregisterExtensionManifest } = require('./chrome-api-injection');
        unregisterExtensionManifest(electronExt.id);
      } catch (e) {
        // Ignore
      }
      
      this.loadedElectronExtensions.delete(extensionId);
      
      const ext = this.extensions.get(extensionId);
      if (ext) {
        ext.loaded = false;
      }
      
      console.log(`[ChromeExtManager] Unloaded: ${extensionId} from session: ${this.BROWSER_SESSION_PARTITION}`);
    } catch (error: any) {
      console.error(`[ChromeExtManager] Failed to unload ${extensionId}:`, error.message, error.stack);
    }
  }

  /**
   * Grant permissions for an extension
   */
  async grantPermissions(extensionId: string): Promise<boolean> {
    const found = this.findExtension(extensionId);
    if (!found) {
      console.error(`[ChromeExtManager] Extension not found: ${extensionId}`);
      return false;
    }
    
    const { ext, internalId } = found;

    ext.permissionsGranted = true;
    this.saveExtensionToDb(ext);

    // If extension is meant to be enabled, load it now
    if (ext.enabled) {
      try {
        await this.loadExtensionIntoSession(internalId);
        this.notifyExtensionStateChange(ext);
      } catch (error: any) {
        console.error(`[ChromeExtManager] Failed to load after permission grant:`, error.message);
        return false;
      }
    }

    return true;
  }

  /**
   * Deny permissions for an extension (remove it)
   */
  async denyPermissions(extensionId: string): Promise<void> {
    await this.uninstallExtension(extensionId);
  }

  /**
   * Enable an extension
   */
  async enableExtension(extensionId: string): Promise<boolean> {
    const found = this.findExtension(extensionId);
    if (!found) {
      console.error(`[ChromeExtManager] Extension not found: ${extensionId}`);
      return false;
    }
    
    const { ext, internalId } = found;

    if (!ext.permissionsGranted) {
      console.error(`[ChromeExtManager] Permissions not granted for: ${ext.name}`);
      return false;
    }

    ext.enabled = true;
    ext.updatedAt = new Date().toISOString();
    this.saveExtensionToDb(ext);

    if (!ext.loaded) {
      try {
        await this.loadExtensionIntoSession(internalId);
      } catch (error: any) {
        console.error(`[ChromeExtManager] Failed to enable ${ext.name}:`, error.message);
        ext.enabled = false;
        this.saveExtensionToDb(ext);
        return false;
      }
    }

    this.notifyExtensionStateChange(ext);
    return true;
  }

  /**
   * Disable an extension
   */
  async disableExtension(extensionId: string): Promise<boolean> {
    const found = this.findExtension(extensionId);
    if (!found) {
      console.error(`[ChromeExtManager] Extension not found: ${extensionId}`);
      return false;
    }
    
    const { ext, internalId } = found;

    console.log(`[ChromeExtManager] Disabling extension: ${ext.name} (${internalId}), currently loaded: ${ext.loaded}`);

    ext.enabled = false;
    ext.updatedAt = new Date().toISOString();
    this.saveExtensionToDb(ext);

    if (ext.loaded) {
      await this.unloadExtensionFromSession(internalId);
      
      // Notify renderer to reload pages to clear injected content
      // Extensions inject CSS/scripts into pages that persist even after unloading
      if (this.mainWindow) {
        this.mainWindow.webContents.send('chrome-extension-reload-required', {
          extensionId: ext.id,
          extensionName: ext.name,
          action: 'disabled'
        });
        console.log(`[ChromeExtManager] Sent reload-required notification for ${ext.name}`);
      }
    }

    this.notifyExtensionStateChange(ext);
    console.log(`[ChromeExtManager] Extension disabled: ${ext.name}`);
    return true;
  }

  /**
   * Toggle extension enabled state
   */
  async toggleExtension(extensionId: string): Promise<boolean> {
    const found = this.findExtension(extensionId);
    if (!found) return false;

    if (found.ext.enabled) {
      return await this.disableExtension(extensionId);
    } else {
      return await this.enableExtension(extensionId);
    }
  }

  /**
   * Set quick toggle state
   */
  setQuickToggle(extensionId: string, enabled: boolean): boolean {
    const found = this.findExtension(extensionId);
    if (!found) return false;

    const { ext } = found;
    ext.quickToggle = enabled;
    ext.updatedAt = new Date().toISOString();
    this.saveExtensionToDb(ext);

    this.notifyExtensionStateChange(ext);
    return true;
  }

  /**
   * Uninstall an extension
   */
  async uninstallExtension(extensionId: string): Promise<boolean> {
    const found = this.findExtension(extensionId);
    if (!found) {
      console.error(`[ChromeExtManager] Extension not found: ${extensionId}`);
      return false;
    }
    
    const { ext, internalId } = found;

    // Unload from session
    if (ext.loaded) {
      await this.unloadExtensionFromSession(internalId);
    }

    // Remove files
    crxParser.removeExtension(internalId);

    // Remove from database
    this.db.run(`DELETE FROM chrome_extensions WHERE id = ?`, [internalId]);

    // Remove from memory
    this.extensions.delete(internalId);

    console.log(`[ChromeExtManager] Uninstalled: ${ext.name}`);
    return true;
  }

  /**
   * Check for extension updates
   */
  async checkForUpdates(): Promise<Array<{ extensionId: string; currentVersion: string; newVersion: string }>> {
    const updates: Array<{ extensionId: string; currentVersion: string; newVersion: string }> = [];

    for (const ext of this.extensions.values()) {
      if (ext.source !== 'webstore' || !ext.webStoreId) continue;

      try {
        const webStoreInfo = await webStoreApi.getExtensionDetails(ext.webStoreId);
        if (webStoreInfo && webStoreInfo.version !== ext.version) {
          updates.push({
            extensionId: ext.id,
            currentVersion: ext.version,
            newVersion: webStoreInfo.version,
          });
        }
      } catch (error: any) {
        console.warn(`[ChromeExtManager] Update check failed for ${ext.name}:`, error.message);
      }
    }

    return updates;
  }

  /**
   * Update an extension
   */
  async updateExtension(
    extensionId: string,
    onProgress?: (progress: DownloadProgress) => void
  ): Promise<ExtensionInstallResult> {
    const ext = this.extensions.get(extensionId);
    if (!ext || !ext.webStoreId) {
      return { success: false, error: 'Extension not found or not from Web Store' };
    }

    // Disable and unload current version
    const wasEnabled = ext.enabled;
    if (ext.loaded) {
      await this.unloadExtensionFromSession(extensionId);
    }

    try {
      // Download and extract new version
      const parseResult = await crxParser.downloadAndInstall(ext.webStoreId, onProgress);
      
      if (!parseResult.success) {
        // Try to restore old version
        if (wasEnabled) {
          await this.loadExtensionIntoSession(extensionId);
        }
        return { success: false, error: parseResult.error };
      }

      // Update extension state
      ext.version = parseResult.manifest.version;
      ext.localPath = parseResult.extractedPath;
      ext.updatedAt = new Date().toISOString();
      
      if (parseResult.iconPath) {
        ext.iconPath = parseResult.iconPath;
        try {
          ext.iconBase64 = fs.readFileSync(parseResult.iconPath).toString('base64');
        } catch (e) {
          // Ignore
        }
      }

      this.saveExtensionToDb(ext);

      // Reload if was enabled
      if (wasEnabled) {
        await this.loadExtensionIntoSession(extensionId);
        ext.enabled = true;
      }

      return { success: true, extension: ext };

    } catch (error: any) {
      console.error(`[ChromeExtManager] Update failed:`, error);
      
      // Try to restore old version
      if (wasEnabled) {
        try {
          await this.loadExtensionIntoSession(extensionId);
        } catch (e) {
          // Ignore restore failure
        }
      }

      return { success: false, error: error.message };
    }
  }

  /**
   * Get all installed extensions
   */
  getExtensions(): ChromeExtensionState[] {
    return Array.from(this.extensions.values());
  }

  /**
   * Get extension by ID (internal ID or webStoreId)
   */
  getExtension(extensionId: string): ChromeExtensionState | null {
    // Try direct lookup first
    const direct = this.extensions.get(extensionId);
    if (direct) return direct;
    
    // Try finding by webStoreId
    for (const ext of this.extensions.values()) {
      if (ext.webStoreId === extensionId) {
        return ext;
      }
    }
    
    return null;
  }
  
  /**
   * Find extension and return both the state and internal ID
   */
  private findExtension(extensionId: string): { ext: ChromeExtensionState; internalId: string } | null {
    // Try direct lookup first
    const direct = this.extensions.get(extensionId);
    if (direct) return { ext: direct, internalId: extensionId };
    
    // Try finding by webStoreId
    for (const [id, ext] of this.extensions.entries()) {
      if (ext.webStoreId === extensionId) {
        return { ext, internalId: id };
      }
    }
    
    return null;
  }

  /**
   * Get extensions with quick toggle enabled
   */
  getQuickToggleExtensions(): ChromeExtensionState[] {
    return Array.from(this.extensions.values()).filter(ext => ext.quickToggle);
  }

  /**
   * Get enabled extensions
   */
  getEnabledExtensions(): ChromeExtensionState[] {
    return Array.from(this.extensions.values()).filter(ext => ext.enabled);
  }

  /**
   * Get permission descriptions for display
   */
  getPermissionDescriptions(permissions: string[]): Array<{ permission: string; description: string }> {
    return permissions.map(perm => ({
      permission: perm,
      description: PERMISSION_DESCRIPTIONS[perm] || 
                   (perm.includes('://') ? `Access ${perm.replace(/\*/g, 'websites matching pattern')}` : perm),
    }));
  }

  /**
   * Open extension popup
   */
  async openPopup(extensionId: string, anchorBounds?: { x: number; y: number; width: number; height: number }): Promise<void> {
    const found = this.findExtension(extensionId);
    if (!found) {
      console.error(`[ChromeExtManager] Extension not found for popup: ${extensionId}`);
      return;
    }
    
    const { ext, internalId } = found;
    
    if (!ext.hasPopup) {
      console.error(`[ChromeExtManager] Extension has no popup: ${ext.name}`);
      return;
    }
    
    if (!ext.loaded) {
      console.error(`[ChromeExtManager] Extension not loaded (grant permissions first): ${ext.name}`);
      return;
    }

    const manifest = crxParser.getManifest(internalId);
    if (!manifest) {
      console.error(`[ChromeExtManager] No manifest found for popup: ${internalId}`);
      return;
    }

    const popupPath = manifest.action?.default_popup ||
                      manifest.browser_action?.default_popup ||
                      manifest.page_action?.default_popup;
    
    if (!popupPath) {
      console.error(`[ChromeExtManager] No popup path in manifest for: ${ext.name}`);
      return;
    }

    const electronExt = this.loadedElectronExtensions.get(internalId);
    if (!electronExt) {
      console.error(`[ChromeExtManager] Extension not in Electron session for popup: ${internalId}`);
      return;
    }

    const popupUrl = `chrome-extension://${electronExt.id}/${popupPath}`;
    console.log(`[ChromeExtManager] Opening popup: ${popupUrl}`);

    // Create popup window - must use same session as BrowserViews for extension to work
    const popup = new BrowserWindow({
      width: 400,
      height: 600,
      frame: false,
      resizable: true,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      x: anchorBounds ? anchorBounds.x : undefined,
      y: anchorBounds ? anchorBounds.y + anchorBounds.height : undefined,
      webPreferences: {
        session: this.getBrowserSession(),
        nodeIntegration: false,
        contextIsolation: false, // Extensions often need this for their scripts
        webSecurity: true,
        sandbox: false,
      },
    });

    popup.once('ready-to-show', () => {
      popup.show();
    });

    popup.on('blur', () => {
      popup.close();
    });

    try {
      await popup.loadURL(popupUrl);
    } catch (error) {
      console.error(`[ChromeExtManager] Failed to load popup:`, error);
      popup.close();
    }
  }

  /**
   * Open extension options page
   */
  async openOptions(extensionId: string): Promise<void> {
    const found = this.findExtension(extensionId);
    if (!found) {
      console.error(`[ChromeExtManager] Extension not found for options: ${extensionId}`);
      return;
    }
    
    const { ext, internalId } = found;
    
    if (!ext.hasOptions) {
      console.error(`[ChromeExtManager] Extension has no options page: ${ext.name}`);
      return;
    }
    
    if (!ext.loaded) {
      console.error(`[ChromeExtManager] Extension not loaded (grant permissions first): ${ext.name}`);
      return;
    }

    const manifest = crxParser.getManifest(internalId);
    if (!manifest) {
      console.error(`[ChromeExtManager] No manifest found for: ${internalId}`);
      return;
    }

    const optionsPath = manifest.options_ui?.page || manifest.options_page;
    if (!optionsPath) {
      console.error(`[ChromeExtManager] No options path in manifest for: ${ext.name}`);
      return;
    }

    const electronExt = this.loadedElectronExtensions.get(internalId);
    if (!electronExt) {
      console.error(`[ChromeExtManager] Extension not in Electron session: ${internalId}`);
      return;
    }

    const optionsUrl = `chrome-extension://${electronExt.id}/${optionsPath}`;
    console.log(`[ChromeExtManager] Opening options: ${optionsUrl}`);

    // Open in new window - must use same session as BrowserViews for extension to work
    const optionsWindow = new BrowserWindow({
      width: 900,
      height: 700,
      title: `${ext.name} - Options`,
      webPreferences: {
        session: this.getBrowserSession(),
        nodeIntegration: false,
        contextIsolation: false, // Extensions often need this for their scripts
        webSecurity: true,
        allowRunningInsecureContent: false,
        // Enable extension APIs
        sandbox: false,
      },
    });

    // Show window when ready to avoid white flash
    optionsWindow.once('ready-to-show', () => {
      optionsWindow.show();
    });

    try {
      await optionsWindow.loadURL(optionsUrl);
    } catch (error) {
      console.error(`[ChromeExtManager] Failed to load options page:`, error);
      optionsWindow.close();
    }
  }

  /**
   * Notify renderer of extension state change
   */
  private notifyExtensionStateChange(ext: ChromeExtensionState): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send('chrome-extension-updated', ext);
    }
  }

  /**
   * Get Web Store categories
   */
  getCategories(): typeof WEBSTORE_CATEGORIES {
    return WEBSTORE_CATEGORIES;
  }

  /**
   * Search Web Store
   */
  async searchWebStore(query: string): Promise<WebStoreExtension[]> {
    const result = await webStoreApi.searchExtensions(query);
    return result.extensions;
  }

  /**
   * Get popular extensions from Web Store
   */
  async getPopularExtensions(): Promise<WebStoreExtension[]> {
    return await webStoreApi.getPopularExtensions();
  }

  /**
   * Get extension details from Web Store
   */
  async getWebStoreDetails(extensionId: string): Promise<WebStoreExtension | null> {
    return await webStoreApi.getExtensionDetails(extensionId);
  }

  /**
   * Open file dialog to select unpacked extension
   */
  async selectUnpackedExtension(): Promise<string | null> {
    const result = await dialog.showOpenDialog({
      title: 'Select Extension Directory',
      properties: ['openDirectory'],
      message: 'Select the folder containing the unpacked extension (must have manifest.json)',
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    return result.filePaths[0];
  }
}

// Singleton instance
let chromeExtensionManager: ChromeExtensionManager | null = null;

export function initChromeExtensionManager(db: DatabaseService): ChromeExtensionManager {
  if (!chromeExtensionManager) {
    chromeExtensionManager = new ChromeExtensionManager(db);
  }
  return chromeExtensionManager;
}

export function getChromeExtensionManager(): ChromeExtensionManager | null {
  return chromeExtensionManager;
}

