import { 
  app, 
  BrowserWindow, 
  BrowserView, 
  ipcMain, 
  session, 
  shell, 
  dialog, 
  nativeTheme,
  Menu,
  MenuItem,
  globalShortcut,
  clipboard,
  DownloadItem
} from 'electron';
import * as path from 'path';

// ============= PERFORMANCE OPTIMIZATIONS =============
// GPU acceleration - use hardware for rendering
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('enable-hardware-overlays', 'single-fullscreen,single-on-top,underlay');
app.commandLine.appendSwitch('enable-accelerated-2d-canvas');

// Memory and V8 optimizations - aggressive CPU saving
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=2048 --optimize-for-size --gc-interval=200 --expose-gc');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

// Disable CPU-intensive features
app.commandLine.appendSwitch('disable-smooth-scrolling');
app.commandLine.appendSwitch('disable-features', 'OutOfBlinkCors,TranslateUI,AutofillServerCommunication,MediaRouter,SpareRendererForSitePerProcess');
app.commandLine.appendSwitch('disable-hang-monitor');
app.commandLine.appendSwitch('disable-ipc-flooding-protection');
app.commandLine.appendSwitch('disable-component-update'); // Don't check for component updates
app.commandLine.appendSwitch('disable-domain-reliability'); // Don't send domain reliability data
app.commandLine.appendSwitch('disable-client-side-phishing-detection'); // Reduces CPU
app.commandLine.appendSwitch('disable-sync'); // Disable built-in sync features
app.commandLine.appendSwitch('disable-breakpad'); // Disable crash reporting (saves CPU)

// Reduce process count - critical for CPU reduction
app.commandLine.appendSwitch('renderer-process-limit', '4'); // Limit renderer processes
app.commandLine.appendSwitch('disable-site-isolation-trials'); // Fewer processes

// Reduce animation/paint overhead
app.commandLine.appendSwitch('animation-frame-rate', '30');
app.commandLine.appendSwitch('disable-gpu-vsync'); // Reduce vsync overhead

// Additional macOS-specific optimizations
if (process.platform === 'darwin') {
  app.commandLine.appendSwitch('enable-features', 'Metal'); // Use Metal API for better macOS perf
  app.commandLine.appendSwitch('use-angle', 'metal'); // Use Metal for ANGLE
}
import * as fs from 'fs';
import { DatabaseService } from './services/database';
import { AIService } from './services/ai-service';
import { BrowserImportService } from './services/browser-import';
import { PrivacyService } from './services/privacy';
import { SessionManager } from './services/session-manager';
import { ProfileManager } from './services/profile-manager';
import { TabManager, Tab } from './services/tab-manager';
import { DownloadManager } from './services/download-manager';
import { PasswordManager } from './services/password-manager';
import { AlbumService } from './services/album-service';
import { ExtensionService } from './services/extension-service';
import { 
  initChromeExtensionManager, 
  getChromeExtensionManager, 
  ChromeExtensionManager,
  ChromeExtensionState,
  DownloadProgress 
} from './services/chrome-extensions';
import { FocusLockService } from './services/focus-lock-service';
import { ConcentrationTracker } from './services/concentration-tracker';
import { getResearchService } from './services/research-service';
import { TabAlbumService } from './services/tab-album-service';
import { syncService } from './services/sync-service';
import { getSidService, SidPopup } from './services/sid-service';

let mainWindow: BrowserWindow | null = null;
let db: DatabaseService;
let concentrationTracker: ConcentrationTracker;
let aiService: AIService;
let browserImport: BrowserImportService;
let albumService: AlbumService;
let extensionService: ExtensionService;
let chromeExtensionManager: ChromeExtensionManager;
let privacyService: PrivacyService;
let sessionManager: SessionManager;
let profileManager: ProfileManager;
let tabManager: TabManager;
let downloadManager: DownloadManager;
let passwordManager: PasswordManager;
let focusLockService: FocusLockService;
let tabAlbumService: TabAlbumService;

// Use app.isPackaged as the primary check - it's more reliable than NODE_ENV
const isDev = !app.isPackaged;

// Store window -> tabManager mapping for proper IPC routing
const browserWindows: Map<number, BrowserWindow> = new Map();
const windowTabManagers: Map<number, TabManager> = new Map();

function getTabManagerForEvent(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): TabManager {
  const webContents = event.sender;
  const win = BrowserWindow.fromWebContents(webContents);
  if (win && windowTabManagers.has(win.id)) {
    return windowTabManagers.get(win.id)!;
  }
  // Fallback to main window's tab manager
  return tabManager;
}

// Store window -> session mapping for multi-window session support
const windowSessions: Map<number, string | null> = new Map();

function createNewBrowserWindow(url?: string, options?: { 
  inheritSession?: boolean; 
  newSession?: { goal: string; context?: string } 
}): BrowserWindow {
  const offset = browserWindows.size * 30;
  
  const newWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    x: 50 + offset,
    y: 50 + offset,
    minWidth: 1000,
    minHeight: 700,
    frame: false, // Completely frameless - no traffic lights
    backgroundColor: '#0a0a0f',
    show: false, // Don't show until ready to prevent flash
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      webviewTag: true,
      sandbox: false,
      devTools: isDev,
      // CPU-saving optimizations
      backgroundThrottling: true, // Throttle background tabs to save CPU
      enableBlinkFeatures: 'OverlayScrollbars',
      webgl: true,
      spellcheck: false,
      enableWebSQL: false,
      v8CacheOptions: 'bypassHeatCheck', // Faster V8 cache
      autoplayPolicy: 'user-gesture-required', // Don't autoplay media
    },
  });
  
  // Show window when ready to prevent white flash and improve perceived performance
  newWindow.once('ready-to-show', () => {
    newWindow.show();
  });

  browserWindows.set(newWindow.id, newWindow);

  if (isDev) {
    newWindow.loadURL('http://localhost:5173');
  } else {
    newWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  // Create tab manager for this window (each window needs its own tab manager)
  // Skip initial tab - we'll create it after the renderer loads
  // Pass all services including passwordManager and extensionService
  const windowTabManager = new TabManager(newWindow, db, aiService, sessionManager, passwordManager, extensionService, true);
  windowTabManagers.set(newWindow.id, windowTabManager);
  
  // Set up tab sync callback for cloud sync
  windowTabManager.setTabSyncCallback((action, tab) => {
    if (!syncService.isOnline()) return;
    
    if (action === 'created' && tab.url) {
      syncService.trackTabCreated({
        id: tab.id,
        url: tab.url,
        title: tab.title,
        favicon: tab.favicon,
      });
    } else if (action === 'closed') {
      syncService.trackTabClosed(tab.id);
    } else if (action === 'updated' && tab.url) {
      syncService.trackTabUpdated(tab.id, {
        url: tab.url,
        title: tab.title,
      });
    }
  });

  // Session handling for new window
  if (options?.newSession) {
    // Create a new session for this window
    const newSession = sessionManager.createSession(
      options.newSession.goal,
      options.newSession.context || '',
      []
    );
    windowTabManager.setCurrentSession(newSession);
    windowSessions.set(newWindow.id, newSession.id);
    
    // Notify the new window about its session
    newWindow.webContents.once('did-finish-load', () => {
      setTimeout(() => {
        newWindow.webContents.send('window-session-set', newSession);
      }, 200);
    });
  } else if (options?.inheritSession !== false) {
    // Inherit current session from main window (default behavior)
    const currentSession = sessionManager.getCurrentSession();
    if (currentSession) {
      windowTabManager.setCurrentSession(currentSession);
      windowSessions.set(newWindow.id, currentSession.id);
    }
  } else {
    // No session for this window (browsing mode)
    windowSessions.set(newWindow.id, null);
  }

  // Handle window ready and tab creation
  newWindow.webContents.once('did-finish-load', () => {
    // Small delay to ensure React app is initialized
    setTimeout(() => {
      if (url) {
        // Create tab with the URL
        windowTabManager.createTab(url);
      } else {
        // Create default empty tab
        windowTabManager.createTab();
      }
    }, 100);
  });

  // Handle fullscreen changes for this window
  newWindow.on('enter-full-screen', () => {
    newWindow.webContents.send('fullscreen-changed', true);
  });
  newWindow.on('leave-full-screen', () => {
    newWindow.webContents.send('fullscreen-changed', false);
  });

  newWindow.on('closed', () => {
    browserWindows.delete(newWindow.id);
    windowTabManagers.delete(newWindow.id);
    windowSessions.delete(newWindow.id);
  });

  // Notify all windows about window list change
  notifyWindowsChanged();

  return newWindow;
}

