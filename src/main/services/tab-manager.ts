import { BrowserView, BrowserWindow, session, Menu, MenuItem, clipboard, app } from 'electron';
import { v4 as uuidv4 } from 'uuid';
import { EventEmitter } from 'events';
import { DatabaseService } from './database';
import { AIService } from './ai-service';
import { SessionManager, Session } from './session-manager';
import { ContentFilterService, contentFilter } from './content-filter';
import { PasswordManager } from './password-manager';
import { ExtensionService } from './extension-service';
import { AlbumService } from './album-service';

export interface Tab {
  id: string;
  url: string;
  title: string;
  favicon: string;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  isActive: boolean;
  view: BrowserView | null;
  zoomLevel: number;
  syncedTabId?: string; // ID of the synced tab this corresponds to (for bi-directional sync)
}

export class TabManager extends EventEmitter {
  private tabs: Map<string, Tab> = new Map();
  private syncedTabIdToLocalId: Map<string, string> = new Map(); // syncedTabId -> localTabId
  private activeTabId: string | null = null;
  private mainWindow: BrowserWindow;
  private db: DatabaseService;
  private aiService: AIService;
  private sessionManager: SessionManager;
  private passwordManager: PasswordManager | null = null;
  private extensionService: ExtensionService | null = null;
  private albumService: AlbumService | null = null;
  private currentSession: Session | null = null;
  private sidebarWidth: number = 320;
  private topBarHeight: number = 127; // TabBar (41) + TopBar (53) + BookmarksBar (33) - includes 1px borders
  private findText: string = '';
  private onTabSyncCallback: ((action: 'created' | 'closed' | 'updated', tab: Omit<Tab, 'view'>) => void) | null = null;

  constructor(
    mainWindow: BrowserWindow,
    db: DatabaseService,
    aiService: AIService,
    sessionManager: SessionManager,
    passwordManager?: PasswordManager,
    extensionService?: ExtensionService,
    skipInitialTab: boolean = false
  ) {
    super();
    this.mainWindow = mainWindow;
    this.db = db;
    this.aiService = aiService;
    this.sessionManager = sessionManager;
    this.passwordManager = passwordManager || null;
    this.extensionService = extensionService || null;

    // Create initial tab unless skipped (for new windows)
    if (!skipInitialTab) {
      this.createTab();
    }
  }

  setExtensionService(extService: ExtensionService): void {
    this.extensionService = extService;
  }

  // Set callback for tab sync (called when tabs are created/closed/updated)
  setTabSyncCallback(callback: (action: 'created' | 'closed' | 'updated', tab: Omit<Tab, 'view'>) => void): void {
    this.onTabSyncCallback = callback;
  }

  // History sync callback
  private onHistorySyncCallback: ((entry: { url: string; title: string }) => void) | null = null;
  
  // Set callback for history sync
  setHistorySyncCallback(callback: (entry: { url: string; title: string }) => void): void {
    this.onHistorySyncCallback = callback;
  }

  setAlbumService(albumSvc: AlbumService): void {
    this.albumService = albumSvc;
  }

  setPasswordManager(pm: PasswordManager): void {
    this.passwordManager = pm;
  }

  setCurrentSession(session: Session | null): void {
    this.currentSession = session;
    
    // Update content filter context
    if (session) {
      contentFilter.setSessionContext({
        goal: session.goal,
        context: session.context || '',
        keywords: ContentFilterService.extractKeywords(session.goal),
      });
    } else {
      contentFilter.setSessionContext(null);
    }
  }

  setSidebarWidth(width: number): void {
    this.sidebarWidth = width;
  }
  
  // Animate sidebar width change smoothly
  animateSidebarWidth(targetWidth: number, duration: number): void {
    const startWidth = this.sidebarWidth;
    const startTime = Date.now();
    
    const animate = () => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);
      
      // Ease out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      
      this.sidebarWidth = Math.round(startWidth + (targetWidth - startWidth) * eased);
      this.updateAllViewBounds();
      