function notifyWindowsChanged(): void {
  const windowsList = Array.from(browserWindows.entries()).map(([id, win]) => ({
    id,
    title: win.getTitle(),
    isFocused: win.isFocused(),
    isMinimized: win.isMinimized(),
    sessionId: windowSessions.get(id) || null,
    isMain: id === mainWindow?.id,
  }));

  browserWindows.forEach(win => {
    if (!win.isDestroyed()) {
      win.webContents.send('windows-list-updated', windowsList);
    }
  });
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 700,
    frame: false, // Completely frameless - no traffic lights
    backgroundColor: '#0a0a0f',
    show: false, // Don't show until ready to prevent flash
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      webviewTag: true,
      sandbox: false,
      devTools: isDev,
      // CPU-saving optimizations
      backgroundThrottling: true, // Throttle background tabs to save CPU
      enableBlinkFeatures: 'OverlayScrollbars',
      webgl: true,
      spellcheck: false,
      enableWebSQL: false,
      v8CacheOptions: 'bypassHeatCheck', // Faster V8 cache
      autoplayPolicy: 'user-gesture-required', // Don't autoplay media
    },
  });
  
  // Show window when ready to prevent white flash and improve perceived performance
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  // Initialize password manager first
  passwordManager = new PasswordManager(mainWindow, db);

  // Initialize album service
  albumService = new AlbumService(db, aiService);
  
  // Initialize tab album service (for tab grouping)
  tabAlbumService = new TabAlbumService(db);
  
  // Set up album sync callbacks
  tabAlbumService.on('album-created', (album) => {
    if (syncService.isOnline()) {
      syncService.trackAlbumCreated({
        id: album.id,
        name: album.name,
        color: album.color,
      });
    }
  });
  
  tabAlbumService.on('album-updated', ({ id, updates }) => {
    if (syncService.isOnline()) {
      syncService.trackAlbumUpdated(id, updates);
    }
  });
  
  tabAlbumService.on('album-deleted', (albumId) => {
    if (syncService.isOnline()) {
      syncService.trackAlbumDeleted(albumId);
    }
  });
  
  // Initialize extension service (built-in extensions)
  extensionService = new ExtensionService(db);

  // Initialize Chrome extension manager (Web Store extensions)
  chromeExtensionManager = initChromeExtensionManager(db);
  chromeExtensionManager.setMainWindow(mainWindow);
  chromeExtensionManager.initialize().catch(err => {
    console.error('[Main] Failed to initialize Chrome extension manager:', err);
  });

  // Initialize focus lock service
  focusLockService = new FocusLockService();
  focusLockService.setMainWindow(mainWindow);

  // Initialize concentration tracker
  concentrationTracker = new ConcentrationTracker(db);

  // Initialize tab manager with password manager and extension service
  tabManager = new TabManager(mainWindow, db, aiService, sessionManager, passwordManager, extensionService);
  tabManager.setAlbumService(albumService);
  
  // Set up tab sync callback for cloud sync
  tabManager.setTabSyncCallback((action, tab) => {
    if (!syncService.isOnline()) return;
    
    if (action === 'created' && tab.url) {
      syncService.trackTabCreated({
        id: tab.id,
        url: tab.url,
        title: tab.title,
        favicon: tab.favicon,
      });
    } else if (action === 'closed') {
      syncService.trackTabClosed(tab.id);
    } else if (action === 'updated' && tab.url) {
      syncService.trackTabUpdated(tab.id, {
        url: tab.url,
        title: tab.title,
      });
    }
  });
  
  // Set up history sync callback for cloud sync
  tabManager.setHistorySyncCallback((entry) => {
    if (!syncService.isOnline()) return;
    syncService.trackHistoryEntry(entry);
  });
  
  // Set up local tabs provider for initial sync merge
  // This allows existing tabs to be synced when user logs in
  syncService.setLocalTabsProvider(() => {
    const allLocalTabs: Array<{ id: string; url: string; title: string; favicon?: string }> = [];
    
    // Get tabs from all windows
    for (const [, winTabManager] of windowTabManagers) {
      const tabs = winTabManager.getTabs();
      for (const tab of tabs) {
        if (tab.url && !tab.url.startsWith('lockin://')) {
          allLocalTabs.push({
            id: tab.id,
            url: tab.url,
            title: tab.title,
            favicon: tab.favicon,
          });
        }
      }
    }
    
    console.log('[Main] Local tabs provider returning', allLocalTabs.length, 'tabs');
    return allLocalTabs;
  });
  
  // Register main window's tab manager for IPC routing
  browserWindows.set(mainWindow.id, mainWindow);
  windowTabManagers.set(mainWindow.id, tabManager);

  // Initialize download manager
  downloadManager = new DownloadManager(mainWindow, db);
  
  // Set up multi-window broadcast for downloads
  downloadManager.setWindowsGetter(() => Array.from(browserWindows.values()));

  // Set Content Security Policy to fix security warning
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: https: http:; " +
          "script-src 'self' 'unsafe-inline' 'unsafe-eval' https: http:; " +
          "style-src 'self' 'unsafe-inline' https: http:; " +
          "img-src 'self' data: blob: https: http:; " +
          "font-src 'self' data: https: http:; " +
          "connect-src 'self' https: http: wss: ws:; " +
          "media-src 'self' blob: https: http:; " +
          "frame-src 'self' https: http:;"
        ]
      }
    });
  });

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
    // mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Handle window resize
  mainWindow.on('resize', () => {
    tabManager.updateAllViewBounds();
  });

  // Handle fullscreen changes
  mainWindow.on('enter-full-screen', () => {
    mainWindow?.webContents.send('fullscreen-changed', true);
  });
  mainWindow.on('leave-full-screen', () => {
    mainWindow?.webContents.send('fullscreen-changed', false);
  });

  // Setup context menu
  setupContextMenu();

  // Register keyboard shortcuts
  registerShortcuts();
}

function setupContextMenu(): void {
  if (!mainWindow) return;

  mainWindow.webContents.on('context-menu', (event, params) => {
    const menu = new Menu();
    const activeTab = tabManager.getActiveTab();
    const activeTabId = activeTab?.id;

    if (params.linkURL) {
      menu.append(new MenuItem({
        label: 'Open Link in New Tab',
        click: () => tabManager.createTab(params.linkURL, undefined, activeTabId),
      }));
      menu.append(new MenuItem({
        label: 'Copy Link Address',
        click: () => clipboard.writeText(params.linkURL),
      }));
      menu.append(new MenuItem({ type: 'separator' }));
    }

    if (params.selectionText) {
      menu.append(new MenuItem({
        label: 'Copy',
        click: () => clipboard.writeText(params.selectionText),
      }));
      menu.append(new MenuItem({
        label: 'Search Google for "' + params.selectionText.substring(0, 20) + '..."',
        click: () => tabManager.createTab(`https://www.google.com/search?q=${encodeURIComponent(params.selectionText)}`, undefined, activeTabId),
      }));
      
      // Add to Album submenu
      const albums = albumService.getAlbums();
      // Debug log removed for production
      const pageUrl = activeTab?.url || '';
      const pageTitle = activeTab?.title || '';
      
      if (albums.length > 0) {
        const albumSubmenu = new Menu();
        albums.forEach(album => {
          albumSubmenu.append(new MenuItem({
            label: `${album.icon} ${album.name}`,
            click: async () => {
              // For calendar albums, send to renderer to show event modal
              if (album.type === 'calendar') {
                mainWindow?.webContents.send('show-album-picker', { 
                  selectedText: params.selectionText, 
                  sourceUrl: pageUrl, 
                  sourceTitle: pageTitle,
                  targetAlbumId: album.id
                });
              } else {
                await albumService.addItem(album.id, params.selectionText, pageUrl, pageTitle);
                mainWindow?.webContents.send('album-item-added', { albumId: album.id, albumName: album.name });
              }
            },
          }));
        });
        albumSubmenu.append(new MenuItem({ type: 'separator' }));
        albumSubmenu.append(new MenuItem({
          label: '➕ Create New Album...',
          click: () => mainWindow?.webContents.send('show-create-album', { selectedText: params.selectionText }),
        }));
        
        menu.append(new MenuItem({
          label: '📚 Add to Album',
          submenu: albumSubmenu,
        }));
      } else {
        menu.append(new MenuItem({
          label: '📚 Add to Album',
          click: () => mainWindow?.webContents.send('show-create-album', { selectedText: params.selectionText }),
        }));
      }
      
      menu.append(new MenuItem({ type: 'separator' }));
    }

    if (params.mediaType === 'image') {
      menu.append(new MenuItem({
        label: 'Save Image As...',
        click: async () => {
          const result = await dialog.showSaveDialog(mainWindow!, {
            defaultPath: 'image.png',
          });
          if (result.filePath) {
            // Download image
            const response = await fetch(params.srcURL);
            const buffer = await response.arrayBuffer();
            fs.writeFileSync(result.filePath, Buffer.from(buffer));
          }
        },
      }));
      menu.append(new MenuItem({
        label: 'Copy Image Address',
        click: () => clipboard.writeText(params.srcURL),
      }));
      menu.append(new MenuItem({ type: 'separator' }));
    }

    menu.append(new MenuItem({
      label: 'Back',
      enabled: tabManager.canGoBack(),
      click: () => tabManager.goBack(),
    }));
    menu.append(new MenuItem({
      label: 'Forward',
      enabled: tabManager.canGoForward(),
      click: () => tabManager.goForward(),
    }));
    menu.append(new MenuItem({
      label: 'Reload',
      click: () => tabManager.reload(),
    }));
    menu.append(new MenuItem({ type: 'separator' }));
    menu.append(new MenuItem({
      label: 'View Page Source',
      click: () => {
        const url = tabManager.getCurrentUrl();
        if (url) tabManager.createTab('view-source:' + url, undefined, activeTabId);
      },
    }));
    // Only show Inspect Element in development
    if (isDev) {
    menu.append(new MenuItem({
      label: 'Inspect Element',
      click: () => tabManager.openDevTools(),
    }));
    }

    menu.popup();
  });
}

function registerShortcuts(): void {
  if (!mainWindow) return;

  mainWindow.webContents.on('before-input-event', (event, input) => {
    // Only handle shortcuts with modifiers (Ctrl/Cmd, Alt) or function keys
    const hasModifier = input.control || input.meta || input.alt;
    const isFunctionKey = input.key.startsWith('F') && input.key.length <= 3 && !isNaN(parseInt(input.key.slice(1)));
    const isEscape = input.key === 'Escape';
    
    if (!hasModifier && !isFunctionKey && !isEscape) {
      return; // Let normal typing through
    }

    const ctrl = input.control || input.meta;
    const shift = input.shift;
    const alt = input.alt;
    const key = input.key.toLowerCase();

    // Define shortcuts with exact matching
    if (ctrl && !shift && !alt) {
      switch (key) {
        case 't': {
          // Place new tab after current active tab
          const currentTab = tabManager.getActiveTab();
          tabManager.createTab(undefined, undefined, currentTab?.id);
          event.preventDefault();
          break;
        }
        case 'w': tabManager.closeCurrentTab(); event.preventDefault(); break;
        case 'r': tabManager.reload(); event.preventDefault(); break;
        case 'l': mainWindow?.webContents.send('focus-url-bar'); event.preventDefault(); break;
        case 'f': mainWindow?.webContents.send('open-find'); event.preventDefault(); break;
        case 'd': mainWindow?.webContents.send('add-bookmark'); event.preventDefault(); break;
        case 'h': mainWindow?.webContents.send('open-history'); event.preventDefault(); break;
        case 'j': mainWindow?.webContents.send('open-downloads'); event.preventDefault(); break;
        case '=': case '+': tabManager.zoomIn(); event.preventDefault(); break;
        case '-': tabManager.zoomOut(); event.preventDefault(); break;
        case '0': tabManager.resetZoom(); event.preventDefault(); break;
        case 'tab': tabManager.nextTab(); event.preventDefault(); break;
      }
    } else if (ctrl && shift && !alt) {
      switch (key) {
        case 'tab': tabManager.previousTab(); event.preventDefault(); break;
        case 'b': mainWindow?.webContents.send('toggle-bookmarks'); event.preventDefault(); break;
        case 'i': if (isDev) { tabManager.openDevTools(); event.preventDefault(); } break;
      }
    } else if (alt && !ctrl && !shift) {
      switch (key) {
        case 'arrowleft': tabManager.goBack(); event.preventDefault(); break;
        case 'arrowright': tabManager.goForward(); event.preventDefault(); break;
      }
    } else if (isFunctionKey) {
      switch (input.key) {
        case 'F5': tabManager.reload(); event.preventDefault(); break;
        case 'F12': if (isDev) { tabManager.openDevTools(); event.preventDefault(); } break;
      }
    } else if (isEscape) {
      mainWindow?.webContents.send('close-modals');
      event.preventDefault();
    }
  });
}

async function initServices(): Promise<void> {
  db = new DatabaseService();
  await db.initialize();

  aiService = new AIService();
  
  // Load saved API key
  const savedKey = db.getSetting('openai_key');
  if (savedKey) {
    aiService.setApiKey(savedKey);
  }

  browserImport = new BrowserImportService();
  privacyService = new PrivacyService(db);
  sessionManager = new SessionManager(db);
  profileManager = new ProfileManager(db);
  
  // Set up session sync callbacks
  sessionManager.on('session-started', (session) => {
    if (syncService.isOnline()) {
      syncService.trackSessionStarted({
        id: session.id,
        goal: session.goal,
        status: 'active',
        start_time: session.startedAt.toISOString(),
        duration_seconds: 0,
      });
    }
  });
  
  sessionManager.on('session-ended', (sessionId: string) => {
    if (syncService.isOnline()) {
      syncService.trackSessionEnded(sessionId);
    }
  });

  // Listen for session pause/resume events and broadcast to all windows
  sessionManager.on('session-paused', (sessionId: string) => {
    BrowserWindow.getAllWindows().forEach((win) => {
      if (!win.isDestroyed()) {
        win.webContents.send('session-paused', sessionId);
      }
    });
  });

  sessionManager.on('session-resumed', (sessionId: string) => {
    BrowserWindow.getAllWindows().forEach((win) => {
      if (!win.isDestroyed()) {
        win.webContents.send('session-resumed', sessionId);
      }
    });
  });

  sessionManager.on('session-recovered', (session: any) => {
    console.log('[Main] Session recovered from crash:', session?.id);
    BrowserWindow.getAllWindows().forEach((win) => {
      if (!win.isDestroyed()) {
        win.webContents.send('session-recovered', session);
      }
    });
  });

  sessionManager.on('break-reminder', () => {
    BrowserWindow.getAllWindows().forEach((win) => {
      if (!win.isDestroyed()) {
        win.webContents.send('break-reminder');
      }
    });
  });
  
  // Initialize sync service auth persistence
  syncService.initializeAuthPersistence();
  
  // Try to restore auth from previous session
  try {
    const authRestored = await syncService.restoreAuth();
    if (authRestored) {
      console.log('[Main] Auth restored, attempting to reconnect to sync service...');
      // Connect immediately since we have valid auth
      syncService.connect().catch((error) => {
        console.error('[Main] Failed to auto-connect after auth restore:', error);
      });
    }
  } catch (error) {
    console.error('[Main] Failed to restore sync auth:', error);
  }
}