      if (progress < 1) {
        setTimeout(animate, 16); // ~60fps
      }
    };
    
    animate();
  }

  setTopBarHeight(height: number): void {
    this.topBarHeight = height;
  }

  createTab(url?: string, syncedTabId?: string, afterTabId?: string): Omit<Tab, 'view'> & { view: null } {
    const id = uuidv4();
    
    // Check if this is an internal URL (lockin://)
    const isInternalUrl = url?.startsWith('lockin://');
    console.log(`[TabManager] createTab() called with: ${url}, isInternal: ${isInternalUrl}, syncedTabId: ${syncedTabId}, afterTabId: ${afterTabId}`);
    
    // For internal URLs, don't create a BrowserView - the renderer will handle display
    // For regular URLs, create a BrowserView for web content
    const view = isInternalUrl ? null : new BrowserView({
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        plugins: true, // Enable PDF viewer and other plugins
        webviewTag: false,
        allowRunningInsecureContent: false,
        webgl: true,
        partition: 'persist:lockin', // Use persistent session for downloads/plugins
        // CPU-saving optimizations for web content
        backgroundThrottling: true, // Throttle inactive tabs
        spellcheck: false, // Disable spellcheck to save CPU
        enableWebSQL: false,
        v8CacheOptions: 'bypassHeatCheck',
        autoplayPolicy: 'user-gesture-required',
        disableHtmlFullscreenWindowResize: true,
      },
    });

    // Set transparent background to show website's original colors
    // The webpage will render with its own background
    if (view) {
      view.setBackgroundColor('#00000000');
    }

    // Get title for internal URLs
    let title = 'New Tab';
    if (isInternalUrl && url) {
      if (url.startsWith('lockin://research')) {
        const params = new URLSearchParams(url.split('?')[1] || '');
        const query = params.get('q') || '';
        title = `AI Research: ${query}`;
      }
    }

    const tab: Tab = {
      id,
      url: url || '',
      title,
      favicon: isInternalUrl ? '✨' : '', // Use emoji for internal tabs
      isLoading: false,
      canGoBack: false,
      canGoForward: false,
      isActive: false,
      view,
      zoomLevel: 1,
      syncedTabId,
    };

    // Insert tab at the correct position (after afterTabId if specified)
    if (afterTabId && this.tabs.has(afterTabId)) {
      // Rebuild the Map to insert the new tab after afterTabId
      const newTabs = new Map<string, Tab>();
      for (const [existingId, existingTab] of this.tabs) {
        newTabs.set(existingId, existingTab);
        if (existingId === afterTabId) {
          // Insert new tab right after afterTabId
          newTabs.set(id, tab);
        }
      }
      this.tabs = newTabs;
      console.log(`[TabManager] Inserted new tab ${id} after ${afterTabId}`);
    } else {
      // Default: add to end
    this.tabs.set(id, tab);
    }
    
    // Track synced tab mapping
    if (syncedTabId) {
      this.syncedTabIdToLocalId.set(syncedTabId, id);
    }
    
    // Only setup view events if we have a view
    if (view) {
      this.setupViewEvents(tab);
    }

    // Switch to new tab
    this.switchTab(id);

    // Navigate if URL provided (but not for internal URLs)
    if (url && !isInternalUrl && view) {
      this.navigateTab(id, url);
    }

    this.notifyTabsChanged();
    
    // Notify sync callback for cloud sync - but NOT if this tab was opened from a remote device
    // (syncedTabId being present means it came from another device, no need to re-sync)
    if (this.onTabSyncCallback && url && !syncedTabId) {
      const { view: _, ...tabWithoutView } = tab;
      this.onTabSyncCallback('created', tabWithoutView);
    }
    
    // Return serializable version (without BrowserView)
    return { ...tab, view: null };
  }

  private setupViewEvents(tab: Tab): void {
    if (!tab.view) return;

    const webContents = tab.view.webContents;

    // LAYER 1: Pre-Navigation URL Blocking
    webContents.on('will-navigate', (event, url) => {
      if (this.currentSession) {
        const filterResult = contentFilter.checkUrlPreNavigation(url);
        
        if (filterResult.shouldBlock) {
          event.preventDefault();
          
          // Notify renderer about the blocked navigation
          this.mainWindow.webContents.send('distraction-detected', {
            url,
            reason: filterResult.reason,
            suggestion: filterResult.suggestion,
            tabId: tab.id,
            blocked: true,
          });
          
          console.log(`[Lockin] BLOCKED: ${url} - ${filterResult.reason}`);
        }
      }
    });

    // Also intercept new window requests
    webContents.setWindowOpenHandler(({ url }) => {
      if (this.currentSession) {
        const filterResult = contentFilter.checkUrlPreNavigation(url);
        
        if (filterResult.shouldBlock) {
          this.mainWindow.webContents.send('distraction-detected', {
            url,
            reason: filterResult.reason,
            suggestion: filterResult.suggestion,
            tabId: tab.id,
            blocked: true,
          });
          
          console.log(`[Lockin] BLOCKED NEW WINDOW: ${url} - ${filterResult.reason}`);
          return { action: 'deny' };
        }
      }
      
      // Open in new tab instead of new window (position after the tab that opened it)
      this.createTab(url, undefined, tab.id);
      return { action: 'deny' };
    });

    webContents.on('did-start-loading', () => {
      tab.isLoading = true;
      this.notifyTabUpdate(tab);
    });

    webContents.on('did-stop-loading', () => {
      tab.isLoading = false;
      this.notifyTabUpdate(tab);
    });

    webContents.on('did-navigate', (_, url) => {
      // Skip internal URLs - they should NEVER appear in BrowserView navigation
      if (url.startsWith('lockin://')) {
        console.log('[TabManager] WARNING: did-navigate fired for internal URL:', url);
        return;
      }
      tab.url = url;
      tab.canGoBack = webContents.navigationHistory.canGoBack();
      tab.canGoForward = webContents.navigationHistory.canGoForward();
      this.notifyTabUpdate(tab);
      // Track visit immediately (history will be updated when title is ready)
      this.trackPageVisit(tab, url);
      this.injectAutofillScript(tab, url);
      this.injectExtensionScripts(tab, url);
      this.injectYouTubeFilter(tab, url);
      this.injectGoogleSearchFilter(tab, url);
    });

    webContents.on('did-navigate-in-page', (_, url) => {
      // Skip internal URLs
      if (url.startsWith('lockin://')) {
        return;
      }
      tab.url = url;
      tab.canGoBack = webContents.navigationHistory.canGoBack();
      tab.canGoForward = webContents.navigationHistory.canGoForward();
      this.notifyTabUpdate(tab);
      // Track SPA navigation to history as well
      this.trackPageVisit(tab, url);
      // Re-inject filters for SPA navigation (YouTube, Google)
      this.injectYouTubeFilter(tab, url);
      this.injectGoogleSearchFilter(tab, url);
      // Also run AI scan for SPA navigations
      this.performAIContentScan(tab, url);
    });

    // AI-powered content scanning after page loads
    webContents.on('dom-ready', () => {
      const url = webContents.getURL();
      this.performAIContentScan(tab, url);
    });
    
    // Also scan on page finish load for dynamic content
    webContents.on('did-finish-load', () => {
      const url = webContents.getURL();
      // Delay to let dynamic content load
      setTimeout(() => this.performAIContentScan(tab, url), 500);
    });

    webContents.on('page-title-updated', (_, title) => {
      tab.title = title || 'New Tab';
      this.notifyTabUpdate(tab);
      // Update history with proper title now that it's available
      this.updateHistoryTitle(tab);
    });

    webContents.on('page-favicon-updated', (_, favicons) => {
      if (favicons.length > 0) {
        tab.favicon = favicons[0];
        this.notifyTabUpdate(tab);
      }
    });

    // Listen for console messages to handle Note Overlay unified storage, password saves, and overlay modals
    webContents.on('console-message', (_, level, message) => {
      // Handle Notes save
      if (message.startsWith('[LOCKIN_NOTES_SAVE]:')) {
        try {
          const base64Notes = message.replace('[LOCKIN_NOTES_SAVE]:', '');
          // Decode base64 to UTF-8 using Buffer (Node.js compatible)
          const notes = Buffer.from(base64Notes, 'base64').toString('utf-8');
          this.db.setSetting('unified_notes', notes);
          console.log('[TabManager] Unified notes saved:', notes.length, 'chars');
        } catch (err) {
          console.error('[TabManager] Failed to save unified notes:', err);
        }
      }
      
      // Handle Create Album from injected modal
      if (message.startsWith('__LOCKIN_CREATE_ALBUM__')) {
        try {
          const data = JSON.parse(message.replace('__LOCKIN_CREATE_ALBUM__', ''));
          console.log('[TabManager] Album created from overlay (setupViewEvents):', data);
          this.mainWindow.webContents.send('album-created-from-overlay', data);
        } catch (err) {
          console.error('[TabManager] Failed to parse album creation data:', err);
        }
      }
      
      // Handle Context Menu actions from injected menu
      if (message.startsWith('__LOCKIN_CONTEXT_MENU__')) {
        const action = message.replace('__LOCKIN_CONTEXT_MENU__', '');
        console.log('[TabManager] Context menu action (setupViewEvents):', action);
        this.mainWindow.webContents.send('context-menu-action', action);
      }
      
      // Handle Sid AI Companion events
      if (message.startsWith('__SID_DISMISS__')) {
        const popupId = message.replace('__SID_DISMISS__', '');
        console.log('[TabManager] Sid popup dismissed:', popupId);
        this.emit('sid-dismiss', popupId);
      }
      
      if (message.startsWith('__SID_MESSAGE__')) {
        const parts = message.replace('__SID_MESSAGE__', '').split('__');
        if (parts.length >= 2) {
          const popupId = parts[0];
          const userMessage = parts.slice(1).join('__'); // In case message contains __
          console.log('[TabManager] Sid message from user:', { popupId, message: userMessage });
          this.emit('sid-message', { popupId, message: userMessage });
        }
      }
    });

    webContents.on('did-fail-load', (_, errorCode, errorDescription, validatedURL, isMainFrame) => {
      // Network error codes that should trigger offline game
      const networkErrors = [-2, -6, -7, -15, -100, -101, -102, -104, -105, -106, -118, -130, -137, -138, -200, -201, -202];
      
      // Check for network errors FIRST (on main frame only)
      if (isMainFrame && networkErrors.includes(errorCode)) {
        console.log(`[TabManager] Network error detected: ${errorCode} - ${errorDescription}`);
        tab.isLoading = false;
        this.notifyTabUpdate(tab);
        this.mainWindow.webContents.send('network-error', {
          tabId: tab.id,
          error: errorDescription,
        });
        return; // Don't show error page - let the game show instead
      }
      
      // Ignore: aborted loads (-3), blocked by client (-20, -21), and sub-frame errors
      const ignoredErrors = [-3, -20, -21, -109, -324, -501, -502, -503];
      
      if (!isMainFrame || ignoredErrors.includes(errorCode)) {
        tab.isLoading = false;
        this.notifyTabUpdate(tab);
        return;
      }
      
      // Also ignore tracking/ad domains
      try {
        const url = new URL(validatedURL);
        const trackerDomains = ['doubleclick', 'googlesyndication', 'googleadservices', 'adservice', 'tapad', 'adex', 'tracking', 'analytics', 'pixel', 'beacon'];
        if (trackerDomains.some(d => url.hostname.includes(d))) {
          return;
        }
      } catch {}
      
      tab.isLoading = false;
      this.notifyTabUpdate(tab);
      
      // Show error page only for actual navigation errors on main frame
      webContents.loadURL(`data:text/html,
        <html>
          <head>
            <style>
              body {
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
                background: #0a0a0f;
                color: #f8fafc;
                display: flex;
                align-items: center;
                justify-content: center;
                height: 100vh;
                margin: 0;
              }
              .error {
                text-align: center;
                max-width: 400px;
              }
              h1 { color: #ef4444; margin-bottom: 16px; }
              p { color: #94a3b8; }
              .url { 
                background: rgba(255,255,255,0.05); 
                padding: 8px 16px; 
                border-radius: 8px; 
                word-break: break-all;
                margin: 16px 0;
                font-size: 12px;
              }
              button {
                background: #6366f1;
                color: white;
                border: none;
                padding: 12px 24px;
                border-radius: 8px;
                cursor: pointer;
                font-size: 14px;
                margin-top: 16px;
              }
              button:hover { background: #4f46e5; }
            </style>
          </head>
          <body>
            <div class="error">
              <h1>This site cannot be reached</h1>
              <p class="url">${encodeURIComponent(validatedURL).substring(0, 100)}</p>
              <p>${errorDescription || 'Connection failed'}</p>
              <button onclick="history.back()">Go Back</button>
            </div>
          </body>
        </html>
      `);
    });

    // Handle certificate errors
    webContents.on('certificate-error', (event, url, error, certificate, callback) => {
      // In production, you'd want to be more careful here
      event.preventDefault();
      callback(true);
    });

    // Setup password save listener (once per tab)
    this.setupPasswordListener(tab);
    
    // Setup context menu for BrowserView
    this.setupContextMenu(tab);
  }

  private async injectAutofillScript(tab: Tab, url: string): Promise<void> {
    if (!this.passwordManager || !tab.view || tab.view.webContents.isDestroyed()) return;
    
    try {
      // Get saved credentials for this domain
      const domain = new URL(url).hostname;
      const credentials = this.passwordManager.getCredentialsForDomain(domain);
      
      // Inject autofill script with credentials
      const script = this.passwordManager.getAutofillScript(credentials);
      await tab.view.webContents.executeJavaScript(script).catch(() => {});
      
      // Inject postMessage listener (safe to run multiple times due to flag)
      await tab.view.webContents.executeJavaScript(`
        if (!window.__LOCKIN_MSG_LISTENER__) {
          window.__LOCKIN_MSG_LISTENER__ = true;
          window.addEventListener('message', function(event) {
            if (event.data && event.data.type === 'LOCKIN_SHOW_SAVE_PROMPT') {
              console.log('__LOCKIN_SAVE_PROMPT__' + JSON.stringify({
                url: event.data.url,
                username: event.data.username,
                password: event.data.password
              }));
            } else if (event.data && event.data.type === 'LOCKIN_SAVE_CREDENTIALS') {
              console.log('__LOCKIN_SAVE_CREDS__' + JSON.stringify({
                domain: event.data.domain,
                username: event.data.username,
                password: event.data.password
              }));
            }
          });
        }
      `).catch(() => {});
      
    } catch (error) {
      // Silently fail - autofill is optional
    }
  }

  // Setup console-message listener once per tab for password saving and overlay modals
  private setupPasswordListener(tab: Tab): void {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    
    tab.view.webContents.on('console-message', (event, level, message) => {
      // Log all Lockin messages for debugging
      if (message.includes('__LOCKIN_')) {
        console.log(`[TabManager] Console message (level ${level}):`, message.substring(0, 100));
      }
      
      if (message.startsWith('__LOCKIN_SAVE_PROMPT__')) {
        try {
          const data = JSON.parse(message.replace('__LOCKIN_SAVE_PROMPT__', ''));
          this.mainWindow.webContents.send('show-password-prompt', {
            url: data.url,
            username: data.username,
            password: data.password
          });
        } catch {}
      } else if (message.startsWith('__LOCKIN_SAVE_CREDS__')) {
        try {
          const data = JSON.parse(message.replace('__LOCKIN_SAVE_CREDS__', ''));
          if (this.passwordManager) {
            this.passwordManager.saveCredentials(data.domain, data.username, data.password);
          }
        } catch {}
      }
      // NOTE: __LOCKIN_CREATE_ALBUM__ and __LOCKIN_CONTEXT_MENU__ are handled in setupViewEvents
      // Do NOT add duplicate handlers here
    });
  }

  // Setup context menu for BrowserView
  private setupContextMenu(tab: Tab): void {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;

    tab.view.webContents.on('context-menu', (event, params) => {
      event.preventDefault(); // Prevent default browser context menu
      
      const menu = new Menu();
      const pageUrl = tab.url || '';
      const pageTitle = tab.title || '';

      // Link options
      if (params.linkURL) {
        menu.append(new MenuItem({
          label: 'Open Link in New Tab',
          click: () => this.createTab(params.linkURL, undefined, tab.id),
        }));
        menu.append(new MenuItem({
          label: 'Copy Link Address',
          click: () => clipboard.writeText(params.linkURL),
        }));
        menu.append(new MenuItem({ type: 'separator' }));
      }

      // Selection options - Add to Album with submenu
      if (params.selectionText) {
        menu.append(new MenuItem({
          label: 'Copy',
          click: () => clipboard.writeText(params.selectionText),
        }));
        menu.append(new MenuItem({
          label: `Search Google for "${params.selectionText.substring(0, 20)}${params.selectionText.length > 20 ? '...' : ''}"`,
          click: () => this.createTab(`https://www.google.com/search?q=${encodeURIComponent(params.selectionText)}`),
        }));
        
        // Add to Album with submenu showing all albums
        const albums = this.albumService?.getAlbums() || [];
        
        if (albums.length > 0) {
          const albumSubmenu = new Menu();
          
          albums.forEach(album => {
            albumSubmenu.append(new MenuItem({
              label: `${album.icon} ${album.name}`,
              click: async () => {
                // For calendar albums, send to renderer to show event modal
                if (album.type === 'calendar') {
                  console.log('[TabManager] Calendar album clicked, opening event modal');
                  this.mainWindow.webContents.send('show-album-picker', {
                    selectedText: params.selectionText,
                    sourceUrl: pageUrl,
                    sourceTitle: pageTitle,
                    targetAlbumId: album.id,
                  });
                } else {
                  try {
                    await this.albumService?.addItem(album.id, params.selectionText, pageUrl, pageTitle);
                    this.mainWindow.webContents.send('album-item-added', { 
                      albumId: album.id, 
                      albumName: album.name 
                    });
                  } catch (error) {
                    console.error('Failed to add to album:', error);
                  }
                }
              },
            }));
          });
          
          albumSubmenu.append(new MenuItem({ type: 'separator' }));
          albumSubmenu.append(new MenuItem({
            label: '+ Create New Album...',
            click: () => {
              this.mainWindow.webContents.send('show-album-picker', {
                selectedText: params.selectionText,
                sourceUrl: pageUrl,
                sourceTitle: pageTitle,
                openCreateModal: true,
              });
            },
          }));
          
          menu.append(new MenuItem({
            label: 'Add to Album',
            submenu: albumSubmenu,
          }));
        } else {
          // No albums - show option to create one
          menu.append(new MenuItem({
            label: 'Add to Album',
            click: () => {
              this.mainWindow.webContents.send('show-album-picker', {
                selectedText: params.selectionText,
                sourceUrl: pageUrl,
                sourceTitle: pageTitle,
                openCreateModal: true,
              });
            },
          }));
        }
        
        menu.append(new MenuItem({ type: 'separator' }));
      }

      // Image options
      if (params.mediaType === 'image') {
        menu.append(new MenuItem({
          label: 'Save Image As...',
          click: async () => {
            try {
              const { dialog, net } = require('electron');
              const path = require('path');
              const fs = require('fs');
              
              // Get filename from URL
              const urlObj = new URL(params.srcURL);
              let defaultName = path.basename(urlObj.pathname) || 'image';
              if (!path.extname(defaultName)) {
                defaultName += '.png';
              }
              
              const { filePath } = await dialog.showSaveDialog(this.mainWindow, {
                defaultPath: defaultName,
                filters: [
                  { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'] },
                  { name: 'All Files', extensions: ['*'] }
                ]
              });
              
              if (filePath) {
                // Download the image
                const request = net.request(params.srcURL);
                const chunks: Buffer[] = [];
                
                request.on('response', (response: Electron.IncomingMessage) => {
                  response.on('data', (chunk: Buffer) => chunks.push(chunk));
                  response.on('end', () => {
                    const buffer = Buffer.concat(chunks);
                    fs.writeFileSync(filePath, buffer);
                  });
                });
                
                request.end();
              }
            } catch (error) {
              console.error('Failed to save image:', error);
            }
          },
        }));
        menu.append(new MenuItem({
          label: 'Copy Image',
          click: () => {
            if (tab.view && !tab.view.webContents.isDestroyed()) {
              tab.view.webContents.copyImageAt(params.x, params.y);
            }
          },
        }));
        menu.append(new MenuItem({
          label: 'Copy Image Address',
          click: () => clipboard.writeText(params.srcURL),
        }));
        menu.append(new MenuItem({
          label: 'Open Image in New Tab',
          click: () => this.createTab(params.srcURL, undefined, tab.id),
        }));
        menu.append(new MenuItem({ type: 'separator' }));
      }

      // Navigation options
      menu.append(new MenuItem({
        label: 'Back',
        enabled: tab.canGoBack,
        click: () => this.goBack(),
      }));
      menu.append(new MenuItem({
        label: 'Forward',
        enabled: tab.canGoForward,
        click: () => this.goForward(),
      }));
      menu.append(new MenuItem({
        label: 'Reload',
        click: () => this.reload(),
      }));
      menu.append(new MenuItem({ type: 'separator' }));

      // Page options
      if (params.isEditable) {
        menu.append(new MenuItem({
          label: 'Cut',
          enabled: params.editFlags.canCut,
          click: () => tab.view?.webContents.cut(),
        }));
        menu.append(new MenuItem({
          label: 'Paste',
          enabled: params.editFlags.canPaste,
          click: () => tab.view?.webContents.paste(),
        }));
        menu.append(new MenuItem({ type: 'separator' }));
      }

      menu.append(new MenuItem({
        label: 'View Page Source',
        click: () => this.createTab(`view-source:${tab.url}`),
      }));
      
      // Only show Inspect in development mode
      if (!app.isPackaged) {
      menu.append(new MenuItem({
        label: 'Inspect',
        click: () => tab.view?.webContents.openDevTools({ mode: 'detach' }),
      }));
      }

      menu.popup({ window: this.mainWindow });
    });
  }

  // Inject enabled extension scripts into the page
  // Inject comprehensive YouTube filter - hide recommendations, AI-powered content filtering
  private async injectYouTubeFilter(tab: Tab, url: string): Promise<void> {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    if (!url.includes('youtube.com')) return;
    if (!this.currentSession) return;
    
    const sessionGoal = this.currentSession.goal || '';
    
    // Inject CSS to hide recommendations
    const cssScript = `
      (function() {
        if (document.getElementById('lockin-youtube-filter')) return;
        
        const style = document.createElement('style');
        style.id = 'lockin-youtube-filter';
        style.textContent = \`
          /* Hide YouTube homepage recommendations */
          ytd-browse[page-subtype="home"] ytd-rich-grid-renderer,
          ytd-browse[page-subtype="home"] #contents.ytd-rich-grid-renderer,
          
          /* Hide sidebar recommendations on watch page */
          #secondary #related,
          ytd-watch-next-secondary-results-renderer,
          
          /* Hide end screen recommendations */
          .ytp-endscreen-content,
          .ytp-ce-element,
          
          /* Hide shorts */
          ytd-reel-shelf-renderer,
          ytd-shorts,
          [is-shorts],
          
          /* Hide "For You" sections */
          ytd-rich-section-renderer {
            display: none !important;
          }
          
          /* Placeholder message for homepage */
          ytd-browse[page-subtype="home"] #primary::before {
            content: "🔒 Recommendations hidden. Use search bar to find content about: ${sessionGoal.slice(0, 50).replace(/"/g, '')}";
            display: block;
            padding: 80px 40px;
            text-align: center;
            font-size: 16px;
            color: #606060;
            background: #f9f9f9;
            border-radius: 12px;
            margin: 20px;
          }
          
          /* Style for AI-hidden items */
          .lockin-ai-hidden-video {
            opacity: 0.1 !important;
            filter: blur(10px) grayscale(100%) !important;
            pointer-events: none !important;
            position: relative !important;
          }
          .lockin-ai-badge {
            position: absolute;
            top: 8px;
            right: 8px;
            background: #ef4444;
            color: white;
            padding: 4px 8px;
            font-size: 10px;
            border-radius: 4px;
            z-index: 100;
            font-weight: bold;
          }
          .lockin-checking {
            opacity: 0.5;
            position: relative;
          }
          .lockin-checking::before {
            content: "AI checking...";
            position: absolute;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background: rgba(99, 102, 241, 0.9);
            color: white;
            padding: 4px 12px;
            border-radius: 4px;
            font-size: 11px;
            z-index: 10;
          }
        \`;
        document.head.appendChild(style);
        console.log('[Lockin YouTube] CSS filter injected');
      })();
    `;
    
    try {
      await tab.view.webContents.executeJavaScript(cssScript);
      
      // For video watch pages, do AI check
      if (url.includes('/watch')) {
        this.checkYouTubeVideoWithAI(tab, url, sessionGoal);
      }
    } catch (error) {
      console.error('[TabManager] Failed to inject YouTube filter:', error);
    }
  }
  
  // AI-powered YouTube video check
  private async checkYouTubeVideoWithAI(tab: Tab, url: string, sessionGoal: string): Promise<void> {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    
    // Wait for page to load and get video info
    setTimeout(async () => {
      try {
        const videoInfo = await tab.view!.webContents.executeJavaScript(`
          (function() {
            const title = document.querySelector('h1.ytd-video-primary-info-renderer')?.textContent?.trim() ||
                         document.querySelector('yt-formatted-string.ytd-watch-metadata')?.textContent?.trim() ||
                         document.title.replace(' - YouTube', '').trim();
            const channel = document.querySelector('#channel-name a')?.textContent?.trim() || '';
            const description = document.querySelector('#description-inline-expander')?.textContent?.slice(0, 200) || '';
            return JSON.stringify({ title, channel, description });
          })();
        `);
        
        const { title, channel, description } = JSON.parse(videoInfo);
        console.log('[YouTube AI] Checking video:', title);
        
        if (!title) return;
        
        // Call AI to check relevance
        const aiDecision = await this.checkYouTubeVideoRelevanceAI(title, channel, description, sessionGoal);
        
        if (!aiDecision.relevant) {
          // Show blocking overlay
          const blockScript = `
            (function() {
              if (document.getElementById('lockin-video-warning')) return;
              
              const warning = document.createElement('div');
              warning.id = 'lockin-video-warning';
              warning.style.cssText = \`
                position: fixed;
                top: 0;
                left: 0;
                right: 0;
                bottom: 0;
                background: rgba(0, 0, 0, 0.97);
                z-index: 99999;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                color: white;
                font-family: -apple-system, BlinkMacSystemFont, sans-serif;
              \`;
              
              const content = document.createElement('div');
              content.style.cssText = 'text-align: center; max-width: 500px; padding: 20px;';
              
              const icon = document.createElement('div');
              icon.style.cssText = 'font-size: 64px; margin-bottom: 24px;';
              icon.textContent = '🚫';
              content.appendChild(icon);
              
              const h2 = document.createElement('h2');
              h2.style.cssText = 'font-size: 24px; margin-bottom: 16px; color: #ef4444;';
              h2.textContent = 'Video Not Related to Your Goal';
              content.appendChild(h2);
              
              const p1 = document.createElement('p');
              p1.style.cssText = 'color: #9ca3af; margin-bottom: 8px;';
              p1.textContent = 'AI determined this video is not relevant to:';
              content.appendChild(p1);
              
              const goalP = document.createElement('p');
              goalP.style.cssText = 'color: #6366f1; font-size: 18px; margin-bottom: 16px; font-weight: 500;';
              goalP.textContent = '"${sessionGoal.slice(0, 60).replace(/"/g, '')}"';
              content.appendChild(goalP);
              
              const reasonP = document.createElement('p');
              reasonP.style.cssText = 'color: #6b7280; font-size: 14px; margin-bottom: 24px; font-style: italic;';
              reasonP.textContent = "${aiDecision.reason.replace(/"/g, '').replace(/\n/g, ' ').slice(0, 100)}";
              content.appendChild(reasonP);
              
              const btnDiv = document.createElement('div');
              btnDiv.style.cssText = 'display: flex; gap: 12px; justify-content: center;';
              
              const backBtn = document.createElement('button');
              backBtn.id = 'lockin-go-back';
              backBtn.style.cssText = 'background: #6366f1; color: white; border: none; padding: 14px 28px; border-radius: 8px; cursor: pointer; font-size: 14px; font-weight: 500;';
              backBtn.textContent = '← Go Back';
              backBtn.onclick = () => history.back();
              btnDiv.appendChild(backBtn);
              
              const contBtn = document.createElement('button');
              contBtn.id = 'lockin-continue';
              contBtn.style.cssText = 'background: #374151; color: #9ca3af; border: 1px solid #4b5563; padding: 14px 28px; border-radius: 8px; cursor: pointer; font-size: 14px;';
              contBtn.textContent = 'Continue Anyway';
              contBtn.onclick = () => warning.remove();
              btnDiv.appendChild(contBtn);
              
              content.appendChild(btnDiv);
              warning.appendChild(content);
              document.body.appendChild(warning);
            })();
          `;
          await tab.view!.webContents.executeJavaScript(blockScript);
        }
      } catch (error) {
        console.error('[YouTube AI] Video check failed:', error);
      }
    }, 1500);
  }
  
  // AI decision for individual YouTube video
  private async checkYouTubeVideoRelevanceAI(
    title: string,
    channel: string,
    description: string,
    sessionGoal: string
  ): Promise<{ relevant: boolean; reason: string }> {
    try {
      const prompt = `You are a strict focus assistant. The user's study/work goal is: "${sessionGoal}"

Analyze this YouTube video and determine if it's RELEVANT to their goal:

Video Title: "${title}"
Channel: "${channel}"
Description snippet: "${description.slice(0, 150)}"

Rules:
- Be STRICT - YouTube is full of distractions
- ALLOW: Educational content, tutorials, lectures, documentaries DIRECTLY related to the goal
- BLOCK: Entertainment, gaming, vlogs, music videos, comedy, memes, reaction videos, unrelated topics
- If uncertain, lean towards BLOCKING

Respond with JSON only:
{"relevant": true/false, "reason": "brief explanation"}`;

      const response = await this.aiService.chat([{ role: 'user', content: prompt }], 0.1);
      
      const jsonMatch = response.match(/\{[\s\S]*"relevant"[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        return { relevant: !!parsed.relevant, reason: parsed.reason || '' };
      }
    } catch (error) {
      console.error('[YouTube AI] Decision failed:', error);
    }
    return { relevant: true, reason: '' }; // Allow on error
  }

  // AI-powered content scanning to hide irrelevant results - ALWAYS runs for search pages
  private async performAIContentScan(tab: Tab, url: string): Promise<void> {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    if (!this.currentSession) return;
    
    const sessionGoal = this.currentSession.goal || '';
    
    console.log('[AI Scan] Starting scan for:', url, 'Goal:', sessionGoal);
    
    // Google Search AI Scan - ALWAYS filter search results with AI
    if (url.includes('google.com/search')) {
      console.log('[Google AI] Initiating search results scan...');
      
      // Run scan with slight delay to ensure content loads
      setTimeout(async () => {
        try {
          // Mark results as being checked
          await tab.view!.webContents.executeJavaScript(`
            (function() {
              const style = document.createElement('style');
              style.id = 'lockin-scan-style';
              style.textContent = \`
                .lockin-ai-hidden-result {
                  opacity: 0.1 !important;
                  filter: blur(8px) grayscale(100%) !important;
                  pointer-events: none !important;
                  position: relative !important;
                }
                .lockin-ai-badge {
                  position: absolute !important;
                  top: 4px !important;
                  right: 4px !important;
                  background: #ef4444 !important;
                  color: white !important;
                  padding: 3px 10px !important;
                  font-size: 11px !important;
                  border-radius: 4px !important;
                  z-index: 1000 !important;
                  font-weight: 600 !important;
                }
              \`;
              if (!document.getElementById('lockin-scan-style')) {
                document.head.appendChild(style);
              }
            })();
          `);
          
          // Extract ALL search results for AI analysis
          const resultsData = await tab.view!.webContents.executeJavaScript(`
            (function() {
              const results = [];
              // Get main search results
              document.querySelectorAll('div.g, div[data-hveid][data-ved]').forEach((el, idx) => {
                const title = el.querySelector('h3')?.textContent || '';
                const snippet = el.querySelector('.VwiC3b, [data-sncf]')?.textContent || '';
                const link = el.querySelector('a')?.href || '';
                if (title && title.length > 3) {
                  results.push({ idx, title, snippet: snippet.slice(0, 150), link });
                }
              });
              return JSON.stringify(results.slice(0, 25));
            })();
          `);
          
          const results = JSON.parse(resultsData);
          console.log('[Google AI] Found', results.length, 'search results to analyze');
          
          if (results.length === 0) return;
          
          // Call AI to analyze and decide what to hide
          const aiDecision = await this.getAIContentDecision(results, sessionGoal);
          
          console.log('[Google AI] AI decision - hiding indices:', aiDecision.hideIndices);
          
          // Apply AI filtering to results
          const applyScript = `
            (function() {
              const indicesToHide = ${JSON.stringify(aiDecision.hideIndices)};
              const allResults = document.querySelectorAll('div.g, div[data-hveid][data-ved]');
              let hiddenCount = 0;
              
              allResults.forEach((el, idx) => {
                const title = el.querySelector('h3')?.textContent || '';
                if (!title || title.length <= 3) return;
                
                if (indicesToHide.includes(idx)) {
                  el.classList.add('lockin-ai-hidden-result');
                  el.style.opacity = '0.1';
                  el.style.filter = 'blur(8px) grayscale(100%)';
                  el.style.pointerEvents = 'none';
                  el.style.position = 'relative';
                  
                  if (!el.querySelector('.lockin-ai-badge')) {
                    const badge = document.createElement('div');
                    badge.className = 'lockin-ai-badge';
                    badge.textContent = 'Not related - Hidden by AI';
                    el.appendChild(badge);
                  }
                  hiddenCount++;
                }
              });
              
              // Also blur image carousels
              document.querySelectorAll('[data-lpage], .isv-r, g-scrolling-carousel').forEach(el => {
                el.style.opacity = '0.25';
                el.style.filter = 'blur(4px)';
              });
              
              // Hide "People also ask" that's unrelated
              document.querySelectorAll('div.related-question-pair').forEach(el => {
                el.style.opacity = '0.3';
              });
              
              console.log('[Lockin AI] Google filtering complete - hidden ' + hiddenCount + ' results');
              return hiddenCount;
            })();
          `;
          
          const hiddenCount = await tab.view!.webContents.executeJavaScript(applyScript);
          console.log('[Google AI] Successfully hidden', hiddenCount, 'irrelevant results');
          
        } catch (error) {
          console.error('[Google AI] Scan failed:', error);
        }
      }, 1200);
    }
    
    // YouTube AI Scan for search results - with search query check and infinite scroll support
    if (url.includes('youtube.com/results')) {
      console.log('[YouTube AI] Initiating YouTube search scan...');
      
      // Extract search query from URL
      const searchMatch = url.match(/search_query=([^&]+)/);
      const searchQuery = searchMatch ? decodeURIComponent(searchMatch[1].replace(/\+/g, ' ')) : '';
      
      console.log('[YouTube AI] Search query:', searchQuery, 'Goal:', sessionGoal);
      
      // First check if the search query itself is related to the goal
      const queryRelevance = await this.checkYouTubeSearchQueryRelevance(searchQuery, sessionGoal);
      
      if (!queryRelevance.relevant) {
        // Show blocking warning - search is not related at all
        console.log('[YouTube AI] Search query NOT relevant - showing warning');
        
        const blockScript = `
          (function() {
            if (document.getElementById('lockin-yt-search-warning')) return;
            
            const warning = document.createElement('div');
            warning.id = 'lockin-yt-search-warning';
            warning.style.cssText = \`
              position: fixed;
              top: 0;
              left: 0;
              right: 0;
              bottom: 0;
              background: rgba(0, 0, 0, 0.97);
              z-index: 99999;
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              color: white;
              font-family: -apple-system, BlinkMacSystemFont, sans-serif;
            \`;
            
            // Build content safely without innerHTML
            const content = document.createElement('div');
            content.style.cssText = 'text-align: center; max-width: 550px; padding: 20px;';
            
            const icon = document.createElement('div');
            icon.style.cssText = 'font-size: 64px; margin-bottom: 24px;';
            icon.textContent = '🚫';
            content.appendChild(icon);
            
            const title = document.createElement('h2');
            title.style.cssText = 'font-size: 26px; margin-bottom: 16px; color: #ef4444;';
            title.textContent = 'YouTube Search Not Related';
            content.appendChild(title);
            
            const goalLabel = document.createElement('p');
            goalLabel.style.cssText = 'color: #9ca3af; margin-bottom: 8px; font-size: 15px;';
            goalLabel.textContent = 'Your search does not appear relevant to your goal:';
            content.appendChild(goalLabel);
            
            const goalText = document.createElement('p');
            goalText.style.cssText = 'color: #6366f1; font-size: 20px; margin-bottom: 16px; font-weight: 600;';
            goalText.textContent = '"${sessionGoal.slice(0, 60).replace(/"/g, '')}"';
            content.appendChild(goalText);
            
            const searchLabel = document.createElement('p');
            searchLabel.style.cssText = 'color: #6b7280; font-size: 14px; margin-bottom: 8px;';
            searchLabel.textContent = 'You searched for:';
            content.appendChild(searchLabel);
            
            const searchText = document.createElement('p');
            searchText.style.cssText = 'color: #f59e0b; font-size: 18px; margin-bottom: 24px; font-style: italic;';
            searchText.textContent = '"${searchQuery.slice(0, 50).replace(/"/g, '')}"';
            content.appendChild(searchText);
            
            const reason = document.createElement('p');
            reason.style.cssText = 'color: #9ca3af; font-size: 13px; margin-bottom: 24px;';
            reason.textContent = "${queryRelevance.reason.replace(/"/g, '').replace(/\n/g, ' ').slice(0, 120)}";
            content.appendChild(reason);
            
            // Warning note
            const noteP = document.createElement('p');
            noteP.style.cssText = 'color: #f59e0b; font-size: 12px; margin-bottom: 16px;';
            noteP.textContent = '⚠️ Continuing will be recorded as viewing blocked content';
            content.appendChild(noteP);
            
            const btnContainer = document.createElement('div');
            btnContainer.style.cssText = 'display: flex; gap: 12px; justify-content: center;';
            
            const backBtn = document.createElement('button');
            backBtn.id = 'lockin-yt-go-back';
            backBtn.style.cssText = 'background: #6366f1; color: white; border: none; padding: 14px 28px; border-radius: 8px; cursor: pointer; font-size: 14px; font-weight: 500;';
            backBtn.textContent = '← Go Back';
            btnContainer.appendChild(backBtn);
            
            const continueBtn = document.createElement('button');
            continueBtn.id = 'lockin-yt-continue';
            continueBtn.style.cssText = 'background: #374151; color: #9ca3af; border: 1px solid #4b5563; padding: 14px 28px; border-radius: 8px; cursor: pointer; font-size: 14px;';
            continueBtn.textContent = 'View Anyway';
            btnContainer.appendChild(continueBtn);
            
            content.appendChild(btnContainer);
            warning.appendChild(content);
            document.body.appendChild(warning);
            
            document.getElementById('lockin-yt-go-back').onclick = () => history.back();
            document.getElementById('lockin-yt-continue').onclick = () => {
              warning.remove();
              // Mark that user chose to view blocked content - NO filtering will happen
              window.lockinSkipVideoFiltering = true;
              console.log('[Lockin] User chose View Anyway - skipping all video filtering');
            };
          })();
        `;
        
        try {
          await tab.view!.webContents.executeJavaScript(blockScript);
          
          // Record this as blocked content access
          this.recordBlockedContentAccess(searchQuery, url);
          
          // DO NOT start video filtering - user chose to view anyway
          console.log('[YouTube AI] User will click View Anyway - no filtering will be applied');
        } catch (e) {
          console.error('[YouTube AI] Failed to show warning:', e);
        }
        return;
      }
      
      // Search is related - filter individual videos
      console.log('[YouTube AI] Search query is related - filtering individual videos');
      await this.startYouTubeVideoFiltering(tab, sessionGoal);
    }
  }
  
  // AI decision for Google search content
  private async getAIContentDecision(
    results: Array<{ idx: number; title: string; snippet: string; link: string }>,
    sessionGoal: string
  ): Promise<{ hideIndices: number[] }> {
    try {
      const prompt = `You are a focus assistant helping users stay on task.

User's study/work goal: "${sessionGoal}"

Analyze these Google search results and identify which are NOT helpful for the goal:

${results.map((r, i) => `[${i}] ${r.title}\n    ${r.snippet?.slice(0, 80) || ''}\n    URL: ${r.link}`).join('\n\n')}

RULES:
1. HIDE results about entertainment, social media, shopping (unless goal is shopping-related)
2. HIDE results clearly unrelated to the user's stated goal
3. ALLOW educational resources, documentation, research, news if relevant
4. ALLOW authoritative sources (Wikipedia, academic sites, official docs) if topic-related
5. Consider context - "pig" search for political science might be about "pork barrel politics"

Return JSON with indices to HIDE:
{"hideIndices": [2, 5, 7], "reasoning": "brief explanation"}`;

      const response = await this.aiService.chat([{ role: 'user', content: prompt }], 0.2);
      
      const jsonMatch = response.match(/\{[\s\S]*"hideIndices"[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        console.log('[Google AI] Hiding results:', parsed.hideIndices, 'Reason:', parsed.reasoning);
        return { hideIndices: parsed.hideIndices || [] };
      }
    } catch (error) {
      console.error('[TabManager] AI content decision failed:', error);
    }
    return { hideIndices: [] };
  }
  
  // Record when user accesses blocked content (for session stats)
  private recordBlockedContentAccess(searchQuery: string, url: string): void {
    if (!this.currentSession) return;
    
    console.log('[Session] Recording blocked content access:', searchQuery);
    
    // Emit event to renderer to track this
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send('blocked-content-accessed', {
        sessionId: this.currentSession.id,
        query: searchQuery,
        url: url,
        timestamp: Date.now(),
      });
    }
    
    // Track in session manager as distraction
    this.sessionManager.recordDistraction(
      this.currentSession.id, 
      url, 
      `User chose to view blocked YouTube search: "${searchQuery}"`
    );
  }

  // Check if YouTube search query is relevant to goal - PURE AI (no hardcoded rules)
  private async checkYouTubeSearchQueryRelevance(
    searchQuery: string,
    sessionGoal: string
  ): Promise<{ relevant: boolean; reason: string }> {
    if (!searchQuery) return { relevant: true, reason: '' };
    
    try {
      const prompt = `You are a smart academic assistant. 

User's study/work goal: "${sessionGoal}"
User searched on YouTube: "${searchQuery}"

Is this search relevant to their goal?

Think about connections:
- Academic subjects and their related topics
- Historical figures, theories, events
- Educational content that helps understand the subject
- Research, analysis, lectures, documentaries

ONLY say "relevant": false if the search is CLEARLY unrelated entertainment (gaming, music videos, memes, vlogs with no educational value).

Be PERMISSIVE - if there's any reasonable educational connection, allow it.

Examples:
- "median voter theorem" for "political science" = RELEVANT (political theory)
- "obama" for "political science" = RELEVANT (political figure)
- "cat compilation" for "political science" = NOT RELEVANT (entertainment)

Respond with JSON only:
{"relevant": true/false, "reason": "one sentence explanation"}`;

      const response = await this.aiService.chat([{ role: 'user', content: prompt }], 0.1);
      
      const jsonMatch = response.match(/\{[\s\S]*"relevant"[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        console.log('[YouTube AI] Search query:', searchQuery, '-> relevant:', parsed.relevant, '-', parsed.reason);
        return { relevant: !!parsed.relevant, reason: parsed.reason || '' };
      }
    } catch (error) {
      console.error('[YouTube AI] Search query check failed:', error);
    }
    return { relevant: true, reason: '' }; // Default allow on error
  }
  
  // Start continuous YouTube video filtering with infinite scroll support - AI powered from main process
  private async startYouTubeVideoFiltering(tab: Tab, sessionGoal: string): Promise<void> {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    
    console.log('[YouTube AI] Starting AI-powered video filtering for:', sessionGoal);
    
    // Inject CSS first
    const cssScript = `
      (function() {
        if (document.getElementById('lockin-yt-filter-css')) return;
        const style = document.createElement('style');
        style.id = 'lockin-yt-filter-css';
        style.textContent = \`
          .lockin-yt-hidden {
            opacity: 0.08 !important;
            filter: blur(12px) grayscale(100%) !important;
            pointer-events: none !important;
            position: relative !important;
          }
          .lockin-yt-checking {
            opacity: 0.5 !important;
            transition: opacity 0.3s;
          }
          .lockin-yt-badge {
            position: absolute !important;
            top: 8px !important;
            right: 8px !important;
            background: #ef4444 !important;
            color: white !important;
            padding: 4px 10px !important;
            font-size: 11px !important;
            border-radius: 4px !important;
            z-index: 100 !important;
            font-weight: 600 !important;
            pointer-events: none !important;
          }
          .lockin-yt-allowed {
            opacity: 1 !important;
            filter: none !important;
            pointer-events: auto !important;
          }
          /* Ensure videos are clickable by default */
          ytd-video-renderer, ytd-rich-item-renderer {
            pointer-events: auto !important;
          }
          ytd-video-renderer:not(.lockin-yt-hidden), 
          ytd-rich-item-renderer:not(.lockin-yt-hidden) {
            opacity: 1 !important;
            filter: none !important;
            pointer-events: auto !important;
          }
        \`;
        document.head.appendChild(style);
      })();
    `;
    
    try {
      await tab.view.webContents.executeJavaScript(cssScript);
    } catch (e) {
      console.error('[YouTube AI] CSS injection failed:', e);
    }
    
    // Run AI filtering from main process
    this.runYouTubeAIFiltering(tab, sessionGoal);
  }
  
  // AI-powered YouTube video filtering - runs from main process
  private async runYouTubeAIFiltering(tab: Tab, sessionGoal: string): Promise<void> {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    
    const processedIds = new Set<string>();
    
    const filterBatch = async () => {
      if (!tab.view || tab.view.webContents.isDestroyed()) return;
      
      // Check if user chose to skip filtering (clicked "View Anyway")
      try {
        const skipFiltering = await tab.view.webContents.executeJavaScript('window.lockinSkipVideoFiltering === true');
        if (skipFiltering) {
          console.log('[YouTube AI] Skipping filtering - user chose View Anyway');
          return;
        }
      } catch (e) {
        // Continue with filtering if check fails
      }
      
      try {
        // Extract videos from page
        const videosJson = await tab.view.webContents.executeJavaScript(`
          (function() {
            const videos = [];
            document.querySelectorAll('ytd-video-renderer, ytd-rich-item-renderer').forEach((el, idx) => {
              const link = el.querySelector('a#thumbnail')?.href || '';
              const videoId = link.match(/v=([^&]+)/)?.[1] || idx.toString();
              const title = el.querySelector('#video-title')?.textContent?.trim() || '';
              const channel = el.querySelector('#channel-name')?.textContent?.trim() || '';
              
              // Mark as checking if not processed
              if (title && !el.classList.contains('lockin-yt-hidden') && !el.classList.contains('lockin-yt-allowed')) {
                el.classList.add('lockin-yt-checking');
                el.dataset.lockinIdx = idx.toString();
              }
              
              if (title) {
                videos.push({ idx, videoId, title, channel });
              }
            });
            return JSON.stringify(videos);
          })();
        `);
        
        const videos = JSON.parse(videosJson);
        
        // Filter out already processed
        const newVideos = videos.filter((v: any) => !processedIds.has(v.videoId));
        
        if (newVideos.length === 0) return;
        
        console.log('[YouTube AI] Filtering', newVideos.length, 'videos with AI');
        
        // Mark as processed
        newVideos.forEach((v: any) => processedIds.add(v.videoId));
        
        // Call AI to decide
        const aiResult = await this.getAIYouTubeDecision(
          newVideos.map((v: any) => ({ idx: v.idx, title: v.title, channel: v.channel })),
          sessionGoal
        );
        
        console.log('[YouTube AI] AI decision - hide indices:', aiResult.hideIndices);
        
        // Apply filtering
        const hideSet = new Set(aiResult.hideIndices);
        const applyScript = `
          (function() {
            const hideIndices = ${JSON.stringify(Array.from(hideSet))};
            const allIndices = ${JSON.stringify(newVideos.map((v: any) => v.idx))};
            
            document.querySelectorAll('ytd-video-renderer, ytd-rich-item-renderer').forEach((el, idx) => {
              if (!allIndices.includes(idx)) return;
              
              el.classList.remove('lockin-yt-checking');
              
              if (hideIndices.includes(idx)) {
                el.classList.add('lockin-yt-hidden');
                el.classList.remove('lockin-yt-allowed');
                el.style.position = 'relative';
                el.style.pointerEvents = 'none';
                
                if (!el.querySelector('.lockin-yt-badge')) {
                  const badge = document.createElement('div');
                  badge.className = 'lockin-yt-badge';
                  badge.textContent = 'Not related - AI';
                  el.appendChild(badge);
                }
              } else {
                // ALLOWED - make sure it's clickable
                el.classList.add('lockin-yt-allowed');
                el.classList.remove('lockin-yt-hidden');
                el.style.opacity = '1';
                el.style.filter = 'none';
                el.style.pointerEvents = 'auto';
              }
            });
            
            console.log('[Lockin] YouTube AI filtering - hidden:', hideIndices.length, 'allowed:', allIndices.length - hideIndices.length);
          })();
        `;
        
        await tab.view!.webContents.executeJavaScript(applyScript);
        
      } catch (error) {
        console.error('[YouTube AI] Filtering error:', error);
      }
    };
    
    // Initial filter
    setTimeout(filterBatch, 1500);
    
    // Set up polling for new videos (infinite scroll)
    const pollInterval = setInterval(async () => {
      if (!tab.view || tab.view.webContents.isDestroyed()) {
        clearInterval(pollInterval);
        return;
      }
      
      // Check if user chose to skip filtering
      try {
        const skipFiltering = await tab.view.webContents.executeJavaScript('window.lockinSkipVideoFiltering === true');
        if (skipFiltering) {
          clearInterval(pollInterval);
          console.log('[YouTube AI] Stopping filter polling - user chose View Anyway');
          return;
        }
      } catch (e) {}
      
      // Check if still on YouTube search
      const currentUrl = tab.view.webContents.getURL();
      if (!currentUrl.includes('youtube.com/results')) {
        clearInterval(pollInterval);
        return;
      }
      
      await filterBatch();
    }, 3000); // Check every 3 seconds for new videos
  }

  // AI decision for YouTube search results - PURE AI filtering
  private async getAIYouTubeDecision(
    videos: Array<{ idx: number; title: string; channel: string }>,
    sessionGoal: string
  ): Promise<{ hideIndices: number[] }> {
    try {
      const prompt = `You are an intelligent academic assistant helping a student stay focused.

Student's goal: "${sessionGoal}"

These are YouTube video results. Decide which videos are NOT relevant and should be hidden:

${videos.map((v) => `[${v.idx}] "${v.title}" by ${v.channel || 'Unknown'}`).join('\n')}

THINK CAREFULLY about each video:
- Is it educational content that could help with the goal?
- Is it about a topic, person, theory, or event related to the goal?
- Could watching this video be justified as research/learning?

BE PERMISSIVE - only hide videos that are CLEARLY unrelated entertainment:
- Gaming videos
- Music videos  
- Vlogs about daily life
- Meme compilations
- Content with NO educational connection to the goal

For example, if the goal is "political science":
- "Median Voter Theorem" = ALLOW (political theory)
- "Median Voter Theory by Jason Wade" = ALLOW (educational)
- "Obama Documentary" = ALLOW (political figure)
- "Minecraft Gameplay" = HIDE (gaming, unrelated)
- "Pop Music Video" = HIDE (entertainment)

Return ONLY the indices of videos to HIDE as JSON:
{"hideIndices": []}

If most videos seem related to the goal, return an empty array.`;

      const response = await this.aiService.chat([{ role: 'user', content: prompt }], 0.2);
      
      const jsonMatch = response.match(/\{[\s\S]*"hideIndices"[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        console.log('[YouTube AI] Hiding indices:', parsed.hideIndices);
        return { hideIndices: parsed.hideIndices || [] };
      }
    } catch (error) {
      console.error('[TabManager] AI YouTube decision failed:', error);
    }
    return { hideIndices: [] };
  }

  // Inject CSS styles for Google search filtering (AI does the actual filtering)
  private async injectGoogleSearchFilter(tab: Tab, url: string): Promise<void> {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    if (!url.includes('google.com/search')) return;
    if (!this.currentSession) return;
    
    const sessionGoal = this.currentSession.goal || '';
    
    // Just inject CSS for styling hidden items - AI scan does the actual filtering
    const cssScript = `
      (function() {
        if (document.getElementById('lockin-google-filter-css')) return;
        
        const style = document.createElement('style');
        style.id = 'lockin-google-filter-css';
        style.textContent = \`
          /* AI-hidden search results */
          .lockin-ai-hidden-result {
            opacity: 0.15 !important;
            filter: blur(6px) grayscale(100%) !important;
            pointer-events: none !important;
            position: relative !important;
            transition: all 0.3s ease;
          }
          .lockin-ai-badge {
            position: absolute !important;
            top: 4px !important;
            right: 4px !important;
            background: #ef4444 !important;
            color: white !important;
            padding: 2px 8px !important;
            font-size: 10px !important;
            border-radius: 4px !important;
            z-index: 100 !important;
            font-weight: bold !important;
          }
          /* Hide shopping/sponsored by default during sessions */
          div.commercial-unit-desktop-top,
          div.cu-container,
          .ads-ad {
            display: none !important;
          }
          /* Checking indicator */
          .lockin-checking-result {
            opacity: 0.6;
            position: relative;
          }
          .lockin-checking-result::before {
            content: "AI analyzing...";
            position: absolute;
            top: 0;
            right: 0;
            background: #6366f1;
            color: white;
            padding: 2px 8px;
            font-size: 10px;
            border-radius: 4px;
            z-index: 10;
          }
        \`;
        document.head.appendChild(style);
        
        // Mark all results as checking initially
        document.querySelectorAll('div.g').forEach(el => {
          el.classList.add('lockin-checking-result');
        });
        
        console.log('[Lockin] Google search CSS injected, waiting for AI scan');
      })();
    `;
    
    try {
      await tab.view.webContents.executeJavaScript(cssScript);
    } catch (error) {
      console.error('[TabManager] Failed to inject Google filter CSS:', error);
    }
  }

  private async injectExtensionScripts(tab: Tab, url: string): Promise<void> {
    // Skip internal URLs
    if (url.startsWith('lockin://')) {
      return;
    }
    
    if (!this.extensionService || !tab.view || tab.view.webContents.isDestroyed()) {
      console.log('[TabManager] Cannot inject extensions - missing service or view');
      return;
    }
    
    try {
      const enabledExtensions = this.extensionService.getEnabledExtensionsForUrl(url);
      console.log(`[TabManager] Found ${enabledExtensions.length} enabled extensions for ${url}`);
      
      for (const { extension, scripts } of enabledExtensions) {
        console.log(`[TabManager] Processing extension: ${extension.name} (${extension.type})`);
        
        // Inject user-defined scripts
        for (const script of scripts) {
          if (script.code) {
            await tab.view.webContents.executeJavaScript(script.code).catch((err) => {
              console.error(`[TabManager] Failed to inject script for ${extension.name}:`, err);
            });
          }
        }
        
        // Handle builtin extensions
        if (extension.type === 'builtin') {
          // Ghost Autocomplete works everywhere now (button mode)
          const builtinScript = this.extensionService.getBuiltinExtensionScript(extension.name, extension.config);
          
          if (builtinScript) {
            console.log(`[TabManager] Injecting builtin script for: ${extension.name}`);
            await tab.view.webContents.executeJavaScript(builtinScript).catch((err) => {
              console.error(`[TabManager] Failed to inject builtin ${extension.name}:`, err);
            });
          } else {
            console.log(`[TabManager] No script generated for: ${extension.name}`);
          }
        }
      }
    } catch (error) {
      console.error('[TabManager] Failed to inject extension scripts:', error);
    }
  }

  // Update history entry with proper title when it becomes available
  private updateHistoryTitle(tab: Tab): void {
    if (!tab.url || tab.url === 'about:blank') return;
    
    try {
      const profileId = null; // Get from profile manager if logged in
      const favicon = tab.favicon || `https://www.google.com/s2/favicons?domain=${encodeURIComponent(new URL(tab.url).hostname)}&sz=32`;
      
      // This will update the existing entry with the proper title
      this.db.addToHistory(profileId, tab.url, tab.title, favicon);
    } catch (err) {
      console.error('[TabManager] Failed to update history title:', err);
    }
  }

  // Extract search query from URL
  private extractSearchQuery(url: string): string | null {
    try {
      const urlObj = new URL(url);
      const hostname = urlObj.hostname.toLowerCase();
      
      // Google search
      if (hostname.includes('google.com')) {
        return urlObj.searchParams.get('q');
      }
      // Bing
      if (hostname.includes('bing.com')) {
        return urlObj.searchParams.get('q');
      }
      // DuckDuckGo
      if (hostname.includes('duckduckgo.com')) {
        return urlObj.searchParams.get('q');
      }
      // YouTube
      if (hostname.includes('youtube.com')) {
        return urlObj.searchParams.get('search_query');
      }
      // Yahoo
      if (hostname.includes('yahoo.com')) {
        return urlObj.searchParams.get('p');
      }
      
      return null;
    } catch {
      return null;
    }
  }

  private async trackPageVisit(tab: Tab, url: string): Promise<void> {
    // Skip internal/blank pages and internal lockin:// URLs
    if (!url || url === 'about:blank' || url.startsWith('chrome://') || url.startsWith('devtools://') || url.startsWith('lockin://')) {
      return;
    }
    
    // Add to history with favicon
    const profileId = null; // Get from profile manager if logged in
    let favicon: string;
    try {
      favicon = tab.favicon || `https://www.google.com/s2/favicons?domain=${encodeURIComponent(new URL(url).hostname)}&sz=32`;
    } catch {
      favicon = '';
    }
    
    // Get title or use URL hostname as fallback
    const title = tab.title && tab.title !== 'New Tab' ? tab.title : this.getHostnameFromUrl(url);
    
    this.db.addToHistory(profileId, url, title, favicon);
    
    // Sync history entry to cloud
    if (this.onHistorySyncCallback) {
      this.onHistorySyncCallback({ url, title });
    }
    
    // Track search queries separately for AI analysis
    const searchQuery = this.extractSearchQuery(url);
    if (searchQuery) {
      this.trackSearchQuery(url, searchQuery);
    }

    // Track for session - apply 3-layer protection
    if (this.currentSession) {
      try {
        // Check if this is a search page - apply Layer 2 filtering
        if (contentFilter.isSearchEngine(url)) {
          console.log(`[Lockin] LAYER 2: Search page detected - ${url}`);
          await this.filterSearchResults(tab, url);
          this.sessionManager.recordVisit(this.currentSession.id, url, true);
          return;
        }

        // Skip analysis for always-allowed pages
        if (this.isAllowedPage(url)) {
          console.log(`[Lockin] Allowed: ${url}`);
          this.sessionManager.recordVisit(this.currentSession.id, url, true);
          return;
        }

        // Inject media blocking script
        if (tab.view && !tab.view.webContents.isDestroyed()) {
          const mediaBlockScript = contentFilter.generateMediaBlockScript();
          await tab.view.webContents.executeJavaScript(mediaBlockScript).catch(() => {});
          
          // Also inject site-specific distraction hiders
          try {
            const domain = new URL(url).hostname.replace('www.', '');
            const hiderScript = contentFilter.generateDistrationHiderScript(domain);
            if (hiderScript) {
              await tab.view.webContents.executeJavaScript(hiderScript).catch(() => {});
            }
          } catch {}
        }

        // LAYER 3: Post-Load Content Analysis
        console.log(`[Lockin] LAYER 3: Analyzing content - ${url}`);
        
        // Wait for page to fully load (longer wait to avoid error pages)
        await new Promise(resolve => setTimeout(resolve, 1500));
        
        // Check if tab/view still valid
        if (!tab.view || tab.view.webContents.isDestroyed()) return;

        // Extract page content for analysis
        const pageInfo = await tab.view?.webContents.executeJavaScript(`
          (function() {
            // Check for error pages
            const isErrorPage = 
              document.title.toLowerCase().includes('can\\'t be reached') ||
              document.title.toLowerCase().includes('not found') ||
              document.title.toLowerCase().includes('error') ||
              document.title.toLowerCase().includes('refused') ||
              document.title.toLowerCase().includes('timed out') ||
              document.body?.innerText?.includes('ERR_') ||
              document.body?.innerText?.includes('This site can') ||
              document.body?.innerText?.includes('took too long') ||
              document.body?.innerText?.includes('DNS_PROBE') ||
              document.querySelector('error-page') !== null;
            
            if (isErrorPage) {
              return { isError: true, content: '' };
            }
            
            // Get page title and main content
            const title = document.title || '';
            const meta = document.querySelector('meta[name="description"]')?.content || '';
            const h1 = Array.from(document.querySelectorAll('h1')).map(h => h.innerText).join(' ');
            const body = document.body?.innerText?.substring(0, 4000) || '';
            return { 
              isError: false, 
              content: title + '\\n' + meta + '\\n' + h1 + '\\n' + body 
            };
          })();
        `).catch(() => ({ isError: true, content: '' }));

        // Skip if error page
        if (pageInfo.isError) {
          console.log(`[Lockin] Skipping analysis - error page detected`);
          return;
        }

        // Use AI service to analyze content relevance
        const analysis = await this.aiService.analyzeContent(
          url,
          pageInfo.content || '',
          this.currentSession.context || '',
          this.currentSession.goal
        );

        if (analysis.isDistraction) {
          console.log(`[Lockin] LAYER 3 DISTRACTION: ${url} - ${analysis.reason}`);
          
          this.mainWindow.webContents.send('distraction-detected', {
            url,
            reason: analysis.reason,
            suggestion: analysis.suggestion,
            tabId: tab.id,
            confidence: analysis.confidence,
          });
          
          this.sessionManager.recordDistraction(this.currentSession.id, url, analysis.reason);
        } else {
          console.log(`[Lockin] LAYER 3 ALLOWED: ${url}`);
        }

        this.sessionManager.recordVisit(this.currentSession.id, url, !analysis.isDistraction);
      } catch (error) {
        console.error('[Lockin] Error in page tracking:', error);
      }
    }
  }

  // Get hostname from URL safely
  private getHostnameFromUrl(url: string): string {
    try {
      return new URL(url).hostname.replace('www.', '');
    } catch {
      return url;
    }
  }

  // Track search queries for AI analysis
  private trackSearchQuery(url: string, query: string): void {
    const searchEngine = this.getHostnameFromUrl(url);
    console.log(`[Lockin] Search query tracked: "${query}" on ${searchEngine}`);
    
    // Store search queries in database for history enhancement
    this.db.addSearchQuery(query, searchEngine, url);
  }

  // Pages that should never be blocked
  private isAllowedPage(url: string): boolean {
    const lowerUrl = url.toLowerCase();
    
    // Login and authentication pages
    const authPatterns = [
      '/login', '/signin', '/sign-in', '/auth', '/authenticate',
      '/oauth', '/sso', '/account', '/register', '/signup', '/sign-up',
      '/password', '/forgot', '/reset', '/verify', '/confirm',
      '/2fa', '/mfa', '/otp', '/security',
      'accounts.google.com', 'login.microsoftonline.com',
      'github.com/login', 'gitlab.com/users/sign_in',
      'auth0.com', 'okta.com', 'onelogin.com',
    ];
    
    // Essential services
    const essentialPatterns = [
      'google.com/search', 'google.com/webhp',
      'bing.com/search', 'duckduckgo.com',
      'mail.google.com', 'outlook.live.com', 'outlook.office.com',
      'calendar.google.com', 'drive.google.com', 'docs.google.com',
      'notion.so', 'slack.com', 'teams.microsoft.com',
      'github.com', 'gitlab.com', 'bitbucket.org',
      'stackoverflow.com', 'developer.', 'docs.',
    ];
    
    return [...authPatterns, ...essentialPatterns].some(pattern => lowerUrl.includes(pattern));
  }

private async filterSearchResults(tab: Tab, url: string): Promise<void> {
    if (!this.currentSession) return;
    
    // Check if view exists and is not destroyed
    if (!tab.view || tab.view.webContents.isDestroyed()) {
      console.log('[Lockin] Skipping filter - view not ready');
      return;
    }

    try {
      // Extract search query from URL
      const searchQuery = this.extractSearchQueryForFilter(url);
      console.log(`[Lockin] Search query detected: "${searchQuery}"`);

      // PHASE 1: AI analysis of the search query itself
      if (searchQuery && this.currentSession) {
        console.log(`[Lockin] Analyzing search query: "${searchQuery}" for goal: "${this.currentSession.goal}"`);
        
        const queryAnalysis = await this.aiService.analyzeSearchQuery(
          searchQuery,
          this.currentSession.goal
        );

        console.log(`[Lockin] Query analysis result:`, JSON.stringify(queryAnalysis));

        if (queryAnalysis.isOffTopic && queryAnalysis.warning) {
          console.log(`[Lockin] Off-topic search detected: ${queryAnalysis.warning}`);
          
          // Send a soft warning (not blocking, just informing)
          this.mainWindow.webContents.send('search-warning', {
            query: searchQuery,
            warning: queryAnalysis.warning,
            goal: this.currentSession.goal,
            url: url,
          });
        }
      }

      // PHASE 2: Immediate domain filtering (fast, no AI wait)
      const blockedDomains = contentFilter.getBlockedDomainsForSearch();
      
      if (blockedDomains.length > 0 && tab.view && !tab.view.webContents.isDestroyed()) {
        const filterScript = contentFilter.generateSearchFilterScript(blockedDomains);
        tab.view.webContents.executeJavaScript(filterScript).catch(() => {});
        console.log(`[Lockin] LAYER 2 FAST: Filtered ${blockedDomains.length} known domains`);
      }

      // PHASE 3: AI-powered result analysis (async)
      setTimeout(async () => {
        if (!tab.view || tab.view.webContents.isDestroyed() || !this.currentSession) return;
        
        try {
          // Extract search results for AI analysis
          const extractionScript = contentFilter.getSearchResultsExtractionScript();
          const searchResults = await tab.view.webContents.executeJavaScript(extractionScript).catch(() => []);

          if (searchResults.length > 0) {
            // AI analyzes each result for relevance to goal
            const analyzed = await this.aiService.analyzeSearchResults(
              searchResults.slice(0, 20), // Analyze up to 20 results
              this.currentSession.goal,
              this.currentSession.context || ''
            );

            // Get AI-identified distracting domains/URLs
            const aiBlockedItems = analyzed
              .filter(r => r.isDistraction)
              .map(r => {
                try { 
                  const hostname = new URL(r.url).hostname;
                  return { hostname, reason: r.reason };
                } catch { 
                  return null; 
                }
              })
              .filter(Boolean) as { hostname: string; reason: string }[];

            const aiBlockedDomains = aiBlockedItems.map(i => i.hostname);
            
            // Log what AI decided
            if (aiBlockedDomains.length > 0) {
              console.log(`[Lockin] AI blocked ${aiBlockedDomains.length} results:`, 
                aiBlockedItems.slice(0, 3).map(i => `${i.hostname}: ${i.reason}`).join(', '));
            }

            // Combine and update filter
            if (aiBlockedDomains.length > 0 && tab.view && !tab.view.webContents.isDestroyed()) {
              const allBlocked = [...new Set([...blockedDomains, ...aiBlockedDomains])];
              const filterScript = contentFilter.generateSearchFilterScript(allBlocked);
              await tab.view.webContents.executeJavaScript(filterScript).catch(() => {});
              console.log(`[Lockin] LAYER 2 AI: Total ${allBlocked.length} items filtered`);
            }
          }
        } catch (error) {
          console.log('[Lockin] AI search analysis error:', error);
        }
      }, 1000);

    } catch (error) {
      console.error('[Lockin] Error in Layer 2 search filtering:', error);
    }
  }

  private extractSearchQueryForFilter(url: string): string {
    try {
      const urlObj = new URL(url);
      const host = urlObj.hostname.toLowerCase();
      
      // Google (q parameter)
      if (host.includes('google')) {
        return urlObj.searchParams.get('q') || '';
      }
      // Bing (q parameter)
      if (host.includes('bing')) {
        return urlObj.searchParams.get('q') || '';
      }
      // DuckDuckGo (q parameter)
      if (host.includes('duckduckgo')) {
        return urlObj.searchParams.get('q') || '';
      }
      // Yahoo (p parameter)
      if (host.includes('yahoo')) {
        return urlObj.searchParams.get('p') || '';
      }
      // Brave Search (q parameter)
      if (host.includes('brave') || host.includes('search.brave')) {
        return urlObj.searchParams.get('q') || '';
      }
      // Ecosia (q parameter)
      if (host.includes('ecosia')) {
        return urlObj.searchParams.get('q') || '';
      }
      // Startpage (query parameter)
      if (host.includes('startpage')) {
        return urlObj.searchParams.get('query') || urlObj.searchParams.get('q') || '';
      }
      // Qwant (q parameter)
      if (host.includes('qwant')) {
        return urlObj.searchParams.get('q') || '';
      }
      // Yandex (text parameter)
      if (host.includes('yandex')) {
        return urlObj.searchParams.get('text') || '';
      }
      // Baidu (wd or word parameter)
      if (host.includes('baidu')) {
        return urlObj.searchParams.get('wd') || urlObj.searchParams.get('word') || '';
      }
      // Perplexity (q parameter or path-based)
      if (host.includes('perplexity')) {
        return urlObj.searchParams.get('q') || urlObj.pathname.split('/').pop() || '';
      }
      // You.com (q parameter)
      if (host.includes('you.com')) {
        return urlObj.searchParams.get('q') || '';
      }
      // Kagi (q parameter)
      if (host.includes('kagi')) {
        return urlObj.searchParams.get('q') || '';
      }
      // Mojeek (q parameter)
      if (host.includes('mojeek')) {
        return urlObj.searchParams.get('q') || '';
      }
      // Swisscows (query parameter)
      if (host.includes('swisscows')) {
        return urlObj.searchParams.get('query') || '';
      }
      // SearX/SearXNG (q parameter)
      if (host.includes('searx')) {
        return urlObj.searchParams.get('q') || '';
      }
      // Neeva (q parameter)
      if (host.includes('neeva')) {
        return urlObj.searchParams.get('q') || '';
      }
      // MetaGer (eingabe parameter)
      if (host.includes('metager')) {
        return urlObj.searchParams.get('eingabe') || urlObj.searchParams.get('q') || '';
      }
      // Naver (query parameter)
      if (host.includes('naver')) {
        return urlObj.searchParams.get('query') || urlObj.searchParams.get('where') || '';
      }
      // Sogou (query or keyword parameter)
      if (host.includes('sogou')) {
        return urlObj.searchParams.get('query') || urlObj.searchParams.get('keyword') || '';
      }
      
      // Generic fallback - try common query parameters
      return urlObj.searchParams.get('q') || 
             urlObj.searchParams.get('query') || 
             urlObj.searchParams.get('search') ||
             urlObj.searchParams.get('text') ||
             urlObj.searchParams.get('keyword') ||
             '';
    } catch {
      return '';
    }
  }

  closeTab(tabId: string): void {
    console.log(`[TabManager] closeTab called with tabId: ${tabId}`);
    console.log(`[TabManager] Current tabs: ${Array.from(this.tabs.keys()).join(', ')}`);
    
    const tab = this.tabs.get(tabId);
    if (!tab) {
      console.log(`[TabManager] Tab ${tabId} not found, cannot close`);
      return;
    }

    console.log(`[TabManager] Closing tab: ${tabId}, URL: ${tab.url}`);

    // Notify sync callback before closing (local close)
    if (this.onTabSyncCallback) {
      const { view: _, ...tabWithoutView } = tab;
      this.onTabSyncCallback('closed', tabWithoutView);
    }

    this.closeTabInternal(tabId, tab);
  }

  // Close tab from remote sync - takes syncedTabId, doesn't notify sync callback to avoid loop
  closeTabFromRemote(syncedTabId: string): void {
    // First try to find by syncedTabId mapping
    const localTabId = this.syncedTabIdToLocalId.get(syncedTabId);
    
    if (localTabId) {
      const tab = this.tabs.get(localTabId);
      if (tab) {
        console.log(`[TabManager] Closing tab from remote (via syncedId ${syncedTabId}): ${localTabId}`);
        this.closeTabInternal(localTabId, tab);
        return;
      }
    }

    // Fallback: try direct lookup (in case tabId is local)
    const tab = this.tabs.get(syncedTabId);
    if (tab) {
      console.log(`[TabManager] Closing tab from remote (direct): ${syncedTabId}`);
      this.closeTabInternal(syncedTabId, tab);
      return;
    }

    // Last resort: search all tabs for matching syncedTabId
    for (const [id, t] of this.tabs) {
      if (t.syncedTabId === syncedTabId) {
        console.log(`[TabManager] Closing tab from remote (via search): ${id}`);
        this.closeTabInternal(id, t);
        return;
      }
    }

    console.log(`[TabManager] closeTabFromRemote: No local tab found for syncedId ${syncedTabId}`);
  }

  private closeTabInternal(tabId: string, tab: Tab): void {
    console.log(`[TabManager] closeTabInternal: Starting to close tab ${tabId}`);
    
    // Remove view from window
    if (tab.view) {
      try {
      this.mainWindow.removeBrowserView(tab.view);
      (tab.view.webContents as any).destroy();
        console.log(`[TabManager] closeTabInternal: Removed and destroyed view for tab ${tabId}`);
      } catch (error) {
        console.error(`[TabManager] closeTabInternal: Error removing view:`, error);
      }
    }

    // Clean up synced tab mapping
    if (tab.syncedTabId) {
      this.syncedTabIdToLocalId.delete(tab.syncedTabId);
    }

    this.tabs.delete(tabId);
    console.log(`[TabManager] closeTabInternal: Deleted tab ${tabId}, remaining tabs: ${this.tabs.size}`);

    // Get remaining tabs
      const remainingTabs = Array.from(this.tabs.keys());

    // ALWAYS create a new tab if all tabs are closed (never leave the browser with 0 tabs)
    if (remainingTabs.length === 0) {
      console.log('[TabManager] Last tab closed, creating new tab to prevent empty browser');
      this.activeTabId = null; // Clear active tab before creating new one
      try {
        this.createTab();
        console.log('[TabManager] New tab created successfully after closing last tab');
      } catch (error) {
        console.error('[TabManager] Failed to create new tab:', error);
      }
    } else if (this.activeTabId === tabId) {
      // If the closed tab was the active one, switch to another
      console.log(`[TabManager] Switching to tab: ${remainingTabs[remainingTabs.length - 1]}`);
      this.switchTab(remainingTabs[remainingTabs.length - 1]);
    }

    this.notifyTabsChanged();
    console.log(`[TabManager] closeTabInternal: Complete. Total tabs now: ${this.tabs.size}`);
  }

  // Update a tab's URL from a remote device (bi-directional sync)
  updateTabFromRemote(syncedTabId: string, updates: { url?: string; title?: string }): void {
    const localTabId = this.syncedTabIdToLocalId.get(syncedTabId);
    if (!localTabId) {
      console.log(`[TabManager] updateTabFromRemote: No local tab for synced ID ${syncedTabId}`);
      return;
    }

    const tab = this.tabs.get(localTabId);
    if (!tab || !tab.view) {
      console.log(`[TabManager] updateTabFromRemote: Tab ${localTabId} not found or has no view`);
      return;
    }

    // Pre-update lastSyncedState BEFORE navigating to prevent re-syncing the change back
    // This prevents the sync loop: remote update -> local navigate -> notifyTabUpdate -> sync back
    if (updates.url || updates.title) {
      this.lastSyncedState.set(tab.id, { 
        url: updates.url || tab.url, 
        title: updates.title || tab.title 
      });
    }

    // Only navigate if URL changed
    if (updates.url && updates.url !== tab.url) {
      console.log(`[TabManager] updateTabFromRemote: Navigating ${localTabId} to ${updates.url}`);
      tab.view.webContents.loadURL(updates.url);
    }
    
    // Update title if provided
    if (updates.title) {
      tab.title = updates.title;
      this.notifyTabUpdate(tab);
    }
  }

  // Get local tab ID by synced tab ID
  getLocalTabIdBySyncedId(syncedTabId: string): string | undefined {
    return this.syncedTabIdToLocalId.get(syncedTabId);
  }

  // Check if a synced tab is currently open
  hasSyncedTabOpen(syncedTabId: string): boolean {
    return this.syncedTabIdToLocalId.has(syncedTabId);
  }

  // Link an existing tab (by URL) to a synced tab ID, or return the active tab if no match
  // Returns the local tab ID if linked, null otherwise
  linkTabByUrlToSyncedId(url: string, syncedTabId: string): string | null {
    // First, check if any tab already has this URL
    for (const [localTabId, tab] of this.tabs) {
      if (tab.url === url) {
        console.log(`[TabManager] Linking existing tab ${localTabId} to synced ID ${syncedTabId}`);
        tab.syncedTabId = syncedTabId;
        this.syncedTabIdToLocalId.set(syncedTabId, localTabId);
        return localTabId;
      }
    }
    
    // If no exact match, link the active tab (assuming user wants to sync their current browsing)
    const activeTab = this.getActiveTabInternal();
    if (activeTab) {
      console.log(`[TabManager] Linking active tab ${activeTab.id} to synced ID ${syncedTabId}`);
      activeTab.syncedTabId = syncedTabId;
      this.syncedTabIdToLocalId.set(syncedTabId, activeTab.id);
      return activeTab.id;
    }
    
    return null;
  }

  // Reorder tabs based on new order of IDs
  reorderTabs(tabIds: string[]): void {
    console.log('[TabManager] Reordering tabs:', tabIds);
    console.log('[TabManager] Current tab order:', Array.from(this.tabs.keys()));
    
    const newTabs = new Map<string, Tab>();
    
    // Rebuild tabs map in new order
    for (const id of tabIds) {
      const tab = this.tabs.get(id);
      if (tab) {
        newTabs.set(id, tab);
      }
    }
    
    // Add any tabs that weren't in the list (shouldn't happen)
    for (const [id, tab] of this.tabs) {
      if (!newTabs.has(id)) {
        newTabs.set(id, tab);
      }
    }
    
    this.tabs = newTabs;
    console.log('[TabManager] New tab order:', Array.from(this.tabs.keys()));
    this.notifyTabsChanged();
  }

  closeCurrentTab(): void {
    if (this.activeTabId) {
      this.closeTab(this.activeTabId);
    }
  }

  switchTab(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab) return;

    // Deactivate current tab
    if (this.activeTabId) {
      const currentTab = this.tabs.get(this.activeTabId);
      if (currentTab) {
        currentTab.isActive = false;
        if (currentTab.view) {
          this.mainWindow.removeBrowserView(currentTab.view);
        }
      }
    }

    // Activate new tab
    tab.isActive = true;
    this.activeTabId = tabId;

    // Only add BrowserView if the tab has a real URL loaded (not empty, data:, or internal lockin:// URLs)
    // This prevents blocking the welcome screen for empty tabs, error pages, or internal pages
    const hasRealUrl = tab.url && !tab.url.startsWith('data:') && !tab.url.startsWith('lockin://');
    if (tab.view && hasRealUrl) {
      this.mainWindow.addBrowserView(tab.view);
      this.updateViewBounds(tab);
      
      // Re-inject extensions to refresh any overlay content (like Notes)
      // This ensures notes are synced across tabs
      this.injectExtensionScripts(tab, tab.url);
    }

    this.notifyTabsChanged();
    this.notifyActiveTabChanged(tab);
  }

  nextTab(): void {
    const tabIds = Array.from(this.tabs.keys());
    if (tabIds.length <= 1) return;

    const currentIndex = tabIds.indexOf(this.activeTabId || '');
    const nextIndex = (currentIndex + 1) % tabIds.length;
    this.switchTab(tabIds[nextIndex]);
  }

  previousTab(): void {
    const tabIds = Array.from(this.tabs.keys());
    if (tabIds.length <= 1) return;

    const currentIndex = tabIds.indexOf(this.activeTabId || '');
    const prevIndex = (currentIndex - 1 + tabIds.length) % tabIds.length;
    this.switchTab(tabIds[prevIndex]);
  }

  navigate(url: string): void {
    console.log(`[TabManager] navigate() called with: ${url}`);
    
    // For internal URLs (lockin://), create a new tab instead of navigating current tab
    if (url.startsWith('lockin://')) {
      console.log(`[TabManager] Creating new tab for internal URL: ${url}`);
      this.createTab(url);
      return;
    }
    
    if (this.activeTabId) {
      this.navigateTab(this.activeTabId, url);
    }
  }

  private navigateTab(tabId: string, url: string): void {
    // FIRST: Immediately reject any lockin:// URLs - never navigate BrowserView for these
    if (url.startsWith('lockin://')) {
      console.log(`[TabManager] BLOCKED: navigateTab called with internal URL: ${url}`);
      return;
    }

    const tab = this.tabs.get(tabId);
    if (!tab?.view) return;

    // Check if the view or webContents is destroyed
    if (tab.view.webContents.isDestroyed()) {
      console.log(`[TabManager] View is destroyed for tab ${tabId}, removing from tabs`);
      this.tabs.delete(tabId);
      this.notifyTabsChanged();
      return;
    }

    let finalUrl = url;
    if (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('file://') && !url.startsWith('data:')) {
      // Check one more time to be absolutely sure we're not converting lockin:// to Google search
      if (url.startsWith('lockin://')) {
        console.log(`[TabManager] BLOCKED: Preventing lockin:// URL from being searched: ${url}`);
        return;
      }
      if (url.includes('.') && !url.includes(' ')) {
        finalUrl = 'https://' + url;
      } else {
        console.log(`[TabManager] Converting to Google search: ${url} -> Google search`);
        finalUrl = `https://www.google.com/search?q=${encodeURIComponent(url)}`;
      }
    }

    // Add view to window if not already present and URL is real (not data:)
    // Double-check the view isn't destroyed before adding
    if (tab.view.webContents.isDestroyed()) {
      console.log(`[TabManager] View became destroyed during navigation for tab ${tabId}`);
      return;
    }

    const views = this.mainWindow.getBrowserViews();
    const isRealUrl = !finalUrl.startsWith('data:');
    if (!views.includes(tab.view) && isRealUrl) {
      try {
      this.mainWindow.addBrowserView(tab.view);
      this.updateViewBounds(tab);
      } catch (error) {
        console.error(`[TabManager] Failed to add view for tab ${tabId}:`, error);
        // Clean up the broken tab
        this.tabs.delete(tabId);
        this.notifyTabsChanged();
        return;
      }
    }

    try {
    tab.view.webContents.loadURL(finalUrl);
    } catch (error) {
      console.error(`[TabManager] Failed to load URL for tab ${tabId}:`, error);
    }
  }

  goBack(): void {
    const tab = this.getActiveTabInternal();
    if (tab?.view?.webContents.navigationHistory.canGoBack()) {
      tab.view.webContents.navigationHistory.goBack();
    }
  }

  goForward(): void {
    const tab = this.getActiveTabInternal();
    if (tab?.view?.webContents.navigationHistory.canGoForward()) {
      tab.view.webContents.navigationHistory.goForward();
    }
  }

  canGoBack(): boolean {
    const tab = this.getActiveTabInternal();
    return tab?.view?.webContents.navigationHistory.canGoBack() || false;
  }

  canGoForward(): boolean {
    const tab = this.getActiveTabInternal();
    return tab?.view?.webContents.navigationHistory.canGoForward() || false;
  }

  reload(): void {
    const tab = this.getActiveTabInternal();
    tab?.view?.webContents.reload();
  }

  stop(): void {
    const tab = this.getActiveTabInternal();
    tab?.view?.webContents.stop();
  }

  // Find in page
  findInPage(text: string): void {
    const tab = this.getActiveTabInternal();
    if (tab?.view && text) {
      this.findText = text;
      tab.view.webContents.findInPage(text);
    }
  }

  findNext(): void {
    const tab = this.getActiveTabInternal();
    if (tab?.view && this.findText) {
      tab.view.webContents.findInPage(this.findText, { forward: true, findNext: true });
    }
  }

  findPrevious(): void {
    const tab = this.getActiveTabInternal();
    if (tab?.view && this.findText) {
      tab.view.webContents.findInPage(this.findText, { forward: false, findNext: true });
    }
  }

  stopFind(): void {
    const tab = this.getActiveTabInternal();
    if (tab?.view) {
      tab.view.webContents.stopFindInPage('clearSelection');
      this.findText = '';
    }
  }

  // Zoom
  zoomIn(): void {
    const tab = this.getActiveTabInternal();
    if (tab?.view) {
      const currentZoom = tab.view.webContents.getZoomFactor();
      const newZoom = Math.min(currentZoom + 0.1, 3);
      tab.view.webContents.setZoomFactor(newZoom);
      tab.zoomLevel = newZoom;
      this.notifyTabUpdate(tab);
    }
  }

  zoomOut(): void {
    const tab = this.getActiveTabInternal();
    if (tab?.view) {
      const currentZoom = tab.view.webContents.getZoomFactor();
      const newZoom = Math.max(currentZoom - 0.1, 0.3);
      tab.view.webContents.setZoomFactor(newZoom);
      tab.zoomLevel = newZoom;
      this.notifyTabUpdate(tab);
    }
  }

  resetZoom(): void {
    const tab = this.getActiveTabInternal();
    if (tab?.view) {
      tab.view.webContents.setZoomFactor(1);
      tab.zoomLevel = 1;
      this.notifyTabUpdate(tab);
    }
  }

  getZoom(): number {
    const tab = this.getActiveTabInternal();
    return tab?.view?.webContents.getZoomFactor() || 1;
  }

  openDevTools(): void {
    // Only allow DevTools in development mode
    if (app.isPackaged) return;
    
    const tab = this.getActiveTabInternal();
    if (tab?.view) {
      if (tab.view.webContents.isDevToolsOpened()) {
        tab.view.webContents.closeDevTools();
      } else {
        tab.view.webContents.openDevTools({ mode: 'detach' });
      }
    }
  }

  // Execute script on all tabs (used for extension cleanup)
  executeOnAllTabs(script: string): void {
    for (const tab of this.tabs.values()) {
      if (tab.view && !tab.view.webContents.isDestroyed()) {
        tab.view.webContents.executeJavaScript(script).catch(() => {});
      }
    }
  }

  async captureScreenshot(): Promise<string | null> {
    const tab = this.getActiveTabInternal();
    if (tab?.view) {
      const image = await tab.view.webContents.capturePage();
      return image.toDataURL();
    }
    return null;
  }

  printPage(): void {
    const tab = this.getActiveTabInternal();
    if (tab?.view) {
      tab.view.webContents.print();
    }
  }

  async savePage(filePath: string): Promise<void> {
    const tab = this.getActiveTabInternal();
    if (tab?.view) {
      await tab.view.webContents.savePage(filePath, 'HTMLComplete');
    }
  }

  getCurrentUrl(): string {
    const tab = this.getActiveTabInternal();
    return tab?.url || '';
  }

  // Paste from clipboard into active tab
  paste(): boolean {
    const tab = this.getActiveTabInternal();
    if (tab?.view && !tab.view.webContents.isDestroyed()) {
      tab.view.webContents.paste();
      return true;
    }
    return false;
  }

  // Internal method - returns tab with view for operations
  private getActiveTabInternal(): Tab | null {
    return this.activeTabId ? this.tabs.get(this.activeTabId) || null : null;
  }

  // Public method to get active tab with view (for main process operations)
  getActiveTabWithView(): Tab | null {
    return this.getActiveTabInternal();
  }

  // For IPC - returns serializable tab without view
  getActiveTab(): Omit<Tab, 'view'> & { view: null } | null {
    const tab = this.getActiveTabInternal();
    if (!tab) return null;
    return { ...tab, view: null };
  }

  getTabs(): (Omit<Tab, 'view'> & { view: null })[] {
    return Array.from(this.tabs.values()).map(tab => ({
      ...tab,
      view: null, // Don't send view to renderer
    }));
  }

  getTabsWithViews(): Tab[] {
    return Array.from(this.tabs.values());
  }

  private updateViewBounds(tab: Tab): void {
    if (!tab.view) return;

    const bounds = this.mainWindow.getContentBounds();
    
    // Web content starts after sidebar, no gap
    tab.view.setBounds({
      x: this.sidebarWidth,
      y: this.topBarHeight,
      width: bounds.width - this.sidebarWidth,
      height: bounds.height - this.topBarHeight,
    });

    tab.view.setAutoResize({
      width: true,
      height: true,
    });
  }

  updateAllViewBounds(): void {
    const activeTab = this.getActiveTabInternal();
    if (activeTab) {
      this.updateViewBounds(activeTab);
    }
  }

  // Hide BrowserView so modals can appear on top
  hideWebContent(): void {
    // Remove ALL BrowserViews to ensure nothing blocks UI interactions
    const views = this.mainWindow.getBrowserViews();
    console.log(`[TabManager] hideWebContent - removing ${views.length} views`);
    for (const view of views) {
      this.mainWindow.removeBrowserView(view);
    }
  }

  // Show BrowserView again after modal closes
  showWebContent(): void {
    const activeTab = this.getActiveTabInternal();
    // Only add view if tab has a real URL (not empty, data:, or internal lockin:// URLs)
    const hasRealUrl = activeTab?.url && !activeTab.url.startsWith('data:') && !activeTab.url.startsWith('lockin://');
    if (activeTab?.view && hasRealUrl) {
      console.log(`[TabManager] showWebContent - adding view for tab with URL: ${activeTab.url}`);
      this.mainWindow.addBrowserView(activeTab.view);
      this.updateViewBounds(activeTab);
    } else {
      console.log(`[TabManager] showWebContent - NOT adding view (activeTab: ${!!activeTab}, url: ${activeTab?.url || 'none'}, isInternal: ${activeTab?.url?.startsWith('lockin://')})`);
    }
  }

  // Push BrowserView down to create space for modal overlay at top
  // Web content remains visible but shifted down
  pushDownWebContent(extraTopSpace: number): void {
    const activeTab = this.getActiveTabInternal();
    if (!activeTab?.view) return;

    const bounds = this.mainWindow.getBounds();
    const newTopY = this.topBarHeight + extraTopSpace;
    
    console.log(`[TabManager] pushDownWebContent - adding ${extraTopSpace}px space at top`);
    
    activeTab.view.setBounds({
      x: this.sidebarWidth,
      y: newTopY,
      width: bounds.width - this.sidebarWidth,
      height: bounds.height - newTopY,
    });
  }

  // Restore BrowserView to normal position after modal closes
  restoreWebContentPosition(): void {
    const activeTab = this.getActiveTabInternal();
    if (activeTab?.view) {
      console.log(`[TabManager] restoreWebContentPosition - restoring normal bounds`);
      this.updateViewBounds(activeTab);
    }
  }

  // Inject a modal overlay INTO the BrowserView's content (like Note Overlay does)
  // This allows modals to appear on top without hiding the BrowserView
  injectOverlayModal(modalId: string, modalHtml: string): void {
    const activeTab = this.getActiveTabInternal();
    if (!activeTab?.view || activeTab.view.webContents.isDestroyed()) {
      console.log(`[TabManager] Cannot inject overlay - no active view`);
      return;
    }

    const script = `
      (function() {
        // Remove existing modal if present
        const existing = document.getElementById('${modalId}');
        if (existing) existing.remove();
        
        // Create modal container
        const modal = document.createElement('div');
        modal.id = '${modalId}';
        modal.innerHTML = \`${modalHtml.replace(/`/g, '\\`').replace(/\\/g, '\\\\')}\`;
        document.body.appendChild(modal);
        
        console.log('[Lockin] Overlay modal injected: ${modalId}');
      })();
    `;

    activeTab.view.webContents.executeJavaScript(script).catch(err => {
      console.error('[TabManager] Failed to inject overlay modal:', err);
    });
  }

  // Remove an injected overlay modal
  removeOverlayModal(modalId: string): void {
    const activeTab = this.getActiveTabInternal();
    if (!activeTab?.view || activeTab.view.webContents.isDestroyed()) return;

    const script = `
      (function() {
        const modal = document.getElementById('${modalId}');
        if (modal) {
          modal.remove();
          console.log('[Lockin] Overlay modal removed: ${modalId}');
        }
      })();
    `;

    activeTab.view.webContents.executeJavaScript(script).catch(err => {
      console.error('[TabManager] Failed to remove overlay modal:', err);
    });
  }

  // Inject Create Album modal into BrowserView
  injectCreateAlbumModal(colors: string[]): void {
    const activeTab = this.getActiveTabInternal();
    if (!activeTab?.view || activeTab.view.webContents.isDestroyed()) {
      console.log('[TabManager] Cannot inject create album modal - no active view');
      return;
    }

    const defaultColor = colors[8] || '#6366f1';
    const colorsJson = JSON.stringify(colors);

    // Single script that creates everything
    const script = `
      (function() {
        // Remove existing modal
        var existing = document.getElementById('lockin-create-album-modal');
        if (existing) existing.remove();

        // Define functions first
        window.__lockinSelectedColor = '${defaultColor}';

        window.__lockinSelectColor = function(color) {
          window.__lockinSelectedColor = color;
          var buttons = document.querySelectorAll('#lockin-color-picker button');
          for (var i = 0; i < buttons.length; i++) {
            buttons[i].style.borderColor = buttons[i].getAttribute('data-color') === color ? 'white' : 'transparent';
          }
        };

        window.__lockinCloseCreateAlbum = function() {
          var modal = document.getElementById('lockin-create-album-modal');
          var box = modal ? modal.querySelector('.lockin-album-box') : null;
          if (box) {
            modal.style.background = 'rgba(0,0,0,0)';
            modal.style.backdropFilter = 'blur(0px)';
            box.style.opacity = '0';
            box.style.transform = 'translateY(20px) scale(0.95)';
            setTimeout(function() { if (modal) modal.remove(); }, 200);
          } else if (modal) {
            modal.remove();
          }
        };

        window.__lockinSubmitCreateAlbum = function() {
          var input = document.getElementById('lockin-album-name-input');
          var name = input ? input.value.trim() : '';
          if (name) {
            var data = JSON.stringify({ name: name, color: window.__lockinSelectedColor });
            // Send message to be captured by console-message handler
            console.log('__LOCKIN_CREATE_ALBUM__' + data);
            window.__lockinCloseCreateAlbum();
          } else {
            // Flash input to indicate error
            input.style.borderColor = '#ef4444';
            setTimeout(function() { input.style.borderColor = 'rgba(99,102,241,0.5)'; }, 1000);
          }
        };

        // Create modal container with fade in
        var modal = document.createElement('div');
        modal.id = 'lockin-create-album-modal';
        modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0);backdrop-filter:blur(0px);z-index:999999;display:flex;align-items:center;justify-content:center;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;transition:background 0.2s ease,backdrop-filter 0.2s ease;';
        modal.onclick = function(e) { if (e.target === modal) window.__lockinCloseCreateAlbum(); };

        // Create inner box with slide up animation
        var box = document.createElement('div');
        box.className = 'lockin-album-box';
        box.style.cssText = 'background:linear-gradient(145deg,rgba(30,30,42,0.98) 0%,rgba(18,18,26,0.98) 100%);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);border:1px solid rgba(255,255,255,0.08);border-radius:20px;padding:28px;width:340px;box-shadow:0 30px 70px rgba(0,0,0,0.5),0 0 0 1px rgba(255,255,255,0.05) inset;opacity:0;transform:translateY(20px) scale(0.95);transition:opacity 0.25s ease,transform 0.25s ease;';
        box.onclick = function(e) { e.stopPropagation(); };

        // Title
        var title = document.createElement('h3');
        title.textContent = 'Create Album';
        title.style.cssText = 'margin:0 0 20px;color:white;font-size:20px;font-weight:600;letter-spacing:-0.3px;';
        box.appendChild(title);

        // Input
        var input = document.createElement('input');
        input.type = 'text';
        input.id = 'lockin-album-name-input';
        input.placeholder = 'Album name...';
        input.style.cssText = 'width:100%;padding:14px 16px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);border-radius:12px;color:white;font-size:14px;outline:none;box-sizing:border-box;margin-bottom:20px;transition:border-color 0.15s ease,box-shadow 0.15s ease;';
        input.onfocus = function() { 
          this.style.borderColor = 'rgba(99,102,241,0.5)'; 
          this.style.boxShadow = '0 0 0 3px rgba(99,102,241,0.1)';
        };
        input.onblur = function() { 
          this.style.borderColor = 'rgba(255,255,255,0.1)'; 
          this.style.boxShadow = 'none';
        };
        input.onkeydown = function(e) {
          if (e.key === 'Enter') window.__lockinSubmitCreateAlbum();
          if (e.key === 'Escape') window.__lockinCloseCreateAlbum();
        };
        box.appendChild(input);

        // Color section
        var colorSection = document.createElement('div');
        colorSection.style.marginBottom = '24px';

        var colorLabel = document.createElement('div');
        colorLabel.style.cssText = 'color:rgba(255,255,255,0.5);font-size:12px;margin-bottom:12px;display:flex;align-items:center;gap:6px;';
        colorLabel.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.555C21.965 6.012 17.461 2 12 2z"/></svg> Choose color';
        colorSection.appendChild(colorLabel);

        var colorPicker = document.createElement('div');
        colorPicker.id = 'lockin-color-picker';
        colorPicker.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;';

        var colors = ${colorsJson};
        for (var i = 0; i < colors.length; i++) {
          (function(color) {
            var btn = document.createElement('button');
            btn.setAttribute('data-color', color);
            btn.style.cssText = 'width:28px;height:28px;border-radius:50%;border:2px solid transparent;background:' + color + ';cursor:pointer;transition:all 0.15s ease;';
            btn.onmouseover = function() { this.style.transform = 'scale(1.15)'; };
            btn.onmouseout = function() { this.style.transform = 'scale(1)'; };
            btn.onclick = function() { window.__lockinSelectColor(color); };
            colorPicker.appendChild(btn);
          })(colors[i]);
        }
        colorSection.appendChild(colorPicker);
        box.appendChild(colorSection);

        // Buttons row
        var btnRow = document.createElement('div');
        btnRow.style.cssText = 'display:flex;gap:12px;';

        var cancelBtn = document.createElement('button');
        cancelBtn.textContent = 'Cancel';
        cancelBtn.style.cssText = 'flex:1;padding:12px;background:transparent;border:none;color:rgba(255,255,255,0.6);font-size:14px;cursor:pointer;border-radius:12px;transition:all 0.15s ease;';
        cancelBtn.onmouseover = function() { this.style.color = 'white'; this.style.background = 'rgba(255,255,255,0.05)'; };
        cancelBtn.onmouseout = function() { this.style.color = 'rgba(255,255,255,0.6)'; this.style.background = 'transparent'; };
        cancelBtn.onclick = function() { window.__lockinCloseCreateAlbum(); };
        btnRow.appendChild(cancelBtn);

        var createBtn = document.createElement('button');
        createBtn.textContent = 'Create';
        createBtn.style.cssText = 'flex:1;padding:12px;background:#6366f1;border:none;color:white;font-size:14px;font-weight:500;cursor:pointer;border-radius:12px;transition:all 0.15s ease;';
        createBtn.onmouseover = function() { this.style.background = '#5558e3'; };
        createBtn.onmouseout = function() { this.style.background = '#6366f1'; };
        createBtn.onclick = function() { window.__lockinSubmitCreateAlbum(); };
        btnRow.appendChild(createBtn);

        box.appendChild(btnRow);
        modal.appendChild(box);
        document.body.appendChild(modal);

        // Trigger animations
        requestAnimationFrame(function() {
          requestAnimationFrame(function() {
            modal.style.background = 'rgba(0,0,0,0.6)';
            modal.style.backdropFilter = 'blur(8px)';
            box.style.opacity = '1';
            box.style.transform = 'translateY(0) scale(1)';
          });
        });

        // Focus input and select default color
        setTimeout(function() {
          input.focus();
          window.__lockinSelectColor('${defaultColor}');
        }, 100);

        console.log('[Lockin] Create Album modal injected');
      })();
    `;

    activeTab.view.webContents.executeJavaScript(script).catch(err => {
      console.error('[TabManager] Failed to inject create album modal:', err);
    });
  }

  // Inject context menu into BrowserView (for tab right-click menus)
  injectContextMenu(options: { x: number; y: number; items: Array<{ label: string; action: string; icon?: string }> }): void {
    const activeTab = this.getActiveTabInternal();
    if (!activeTab?.view || activeTab.view.webContents.isDestroyed()) return;

    const itemsJson = JSON.stringify(options.items);

    const script = `
      (function() {
        // Remove existing menu with animation
        var existing = document.getElementById('lockin-context-menu');
        if (existing) existing.remove();

        // Close handler with animation
        window.__lockinCloseContextMenu = function() {
          var backdrop = document.getElementById('lockin-context-menu');
          var menu = backdrop ? backdrop.querySelector('.lockin-menu-box') : null;
          if (menu) {
            menu.style.opacity = '0';
            menu.style.transform = 'translateX(10px)';
            setTimeout(function() { if (backdrop) backdrop.remove(); }, 150);
          } else if (backdrop) {
            backdrop.remove();
          }
        };

        // Action handler
        window.__lockinContextMenuAction = function(action) {
          console.log('__LOCKIN_CONTEXT_MENU__' + action);
          window.__lockinCloseContextMenu();
        };

        // Create backdrop (invisible click catcher)
        var backdrop = document.createElement('div');
        backdrop.id = 'lockin-context-menu';
        backdrop.style.cssText = 'position:fixed;inset:0;z-index:999998;';
        backdrop.onclick = function() { window.__lockinCloseContextMenu(); };

        // Create menu container - ALWAYS positioned at top-right corner of viewport
        var menu = document.createElement('div');
        menu.className = 'lockin-menu-box';
        menu.style.cssText = 'position:fixed;right:16px;top:16px;background:linear-gradient(135deg,rgba(26,26,36,0.98) 0%,rgba(13,13,18,0.98) 100%);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:6px;min-width:200px;box-shadow:0 20px 60px rgba(0,0,0,0.4),0 0 0 1px rgba(255,255,255,0.05) inset;z-index:999999;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;opacity:0;transform:translateX(10px);transition:opacity 0.15s ease,transform 0.15s ease;';
        menu.onclick = function(e) { e.stopPropagation(); };

        var items = ${itemsJson};
        for (var i = 0; i < items.length; i++) {
          (function(item, idx) {
            if (item.label === '---') {
              var sep = document.createElement('div');
              sep.style.cssText = 'height:1px;background:linear-gradient(90deg,transparent,rgba(255,255,255,0.1),transparent);margin:6px 8px;';
              menu.appendChild(sep);
            } else {
              var btn = document.createElement('button');
              var isDelete = item.action.indexOf('delete') > -1;
              btn.style.cssText = 'display:flex;align-items:center;gap:10px;width:100%;padding:10px 14px;background:transparent;border:none;color:' + (isDelete ? 'rgba(248,113,113,0.9)' : 'rgba(255,255,255,0.85)') + ';font-size:13px;cursor:pointer;text-align:left;border-radius:8px;transition:background 0.1s ease,transform 0.1s ease;';
              btn.onmouseover = function() { 
                this.style.background = isDelete ? 'rgba(248,113,113,0.1)' : 'rgba(255,255,255,0.06)';
                this.style.transform = 'translateX(2px)';
              };
              btn.onmouseout = function() { 
                this.style.background = 'transparent';
                this.style.transform = 'translateX(0)';
              };
              btn.onclick = function() { window.__lockinContextMenuAction(item.action); };
              
              if (item.icon) {
                var icon = document.createElement('span');
                icon.textContent = item.icon;
                icon.style.cssText = 'font-size:15px;width:20px;text-align:center;opacity:0.7;';
                btn.appendChild(icon);
              }
              var label = document.createElement('span');
              label.textContent = item.label;
              label.style.cssText = 'flex:1;font-weight:450;';
              btn.appendChild(label);
              menu.appendChild(btn);
            }
          })(items[i], i);
        }

        backdrop.appendChild(menu);
        document.body.appendChild(backdrop);
        
        // Trigger animation
        requestAnimationFrame(function() {
          requestAnimationFrame(function() {
            menu.style.opacity = '1';
            menu.style.transform = 'translateX(0)';
          });
        });
        
        console.log('[Lockin] Context menu injected');
      })();
    `;

    activeTab.view.webContents.executeJavaScript(script).catch(err => {
      console.error('[TabManager] Failed to inject context menu:', err);
    });
  }

  private notifyTabsChanged(): void {
    this.mainWindow.webContents.send('tabs-changed', this.getTabs());
  }

  // Track last synced state to avoid redundant sync calls
  private lastSyncedState: Map<string, { url: string; title: string }> = new Map();

  private notifyTabUpdate(tab: Tab): void {
    this.mainWindow.webContents.send('tab-updated', {
      ...tab,
      view: null,
    });
    
    // Sync URL/title changes to cloud (debounced to avoid spamming)
    if (this.onTabSyncCallback && tab.url && !tab.url.startsWith('lockin://')) {
      const lastState = this.lastSyncedState.get(tab.id);
      const hasUrlChanged = lastState?.url !== tab.url;
      const hasTitleChanged = lastState?.title !== tab.title;
      
      // Only sync if URL or title has actually changed
      if (hasUrlChanged || hasTitleChanged) {
        this.lastSyncedState.set(tab.id, { url: tab.url, title: tab.title });
        const { view: _, ...tabWithoutView } = tab;
        this.onTabSyncCallback('updated', tabWithoutView);
      }
    }
  }

  private notifyActiveTabChanged(tab: Tab): void {
    this.mainWindow.webContents.send('active-tab-changed', {
      ...tab,
      view: null,
    });
  }
}