function setupIpcHandlers(): void {
  // Window controls - get the window from the event sender to support multi-window
  ipcMain.on('window-minimize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    
    // Exit fullscreen first if needed, then minimize
    if (win.isFullScreen()) {
      win.setFullScreen(false);
      win.once('leave-full-screen', () => {
        win.minimize();
      });
    } else {
      win.minimize();
    }
  });
  
  ipcMain.on('window-maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    
    // Toggle fullscreen on macOS for frameless windows
    if (win.isFullScreen()) {
      win.setFullScreen(false);
    } else {
      win.setFullScreen(true);
    }
  });
  
  ipcMain.on('window-close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) win.close();
  });
  
  // Fullscreen state query - get from the requesting window
  ipcMain.handle('is-fullscreen', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return win?.isFullScreen() ?? false;
  });

  // Multi-window support
  ipcMain.handle('create-new-window', async (_, options?: { 
    url?: string; 
    inheritSession?: boolean;
    newSession?: { goal: string; context?: string }
  }) => {
    console.log('[Main] create-new-window called with:', options);
    try {
      // Clean up empty albums before creating new window
      const cleanedCount = tabAlbumService.cleanupEmptyAlbums();
      if (cleanedCount > 0) {
        console.log(`[Main] Cleaned up ${cleanedCount} empty albums before new window`);
        // Broadcast album changes
        const albums = tabAlbumService.getAlbums();
        for (const [_, bw] of browserWindows) {
          if (!bw.isDestroyed()) {
            bw.webContents.send('tab-albums-changed', albums);
          }
        }
      }
      
      const newWindow = createNewBrowserWindow(options?.url, {
        inheritSession: options?.inheritSession,
        newSession: options?.newSession,
      });
      console.log('[Main] New window created with id:', newWindow.id);
      return newWindow.id;
    } catch (error) {
      console.error('[Main] Failed to create new window:', error);
      throw error;
    }
  });

  // Get all windows
  ipcMain.handle('get-all-windows', async () => {
    return Array.from(browserWindows.entries()).map(([id, win]) => ({
      id,
      title: win.getTitle(),
      isFocused: win.isFocused(),
      isMinimized: win.isMinimized(),
      sessionId: windowSessions.get(id) || null,
      isMain: id === mainWindow?.id,
    }));
  });

  // Focus a specific window
  ipcMain.on('focus-window', (_, windowId: number) => {
    const win = browserWindows.get(windowId);
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) {
        win.restore();
      }
      win.focus();
    }
  });

  // Close a specific window
  ipcMain.on('close-other-window', (_, windowId: number) => {
    const win = browserWindows.get(windowId);
    if (win && !win.isDestroyed() && win !== mainWindow) {
      win.close();
    }
  });

  ipcMain.handle('detach-tab', async (_, tabData: { url: string; title: string }) => {
    const newWindow = createNewBrowserWindow(tabData.url);
    return newWindow.id;
  });

  // Tab management - routes to correct window's TabManager
  ipcMain.handle('create-tab', async (event, url?: string, syncedTabId?: string, afterTabId?: string) => {
    return getTabManagerForEvent(event).createTab(url, syncedTabId, afterTabId);
  });

  ipcMain.handle('close-tab', async (event, tabId: string) => {
    return getTabManagerForEvent(event).closeTab(tabId);
  });

  ipcMain.handle('switch-tab', async (event, tabId: string) => {
    return getTabManagerForEvent(event).switchTab(tabId);
  });

  ipcMain.handle('get-tabs', async (event) => {
    return getTabManagerForEvent(event).getTabs();
  });

  ipcMain.handle('get-active-tab', async (event) => {
    return getTabManagerForEvent(event).getActiveTab();
  });

  ipcMain.on('update-tab-bounds', (event, data: { sidebarWidth: number; topBarHeight: number }) => {
    const tm = getTabManagerForEvent(event);
    tm.setSidebarWidth(data.sidebarWidth);
    tm.setTopBarHeight(data.topBarHeight);
    tm.updateAllViewBounds();
  });

  // Hide/show web content for modals
  ipcMain.on('hide-web-content', (event) => {
    getTabManagerForEvent(event).hideWebContent();
  });

  ipcMain.on('show-web-content', (event) => {
    getTabManagerForEvent(event).showWebContent();
  });

  // Push down web content to create space for overlays (keeps content visible)
  ipcMain.on('push-down-web-content', (event, extraTopSpace: number) => {
    getTabManagerForEvent(event).pushDownWebContent(extraTopSpace);
  });

  // Restore web content to normal position
  ipcMain.on('restore-web-content-position', (event) => {
    getTabManagerForEvent(event).restoreWebContentPosition();
  });

  // Inject overlay modals into BrowserView (like Note Overlay technique)
  ipcMain.on('inject-create-album-modal', (event, colors: string[]) => {
    getTabManagerForEvent(event).injectCreateAlbumModal(colors);
  });

  ipcMain.on('remove-overlay-modal', (event, modalId: string) => {
    getTabManagerForEvent(event).removeOverlayModal(modalId);
  });

  ipcMain.on('inject-context-menu', (event, options: { x: number; y: number; items: Array<{ label: string; action: string; icon?: string }> }) => {
    getTabManagerForEvent(event).injectContextMenu(options);
  });

  ipcMain.on('close-injected-context-menu', (event) => {
    getTabManagerForEvent(event).removeOverlayModal('lockin-context-menu');
  });

  // Navigation
  ipcMain.on('navigate', (event, url: string) => {
    // Extra safety check - never process lockin:// URLs through navigate IPC
    if (url.startsWith('lockin://')) {
      console.log(`[Main] BLOCKED: navigate IPC called with internal URL: ${url}`);
      // Create a new tab instead
      getTabManagerForEvent(event).createTab(url);
      return;
    }
    try {
      getTabManagerForEvent(event).navigate(url);
    } catch (error) {
      console.error(`[Main] Navigation failed:`, error);
    }
  });

  ipcMain.on('go-back', (event) => getTabManagerForEvent(event).goBack());
  ipcMain.on('go-forward', (event) => getTabManagerForEvent(event).goForward());
  ipcMain.on('refresh', (event) => getTabManagerForEvent(event).reload());
  ipcMain.on('stop', (event) => getTabManagerForEvent(event).stop());
  
  // Tab reordering
  ipcMain.on('reorder-tabs', (event, tabIds: string[]) => {
    getTabManagerForEvent(event).reorderTabs(tabIds);
  });

  // Find in page
  ipcMain.on('find-in-page', (event, text: string) => {
    getTabManagerForEvent(event).findInPage(text);
  });

  ipcMain.on('find-next', (event) => {
    getTabManagerForEvent(event).findNext();
  });

  ipcMain.on('find-previous', (event) => {
    getTabManagerForEvent(event).findPrevious();
  });

  ipcMain.on('stop-find', (event) => {
    getTabManagerForEvent(event).stopFind();
  });

  // Zoom
  ipcMain.on('zoom-in', (event) => getTabManagerForEvent(event).zoomIn());
  ipcMain.on('zoom-out', (event) => getTabManagerForEvent(event).zoomOut());
  ipcMain.on('zoom-reset', (event) => getTabManagerForEvent(event).resetZoom());
  ipcMain.handle('get-zoom', async (event) => getTabManagerForEvent(event).getZoom());

  // Sidebar toggle with smooth animation
  ipcMain.handle('sidebar-toggle', (event, expanded: boolean) => {
    const tm = getTabManagerForEvent(event);
    const targetWidth = expanded ? 320 : 60;
    
    // Set the sidebar width and update view bounds
    tm.setSidebarWidth(targetWidth);
    tm.updateAllViewBounds();
    return true;
  });

  // Helper to broadcast session changes to all windows
  const broadcastSessionChange = (eventName: string, data: any) => {
    browserWindows.forEach((win) => {
      if (!win.isDestroyed()) {
        win.webContents.send(eventName, data);
      }
    });
  };

  // Session management
  ipcMain.handle('create-session', async (_, data: { goal: string; context: string; files?: string[]; targetDuration?: number }) => {
    const session = sessionManager.createSession(data.goal, data.context, data.files, data.targetDuration);
    // Set session on ALL window tab managers
    tabManager.setCurrentSession(session);
    windowTabManagers.forEach((tm) => {
      tm.setCurrentSession(session);
    });
    // Start concentration tracking for this session
    concentrationTracker.startSession(session.id);
    // Broadcast to all windows so their UI updates
    broadcastSessionChange('session-started', session);
    broadcastSessionChange('sessions-updated', sessionManager.getAllSessions());
    return session;
  });

  ipcMain.handle('end-session', async (_, sessionId: string) => {
    const session = sessionManager.getSession(sessionId);
    if (session) {
      // End concentration tracking
      concentrationTracker.endSession();
      
      // Deactivate focus lock when session ends
      await focusLockService.onSessionEnd();
      
      // Get concentration data for summary
      const concentrationData = db.getAverageConcentration(sessionId);
      const summary = await aiService.generateSessionSummary(session, concentrationData);
      // Clear session on ALL window tab managers
      tabManager.setCurrentSession(null);
      windowTabManagers.forEach((tm) => {
        tm.setCurrentSession(null);
      });
      const result = sessionManager.endSession(sessionId, summary);
      // Broadcast to all windows so their UI updates
      broadcastSessionChange('session-ended', { sessionId, summary: result });
      broadcastSessionChange('sessions-updated', sessionManager.getAllSessions());
      return result;
    }
    return null;
  });

  ipcMain.handle('get-sessions', async () => {
    return sessionManager.getAllSessions();
  });
  
  // Focus Lock handlers
  ipcMain.handle('focus-lock-get-running-apps', async () => {
    return focusLockService.getRunningApps();
  });
  
  ipcMain.handle('focus-lock-activate', async (_, data: { sessionId: string; allowedApps: string[] }) => {
    return focusLockService.activate(data.sessionId, data.allowedApps);
  });
  
  ipcMain.handle('focus-lock-deactivate', async (_, force?: boolean) => {
    return focusLockService.deactivate(force);
  });
  
  ipcMain.handle('focus-lock-get-state', async () => {
    return focusLockService.getState();
  });
  
  ipcMain.handle('focus-lock-is-locked', async () => {
    return focusLockService.isLocked();
  });
  
  ipcMain.handle('send-focus-lock-to-mobile', async (_, settings: {
    enabled: boolean;
    allowedUrls: string[];
    allowedDomains: string[];
    allowedApps?: string[];
    sessionId: string;
    strictMode: boolean;
    durationMinutes?: number | null;
  }) => {
    if (syncService.isOnline()) {
      syncService.sendFocusLockToMobile(settings);
      return true;
    }
    return false;
  });
  
  // Mobile Apps Detection handlers
  ipcMain.handle('get-mobile-installed-apps', async () => {
    return syncService.getMobileInstalledApps();
  });
  
  ipcMain.handle('request-mobile-apps-refresh', async () => {
    syncService.requestMobileAppsRefresh();
    return true;
  });
  
  // Listen for mobile apps updates and forward to renderer
  syncService.on('mobile-apps-updated', (apps) => {
    mainWindow?.webContents.send('mobile-apps-updated', apps);
  });
  
  // Listen for focus lock emergency requests from mobile
  syncService.on('focus-lock-emergency', (data: { device_id: string; reason: string; timestamp: string }) => {
    console.log('[Main] Emergency unlock request from mobile:', data);
    // Show notification to desktop user
    mainWindow?.webContents.send('focus-lock-emergency-request', {
      deviceId: data.device_id,
      reason: data.reason,
      timestamp: data.timestamp,
    });
    
    // Show system notification
    const { Notification } = require('electron');
    if (Notification.isSupported()) {
      const notification = new Notification({
        title: 'Emergency Unlock Request',
        body: `Your mobile device requests unlock access: ${data.reason}`,
        urgency: 'critical',
      });
      notification.show();
    }
  });
  
  // Listen for focus lock turned off by mobile - sync with desktop
  syncService.on('focus-lock-deactivated-by-mobile', async (data: { device_id: string }) => {
    console.log('[Main] Focus lock turned off by mobile:', data.device_id);
    
    // Deactivate desktop focus lock to stay in sync
    if (focusLockService?.isLocked()) {
      await focusLockService.deactivate(true);
    }
    
    // Notify renderer
    mainWindow?.webContents.send('focus-lock-deactivated-by-mobile', { deviceId: data.device_id });
    
    // Show notification
    const { Notification } = require('electron');
    if (Notification.isSupported()) {
      const notification = new Notification({
        title: 'Focus Lock Disabled',
        body: 'Focus Lock was turned off from your mobile device.',
      });
      notification.show();
    }
  });

  // Research Concierge handlers
  console.log('[Main] Registering create-research IPC handler');
  ipcMain.handle('create-research', async (_, query: string) => {
    try {
      const researchService = getResearchService();
      const response = await researchService.research(query);
      
      // Save to history if successful
      if (response && !response.error && response.results?.length > 0) {
        try {
          tabAlbumService.saveResearchHistory(
            query,
            null, // refinedQuery
            response.summary || '',
            response.results.length,
            [], // albumsCreated
            [] // chatHistory
          );
        } catch (e) {
          console.debug('[Research] Failed to save history:', e);
        }
      }
      
      return response;
    } catch (error: any) {
      return { error: error.message, results: [], summary: '' };
    }
  });

  // Streaming research - sends chunks to renderer for typewriter effect
  ipcMain.handle('create-research-streaming', async (event, query: string, requestId: string) => {
    try {
      const researchService = getResearchService();
      const webContents = event.sender;

      // Helper to send events through a SINGLE global channel (more reliable with contextBridge)
      // Try original webContents first, then fallback to main window
      const sendEvent = (type: string, data: any) => {
        const eventData = { type, requestId, data };
        let sent = false;
        
        // Try the original webContents first
        if (!webContents.isDestroyed()) {
          webContents.send('research-stream-event', eventData);
          sent = true;
        }
        
        // Also send to main window in case the event is needed there
        const mainWindow = BrowserWindow.getAllWindows()[0];
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents !== webContents) {
          mainWindow.webContents.send('research-stream-event', eventData);
          sent = true;
        }
        
        if (!sent) {
          console.warn(`[Research] No valid webContents for ${type} event`);
        }
      };

      // Set up event listeners to forward to renderer via single channel
      const chunkHandler = (chunk: string) => sendEvent('chunk', chunk);
      const insightHandler = (insight: string) => sendEvent('insight', insight);
      const sourcesHandler = (sources: any[]) => sendEvent('sources', sources);
      const progressHandler = (progress: { stage: string; percent: number }) => sendEvent('progress', progress);
      
      const completeHandler = (response: any) => {
        sendEvent('complete', response);
        researchService.cleanupRequest(requestId);
        
        // Save to history
        if (response && !response.error && response.results?.length > 0) {
          try {
            tabAlbumService.saveResearchHistory(query, null, response.summary || '', response.results.length, [], []);
          } catch (e) {
            console.debug('[Research] Failed to save history:', e);
          }
        }
      };

      const errorHandler = (error: string) => {
        sendEvent('error', error);
        researchService.cleanupRequest(requestId);
      };

      // Register event handlers
      researchService.on(`research:chunk:${requestId}`, chunkHandler);
      researchService.on(`research:insight:${requestId}`, insightHandler);
      researchService.on(`research:sources:${requestId}`, sourcesHandler);
      researchService.on(`research:progress:${requestId}`, progressHandler);
      researchService.on(`research:complete:${requestId}`, completeHandler);
      researchService.on(`research:error:${requestId}`, errorHandler);

      // Start streaming research (async, doesn't block)
      researchService.researchStreaming(query, requestId);

      return { started: true, requestId };
    } catch (error: any) {
      return { error: error.message, started: false };
    }
  });

  // Cancel streaming research - don't cleanup here, let complete/error handlers do it
  ipcMain.handle('cancel-research-streaming', async () => {
    return { cancelled: true };
  });

  // Streaming follow-up research - contextual chat with existing results
  ipcMain.handle('followup-research-streaming', async (
    event, 
    requestId: string,
    originalQuery: string,
    chatHistory: Array<{ role: 'user' | 'assistant'; content: string }>,
    followUpQuestion: string,
    currentResults: any[]
  ) => {
    try {
      const researchService = getResearchService();
      const webContents = event.sender;

      const sendEvent = (type: string, data: any) => {
        const eventData = { type, requestId, data };
        if (!webContents.isDestroyed()) {
          webContents.send('followup-stream-event', eventData);
        }
        const mainWindow = BrowserWindow.getAllWindows()[0];
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents !== webContents) {
          mainWindow.webContents.send('followup-stream-event', eventData);
        }
      };

      const chunkHandler = (chunk: string) => sendEvent('chunk', chunk);
      const progressHandler = (progress: { stage: string; percent: number }) => sendEvent('progress', progress);
      const newConversationHandler = (data: { reason: string; suggestedQuery: string }) => sendEvent('new_conversation', data);
      
      const completeHandler = (response: any) => {
        sendEvent('complete', response);
        researchService.cleanupRequest(requestId);
      };

      const errorHandler = (error: string) => {
        sendEvent('error', error);
        researchService.cleanupRequest(requestId);
      };

      researchService.on(`followup:chunk:${requestId}`, chunkHandler);
      researchService.on(`followup:progress:${requestId}`, progressHandler);
      researchService.on(`followup:new_conversation:${requestId}`, newConversationHandler);
      researchService.on(`followup:complete:${requestId}`, completeHandler);
      researchService.on(`followup:error:${requestId}`, errorHandler);

      researchService.followUpStreaming(requestId, originalQuery, chatHistory, followUpQuestion, currentResults);

      return { started: true, requestId };
    } catch (error: any) {
      return { error: error.message, started: false };
    }
  });

  // ============= Sid AI Companion (IPC handlers only - event handlers set up later) =============
  const sidService = getSidService();

  // IPC Handlers for Sid (these don't need tabManager)
  ipcMain.handle('sid-enable', async () => {
    await sidService.enable();
    return { success: true };
  });

  ipcMain.handle('sid-disable', async () => {
    sidService.disable();
    return { success: true };
  });

  ipcMain.handle('sid-is-active', () => {
    return sidService.isActive();
  });

  ipcMain.handle('sid-get-config', () => {
    return sidService.getConfig();
  });

  ipcMain.handle('sid-update-config', (_, config: any) => {
    sidService.updateConfig(config);
    return { success: true };
  });

  ipcMain.handle('sid-get-stats', () => {
    return sidService.getStats();
  });

  ipcMain.handle('sid-get-memory-context', () => {
    return sidService.getMemoryContext();
  });

  ipcMain.handle('sid-get-full-context', async () => {
    return sidService.getFullContext();
  });

  // Send a direct message to Sid and get a response
  ipcMain.handle('sid-send-message', async (_, message: string) => {
    console.log('[Main] sid-send-message received:', message);
    try {
      // Enable Sid if not active
      if (!sidService.isActive()) {
        console.log('[Main] Enabling Sid...');
        await sidService.enable();
      }
      
      // Generate a popup ID for this conversation
      const popupId = `direct_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      console.log('[Main] Getting Sid response for popupId:', popupId);
      
      // Get response from Sid
      const response = await sidService.handleUserMessage(message, popupId);
      console.log('[Main] Sid response:', response?.substring(0, 100) + '...');
      
      // Try to inject popup into active BrowserView if available
      const activeTab = tabManager.getActiveTabWithView();
      if (activeTab?.view && !activeTab.view.webContents.isDestroyed()) {
        try {
          const script = sidService.getConversationPopupScript(popupId, message, response);
          await activeTab.view.webContents.executeJavaScript(script);
          console.log('[Main] Sid popup injected into BrowserView');
        } catch (injectErr) {
          console.warn('[Main] Could not inject Sid popup (might be on internal page):', injectErr);
        }
      } else {
        console.log('[Main] No active BrowserView - response will be shown in renderer');
      }
      
      return { success: true, response, popupId };
    } catch (error: any) {
      console.error('[Main] Sid message error:', error);
      return { success: false, error: error.message };
    }
  });

  // Update Sid when session starts (sessionManager exists at this point)
  sessionManager.on('session-started', (session: any) => {
    if (sidService.isActive() && session.goal) {
      sidService.setSessionGoal(session.goal);
    }
  });

  // ============= Auth handlers =============
  ipcMain.handle('auth-login', async (_, email: string, password: string) => {
    console.log('[Main] auth-login called with email:', email, 'password length:', password?.length);
    try {
      const user = await syncService.login(email, password);
      console.log('[Main] auth-login successful for:', user.email);
      return { success: true, user };
    } catch (error: any) {
      console.error('[Main] auth-login failed:', error.message);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('auth-register', async (_, email: string, password: string, name: string) => {
    try {
      const user = await syncService.register(email, password, name);
      return { success: true, user };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('auth-logout', async () => {
    syncService.logout();
    return { success: true };
  });

  ipcMain.handle('auth-status', async () => {
    return {
      isAuthenticated: syncService.isAuthenticated(),
      user: syncService.getUser(),
      isConnected: syncService.isOnline(),
    };
  });

  // DEV BYPASS - connects to real backend with test account
  ipcMain.handle('dev-bypass-auth', async () => {
    console.log('[Main] DEV BYPASS: Logging in with test account...');
    try {
      // Use the test account we created in the database
      const user = await syncService.login('test@test.com', 'test1234');
      console.log('[Main] DEV BYPASS: Login successful for:', user.email);
      return { success: true, user };
    } catch (error: any) {
      console.error('[Main] DEV BYPASS: Login failed:', error.message);
      return { success: false, error: error.message };
    }
  });

  // ============= Device Sync handlers =============
  ipcMain.handle('get-devices', async () => {
    const devices = syncService.getAllDevices();
    return {
      devices: devices.map(d => ({
        id: d.id,
        name: d.name,
        type: d.type,
        platform: d.platform,
        isOnline: d.is_online,
        lastSeenAt: d.last_seen,
        tabCount: syncService.getAllTabs().filter(t => t.device_id === d.id).length,
      })),
      currentDeviceId: syncService.getDeviceId(),
      isConnected: syncService.isOnline(),
      lastSyncAt: new Date().toISOString(),
      pendingChanges: 0,
    };
  });

  ipcMain.handle('sync-now', async () => {
    if (!syncService.isOnline()) {
      try {
        await syncService.connect();
      } catch (error) {
        console.error('Failed to connect:', error);
      }
    }
    return { success: syncService.isOnline() };
  });

  ipcMain.handle('send-tab-to-device', async (_, deviceId: string, url: string, title: string) => {
    // Send tab creation to the specific device via backend
    syncService.trackTabCreated({
      id: `tab-${Date.now()}`,
      url,
      title,
    });
    return { success: true };
  });

  // ============= Unified Tab Sync handlers =============
  ipcMain.handle('get-synced-tabs', async () => {
    // Returns ALL tabs across ALL devices (unified view)
    return syncService.getAllTabs();
  });

  ipcMain.handle('get-synced-history', async () => {
    // Returns unified history across all devices
    return syncService.getHistory();
  });

  // Track tab changes for sync
  syncService.on('tabs-updated', (tabs) => {
    mainWindow?.webContents.send('synced-tabs-updated', tabs);
  });

  syncService.on('devices-updated', (devices) => {
    mainWindow?.webContents.send('synced-devices-updated', devices);
  });

  syncService.on('history-updated', (history) => {
    mainWindow?.webContents.send('synced-history-updated', history);
  });

  syncService.on('connected', () => {
    mainWindow?.webContents.send('sync-status-changed', { isConnected: true });
  });
  
  // Handle initial sync - when we first connect, load remote tabs from other devices
  syncService.on('synced', () => {
    console.log('[Main] Initial sync complete');
    const remoteTabs = syncService.getAllTabs().filter(
      (tab) => tab.device_id !== syncService.getDeviceId()
    );
    console.log('[Main] Remote tabs from other devices:', remoteTabs.length);
    
    // Notify renderer of remote tabs availability
    mainWindow?.webContents.send('initial-sync-complete', {
      remoteTabs: remoteTabs,
      devices: syncService.getAllDevices(),
    });
  });

  syncService.on('disconnected', () => {
    mainWindow?.webContents.send('sync-status-changed', { isConnected: false });
  });
  
  // Handle authenticated event - notify renderer about auth state
  syncService.on('authenticated', (user) => {
    mainWindow?.webContents.send('sync-auth-restored', user);
    // Auto-connect to WebSocket when auth is restored
    if (!syncService.isOnline()) {
      syncService.connect().catch((error) => {
        console.error('[Main] Failed to auto-connect sync service:', error);
      });
    }
  });
  
  // Handle logout event
  syncService.on('logged-out', () => {
    mainWindow?.webContents.send('sync-logged-out');
  });

  // Handle initial remote tabs from other devices on sync
  syncService.on('initial-remote-tabs', (remoteTabs: Array<{ id: string; url: string; title?: string; device_id: string }>) => {
    console.log(`[Main] Initial remote tabs received: ${remoteTabs.length} tabs from other devices`);
    
    if (!tabManager || !mainWindow) {
      console.log('[Main] No tabManager or mainWindow for initial-remote-tabs');
      return;
    }
    
    // Only open first 3 remote tabs to avoid overwhelming the UI
    const tabsToOpen = remoteTabs.slice(0, 3);
    
    for (const remoteTab of tabsToOpen) {
      if (remoteTab.url?.startsWith('http')) {
        console.log(`[Main] Opening remote tab: ${remoteTab.url.substring(0, 50)}`);
        tabManager.createTab(remoteTab.url);
      }
    }
    
    if (tabsToOpen.length > 0) {
      mainWindow.webContents.send('show-toast', {
        message: `Synced ${tabsToOpen.length} tab(s) from other devices`,
        type: 'info',
      });
    }
  });

  // ==================== SIMPLE MOBILE → DESKTOP SYNC ====================
  // 
  // When mobile browses, desktop follows. That's it.
  // No complex tab ID tracking, no linking, just simple navigation.
  //
  
  let lastSyncedUrl = ''; // Prevent duplicate navigations
  
  syncService.on('mobile-sync', (data: { action: string; url?: string; title?: string; tabId?: string }) => {
    console.log('[Main] ========== MOBILE SYNC ==========');
    console.log('[Main] Action:', data.action);
    console.log('[Main] URL:', data.url?.substring(0, 60));
    
    if (!tabManager || !mainWindow) {
      console.log('[Main] No tabManager or mainWindow');
      return;
    }
    
    // NEW TAB: Mobile created a new tab - create one on desktop too
    if (data.action === 'new-tab' && data.url) {
      // Skip if same URL just created (prevent duplicates)
      if (data.url === lastSyncedUrl) {
        console.log('[Main] Same URL just synced, skipping new-tab');
        return;
      }
      lastSyncedUrl = data.url;
      
      console.log('[Main] Creating NEW tab from mobile:', data.url?.substring(0, 50));
      tabManager.createTab(data.url);
      
      mainWindow.webContents.send('show-toast', {
        message: `New tab from mobile: ${data.title || 'Page'}`,
        type: 'success',
      });
    }
    
    // NAVIGATE: Mobile navigated within existing tab - update desktop's active tab
    if (data.action === 'navigate' && data.url) {
      // Skip if same URL (prevent duplicate navigations)
      if (data.url === lastSyncedUrl) {
        console.log('[Main] Same URL, skipping navigate');
        return;
      }
      lastSyncedUrl = data.url;
      
      const activeTab = tabManager.getActiveTab();
      
      if (activeTab && activeTab.url !== data.url) {
        console.log('[Main] Navigating active tab to:', data.url?.substring(0, 50));
        tabManager.navigate(data.url);
        
        mainWindow.webContents.send('show-toast', {
          message: `Synced: ${data.title || 'Page'}`,
          type: 'info',
        });
      } else if (!activeTab) {
        console.log('[Main] No active tab, creating one for:', data.url?.substring(0, 50));
        tabManager.createTab(data.url);
      }
    }
    
    // TAB CLOSED: Mobile closed a tab
    if (data.action === 'tab-closed' && data.tabId) {
      console.log('[Main] Tab closed from mobile:', data.tabId);
      
      const activeTab = tabManager.getActiveTab();
      if (activeTab) {
        console.log('[Main] Closing active tab');
        tabManager.closeTab(activeTab.id);
        
        mainWindow.webContents.send('show-toast', {
          message: 'Tab closed from mobile',
          type: 'info',
        });
      }
    }
  });

  // Handle research_complete command from mobile - creates albums and opens tabs
  syncService.on('command:research_complete', async (data: {
    payload: {
      query: string;
      albums: Array<{
        name: string;
        color: string;
        tabs: Array<{ url: string; title: string; favicon?: string }>;
      }>;
      ai_summary?: string;
      total_tabs: number;
    };
    action_id?: string;
    source_device_id?: string;
  }) => {
    console.log('[Main] Research complete command received from mobile');
    
    if (!mainWindow || !tabManager || !tabAlbumService) {
      console.error('[Main] Missing required services for research_complete');
      return;
    }

    const { payload } = data;
    if (!payload || !payload.albums) {
      console.error('[Main] Invalid research_complete payload');
      return;
    }

    try {
      let totalTabsOpened = 0;
      const createdAlbumIds: string[] = [];

      // Process each album from mobile research
      for (const albumData of payload.albums) {
        if (!albumData.tabs || albumData.tabs.length === 0) continue;

        // Create the album in TabAlbumService
        const album = await tabAlbumService.createAlbum(
          albumData.name,
          albumData.color
        );
        createdAlbumIds.push(album.id);

        console.log(`[Main] Created album: ${album.name} (${album.color})`);

        // Open each tab and add to the album
        for (const tabData of albumData.tabs) {
          if (!tabData.url) continue;

          try {
            // Create the tab in the browser
            const tab = await tabManager.createTab(tabData.url);
            
            // Add the tab to the album
            if (tab && tab.id) {
              await tabAlbumService.addTabToAlbum(album.id, tab.id);
              totalTabsOpened++;
            }
          } catch (tabError) {
            console.error(`[Main] Failed to open tab: ${tabData.url}`, tabError);
          }
        }
      }

      // Show success notification
      mainWindow.webContents.send('show-toast', {
        message: `📚 Research from mobile: ${totalTabsOpened} tabs in ${createdAlbumIds.length} albums`,
        type: 'success',
        duration: 5000,
      });

      // Notify UI to refresh tab albums panel
      const allAlbums = await tabAlbumService.getAlbums();
      mainWindow.webContents.send('tab-albums-changed', allAlbums);

      console.log(`[Main] Research complete: opened ${totalTabsOpened} tabs in ${createdAlbumIds.length} albums`);

    } catch (error) {
      console.error('[Main] Error processing research_complete:', error);
      mainWindow.webContents.send('show-toast', {
        message: 'Failed to open research tabs from mobile',
        type: 'error',
      });
    }
  });

  // Handle open_tabs command from mobile
  syncService.on('command:open_tabs', async (data: {
    payload: {
      tabs: Array<{ url: string; title?: string; group_id?: string }>;
    };
    action_id?: string;
  }) => {
    console.log('[Main] Open tabs command received');
    
    if (!mainWindow || !tabManager) return;

    const { payload } = data;
    if (!payload || !payload.tabs) return;

    let tabsOpened = 0;
    for (const tabData of payload.tabs) {
      if (!tabData.url) continue;
      
      try {
        await tabManager.createTab(tabData.url);
        tabsOpened++;
      } catch (error) {
        console.error(`[Main] Failed to open tab: ${tabData.url}`, error);
      }
    }

    if (tabsOpened > 0) {
      mainWindow.webContents.send('show-toast', {
        message: `Opened ${tabsOpened} tab(s) from mobile`,
        type: 'success',
      });
    }
  });

  // Handle create_album command from mobile
  syncService.on('command:create_album', async (data: {
    payload: {
      name: string;
      color: string;
      tabs: Array<{ url: string; title?: string }>;
    };
    action_id?: string;
  }) => {
    console.log('[Main] Create album command received');
    
    if (!mainWindow || !tabManager || !tabAlbumService) return;

    const { payload } = data;
    if (!payload || !payload.name) return;

    try {
      const album = await tabAlbumService.createAlbum(payload.name, payload.color);

      if (payload.tabs && payload.tabs.length > 0) {
        for (const tabData of payload.tabs) {
          if (!tabData.url) continue;
          const tab = await tabManager.createTab(tabData.url);
          if (tab && tab.id) {
            await tabAlbumService.addTabToAlbum(album.id, tab.id);
          }
        }
      }

      mainWindow.webContents.send('show-toast', {
        message: `Created album "${payload.name}" with ${payload.tabs?.length || 0} tabs`,
        type: 'success',
      });

      const allAlbums = await tabAlbumService.getAlbums();
      mainWindow.webContents.send('tab-albums-changed', allAlbums);

    } catch (error) {
      console.error('[Main] Error creating album:', error);
    }
  });

  // Handle close_tabs command from mobile
  syncService.on('command:close_tabs', async (data: {
    payload: {
      tab_ids: string[];
      urls?: string[]; // Also accept URLs for closing
    };
    action_id?: string;
  }) => {
    console.log('[Main] Close tabs command received:', data.payload);
    
    if (!mainWindow || !tabManager) return;

    const { payload } = data;
    if (!payload) return;

    const allTabs = tabManager.getTabs();
    let tabsClosed = 0;

    // Try to close by ID first, then by URL as fallback
    if (payload.tab_ids && payload.tab_ids.length > 0) {
      for (const tabId of payload.tab_ids) {
        // First try direct ID match
        let closed = false;
        try {
          await tabManager.closeTab(tabId);
          closed = true;
          tabsClosed++;
        } catch {
          // ID not found - this is expected since mobile sends backend IDs
        }
        
        // If not closed by ID, try to find by synced tab ID
        if (!closed) {
          const syncedTab = allTabs.find(t => t.syncedTabId === tabId);
          if (syncedTab) {
            try {
              await tabManager.closeTab(syncedTab.id);
              tabsClosed++;
            } catch (error) {
              console.error(`[Main] Failed to close synced tab: ${syncedTab.id}`, error);
            }
          }
        }
      }
    }

    // Also handle URL-based closing
    if (payload.urls && payload.urls.length > 0) {
      for (const url of payload.urls) {
        const matchingTab = allTabs.find(t => t.url === url);
        if (matchingTab) {
          try {
            await tabManager.closeTab(matchingTab.id);
            tabsClosed++;
          } catch (error) {
            console.error(`[Main] Failed to close tab by URL: ${url}`, error);
          }
        }
      }
    }

    if (tabsClosed > 0) {
      mainWindow.webContents.send('show-toast', {
        message: `Closed ${tabsClosed} tab(s) from mobile`,
        type: 'info',
      });
    } else {
      console.log('[Main] No matching tabs found to close');
    }
  });

  // Handle delete_album command from mobile
  syncService.on('command:delete_album', async (data: {
    payload: {
      album_id: string;
    };
    action_id?: string;
  }) => {
    console.log('[Main] Delete album command received');
    
    if (!mainWindow || !tabAlbumService) return;

    const { payload } = data;
    if (!payload || !payload.album_id) return;

    try {
      await tabAlbumService.deleteAlbum(payload.album_id);
      
      mainWindow.webContents.send('show-toast', {
        message: 'Album deleted from mobile',
        type: 'info',
      });

      const allAlbums = await tabAlbumService.getAlbums();
      mainWindow.webContents.send('tab-albums-changed', allAlbums);
    } catch (error) {
      console.error('[Main] Error deleting album:', error);
    }
  });

  // Handle clear_all command from mobile - delete all albums and optionally close tabs
  syncService.on('command:clear_all', async (data: {
    payload: {
      close_tabs?: boolean; // Whether to also close all tabs
    };
    action_id?: string;
  }) => {
    console.log('[Main] Clear all command received');
    
    if (!mainWindow || !tabAlbumService) return;

    try {
      // Get all albums and delete them
      const albums = await tabAlbumService.getAlbums();
      const tabIdsInAlbums = new Set<string>();
      
      for (const album of albums) {
        if (album.tabIds) {
          album.tabIds.forEach((id: string) => tabIdsInAlbums.add(id));
        }
        await tabAlbumService.deleteAlbum(album.id);
      }

      // Optionally close all tabs in albums
      if (data.payload?.close_tabs && tabManager) {
        for (const tabId of tabIdsInAlbums) {
          try {
            await tabManager.closeTab(tabId);
          } catch (error) {
            console.error(`[Main] Failed to close tab: ${tabId}`, error);
          }
        }
      }

      mainWindow.webContents.send('show-toast', {
        message: `Cleared ${albums.length} album(s)${data.payload?.close_tabs ? ` and ${tabIdsInAlbums.size} tab(s)` : ''}`,
        type: 'info',
      });

      const allAlbums = await tabAlbumService.getAlbums();
      mainWindow.webContents.send('tab-albums-changed', allAlbums);
    } catch (error) {
      console.error('[Main] Error clearing all:', error);
    }
  });

  // Handle move_tab_to_album command from mobile  
  syncService.on('command:move_tab_to_album', async (data: {
    payload: {
      tab_id: string;
      album_id: string | null; // null = remove from album
    };
    action_id?: string;
  }) => {
    console.log('[Main] Move tab to album command received');
    
    if (!mainWindow || !tabAlbumService) return;

    const { payload } = data;
    if (!payload || !payload.tab_id) return;

    try {
      if (payload.album_id) {
        await tabAlbumService.addTabToAlbum(payload.album_id, payload.tab_id);
      } else {
        // Remove from all albums
        tabAlbumService.removeTabFromAlbum(payload.tab_id);
      }

      const allAlbums = await tabAlbumService.getAlbums();
      mainWindow.webContents.send('tab-albums-changed', allAlbums);
    } catch (error) {
      console.error('[Main] Error moving tab:', error);
    }
  });

  ipcMain.handle('get-current-session', async () => {
    return sessionManager.getCurrentSession();
  });

  ipcMain.handle('get-session-stats', async (_, sessionId: string) => {
    return sessionManager.getSessionStats(sessionId);
  });

  ipcMain.handle('get-focus-score', async (_, sessionId: string) => {
    return sessionManager.calculateFocusScore(sessionId);
  });

  // YouTube video filtering via AI
  ipcMain.handle('filter-youtube-videos', async (_, videos: Array<{ title: string; channel: string }>, sessionGoal: string) => {
    try {
      const prompt = `You are a STRICT focus assistant preventing YouTube distractions.

User's study/work goal: "${sessionGoal}"

Analyze each video and decide which to HIDE (indices of videos NOT related to goal):

${videos.map((v, i) => `[${i}] "${v.title}" by ${v.channel || 'Unknown'}`).join('\n')}

STRICT RULES:
1. HIDE all entertainment: gaming, music videos, vlogs, comedy, reactions, memes
2. HIDE clickbait and sensational content
3. HIDE anything not DIRECTLY educational or related to the goal
4. ONLY ALLOW content that genuinely helps with: "${sessionGoal}"
5. When in doubt, HIDE it

Return JSON: {"hideIndices": [0, 1, 3]}`;

      const response = await aiService.chat([{ role: 'user', content: prompt }], 0.1);
      
      const jsonMatch = response.match(/\{[\s\S]*"hideIndices"[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        return parsed.hideIndices || [];
      }
      return [];
    } catch (error) {
      console.error('[YouTube Filter] AI error:', error);
      return [];
    }
  });

  ipcMain.handle('get-live-stats', async (_, sessionId: string) => {
    return sessionManager.getLiveStats(sessionId);
  });

  ipcMain.handle('get-session-details', async (_, sessionId: string) => {
    return sessionManager.getSessionDetails(sessionId);
  });

  // Enhanced session controls
  ipcMain.handle('pause-session', async () => {
    return sessionManager.pauseSession();
  });

  ipcMain.handle('resume-session', async () => {
    return sessionManager.resumeSession();
  });

  ipcMain.handle('is-session-paused', async () => {
    return sessionManager.isSessionPaused();
  });

  ipcMain.handle('set-break-reminders', async (_, enabled: boolean) => {
    sessionManager.setBreakReminders(enabled);
    return true;
  });

  ipcMain.handle('get-active-session-time', async (_, sessionId: string) => {
    return sessionManager.getActiveSessionTime(sessionId);
  });

  // Bookmarks
  ipcMain.handle('add-bookmark', async (_, data: { url: string; title: string; folder?: string }) => {
    const profileId = profileManager.getCurrentProfileId();
    return db.addBookmarkWithId(data.url, data.title, profileId, data.folder);
  });

  ipcMain.handle('get-bookmarks', async () => {
    const profileId = profileManager.getCurrentProfileId();
    return db.getBookmarks(profileId || undefined);
  });

  ipcMain.handle('delete-bookmark', async (_, id: string) => {
    return db.deleteBookmark(id);
  });

  ipcMain.handle('get-bookmark-folders', async () => {
    const profileId = profileManager.getCurrentProfileId();
    return db.getBookmarkFolders(profileId || undefined);
  });

  ipcMain.handle('create-bookmark-folder', async (_, name: string) => {
    const profileId = profileManager.getCurrentProfileId();
    return db.createBookmarkFolder(name, profileId);
  });

  // Albums
  ipcMain.handle('get-albums', async () => {
    return albumService.getAlbums();
  });

  ipcMain.handle('create-album', async (_, data: { name: string; type: string; customPrompt?: string }) => {
    return albumService.createAlbum(data.name, data.type as any, data.customPrompt);
  });

  ipcMain.handle('get-album', async (_, id: string) => {
    return albumService.getAlbum(id);
  });

  ipcMain.handle('update-album', async (_, id: string, updates: any) => {
    return albumService.updateAlbum(id, updates);
  });

  ipcMain.handle('delete-album', async (_, id: string) => {
    return albumService.deleteAlbum(id);
  });

  ipcMain.handle('add-album-item', async (_, data: { albumId: string; text: string; sourceUrl: string; sourceTitle: string }) => {
    return albumService.addItem(data.albumId, data.text, data.sourceUrl, data.sourceTitle);
  });

  ipcMain.handle('get-album-items', async (_, albumId: string) => {
    return albumService.getAlbumItems(albumId);
  });

  ipcMain.handle('toggle-album-item', async (_, itemId: string) => {
    return albumService.toggleItemCompletion(itemId);
  });

  ipcMain.handle('delete-album-item', async (_, itemId: string) => {
    return albumService.deleteItem(itemId);
  });

  ipcMain.handle('search-album-items', async (_, query: string) => {
    return albumService.searchItems(query);
  });

  ipcMain.handle('get-album-presets', async () => {
    return albumService.getPresets();
  });

  // Tab Albums (for tab grouping/folders)
  // Helper to broadcast album changes to all windows
  const broadcastTabAlbumsChanged = () => {
    const albums = tabAlbumService.getAlbums();
    for (const [_, bw] of browserWindows) {
      if (!bw.isDestroyed()) {
        bw.webContents.send('tab-albums-changed', albums);
      }
    }
  };

  ipcMain.handle('get-tab-albums', async () => {
    // NOTE: Do NOT auto-cleanup here - it deletes newly created empty albums
    // Cleanup only runs on app startup and new window creation
    return tabAlbumService.getAlbums();
  });

  ipcMain.handle('cleanup-empty-albums', async () => {
    return tabAlbumService.cleanupEmptyAlbums();
  });

  ipcMain.handle('create-tab-album', async (_, data: { name: string; color?: string; createdBy?: 'user' | 'ai'; aiCategory?: string }) => {
    console.log(`[TabAlbum] Creating album: "${data.name}" color: ${data.color} createdBy: ${data.createdBy}`);
    const album = tabAlbumService.createAlbum(data.name, data.color, data.createdBy, data.aiCategory);
    console.log(`[TabAlbum] Album created with ID: ${album.id}`);
    broadcastTabAlbumsChanged();
    return album;
  });

  ipcMain.handle('get-tab-album', async (_, id: string) => {
    return tabAlbumService.getAlbum(id);
  });

  ipcMain.handle('update-tab-album', async (_, id: string, updates: any) => {
    const result = tabAlbumService.updateAlbum(id, updates);
    broadcastTabAlbumsChanged();
    return result;
  });

  ipcMain.handle('toggle-tab-album-expansion', async (_, id: string) => {
    const result = tabAlbumService.toggleAlbumExpansion(id);
    broadcastTabAlbumsChanged();
    return result;
  });

  ipcMain.handle('delete-tab-album', async (_, id: string) => {
    const result = tabAlbumService.deleteAlbum(id);
    broadcastTabAlbumsChanged();
    return result;
  });

  ipcMain.handle('add-tab-to-album', async (_, albumId: string, tabId: string) => {
    console.log(`[TabAlbum] Adding tab ${tabId} to album ${albumId}`);
    const result = tabAlbumService.addTabToAlbum(albumId, tabId);
    broadcastTabAlbumsChanged();
    return result;
  });

  ipcMain.handle('remove-tab-from-album', async (_, tabId: string) => {
    const result = tabAlbumService.removeTabFromAlbum(tabId);
    broadcastTabAlbumsChanged();
    return result;
  });

  ipcMain.handle('get-album-for-tab', async (_, tabId: string) => {
    return tabAlbumService.getAlbumForTab(tabId);
  });

  ipcMain.handle('get-unalbumized-tab-ids', async (event) => {
    const tm = getTabManagerForEvent(event);
    const allTabIds = tm.getTabs().map(t => t.id);
    return tabAlbumService.getUnalbumizedTabIds(allTabIds);
  });

  // AI Research History
  ipcMain.handle('save-research-history', async (_, data: { 
    query: string; 
    refinedQuery: string | null; 
    summary: string; 
    totalResults: number; 
    albumsCreated: string[]; 
    chatHistory: any[] 
  }) => {
    return tabAlbumService.saveResearchHistory(
      data.query, 
      data.refinedQuery, 
      data.summary, 
      data.totalResults, 
      data.albumsCreated, 
      data.chatHistory
    );
  });

  ipcMain.handle('get-research-history', async (_, limit?: number) => {
    return tabAlbumService.getResearchHistory(limit);
  });

  ipcMain.handle('get-research', async (_, id: string) => {
    return tabAlbumService.getResearch(id);
  });

  // Extensions
  ipcMain.handle('get-extensions', async () => {
    return extensionService.getExtensions();
  });

  ipcMain.handle('get-extension', async (_, id: string) => {
    return extensionService.getExtension(id);
  });

  ipcMain.handle('toggle-extension', async (event, id: string) => {
    const ext = extensionService.getExtension(id);
    const newState = extensionService.toggleExtension(id);
    
    // If disabling, run cleanup script on all tabs in this window
    if (!newState && ext) {
      const cleanupScript = extensionService.getExtensionCleanupScript(ext.name);
      if (cleanupScript) {
        const tm = getTabManagerForEvent(event);
        tm.executeOnAllTabs(cleanupScript);
      }
    }
    
    return newState;
  });

  ipcMain.handle('update-extension-config', async (_, id: string, config: Record<string, any>) => {
    return extensionService.updateExtensionConfig(id, config);
  });

  ipcMain.handle('add-user-extension', async (_, data: { name: string; description: string; code: string; matchPatterns?: string[] }) => {
    return extensionService.addUserExtension(data);
  });

  ipcMain.handle('delete-extension', async (_, id: string) => {
    return extensionService.deleteExtension(id);
  });

  ipcMain.handle('reinject-extension', async (event, id: string) => {
    const ext = extensionService.getExtension(id);
    if (!ext || !ext.enabled) return false;
    
    const tm = getTabManagerForEvent(event);
    
    // First cleanup, then re-inject
    const cleanupScript = extensionService.getExtensionCleanupScript(ext.name);
    if (cleanupScript) {
      tm.executeOnAllTabs(cleanupScript);
    }
    
    // Re-inject with new config
    const script = extensionService.getBuiltinExtensionScript(ext.name, ext.config);
    if (script) {
      tm.executeOnAllTabs(script);
    }
    
    return true;
  });

  // ============================================
  // Chrome Extension Manager (Web Store Extensions)
  // ============================================

  // Get all installed Chrome extensions
  ipcMain.handle('chrome-ext-get-all', async () => {
    return chromeExtensionManager.getExtensions();
  });

  // Get single Chrome extension
  ipcMain.handle('chrome-ext-get', async (_, extensionId: string) => {
    return chromeExtensionManager.getExtension(extensionId);
  });

  // Get quick toggle extensions
  ipcMain.handle('chrome-ext-get-quick-toggle', async () => {
    return chromeExtensionManager.getQuickToggleExtensions();
  });

  // Get enabled extensions
  ipcMain.handle('chrome-ext-get-enabled', async () => {
    return chromeExtensionManager.getEnabledExtensions();
  });

  // Install Chrome extension from Web Store
  ipcMain.handle('chrome-ext-install', async (event, extensionId: string) => {
    const webContents = event.sender;
    
    // Send progress updates
    const onProgress = (progress: DownloadProgress) => {
      webContents.send('chrome-ext-install-progress', { extensionId, ...progress });
    };
    
    return await chromeExtensionManager.installFromWebStore(extensionId, onProgress);
  });

  // Install Chrome extension from local directory
  ipcMain.handle('chrome-ext-install-local', async () => {
    const directoryPath = await chromeExtensionManager.selectUnpackedExtension();
    if (!directoryPath) {
      return { success: false, error: 'No directory selected' };
    }
    return await chromeExtensionManager.installFromLocal(directoryPath);
  });

  // Uninstall Chrome extension
  ipcMain.handle('chrome-ext-uninstall', async (_, extensionId: string) => {
    return await chromeExtensionManager.uninstallExtension(extensionId);
  });

  // Enable Chrome extension
  ipcMain.handle('chrome-ext-enable', async (_, extensionId: string) => {
    return await chromeExtensionManager.enableExtension(extensionId);
  });

  // Disable Chrome extension
  ipcMain.handle('chrome-ext-disable', async (_, extensionId: string) => {
    console.log(`[IPC] chrome-ext-disable called for: ${extensionId}`);
    console.trace('[IPC] chrome-ext-disable call stack');
    return await chromeExtensionManager.disableExtension(extensionId);
  });

  // Toggle Chrome extension
  ipcMain.handle('chrome-ext-toggle', async (_, extensionId: string) => {
    console.log(`[IPC] chrome-ext-toggle called for: ${extensionId}`);
    console.trace('[IPC] chrome-ext-toggle call stack');
    return await chromeExtensionManager.toggleExtension(extensionId);
  });

  // Set quick toggle state
  ipcMain.handle('chrome-ext-set-quick-toggle', async (_, extensionId: string, enabled: boolean) => {
    return chromeExtensionManager.setQuickToggle(extensionId, enabled);
  });

  // Grant permissions for extension
  ipcMain.handle('chrome-ext-grant-permissions', async (_, extensionId: string) => {
    return await chromeExtensionManager.grantPermissions(extensionId);
  });

  // Deny permissions (uninstall)
  ipcMain.handle('chrome-ext-deny-permissions', async (_, extensionId: string) => {
    return await chromeExtensionManager.denyPermissions(extensionId);
  });

  // Get permission descriptions
  ipcMain.handle('chrome-ext-get-permission-descriptions', async (_, permissions: string[]) => {
    return chromeExtensionManager.getPermissionDescriptions(permissions);
  });

  // Open extension popup
  ipcMain.handle('chrome-ext-open-popup', async (_, extensionId: string, anchorBounds?: { x: number; y: number; width: number; height: number }) => {
    return await chromeExtensionManager.openPopup(extensionId, anchorBounds);
  });

  // Open extension options page
  ipcMain.handle('chrome-ext-open-options', async (_, extensionId: string) => {
    return await chromeExtensionManager.openOptions(extensionId);
  });

  // Check for extension updates
  ipcMain.handle('chrome-ext-check-updates', async () => {
    return await chromeExtensionManager.checkForUpdates();
  });

  // Update extension
  ipcMain.handle('chrome-ext-update', async (event, extensionId: string) => {
    const webContents = event.sender;
    
    const onProgress = (progress: DownloadProgress) => {
      webContents.send('chrome-ext-update-progress', { extensionId, ...progress });
    };
    
    return await chromeExtensionManager.updateExtension(extensionId, onProgress);
  });

  // Search Web Store
  ipcMain.handle('chrome-ext-search-webstore', async (_, query: string) => {
    return await chromeExtensionManager.searchWebStore(query);
  });

  // Get popular extensions from Web Store
  ipcMain.handle('chrome-ext-get-popular', async () => {
    return await chromeExtensionManager.getPopularExtensions();
  });

  // Get Web Store extension details
  ipcMain.handle('chrome-ext-get-webstore-details', async (_, extensionId: string) => {
    return await chromeExtensionManager.getWebStoreDetails(extensionId);
  });

  // Get Web Store categories
  ipcMain.handle('chrome-ext-get-categories', async () => {
    return chromeExtensionManager.getCategories();
  });

  ipcMain.handle('get-ghost-suggestion', async (_, context: string) => {
    try {
      const result = await aiService.getGhostSuggestion(context);
      return { suggestion: result };
    } catch (error) {
      return { suggestion: '' };
    }
  });

  // Ghost Autocomplete: Paste from clipboard
  ipcMain.handle('ghost-paste', async (event) => {
    try {
      const tabManager = getTabManagerForEvent(event);
      if (tabManager) {
        const success = tabManager.paste();
        return { success };
      }
      return { success: false };
    } catch (error) {
      return { success: false };
    }
  });

  // History
  ipcMain.handle('get-history', async (_, options: { limit?: number; search?: string; startDate?: string; endDate?: string }) => {
    const profileId = profileManager.getCurrentProfileId();
    return db.getHistoryWithOptions(profileId || undefined, options);
  });

  ipcMain.handle('get-grouped-history', async (_, options: { limit?: number; sessionId?: string; groupBy?: 'hour' | 'day' | 'domain' }) => {
    return db.getGroupedHistory(options);
  });

  ipcMain.handle('delete-history-item', async (_, id: number) => {
    return db.deleteHistoryItem(id);
  });

  // Concentration tracking
  ipcMain.handle('get-concentration-stats', async (_, tabId: string) => {
    return concentrationTracker.getLiveStats(tabId);
  });

  ipcMain.handle('get-session-concentration', async (_, sessionId: string) => {
    return {
      average: db.getAverageConcentration(sessionId),
      metrics: db.getSessionConcentrationMetrics(sessionId),
    };
  });

  ipcMain.handle('clear-history', async (_, options?: { startDate?: string; endDate?: string }) => {
    const profileId = profileManager.getCurrentProfileId();
    return db.clearHistoryWithOptions(profileId || undefined, options);
  });

  // Downloads
  ipcMain.handle('get-downloads', async () => {
    const downloads = downloadManager.getDownloads();
    // Ensure proper serialization for IPC (convert Date objects to ISO strings)
    return downloads.map(d => ({
      ...d,
      startTime: d.startTime instanceof Date ? d.startTime.toISOString() : d.startTime,
      endTime: d.endTime instanceof Date ? d.endTime.toISOString() : d.endTime,
    }));
  });

  ipcMain.handle('pause-download', async (_, id: string) => {
    return downloadManager.pauseDownload(id);
  });

  ipcMain.handle('resume-download', async (_, id: string) => {
    return downloadManager.resumeDownload(id);
  });

  ipcMain.handle('cancel-download', async (_, id: string) => {
    return downloadManager.cancelDownload(id);
  });

  ipcMain.handle('open-download', async (_, filePath: string) => {
    return shell.openPath(filePath);
  });

  ipcMain.handle('show-download-in-folder', async (_, filePath: string) => {
    return shell.showItemInFolder(filePath);
  });

  // Profile management
  ipcMain.handle('create-profile', async (_, data: { name: string; email: string; password: string; avatar?: string }) => {
    return profileManager.createProfile(data.name, data.email, data.password, data.avatar);
  });

  ipcMain.handle('login', async (_, data: { email: string; password: string }) => {
    return profileManager.login(data.email, data.password);
  });

  ipcMain.handle('logout', async () => {
    return profileManager.logout();
  });

  ipcMain.handle('get-profiles', async () => {
    return profileManager.getAllProfiles();
  });

  ipcMain.handle('get-current-profile', async () => {
    return profileManager.getCurrentProfile();
  });

  ipcMain.handle('switch-profile', async (_, profileId: string) => {
    return profileManager.switchProfile(profileId);
  });

  ipcMain.handle('update-profile', async (_, data: { id: string; name?: string; avatar?: string }) => {
    return profileManager.updateProfile(data.id, data);
  });

  ipcMain.handle('delete-profile', async (_, profileId: string) => {
    return profileManager.deleteProfile(profileId);
  });

  // Browser import
  ipcMain.handle('get-available-browsers', async () => {
    return browserImport.getAvailableBrowsers();
  });

  ipcMain.handle('import-browser-data', async (_, data: { browser: string; options: any }) => {
    const profileId = profileManager.getCurrentProfileId();
    return browserImport.importData(data.browser, data.options, profileId, db);
  });

  ipcMain.handle('get-chrome-profiles', async () => {
    return browserImport.getAllChromeProfiles();
  });

  ipcMain.handle('import-all-chrome-data', async () => {
    return browserImport.importAllChromeProfiles(db);
  });

  ipcMain.handle('import-passwords-csv', async () => {
    return browserImport.importPasswordsFromCSV(db);
  });

  ipcMain.handle('get-password-export-instructions', async () => {
    return browserImport.getChromePasswordExportInstructions();
  });

  // Privacy
  ipcMain.handle('get-privacy-settings', async () => {
    return privacyService.getSettings();
  });

  ipcMain.handle('update-privacy-settings', async (_, settings: any) => {
    return privacyService.updateSettings(settings);
  });

  ipcMain.handle('clear-browsing-data', async (_, options: any) => {
    return privacyService.clearBrowsingData(options);
  });

  // Theme
  ipcMain.handle('get-theme', async () => {
    return db.getSetting('theme') || { 
      accentColor: '#6366f1',
      transparency: 0.15,
      darkMode: true
    };
  });

  ipcMain.handle('set-theme', async (_, theme: any) => {
    db.setSetting('theme', theme);
    mainWindow?.webContents.send('theme-changed', theme);
    return theme;
  });

  // AI settings
  ipcMain.handle('set-openai-key', async (_, key: string) => {
    aiService.setApiKey(key);
    db.setSetting('openai_key', key);
    return true;
  });

  ipcMain.handle('get-openai-key', async () => {
    return db.getSetting('openai_key') || '';
  });

  ipcMain.handle('test-openai-key', async (_, key: string) => {
    return aiService.testApiKey(key);
  });

  ipcMain.handle('dismiss-domain', async (_, url: string) => {
    aiService.dismissDomain(url);
    return true;
  });

  // File dialog
  ipcMain.handle('open-file-dialog', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Documents', extensions: ['pdf', 'doc', 'docx', 'txt', 'md'] },
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    return result.filePaths;
  });

  // Screenshot
  ipcMain.handle('capture-screenshot', async () => {
    return tabManager.captureScreenshot();
  });

  // Print
  ipcMain.handle('print-page', async () => {
    tabManager.printPage();
  });

  // Save page
  ipcMain.handle('save-page', async () => {
    const activeTab = tabManager.getActiveTab();
    if (activeTab) {
      const result = await dialog.showSaveDialog(mainWindow!, {
        defaultPath: `${activeTab.title || 'page'}.html`,
        filters: [
          { name: 'Webpage, Complete', extensions: ['html'] },
          { name: 'Webpage, HTML Only', extensions: ['html'] },
        ],
      });
      if (result.filePath) {
        await tabManager.savePage(result.filePath);
      }
    }
  });

  // Get current URL
  ipcMain.handle('get-current-url', async () => {
    const activeTab = tabManager?.getActiveTab();
    return activeTab?.url || '';
  });
}

// Set up Sid event handlers that depend on tabManager (must be called after createWindow)
function setupSidEventHandlers(): void {
  const sidService = getSidService();
  
  // Set up browser data access for Sid - gives access to ALL browser data
  sidService.setBrowserDataAccess({
    getTabs: async () => tabManager.getTabs(),
    getActiveTab: async () => tabManager.getActiveTab(),
    getTabHistory: async (tabId: string) => {
      const tabs = tabManager.getTabs();
      const tab = tabs.find(t => t.id === tabId);
      // History is part of the tab's navigation state - return empty for now
      return [];
    },
    getAlbums: async () => tabAlbumService.getAlbums(),
    getAlbumTabs: async (albumId: string) => {
      const album = tabAlbumService.getAlbum(albumId);
      return album?.tabIds || [];
    },
    getCurrentSession: async () => sessionManager.getCurrentSession(),
    getSessionHistory: async () => sessionManager.getAllSessions(),
    getResearchHistory: async () => tabAlbumService.getResearchHistory(),
    getRecentSearches: async () => {
      const history = tabAlbumService.getResearchHistory();
      return history.slice(0, 10).map((h: any) => h.query);
    },
    getNotes: async () => {
      return [];
    },
    getBookmarks: async () => {
      return [];
    },
    getDownloadHistory: async () => {
      return downloadManager.getDownloads();
    },
    getSavedSites: async () => {
      const entries = passwordManager.getAllPasswords();
      return entries.map(e => e.domain);
    },
    getExtensions: async () => {
      const builtin = extensionService.getExtensions();
      const chrome = chromeExtensionManager?.getExtensions() || [];
      return [...builtin, ...chrome];
    },
    getFocusLockStatus: async () => {
      const state = focusLockService.getState();
      return {
        active: state.isLocked,
        settings: state,
      };
    },
    getCurrentProfile: async () => {
      return profileManager.getCurrentProfile();
    },
    getBrowsingHistory: async (limit = 50) => {
      try {
        const profileId = profileManager.getCurrentProfile()?.id;
        return db.getHistory(profileId, limit);
      } catch {
        return [];
      }
    },
  });
  
  // Set up Sid event handlers that need tabManager
  sidService.on('show-popup', (popup: SidPopup) => {
    const activeTab = tabManager.getActiveTabWithView();
    if (activeTab?.view && !activeTab.view.webContents.isDestroyed()) {
      const script = sidService.getInjectionScript(popup);
      activeTab.view.webContents.executeJavaScript(script).catch((err: Error) => {
        console.error('[Main] Failed to inject Sid popup:', err);
      });
    }
  });

  // Listen for Sid messages from injected popups
  tabManager.on('sid-dismiss', (popupId: string) => {
    sidService.handlePopupDismissed(popupId);
  });

  tabManager.on('sid-message', async (data: { popupId: string; message: string }) => {
    const response = await sidService.handleUserMessage(data.message, data.popupId);
    
    // Inject response back into the popup
    const activeTab = tabManager.getActiveTabWithView();
    if (activeTab?.view && !activeTab.view.webContents.isDestroyed()) {
      const script = sidService.getResponseInjectionScript(data.popupId, response);
      activeTab.view.webContents.executeJavaScript(script).catch((err: Error) => {
        console.error('[Main] Failed to inject Sid response:', err);
      });
    }
  });

  // Update Sid when page changes
  tabManager.on('url-changed', (data: { tabId: string; url: string; title: string }) => {
    if (sidService.isActive()) {
      sidService.onPageChanged(data.url, data.title);
    }
  });
  
  console.log('[Main] Sid event handlers configured');
}

// App lifecycle
app.whenReady().then(async () => {
  await initServices();
  setupIpcHandlers();
  
  // Clean up empty albums on startup/refresh
  if (tabAlbumService) {
    const cleanedCount = tabAlbumService.cleanupEmptyAlbums();
    if (cleanedCount > 0) {
      console.log(`[Main] Startup: Cleaned up ${cleanedCount} empty albums`);
    }
  }
  
  createWindow();
  
  // Set up Sid handlers that need tabManager (must be after createWindow)
  setupSidEventHandlers();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', async () => {
  // Save session state for crash recovery (don't end, just persist)
  sessionManager?.cleanup();
  
  // Deactivate focus lock before quitting
  if (focusLockService?.isLocked()) {
    await focusLockService.deactivate(true);
  }
  focusLockService?.destroy();
  
  await privacyService.clearAllOnExit();
  db?.close();
});
