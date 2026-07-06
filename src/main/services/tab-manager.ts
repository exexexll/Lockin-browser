import { BrowserView, BrowserWindow, session, Menu, MenuItem, clipboard, app } from 'electron';
import { v4 as uuidv4 } from 'uuid';
import { EventEmitter } from 'events';
import path from 'path';
import { DatabaseService } from './database';
import { AIService } from './ai-service';
import { SessionManager, Session } from './session-manager';
import { ContentFilterService, contentFilter } from './content-filter';
import { PasswordManager } from './password-manager';
import { ExtensionService } from './extension-service';
import { AlbumService } from './album-service';
import { AdvancedPrivacyService } from './privacy-advanced';
import { getMusicVisualizerService, isMusicPlatform } from './music-visualizer';
import { getBoostService } from './boost';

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
  private privacyService: AdvancedPrivacyService | null = null;
  private currentSession: Session | null = null;
  private sidebarWidth: number = 320;
  private rightSidebarWidth: number = 0; // Boost sidebar on the right
  private topBarHeight: number = 127; // TabBar (41) + TopBar (53) + BookmarksBar (33) - includes 1px borders
  private findText: string = '';
  private onTabSyncCallback: ((action: 'created' | 'closed' | 'updated', tab: Omit<Tab, 'view'>) => void) | null = null;
  private webContentBlocked: boolean = false; // Block BrowserView from showing (e.g., during startup animation)
  private filterIntervals: Set<ReturnType<typeof setInterval>> = new Set(); // Track active filter intervals
  
  // Optimization: Debounce IPC notifications to reduce overhead
  private pendingTabUpdates: Map<string, Tab> = new Map(); // Batch tab updates
  private tabUpdateDebounceTimer: NodeJS.Timeout | null = null;
  private tabsChangedDebounceTimer: NodeJS.Timeout | null = null;
  
  // Callback for registering context menu downloads
  private registerDownloadCallback: ((downloadInfo: {
    filename: string;
    savePath: string;
    totalBytes: number;
    mimeType: string;
    url: string;
  }) => void) | null = null;

  // Locks for sequential WebContents operations per tab to prevent SIGSEGV
  private webContentsLocks: Map<string, Promise<any>> = new Map();

  /**
   * Centralized safe executor for WebContents operations
   * Prevents SIGSEGV by ensuring operations are sequential and WebContents is alive
   */
  private async safeExecute<T>(tabId: string, operation: (wc: Electron.WebContents) => Promise<T>): Promise<T | null> {
    const tab = this.tabs.get(tabId);
    if (!tab || !tab.view || !tab.view.webContents || tab.view.webContents.isDestroyed()) {
      return null;
    }

    // Queue operation for this specific tab
    const lastOp = this.webContentsLocks.get(tabId) || Promise.resolve();
    const currentOp = lastOp.then(async () => {
      // Re-verify tab and webContents inside the queued promise
      const currentTab = this.tabs.get(tabId);
      if (!currentTab || !currentTab.view || !currentTab.view.webContents || currentTab.view.webContents.isDestroyed()) {
        return null;
      }
      
      try {
        return await operation(currentTab.view.webContents);
      } catch (e) {
        // Silently ignore navigation errors
        if (e instanceof Error && e.message.includes('navigation')) return null;
        console.error(`[TabManager] safeExecute failed for tab ${tabId}:`, e);
        return null;
      }
    });

    this.webContentsLocks.set(tabId, currentOp);
    
    // Cleanup map when idle
    currentOp.finally(() => {
      if (this.webContentsLocks.get(tabId) === currentOp) {
        this.webContentsLocks.delete(tabId);
      }
    });

    return currentOp;
  }

  // CSS for save popup (similar to download manager popup)
  private static SAVE_POPUP_CSS = `
    #lockin-save-popup {
      position: fixed !important;
      bottom: 20px !important;
      right: 20px !important;
      width: 300px !important;
      background: linear-gradient(135deg, rgba(30, 30, 35, 0.98) 0%, rgba(20, 20, 25, 0.98) 100%) !important;
      backdrop-filter: blur(20px) !important;
      -webkit-backdrop-filter: blur(20px) !important;
      border: 1px solid rgba(255, 255, 255, 0.1) !important;
      border-radius: 12px !important;
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4) !important;
      z-index: 2147483647 !important;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif !important;
      overflow: hidden !important;
      animation: lockin-save-slide-up 0.3s cubic-bezier(0.4, 0, 0.2, 1) !important;
      padding: 16px !important;
      color: #fff !important;
    }
    @keyframes lockin-save-slide-up {
      from { opacity: 0; transform: translateY(20px); }
      to { opacity: 1; transform: translateY(0); }
    }
    #lockin-save-popup-title {
      font-size: 14px !important;
      font-weight: 600 !important;
      margin-bottom: 8px !important;
      display: flex !important;
      align-items: center !important;
      gap: 8px !important;
    }
    #lockin-save-popup-filename {
      font-size: 12px !important;
      color: rgba(255,255,255,0.7) !important;
      white-space: nowrap !important;
      overflow: hidden !important;
      text-overflow: ellipsis !important;
    }
    #lockin-save-popup-check {
      color: #22c55e !important;
      font-size: 16px !important;
    }
  `;

  private savePopupCSSInjected: Set<number> = new Set();

  // Inject a simple save popup
  private async injectSavePopup(webContents: Electron.WebContents, filename: string, status: string, complete: boolean = false): Promise<void> {
    if (webContents.isDestroyed()) return;
    
    const wcId = webContents.id;
    
    try {
      // Inject CSS if not already done
      if (!this.savePopupCSSInjected.has(wcId)) {
        await webContents.insertCSS(TabManager.SAVE_POPUP_CSS);
        this.savePopupCSSInjected.add(wcId);
      }

      const icon = complete ? '<span id="lockin-save-popup-check">✓</span>' : '💾';
      const popupHTML = `
        <div id="lockin-save-popup-title">${icon} ${status}</div>
        <div id="lockin-save-popup-filename">${this.escapeHtml(filename)}</div>
      `;

      await webContents.executeJavaScript(`
        (function() {
          let popup = document.getElementById('lockin-save-popup');
          if (!popup) {
            popup = document.createElement('div');
            popup.id = 'lockin-save-popup';
            document.body.appendChild(popup);
          }
          popup.innerHTML = ${JSON.stringify(popupHTML)};
        })();
      `);
    } catch (error) {
      console.error('[TabManager] Failed to inject save popup:', error);
    }
  }

  // Remove save popup
  private async removeSavePopup(webContents: Electron.WebContents): Promise<void> {
    if (webContents.isDestroyed()) return;
    
    try {
      await webContents.executeJavaScript(`
        (function() {
          const popup = document.getElementById('lockin-save-popup');
          if (popup) {
            popup.style.animation = 'lockin-save-slide-up 0.2s ease reverse';
            setTimeout(() => popup.remove(), 200);
          }
        })();
      `);
    } catch (error) {
      // Ignore - popup may already be gone
    }
  }

  // HTML escape helper
  private escapeHtml(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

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

    // Increase max listeners for main window to avoid warnings when many tabs are created quickly
    // This can happen during AI research which opens 20+ tabs
    this.mainWindow.setMaxListeners(50);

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
  
  // Set callback for registering context menu downloads (e.g., Save Image As)
  setRegisterDownloadCallback(callback: (downloadInfo: {
    filename: string;
    savePath: string;
    totalBytes: number;
    mimeType: string;
    url: string;
  }) => void): void {
    this.registerDownloadCallback = callback;
  }

  setPrivacyService(privacySvc: AdvancedPrivacyService): void {
    this.privacyService = privacySvc;
  }

  setPasswordManager(pm: PasswordManager): void {
    this.passwordManager = pm;
  }

  setCurrentSession(session: Session | null): void {
    const prevSession = this.currentSession;
    this.currentSession = session;
    
    // Clear all active filter intervals and focus mode styles when session ends
    if (!session && prevSession) {
      this.clearAllFilterIntervals();
      this.removeFocusModeFromAllTabs();
    }
    
    // Log session context for debugging
    if (session) {
      const fileCount = session.files?.length || 0;
      const hasSummaries = session.files?.some((f: any) => f.summary && f.summary.length > 0) || false;
      console.log(`[TabManager] Session set - Goal: "${session.goal.slice(0, 30)}", Files: ${fileCount}, Has summaries: ${hasSummaries}`);
      if (hasSummaries) {
        console.log(`[TabManager] File summaries available:`, session.files?.map((f: any) => `${f.name}: ${(f.summary || '').slice(0, 50)}...`));
      }
      
      // If this is an UPDATE (same session ID but now has summaries), trigger re-filtering
      const isUpdate = prevSession && prevSession.id === session.id;
      const prevHadSummaries = prevSession?.files?.some((f: any) => f.summary && f.summary.length > 0) || false;
      const nowHasSummaries = hasSummaries;
      
      if (isUpdate && !prevHadSummaries && nowHasSummaries) {
        console.log('[TabManager] Session context updated with file summaries - triggering re-filter');
        // Re-filter active tab if on a search page
        this.refilterActiveTabWithNewContext(session);
      }
    }
    
    // Update content filter context
    if (session) {
      contentFilter.setSessionContext({
        goal: session.goal,
        context: session.context || '',
        keywords: ContentFilterService.extractKeywords(session.goal),
      });
      // Clear dismissed search queries when new session starts
      // This ensures fresh warnings for the new goal
      this.aiService.clearDismissedSearchQueries();
    } else {
      contentFilter.setSessionContext(null);
    }
  }

  // Clear all active filter intervals (called when session ends)
  private clearAllFilterIntervals(): void {
    console.log(`[TabManager] Clearing ${this.filterIntervals.size} active filter intervals`);
    for (const intervalId of this.filterIntervals) {
      clearInterval(intervalId);
    }
    this.filterIntervals.clear();
  }
  
  // Remove Focus Mode CSS from all tabs (called when session ends)
  private removeFocusModeFromAllTabs(): void {
    console.log('[TabManager] Removing Focus Mode styles from all tabs');
    for (const tab of this.tabs.values()) {
      this.removeFocusModeCSS(tab);
    }
  }
  
  // Pause all media (audio/video) in a tab - used for AI research tabs on load
  // Note: This does NOT mute the tab as user may want to listen to content later
  private pauseTabMedia(tab: Tab): void {
    this.safeExecute(tab.id, async (wc) => {
      await wc.executeJavaScript(`
        (function() {
          try {
            // Pause all video elements
            document.querySelectorAll('video').forEach(v => {
              if (!v.paused) {
                v.pause();
                console.log('[Lockin] Paused video:', v.src?.slice(0, 50));
              }
            });
            // Pause all audio elements
            document.querySelectorAll('audio').forEach(a => {
              if (!a.paused) {
                a.pause();
                console.log('[Lockin] Paused audio:', a.src?.slice(0, 50));
              }
            });
            // Also pause any iframe videos (YouTube embeds, etc.)
            document.querySelectorAll('iframe').forEach(iframe => {
              try {
                // Post message to YouTube iframes to pause
                if (iframe.src?.includes('youtube.com')) {
                  iframe.contentWindow?.postMessage('{"event":"command","func":"pauseVideo","args":""}', '*');
                }
              } catch(e) {}
            });
          } catch(e) {
            console.log('[Lockin] Error pausing media:', e);
          }
        })();
      `);
    }).catch(() => {});
  }
  
  // Stop all media in all tabs - called when app is quitting
  stopAllMedia(): void {
    console.log('[TabManager] Stopping all media in all tabs...');
    for (const tab of this.tabs.values()) {
      this.safeExecute(tab.id, async (wc) => {
        // CRITICAL: First mute audio synchronously - this is INSTANT and prevents any more sound
        wc.setAudioMuted(true);
        
        await wc.executeJavaScript(`
          (function() {
            try {
              // Stop all video elements
              document.querySelectorAll('video').forEach(v => {
                v.pause();
                v.src = '';
                v.load();
              });
              // Stop all audio elements  
              document.querySelectorAll('audio').forEach(a => {
                a.pause();
                a.src = '';
                a.load();
              });
              // Stop YouTube iframes
              document.querySelectorAll('iframe').forEach(iframe => {
                try {
                  if (iframe.src?.includes('youtube.com')) {
                    iframe.contentWindow?.postMessage('{"event":"command","func":"pauseVideo","args":""}', '*');
                  }
                  // Also try to stop Spotify, SoundCloud, etc.
                  if (iframe.src?.includes('spotify.com') || iframe.src?.includes('soundcloud.com')) {
                    iframe.src = '';
                  }
                } catch(e) {}
              });
              // Clear MediaSession
              if (navigator.mediaSession) {
                navigator.mediaSession.playbackState = 'none';
              }
              console.log('[Lockin] All media stopped');
            } catch(e) {
              console.log('[Lockin] Error stopping media:', e);
            }
          })();
        `);
      }).catch(() => {});
    }
    console.log('[TabManager] All media stop commands queued');
  }
  
  // Update all BrowserView background colors - called when vibrancy mode changes
  // Prevents white flash when switching tabs with vibrancy mode on
  updateAllViewBackgrounds(isDark: boolean): void {
    const bgColor = isDark ? '#0a0a0f' : '#ffffff';
    console.log(`[TabManager] Updating all view backgrounds to: ${bgColor}`);
    
    for (const tab of this.tabs.values()) {
      if (tab.view && !tab.view.webContents.isDestroyed()) {
        try {
          tab.view.setBackgroundColor(bgColor);
        } catch {
          // View might be destroyed
        }
      }
    }
  }
  
  // Re-filter active tab when session context is enhanced (file summaries ready)
  private refilterActiveTabWithNewContext(_session: Session): void {
    try {
      const activeTab = this.getActiveTab();
      if (!activeTab) return;
      
      const view = activeTab.view as BrowserView | null;
      if (!view || view.webContents.isDestroyed()) return;
      
      const url = activeTab.url || '';
      const isSearch = contentFilter.isSearchEngine(url);
      // Only filter regular YouTube, NOT YouTube Music
      const isYouTube = (url.includes('youtube.com/results') || url.includes('youtube.com/watch')) && !url.includes('music.youtube.com');
      
      if (isSearch || isYouTube) {
        console.log('[TabManager] Re-filtering with enhanced context:', url.slice(0, 50));
        // Trigger re-filtering by marking content as new
        view.webContents.executeJavaScript(`
          window.__lockinSearchNewContent = true;
          window.__lockinYTNewContent = true;
        `).catch(() => {});
      }
    } catch {
      // Ignore errors
    }
  }

  // Track if sidebar is transitioning (to ignore React updates during transition)
  private sidebarTransitioning: boolean = false;
  
  setSidebarWidth(width: number, force: boolean = false): void {
    // During transition, ignore React's intermediate updates
    if (this.sidebarTransitioning && !force) {
      return;
    }
    this.sidebarWidth = width;
  }
  
  setRightSidebarWidth(width: number): void {
    console.log(`[TabManager] ===== setRightSidebarWidth: ${width} =====`);
    console.log(`[TabManager] Current rightSidebarWidth: ${this.rightSidebarWidth}`);
    console.log(`[TabManager] Current sidebarWidth (left): ${this.sidebarWidth}`);
    this.rightSidebarWidth = width;
    
    // Force update all view bounds immediately
    const activeTab = this.getActiveTabInternal();
    if (activeTab?.view) {
      console.log(`[TabManager] Active tab has view, updating bounds...`);
      this.updateViewBounds(activeTab);
      
      // Also ensure it's added to window
      if (!this.webContentBlocked) {
        const views = this.mainWindow.getBrowserViews();
        if (!views.includes(activeTab.view)) {
          this.mainWindow.addBrowserView(activeTab.view);
        }
      }
    } else {
      console.log(`[TabManager] No active tab with view to update`);
    }
  }
  

  setTopBarHeight(height: number): void {
    this.topBarHeight = height;
  }

  createTab(url?: string, syncedTabId?: string, afterTabId?: string): Omit<Tab, 'view'> & { view: null } {
    const id = uuidv4();
    
    // Check if this is an internal URL (lockin://)
    const isInternalUrl = url?.startsWith('lockin://');
    
    // Check if this is a music platform - needs less restrictive settings for MediaSession API
    const isMusicUrl = url ? isMusicPlatform(url) : false;
    
    console.log(`[TabManager] createTab() called with: ${url}, isInternal: ${isInternalUrl}, isMusic: ${isMusicUrl}, syncedTabId: ${syncedTabId}, afterTabId: ${afterTabId}`);
    
    // For internal URLs, don't create a BrowserView - the renderer will handle display
    // For regular URLs, create a BrowserView for web content
    const view = isInternalUrl ? null : new BrowserView({
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        // Music platforms need sandbox: false for proper MediaSession API access
        sandbox: !isMusicUrl,
        webSecurity: true,
        plugins: true,
        webviewTag: false,
        allowRunningInsecureContent: false,
        webgl: true,
        partition: 'persist:lockin',
        // Music platforms should not be throttled and need autoplay
        backgroundThrottling: !isMusicUrl,
        autoplayPolicy: isMusicUrl ? 'no-user-gesture-required' : 'user-gesture-required',
        spellcheck: false,
        enableWebSQL: false,
        v8CacheOptions: 'bypassHeatCheck',
        disableHtmlFullscreenWindowResize: true,
      },
    });

    // IMPORTANT: Do NOT use setAutoResize - it conflicts with manual setBounds calls
    // during window resize/fullscreen transitions. We manually call updateViewBounds
    // on 'resize' and 'resized' events for reliable behavior.
    // 
    // Auto-resize can cause:
    // 1. Race conditions between auto-resize and manual setBounds
    // 2. Incorrect reference sizes after fullscreen transitions
    // 3. Gaps appearing when zoomed in/out before fullscreen changes

    // Set background color - use dark when vibrancy is on to prevent flash during tab switch
    if (view) {
      const boostService = getBoostService();
      const bgColor = boostService.isVibrancyModeEnabled() ? '#0a0a0f' : '#ffffff';
      view.setBackgroundColor(bgColor);
      
      // SPOTIFY: Set Chrome user agent to bypass Electron detection
      // Spotify blocks Electron apps, so we spoof as Chrome for DRM playback
      const isSpotifyUrl = url && (url.includes('spotify.com') || url.includes('spotifycdn.com') || url.includes('scdn.co'));
      if (isSpotifyUrl) {
        const chromeUserAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
        view.webContents.setUserAgent(chromeUserAgent);
        console.log('[TabManager] Set Chrome user agent for Spotify');
      }
      
      // Inject fingerprint protection from advanced privacy service
      if (this.privacyService) {
        this.privacyService.injectFingerprintProtection(view.webContents);
      }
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
      
      // VIBRANCY: Register new tab for vibrancy if vibrancy mode is enabled
      const boostService = getBoostService();
      if (boostService.isVibrancyModeEnabled()) {
        console.log(`[TabManager] Registering new tab ${id.slice(0,8)} for vibrancy`);
        boostService.registerVibrancyView(view);
      }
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

    // KEYBOARD SHORTCUTS: Intercept Cmd+F for Find in Page
    // BrowserView captures keyboard events, so we need to handle them here
    webContents.on('before-input-event', (event, input) => {
      const isMac = process.platform === 'darwin';
      const cmdOrCtrl = isMac ? input.meta : input.control;
      
      if (cmdOrCtrl && !input.shift && !input.alt && input.key.toLowerCase() === 'f') {
        event.preventDefault();
        console.log('[TabManager] Cmd+F intercepted from BrowserView - showing find bar');
        this.showFindBar();
      }
    });

    // LAYER 1: Pre-Navigation URL Blocking
    webContents.on('will-navigate', (event, url) => {
      console.log(`[TabManager] will-navigate: ${url.substring(0, 120)}, session: ${!!this.currentSession}`);
      
      // CRITICAL: Detect file URLs that should trigger download
      const lowerUrl = url.toLowerCase();
      const downloadExtensions = ['.pdf', '.zip', '.dmg', '.exe', '.msi', '.pkg', '.deb', '.rpm',
        '.tar', '.gz', '.7z', '.rar', '.doc', '.docx', '.xls', '.xlsx',
        '.ppt', '.pptx', '.csv', '.iso', '.img', '.apk', '.jar', '.mp3', '.mp4',
        '.avi', '.mov', '.mkv', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'];
      
      // Extract the actual URL if this is a Google redirect URL
      let targetUrl = url;
      try {
        const urlObj = new URL(url);
        // Handle Google's redirect URLs (google.com/url?url=...)
        if (urlObj.hostname.includes('google.com') && urlObj.pathname === '/url') {
          const redirectTarget = urlObj.searchParams.get('url') || urlObj.searchParams.get('q');
          if (redirectTarget) {
            targetUrl = redirectTarget;
            console.log(`[TabManager] Extracted Google redirect target: ${targetUrl.substring(0, 100)}`);
          }
        }
      } catch (e) { /* ignore URL parsing errors */ }
      
      const targetLowerUrl = targetUrl.toLowerCase();
      
      // Check for direct file download (URL ends with file extension)
      const hasFileExtension = downloadExtensions.some(ext => {
        // Match extension at end of path (before any query string)
        const urlPath = targetLowerUrl.split('?')[0];
        return urlPath.endsWith(ext);
      });
      
      // Check for download indicators in URL
      const hasDownloadIndicator = targetLowerUrl.includes('/download') || 
                                   targetLowerUrl.includes('/dl/') ||
                                   targetLowerUrl.includes('attachment=') ||
                                   targetLowerUrl.includes('export=download') ||
                                   targetLowerUrl.includes('force_download');
      
      // Explicitly trigger download for file URLs to ensure will-download fires
      // Use the targetUrl (extracted from redirect if applicable)
      if (hasFileExtension && !targetUrl.startsWith('blob:') && !targetUrl.startsWith('data:')) {
        console.log(`[TabManager] 📥 FILE DOWNLOAD DETECTED: ${targetUrl.substring(0, 100)}`);
        console.log(`[TabManager]   Triggering downloadURL() to ensure will-download fires`);
        event.preventDefault(); // Stop the navigation
        webContents.downloadURL(targetUrl); // Explicitly trigger download on actual file URL
        return;
      }
      
      // Allow blob: and data: URLs to pass through (handled by session)
      if (url.startsWith('blob:') || url.startsWith('data:')) {
        console.log(`[TabManager] ALLOWING blob/data URL: ${url.substring(0, 80)}`);
        return;
      }
      
      // Allow URLs with download indicators to pass through
      if (hasDownloadIndicator) {
        console.log(`[TabManager] ALLOWING download indicator URL: ${url.substring(0, 80)}`);
        return; // Let it navigate - server may set Content-Disposition
      }
      
      // CRITICAL: Always allow OAuth/authentication URLs - never block sign-in flows
      if (this.isOAuthUrl(url)) {
        console.log(`[TabManager] ALLOWING OAuth navigation: ${url.substring(0, 80)}`);
        return; // Don't block, let it through
      }
      
      if (this.currentSession) {
        const filterResult = contentFilter.checkUrlPreNavigation(url);
        console.log(`[TabManager] Filter result for ${url.substring(0, 50)}: shouldBlock=${filterResult.shouldBlock}, reason=${filterResult.reason}`);
        
        if (filterResult.shouldBlock) {
          event.preventDefault();
          
          // Notify renderer about the blocked navigation
          if (this.canSendIPC()) {
          this.mainWindow.webContents.send('distraction-detected', {
            url,
            reason: filterResult.reason,
            suggestion: filterResult.suggestion,
            tabId: tab.id,
            blocked: true,
          });
          }
          
          console.log(`[Lockin] BLOCKED: ${url} - ${filterResult.reason}`);
        } else {
          console.log(`[Lockin] ALLOWED: ${url.substring(0, 60)} - ${filterResult.reason}`);
        }
      }
    });

    // Also intercept new window requests
    webContents.setWindowOpenHandler(({ url, features, disposition, referrer }) => {
      console.log(`[TabManager] setWindowOpenHandler: url=${url?.substring(0, 100)}, disposition=${disposition}, features=${features?.substring(0, 80)}`);
      
      // CRITICAL: If URL is undefined/empty but has popup features, allow it as OAuth
      // This happens with Google Sign-In which opens popup then navigates
      const hasPopupFeatures = features && (
        features.includes('popup') || 
        features.includes('dialog') ||
        features.includes('width=') ||
        features.includes('height=')
      );
      
      // Check if URL looks like OAuth
      const isOAuthUrl = url ? this.isOAuthUrl(url) : false;
      
      // If no URL but has popup features, it's likely OAuth (Google Sign-In pattern)
      // Google GSI opens popup with no URL, then navigates internally
      const isLikelyOAuthPopup = !url && hasPopupFeatures;
      const isOAuthPopup = isOAuthUrl || hasPopupFeatures || isLikelyOAuthPopup;
      
      console.log(`[TabManager] OAuth check: isOAuthUrl=${isOAuthUrl}, hasPopupFeatures=${hasPopupFeatures}, isLikelyOAuthPopup=${isLikelyOAuthPopup}, final=${isOAuthPopup}`);
      
      // Always allow OAuth popups (with or without initial URL)
      if (isOAuthPopup) {
        console.log(`[TabManager] ALLOWING OAuth/popup window: ${url || '(no initial URL - will navigate after open)'}`);
        return { 
          action: 'allow',
          overrideBrowserWindowOptions: {
            // CRITICAL: Do NOT set parent - it causes child window behavior that conflicts
            // with alwaysOnTop and can cause rendering issues on macOS
            modal: false, // Don't make it modal - allow interaction with main window
            frame: true, // Explicitly enable window frame to prevent black screen
            transparent: false, // Ensure not transparent
            webPreferences: {
              nodeIntegration: false,
              contextIsolation: true,
              sandbox: false,
              // Use persist:lockin partition to share session/cookies with main browser
              partition: 'persist:lockin',
              webSecurity: true,
              allowRunningInsecureContent: false,
              // Allow popups within the auth popup (some OAuth flows need this)
              // e.g., Google reCAPTCHA opens in iframe
            },
            width: 600,
            height: 750,
            minWidth: 450,
            minHeight: 550,
            center: true,
            resizable: true,
            minimizable: true,
            maximizable: true, // Allow maximize for better form filling
            alwaysOnTop: false, // Don't force on top - let user manage windows naturally
            focusable: true,
            show: true, // Show immediately
            skipTaskbar: false,
            title: 'Sign In',
            backgroundColor: '#ffffff', // White background for auth pages
            autoHideMenuBar: true,
            // Ensure window gets focus
            hasShadow: true,
          }
        };
      }
      
      // CRITICAL: Detect and handle download URLs BEFORE blocking/redirecting
      // Downloads opened in new windows need to trigger will-download
      if (url) {
        // Extract target URL from Google redirect if applicable
        let targetUrl = url;
        try {
          const urlObj = new URL(url);
          if (urlObj.hostname.includes('google.com') && urlObj.pathname === '/url') {
            const redirectTarget = urlObj.searchParams.get('url') || urlObj.searchParams.get('q');
            if (redirectTarget) {
              targetUrl = redirectTarget;
              console.log(`[TabManager] Extracted redirect target in new window: ${targetUrl.substring(0, 100)}`);
            }
          }
        } catch (e) { /* ignore */ }
        
        const lowerUrl = targetUrl.toLowerCase();
        const downloadExtensions = [
          '.pdf', '.zip', '.dmg', '.exe', '.msi', '.pkg', '.deb', '.rpm',
          '.tar', '.gz', '.7z', '.rar', '.doc', '.docx', '.xls', '.xlsx',
          '.ppt', '.pptx', '.csv', '.mp3', '.mp4', '.avi', '.mov', '.mkv',
          '.iso', '.img', '.apk', '.ipa', '.jar', '.war', '.bin', '.app',
          '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'
        ];
        // Check extension at end of path (not just anywhere in URL)
        const urlPath = lowerUrl.split('?')[0];
        const hasDownloadExtension = downloadExtensions.some(ext => urlPath.endsWith(ext));
        const hasDownloadIndicator = lowerUrl.includes('/download') || 
                                      lowerUrl.includes('/dl/') ||
                                      lowerUrl.includes('attachment=') ||
                                      lowerUrl.includes('export=download') ||
                                      lowerUrl.includes('force_download');
        const isLikelyDownload = hasDownloadExtension || hasDownloadIndicator;
        
        if (isLikelyDownload) {
          console.log(`[TabManager] 📥 DOWNLOAD DETECTED in new window: ${targetUrl.substring(0, 100)}`);
          // Trigger the download using the actual target URL
          // This will cause will-download to fire on the session
          try {
            webContents.downloadURL(targetUrl);
            console.log(`[TabManager] Triggered downloadURL for: ${targetUrl.substring(0, 80)}`);
          } catch (e) {
            console.error('[TabManager] Failed to trigger download:', e);
            // Fallback: open in new tab which might still trigger will-download
            this.createTab(url, undefined, tab.id);
          }
          return { action: 'deny' };
        }
      }
      
      // Block distractions during session (only if URL exists and isn't OAuth)
      if (this.currentSession && url) {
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
      
      // CRITICAL: For music platforms (Spotify, YouTube Music, SoundCloud), 
      // don't open same-domain links in new tabs - let them navigate in-place
      // This fixes Spotify play button opening new tab instead of playing
      if (url) {
        try {
          const currentUrl = webContents.getURL();
          const currentHost = new URL(currentUrl).hostname;
          const newHost = new URL(url).hostname;
          
          // Music platform domains that should navigate in-place
          const musicDomains = [
            'open.spotify.com', 'spotify.com',
            'music.youtube.com', 'youtube.com',
            'soundcloud.com',
            'music.apple.com',
            'tidal.com',
            'deezer.com',
            'pandora.com',
            'bandcamp.com',
          ];
          
          const isCurrentMusicPlatform = musicDomains.some(d => currentHost.includes(d));
          const isSameDomain = currentHost === newHost || 
                               currentHost.endsWith('.' + newHost) || 
                               newHost.endsWith('.' + currentHost);
          
          // For Spotify, allow ONLY authentication popups, block everything else
          // The injected JS fix (injectSpotifyFix) handles internal navigation via window.open override
          if (currentHost.includes('spotify.com')) {
            // Allow authentication URLs to open as real popups
            if (url.includes('/login') || url.includes('/authorize') || 
                url.includes('accounts.spotify.com') || url.includes('/oauth') ||
                url.includes('facebook.com') || url.includes('google.com/accounts')) {
              console.log(`[TabManager] Spotify auth popup ALLOWED: ${url.substring(0, 80)}`);
              return { 
                action: 'allow',
                overrideBrowserWindowOptions: {
                  width: 600,
                  height: 700,
                  webPreferences: {
                    nodeIntegration: false,
                    contextIsolation: true,
                    partition: 'persist:lockin',
                  }
                }
              };
            }
            // Block all other Spotify window.open calls (handled by injected JS fix)
            console.log(`[TabManager] Spotify window.open BLOCKED (handled by injected JS): ${url.substring(0, 80)}`);
            return { action: 'deny' };
          }
          
          // For other music platforms, prevent new tabs for same-domain navigation
          if (isCurrentMusicPlatform && isSameDomain) {
            console.log(`[TabManager] Music platform same-domain, navigating in current tab: ${url.substring(0, 80)}`);
            // Navigate in current tab instead of opening new tab
            webContents.loadURL(url).catch(err => {
              console.error('[TabManager] Music navigation failed:', err);
            });
            return { action: 'deny' };
          }
        } catch (e) {
          // URL parsing failed, fall through to normal handling
        }
        
        // For other URLs, open in new tab
        this.createTab(url, undefined, tab.id);
      } else {
        console.log(`[TabManager] Ignoring window.open with no URL and no popup features`);
      }
      return { action: 'deny' };
    });

    // Handle OAuth popup windows after they're created
    webContents.on('did-create-window', (childWindow, details) => {
      console.log(`[TabManager] did-create-window: ${details.url?.substring(0, 80)}`);
      
      // Track if window has been shown to avoid double-show
      let hasShown = false;
      
      // CRITICAL: Give the popup focus immediately
      // This prevents the main window from blocking it
      childWindow.once('ready-to-show', () => {
        if (!childWindow.isDestroyed() && !hasShown) {
          hasShown = true;
          childWindow.show();
          childWindow.focus();
          console.log('[TabManager] OAuth popup ready and focused');
        }
      });
      
      // Also focus when it finishes loading (some auth pages redirect)
      childWindow.webContents.once('did-finish-load', () => {
        if (!childWindow.isDestroyed()) {
          childWindow.focus();
        }
      });
      
      // Safety timeout - ensure popup shows even if ready-to-show doesn't fire
      setTimeout(() => {
        if (!childWindow.isDestroyed() && !hasShown) {
          hasShown = true;
          childWindow.show();
          childWindow.focus();
          console.log('[TabManager] OAuth popup shown via safety timeout');
        }
      }, 1000);
      
      // CRITICAL: Do NOT inject fingerprint protection for OAuth popups
      // Many auth providers (LinkedIn, Google) check for browser fingerprint consistency
      // Injecting protection can break the auth flow
      // if (this.privacyService) {
      //   this.privacyService.injectFingerprintProtection(childWindow.webContents);
      // }
      
      // CRITICAL: Do NOT add any navigation blockers to OAuth popups
      // Let them navigate freely - OAuth flows often involve multiple redirects
      
      // Just log the navigation for debugging
      childWindow.webContents.on('did-navigate', (_event, url) => {
        console.log(`[TabManager] OAuth popup navigated: ${url.substring(0, 80)}`);
      });
      
      // Handle when popup tries to close itself or sends postMessage
      childWindow.webContents.on('will-prevent-unload', (event) => {
        // Allow the unload - don't block OAuth completion
        event.preventDefault();
      });
      
      // CRITICAL: When popup closes, refocus main window and refresh BrowserView
      // This prevents the black screen issue
      childWindow.once('closed', () => {
        console.log('[TabManager] OAuth popup closed - refocusing main window');
        
        // Refocus main window
        if (!this.mainWindow.isDestroyed()) {
          this.mainWindow.focus();
          
          // Force refresh the active BrowserView to fix any rendering issues
          const activeTab = this.getActiveTabInternal();
          if (activeTab?.view && !activeTab.view.webContents.isDestroyed()) {
            // Re-add the BrowserView to force refresh
            try {
              const views = this.mainWindow.getBrowserViews();
              if (!views.includes(activeTab.view)) {
                this.mainWindow.addBrowserView(activeTab.view);
              }
              // Update bounds to ensure proper rendering
              this.updateViewBounds(activeTab);
              
              // Force a repaint by slightly adjusting and restoring bounds
              const bounds = activeTab.view.getBounds();
              activeTab.view.setBounds({ ...bounds, width: bounds.width - 1 });
              setTimeout(() => {
                if (activeTab.view && !activeTab.view.webContents.isDestroyed()) {
                  activeTab.view.setBounds(bounds);
                }
              }, 10);
            } catch (e) {
              console.error('[TabManager] Error refreshing BrowserView after popup close:', e);
            }
          }
          
          // Reload the active tab's page after OAuth to pick up authenticated state
          // Use a slight delay to ensure auth cookies are properly set
          setTimeout(() => {
            const currentActiveTab = this.getActiveTabInternal();
            if (currentActiveTab?.view && !currentActiveTab.view.webContents.isDestroyed()) {
              // Only reload if the URL seems related to auth
              const currentUrl = currentActiveTab.view.webContents.getURL();
              if (currentUrl && !currentUrl.startsWith('lockin://')) {
                // Emit event so UI can handle post-auth logic
                this.mainWindow.webContents.send('oauth-popup-closed', { 
                  tabId: currentActiveTab.id,
                  url: currentUrl 
                });
              }
            }
          }, 300);
        }
      });
      
      // Handle popup crash/unresponsive
      childWindow.webContents.on('render-process-gone', (_event, details) => {
        console.error('[TabManager] OAuth popup render process gone:', details.reason);
        if (!childWindow.isDestroyed()) {
          childWindow.close();
        }
      });
    });

    // Helper to check if webContents is still valid
    const isWebContentsValid = () => {
      try {
        return webContents && !webContents.isDestroyed();
      } catch {
        return false;
      }
    };

    // Loading state management - simplified for reliability
    let loadingStateTimeout: NodeJS.Timeout | null = null;
    
    const updateLoadingState = (isLoading: boolean) => {
      // Clear any pending update first
      if (loadingStateTimeout) {
        clearTimeout(loadingStateTimeout);
        loadingStateTimeout = null;
      }
      
      if (isLoading) {
        // Loading start is immediate
        tab.isLoading = true;
        this.notifyTabUpdate(tab);
      } else {
        // Loading end - small debounce (50ms) to handle rapid state changes
        // but not so long that it feels stuck
        loadingStateTimeout = setTimeout(() => {
          loadingStateTimeout = null;
          if (!isWebContentsValid()) return;
          tab.isLoading = false;
          this.notifyTabUpdate(tab);
        }, 50);
      }
    };
    
    webContents.on('did-start-loading', () => {
      if (!isWebContentsValid()) return;
      updateLoadingState(true);
      
      // EARLY CSS INJECTION: Inject Focus Mode CSS before page renders
      // This prevents flash of unstyled content
      const url = webContents.getURL();
      if (this.currentSession && url) {
        // Wrap in safeExecute to prevent SIGSEGV during rapid navigation
        this.safeExecute(tab.id, async (wc) => {
          await wc.insertCSS(this.INFINITE_SCROLL_CSS);
        }).catch(() => {});
      }
    });

    webContents.on('did-stop-loading', () => {
      if (!isWebContentsValid()) return;
      updateLoadingState(false);
    });

    // PERFORMANCE: Track pending operations per tab to prevent duplicate work
    const pendingOps = new Map<string, NodeJS.Timeout>();
    
    webContents.on('did-navigate', (_, url) => {
      if (!isWebContentsValid()) return;
      // Skip internal URLs - they should NEVER appear in BrowserView navigation
      if (url.startsWith('lockin://')) {
        console.log('[TabManager] WARNING: did-navigate fired for internal URL:', url);
        return;
      }
      tab.url = url;
      try {
      tab.canGoBack = webContents.navigationHistory.canGoBack();
      tab.canGoForward = webContents.navigationHistory.canGoForward();
      } catch {
        // Navigation history may not be available
      }
      this.notifyTabUpdate(tab);
      
      // PERFORMANCE: Batch heavy operations with a single timeout
      // This prevents duplicate work during rapid navigation
      const opKey = `nav-${tab.id}`;
      if (pendingOps.has(opKey)) {
        clearTimeout(pendingOps.get(opKey));
      }
      
      pendingOps.set(opKey, setTimeout(() => {
        pendingOps.delete(opKey);
        if (!isWebContentsValid() || tab.url !== url) return; // URL changed, skip
        
        // Track visit immediately (history will be updated when title is ready)
        this.trackPageVisit(tab, url);
        this.injectAutofillScript(tab, url);
        this.injectExtensionScripts(tab, url);
        this.injectYouTubeFilter(tab, url);
        this.injectGoogleSearchFilter(tab, url);
        this.injectSpotifyFix(tab, url);
        // Run AI scan for search pages
        this.performAIContentScan(tab, url);
        
        // Auto-apply boosts on navigation
        this.applyBoostToTab(tab, url);
        
        // Register music platforms with visualizer service
        if (isMusicPlatform(url) && tab.view) {
          const musicService = getMusicVisualizerService();
          musicService.registerTab(tab.id, tab.view, url).catch(err => {
            console.log('[TabManager] Music tab registration failed:', err.message);
          });
        }
      }, 50)); // 50ms debounce for heavy operations
    });

    // FAST BOOST: Inject CSS as early as possible to prevent flash of unstyled content
    webContents.on('did-start-navigation', (_, url) => {
      if (!isWebContentsValid()) return;
      if (!url.startsWith('http')) return;
      // Pre-inject boost CSS synchronously for search engines
      this.preInjectBoostCSS(tab, url);
      // Inject minimal Chrome compatibility script (window.chrome object only)
      // The method itself checks for Cloudflare and OAuth pages
      this.injectChromeStealthScript(tab);
    });

    webContents.on('did-navigate-in-page', (_, url) => {
      if (!isWebContentsValid()) return;
      // Skip internal URLs
      if (url.startsWith('lockin://')) {
        return;
      }
      tab.url = url;
      try {
      tab.canGoBack = webContents.navigationHistory.canGoBack();
      tab.canGoForward = webContents.navigationHistory.canGoForward();
      } catch {
        // Navigation history may not be available
      }
      this.notifyTabUpdate(tab);
      // Track SPA navigation to history as well
      this.trackPageVisit(tab, url);
      // Re-inject filters for SPA navigation (YouTube, Google)
      this.injectYouTubeFilter(tab, url);
      this.injectGoogleSearchFilter(tab, url);
      // Also run AI scan for SPA navigations
      this.performAIContentScan(tab, url);
      
      // FAST: Re-inject vibrancy/boost CSS on SPA navigation
      // SPA navigations don't trigger did-start-navigation, so inject here
      this.preInjectBoostCSS(tab, url);
      
      // Auto-apply boosts on SPA navigation
      this.applyBoostToTab(tab, url);
      
      // Handle music platform SPA navigations (critical for YouTube Music, Spotify)
      // e.g., user searches for a song and clicks play, or navigates to /watch?v= from YouTube homepage
      this.handleMusicPlatformChange(tab, url);
    });

    // PERFORMANCE: Unified page ready handler with deduplication
    // Prevents multiple expensive operations from firing in rapid succession
    let lastDomReadyUrl = '';
    let domReadyTimeout: NodeJS.Timeout | null = null;
    
    const handlePageReady = (source: string) => {
      if (!isWebContentsValid()) return;
      try {
        const url = webContents.getURL();
        
        // Skip if we already processed this URL recently
        if (url === lastDomReadyUrl && domReadyTimeout) {
          return;
        }
        
        // Clear any pending timeout
        if (domReadyTimeout) {
          clearTimeout(domReadyTimeout);
        }
        
        lastDomReadyUrl = url;
        
        // CRITICAL: CSS injection must happen immediately (no debounce)
        this.reInjectBoostCSS(tab, url);
        this.injectSearchEngineDarkMode(tab, url);
        
        // Debounce expensive operations to prevent duplicates
        domReadyTimeout = setTimeout(() => {
          domReadyTimeout = null;
          if (!isWebContentsValid() || webContents.getURL() !== url) return;
          
          // Apply boosts after DOM ready for better reliability
          this.applyBoostToTab(tab, url);
          
          // Check for music platforms
          this.handleMusicPlatformChange(tab, url);
          
          // AI scan only once per URL
          this.performAIContentScan(tab, url);
        }, 100);
      } catch {
        // WebContents destroyed
      }
    };
    
    // AI-powered content scanning after page loads
    webContents.on('dom-ready', () => handlePageReady('dom-ready'));
    
    // Also scan on page finish load for dynamic content
    webContents.on('did-finish-load', () => {
      if (!isWebContentsValid()) return;
      try {
        const url = webContents.getURL();
        
        // PREVENT VIDEO AUTOPLAY: Pause any auto-playing videos on non-music sites
        if (!isMusicPlatform(url)) {
          this.pauseTabMedia(tab);
        }
        
        // Apply vibrancy after page fully loads
        const boostService = getBoostService();
        if (boostService.isVibrancyModeEnabled() && tab.view) {
          boostService.registerVibrancyView(tab.view);
          boostService.applyVibrancyToView(tab.view).catch(() => {});
        }
        
        handlePageReady('did-finish-load');
      } catch {
        // WebContents destroyed
      }
    });

    webContents.on('page-title-updated', (_, title) => {
      if (!isWebContentsValid()) return;
      tab.title = title || 'New Tab';
      this.notifyTabUpdate(tab);
      // Update history with proper title now that it's available
      this.updateHistoryTitle(tab);
    });

    webContents.on('page-favicon-updated', (_, favicons) => {
      if (!isWebContentsValid()) return;
      if (favicons.length > 0) {
        tab.favicon = favicons[0];
        this.notifyTabUpdate(tab);
      }
    });

    // Edge case: Media starts playing on any page
    // This catches cases where user navigates to a video/music page and clicks play
    // Works for: YouTube videos, SoundCloud tracks, Spotify web player, embedded players
    webContents.on('media-started-playing', () => {
      if (!isWebContentsValid()) return;
      try {
        const url = webContents.getURL();
        const musicService = getMusicVisualizerService();
        
        // Only register if this is a music platform and not already registered
        if (isMusicPlatform(url) && !musicService.isTabRegistered(tab.id) && tab.view) {
          console.log(`[TabManager] Media started playing on music platform: ${url.substring(0, 60)}`);
          musicService.registerTab(tab.id, tab.view, url).catch(err => {
            console.log('[TabManager] Failed to register on media-started:', err.message);
          });
        }
      } catch {
        // Ignore errors
      }
    });

    // Edge case: Media paused - could update playback state
    webContents.on('media-paused', () => {
      if (!isWebContentsValid()) return;
      try {
        const musicService = getMusicVisualizerService();
        if (musicService.isTabRegistered(tab.id)) {
          // The audio bridge will handle playback state updates
          console.log(`[TabManager] Media paused on tab: ${tab.id}`);
        }
      } catch {
        // Ignore errors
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
          if (this.canSendIPC()) {
          this.mainWindow.webContents.send('album-created-from-overlay', data);
          }
        } catch (err) {
          console.error('[TabManager] Failed to parse album creation data:', err);
        }
      }
      
      // Handle Context Menu actions from injected menu
      if (message.startsWith('__LOCKIN_CONTEXT_MENU__')) {
        const action = message.replace('__LOCKIN_CONTEXT_MENU__', '');
        console.log('[TabManager] Context menu action (setupViewEvents):', action);
        if (this.canSendIPC()) {
        this.mainWindow.webContents.send('context-menu-action', action);
        }
      }
      
      // Handle Session Unblock from content filter
      if (message.startsWith('__LOCKIN_UNBLOCK_SESSION__')) {
        const domain = message.replace('__LOCKIN_UNBLOCK_SESSION__', '').trim();
        if (domain) {
          console.log('[TabManager] Unblocking domain for session:', domain);
          contentFilter.unblockForSession(domain);
        }
      }
      
      // Handle Add to Permanent Whitelist
      if (message.startsWith('__LOCKIN_ADD_WHITELIST__')) {
        const domain = message.replace('__LOCKIN_ADD_WHITELIST__', '').trim();
        if (domain && this.canSendIPC()) {
          console.log('[TabManager] Adding to permanent whitelist:', domain);
          contentFilter.addToWhitelist(domain);
          // Notify renderer to update UI if settings is open
          this.mainWindow.webContents.send('whitelist-updated', contentFilter.getWhitelist());
        }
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

  // Chrome Stealth Script - Makes Electron appear as real Chrome to bypass Cloudflare
  // IMPORTANT: Only inject minimal fixes - aggressive spoofing causes Turnstile loops
  // Cloudflare Turnstile detects inconsistencies in fingerprints, so we only fix what's essential
  private readonly CHROME_STEALTH_SCRIPT = `
(function() {
  if (window.__lockinStealth) return;
  window.__lockinStealth = true;
  
  var hostname = window.location.hostname.toLowerCase();
  var href = window.location.href.toLowerCase();
  
  // Skip on Cloudflare challenge pages - let Turnstile work naturally
  if (hostname.includes('challenges.cloudflare.com') || 
      href.includes('__cf_chl') ||
      document.querySelector('iframe[src*="challenges.cloudflare.com"]')) {
    console.log('[Lockin] Skipping stealth on Cloudflare challenge');
    return;
  }
  
  // Skip on OAuth/auth pages and Google services - they detect fake chrome objects
  var authDomains = ['accounts.google.com', 'accounts.youtube.com', 'login.microsoftonline.com',
                     'login.live.com', 'appleid.apple.com', 'idmsa.apple.com',
                     'github.com/login', 'github.com/session', 'auth0.com', 'okta.com',
                     'login.yahoo.com', 'facebook.com/login', 'facebook.com/v', 
                     'twitter.com/i/oauth', 'api.twitter.com/oauth',
                     // Google services that use advanced APIs
                     'contacts.google.com', 'docs.google.com', 'sheets.google.com',
                     'slides.google.com', 'drive.google.com', 'calendar.google.com',
                     'meet.google.com', 'mail.google.com', 'apis.google.com'];
  for (var i = 0; i < authDomains.length; i++) {
    if (hostname.includes(authDomains[i]) || href.includes(authDomains[i])) {
      console.log('[Lockin] Skipping stealth on Google/OAuth page: ' + hostname);
      return;
    }
  }
  
  // 1. Create window.chrome object (essential - Cloudflare checks this exists)
  if (!window.chrome) {
    window.chrome = {
      app: {
        isInstalled: false,
        InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
        RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' }
      },
      runtime: {
        OnInstalledReason: { CHROME_UPDATE: 'chrome_update', INSTALL: 'install', SHARED_MODULE_UPDATE: 'shared_module_update', UPDATE: 'update' },
        OnRestartRequiredReason: { APP_UPDATE: 'app_update', OS_UPDATE: 'os_update', PERIODIC: 'periodic' },
        PlatformArch: { ARM: 'arm', ARM64: 'arm64', MIPS: 'mips', MIPS64: 'mips64', X86_32: 'x86-32', X86_64: 'x86-64' },
        PlatformNaclArch: { ARM: 'arm', MIPS: 'mips', MIPS64: 'mips64', X86_32: 'x86-32', X86_64: 'x86-64' },
        PlatformOs: { ANDROID: 'android', CROS: 'cros', LINUX: 'linux', MAC: 'mac', OPENBSD: 'openbsd', WIN: 'win' },
        RequestUpdateCheckStatus: { NO_UPDATE: 'no_update', THROTTLED: 'throttled', UPDATE_AVAILABLE: 'update_available' },
        id: undefined,
        connect: function() {},
        sendMessage: function() {}
      },
      csi: function() { return {}; },
      loadTimes: function() { 
        return {
          requestTime: Date.now() / 1000,
          startLoadTime: Date.now() / 1000,
          commitLoadTime: Date.now() / 1000,
          finishDocumentLoadTime: Date.now() / 1000,
          finishLoadTime: Date.now() / 1000,
          firstPaintTime: Date.now() / 1000,
          firstPaintAfterLoadTime: 0,
          navigationType: 'navigate',
          wasFetchedViaSpdy: false,
          wasNpnNegotiated: true,
          npnNegotiatedProtocol: 'h2',
          connectionInfo: 'h2'
        };
      }
    };
  }
  
  // 2. Fix navigator.webdriver (essential - bots have this set to true)
  Object.defineProperty(navigator, 'webdriver', {
    get: () => undefined,
    configurable: true
  });
  
  // 3. Fix navigator.languages if empty (but don't override if already set)
  if (!navigator.languages || navigator.languages.length === 0) {
    Object.defineProperty(navigator, 'languages', {
      get: () => ['en-US', 'en'],
      configurable: true
    });
  }
  
  // NOTE: We intentionally do NOT spoof:
  // - navigator.plugins (Electron has its own, spoofing creates inconsistency)
  // - WebGL renderer (spoofing creates fingerprint mismatch that Turnstile detects)
  // - Canvas fingerprint (same reason)
  // The key is to be consistent, not to perfectly mimic Chrome
  
  console.log('[Lockin] Chrome stealth active (minimal)');
})();
`;

  // Inject Chrome stealth script to bypass Cloudflare bot detection
  // IMPORTANT: Skip injection on Cloudflare challenge pages to prevent Turnstile loops
  private injectChromeStealthScript(tab: Tab): void {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    
    // Get current URL to check if we should skip
    const url = tab.view.webContents.getURL().toLowerCase();
    
    // Skip stealth on ANY Cloudflare-protected page to prevent Turnstile loops
    if (url.includes('challenges.cloudflare.com') || 
        url.includes('__cf_chl') || 
        url.includes('cf-chl') ||
        url.includes('cf_clearance')) {
      console.log('[TabManager] Skipping stealth script - Cloudflare detected');
      return;
    }
    
    // Skip stealth on OAuth/auth pages and Google widgets - they detect fake chrome objects
    const authDomains = ['accounts.google.com', 'accounts.youtube.com', 'login.microsoftonline.com',
                         'login.live.com', 'appleid.apple.com', 'idmsa.apple.com',
                         'github.com/login', 'github.com/session', 'auth0.com', 'okta.com',
                         'login.yahoo.com', 'facebook.com/login', 'twitter.com/i/oauth',
                         // Google widgets/services that need real browser APIs
                         'contacts.google.com', 'docs.google.com', 'sheets.google.com',
                         'slides.google.com', 'drive.google.com', 'calendar.google.com',
                         'meet.google.com', 'mail.google.com', 'apis.google.com'];
    for (const domain of authDomains) {
      if (url.includes(domain)) {
        console.log(`[TabManager] Skipping stealth script - Google/OAuth page: ${domain}`);
        return;
      }
    }
    
    // Inject as early as possible - fire and forget
    tab.view.webContents.executeJavaScript(this.CHROME_STEALTH_SCRIPT, true).catch(() => {});
  }

  // FAST PRE-INJECTION: Inject boost AND vibrancy CSS before page renders
  // This is called on did-start-navigation for instant styling
  // CRITICAL: This must be fast and synchronous to beat the page render
  private preInjectBoostCSS(tab: Tab, url: string): void {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    
    try {
      const boostService = getBoostService();
      
      // PRIORITY 1: Vibrancy CSS (from music visualizer)
      // Get pre-generated CSS SYNCHRONOUSLY - no async calls!
      const vibrancyCSS = boostService.getPreGeneratedVibrancyCSS(url);
      if (vibrancyCSS) {
        // Inject immediately without waiting - fire and forget
        // cssOrigin: 'user' makes it higher priority than page styles
        tab.view.webContents.insertCSS(vibrancyCSS, { cssOrigin: 'user' }).catch(() => {});
        // Also register for future updates (non-blocking)
        boostService.invalidateVibrancyCSS(tab.view);
        boostService.registerVibrancyView(tab.view);
        console.log(`[TabManager] Pre-injected vibrancy CSS for ${url.slice(0, 40)}`);
      }
      
      // PRIORITY 2: Regular boost CSS (if no vibrancy, or for additional boost)
      const boostCSS = boostService.getPreGeneratedCSS(url);
      if (boostCSS) {
        // Inject immediately without waiting - fire and forget
        tab.view.webContents.insertCSS(boostCSS, { cssOrigin: 'user' }).catch(() => {});
        console.log(`[TabManager] Pre-injected boost CSS for ${url.slice(0, 40)}`);
      }
    } catch (error) {
      // Silent fail - applyBoostToTab will handle it later
      console.log(`[TabManager] Pre-inject CSS failed:`, error);
    }
  }
  
  // ADDITIONAL: Re-inject CSS on dom-ready to ensure it's applied before first paint
  // Some pages clear injected CSS on navigation, this ensures coverage
  private reInjectBoostCSS(tab: Tab, url: string): void {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    if (!url.startsWith('http')) return;
    
    try {
      const boostService = getBoostService();
      
      // Re-inject vibrancy CSS
      const vibrancyCSS = boostService.getPreGeneratedVibrancyCSS(url);
      if (vibrancyCSS) {
        tab.view.webContents.insertCSS(vibrancyCSS, { cssOrigin: 'user' }).catch(() => {});
      }
      
      // Re-inject boost CSS
      const boostCSS = boostService.getPreGeneratedCSS(url);
      if (boostCSS) {
        tab.view.webContents.insertCSS(boostCSS, { cssOrigin: 'user' }).catch(() => {});
      }
    } catch (error) {
      // Silent fail
    }
  }

  // ==================== SEARCH ENGINE NATIVE DARK MODE PRESETS ====================
  // Forces native dark theme on all supported search engines (not CSS injection, actual engine setting)
  private async injectSearchEngineDarkMode(tab: Tab, url: string): Promise<void> {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    
    const lowerUrl = url.toLowerCase();
    const webContents = tab.view.webContents;
    
    try {
      // GOOGLE - Set dark mode preference via cookie and localStorage
      if (lowerUrl.includes('google.com')) {
        await webContents.executeJavaScript(`
          (function() {
            try {
              // Set Google dark mode cookie (PREF cookie with f6=40000000 enables dark mode)
              document.cookie = 'PREF=f6=40000000; domain=.google.com; path=/; max-age=31536000; SameSite=Lax';
              
              // Also try setting via localStorage for modern Google
              try {
                localStorage.setItem('google_dark_mode', 'true');
              } catch(e) {}
              
              // Force dark mode class on HTML element
              document.documentElement.setAttribute('data-darkmode', 'true');
              document.documentElement.classList.add('dark');
              
              console.log('[Lockin] Google dark mode preset applied');
            } catch(e) {
              console.error('[Lockin] Google dark mode failed:', e);
            }
          })();
        `).catch(() => {});
        return;
      }

      // BING - Set dark mode via cookie
      if (lowerUrl.includes('bing.com')) {
        await webContents.executeJavaScript(`
          (function() {
            try {
              // Bing dark mode cookie
              document.cookie = 'SRCHHPGUSR=DM=0&HV=' + Date.now() + '&BRW=NOTP&BRH=S&CW=800&CH=600&DPR=2&UTC=-480&THEME=1; domain=.bing.com; path=/; max-age=31536000; SameSite=Lax';
              
              // Also set _EDGE_S cookie for dark mode
              document.cookie = '_EDGE_S=mkt=en-us&ui=en-us&SID=0; domain=.bing.com; path=/; max-age=31536000; SameSite=Lax';
              
              // Set localStorage preference
              try {
                localStorage.setItem('bingDarkMode', 'true');
                localStorage.setItem('theme', 'dark');
              } catch(e) {}
              
              // Force dark class
              document.documentElement.classList.add('b_dark');
              document.body.classList.add('b_dark');
              
              console.log('[Lockin] Bing dark mode preset applied');
            } catch(e) {
              console.error('[Lockin] Bing dark mode failed:', e);
            }
          })();
        `).catch(() => {});
        return;
      }

      // DUCKDUCKGO - Set dark mode via cookie and localStorage
      if (lowerUrl.includes('duckduckgo.com')) {
        await webContents.executeJavaScript(`
          (function() {
            try {
              // DDG uses 'ae' cookie for appearance, 'd' = dark
              document.cookie = 'ae=d; domain=.duckduckgo.com; path=/; max-age=31536000; SameSite=Lax';
              // Also 'kae' for dark theme
              document.cookie = 'kae=d; domain=.duckduckgo.com; path=/; max-age=31536000; SameSite=Lax';
              // 'k7' for background color (dark blue: #1e1e1e)
              document.cookie = 'k7=1e1e1e; domain=.duckduckgo.com; path=/; max-age=31536000; SameSite=Lax';
              // 'kj' for header color
              document.cookie = 'kj=1e1e1e; domain=.duckduckgo.com; path=/; max-age=31536000; SameSite=Lax';
              
              // localStorage
              try {
                localStorage.setItem('appearance', 'dark');
                localStorage.setItem('kae', 'd');
              } catch(e) {}
              
              // Force dark attribute
              document.documentElement.setAttribute('data-theme', 'dark');
              
              console.log('[Lockin] DuckDuckGo dark mode preset applied');
            } catch(e) {
              console.error('[Lockin] DuckDuckGo dark mode failed:', e);
            }
          })();
        `).catch(() => {});
        return;
      }

      // BRAVE SEARCH - Set dark mode via localStorage
      if (lowerUrl.includes('search.brave.com')) {
        await webContents.executeJavaScript(`
          (function() {
            try {
              // Brave uses localStorage for theme
              localStorage.setItem('theme', 'dark');
              localStorage.setItem('brave_theme', 'dark');
              
              // Force dark class
              document.documentElement.classList.add('dark');
              document.documentElement.setAttribute('data-theme', 'dark');
              
              console.log('[Lockin] Brave Search dark mode preset applied');
            } catch(e) {
              console.error('[Lockin] Brave dark mode failed:', e);
            }
          })();
        `).catch(() => {});
        return;
      }

      // ECOSIA - Set dark mode via cookie and localStorage
      if (lowerUrl.includes('ecosia.org')) {
        await webContents.executeJavaScript(`
          (function() {
            try {
              // Ecosia dark mode cookie
              document.cookie = 'ECFG=dt=1; domain=.ecosia.org; path=/; max-age=31536000; SameSite=Lax';
              
              // localStorage
              try {
                localStorage.setItem('darkTheme', 'true');
                localStorage.setItem('theme', 'dark');
              } catch(e) {}
              
              // Force dark class
              document.documentElement.classList.add('dark-theme');
              document.documentElement.setAttribute('data-theme', 'dark');
              
              console.log('[Lockin] Ecosia dark mode preset applied');
            } catch(e) {
              console.error('[Lockin] Ecosia dark mode failed:', e);
            }
          })();
        `).catch(() => {});
        return;
      }

      // YAHOO SEARCH - Set dark mode via cookie
      if (lowerUrl.includes('search.yahoo.com') || lowerUrl.includes('yahoo.com/search')) {
        await webContents.executeJavaScript(`
          (function() {
            try {
              // Yahoo uses UH cookie for preferences
              document.cookie = 'UH=1; domain=.yahoo.com; path=/; max-age=31536000; SameSite=Lax';
              // Also try GUCS for global user config
              document.cookie = 'GUCS=darkMode; domain=.yahoo.com; path=/; max-age=31536000; SameSite=Lax';
              
              // localStorage
              try {
                localStorage.setItem('darkMode', 'true');
                localStorage.setItem('theme', 'dark');
              } catch(e) {}
              
              // Force dark class
              document.documentElement.classList.add('dark');
              document.documentElement.setAttribute('data-dark-mode', 'true');
              
              console.log('[Lockin] Yahoo Search dark mode preset applied');
            } catch(e) {
              console.error('[Lockin] Yahoo dark mode failed:', e);
            }
          })();
        `).catch(() => {});
        return;
      }

      // STARTPAGE - Set dark mode via cookie
      if (lowerUrl.includes('startpage.com')) {
        await webContents.executeJavaScript(`
          (function() {
            try {
              // Startpage uses preferences cookie
              document.cookie = 'preferences=dark_modeEEE1; domain=.startpage.com; path=/; max-age=31536000; SameSite=Lax';
              
              // localStorage
              try {
                localStorage.setItem('dark_mode', '1');
                localStorage.setItem('theme', 'dark');
              } catch(e) {}
              
              // Force dark class
              document.documentElement.classList.add('dark-theme');
              document.documentElement.setAttribute('data-theme', 'dark');
              
              console.log('[Lockin] Startpage dark mode preset applied');
            } catch(e) {
              console.error('[Lockin] Startpage dark mode failed:', e);
            }
          })();
        `).catch(() => {});
        return;
      }

      // PERPLEXITY AI - Set dark mode via localStorage
      if (lowerUrl.includes('perplexity.ai')) {
        await webContents.executeJavaScript(`
          (function() {
            try {
              // Perplexity uses localStorage
              localStorage.setItem('theme', 'dark');
              localStorage.setItem('color-scheme', 'dark');
              
              // Force dark class
              document.documentElement.classList.add('dark');
              document.documentElement.setAttribute('data-theme', 'dark');
              document.documentElement.style.colorScheme = 'dark';
              
              console.log('[Lockin] Perplexity dark mode preset applied');
            } catch(e) {
              console.error('[Lockin] Perplexity dark mode failed:', e);
            }
          })();
        `).catch(() => {});
        return;
      }

      // YOU.COM - Set dark mode via localStorage
      if (lowerUrl.includes('you.com')) {
        await webContents.executeJavaScript(`
          (function() {
            try {
              // You.com uses localStorage
              localStorage.setItem('theme', 'dark');
              localStorage.setItem('you_theme', 'dark');
              
              // Force dark class
              document.documentElement.classList.add('dark');
              document.documentElement.setAttribute('data-theme', 'dark');
              
              console.log('[Lockin] You.com dark mode preset applied');
            } catch(e) {
              console.error('[Lockin] You.com dark mode failed:', e);
            }
          })();
        `).catch(() => {});
        return;
      }

    } catch (error) {
      console.error('[TabManager] Search engine dark mode injection failed:', error);
    }
  }

  // Apply boost CSS to tab on navigation
  private async applyBoostToTab(tab: Tab, url: string): Promise<void> {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    if (!url.startsWith('http')) return;
    
    try {
      const boostService = getBoostService();
      
      // VIBRANCY MODE: Register view and apply vibrancy
      if (boostService.isVibrancyModeEnabled()) {
        // CRITICAL: Invalidate stale CSS key first - page navigation clears all injected CSS
        boostService.invalidateVibrancyCSS(tab.view);
        boostService.registerVibrancyView(tab.view);
        await boostService.applyVibrancyToView(tab.view);
      }
      
      const boost = boostService.getBoostForUrl(url);
      
      if (boost && boost.enabled) {
        console.log(`[TabManager] Auto-applying boost ${boost.id} to ${url.slice(0, 50)}`);
        await boostService.injectBoostById(tab.view, boost.id);
      } else {
        // Remove any existing boost CSS
        await boostService.removeBoostFromView(tab.view);
      }
    } catch (error) {
      console.error('[TabManager] Failed to apply boost:', error);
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
        // Open in Mini Player option
        menu.append(new MenuItem({
          label: 'Open in Mini Player',
          click: () => {
            // Get link title from selection or URL
            const linkTitle = params.linkText || params.titleText || new URL(params.linkURL).hostname;
            this.mainWindow.webContents.send('mini-player:open', { 
              url: params.linkURL, 
              title: linkTitle 
            });
          },
        }));
        menu.append(new MenuItem({ type: 'separator' }));
      }

      // Selection options - Add to Album with submenu
      if (params.selectionText) {
        const truncatedText = params.selectionText.substring(0, 20) + (params.selectionText.length > 20 ? '...' : '');
        const searchQuery = encodeURIComponent(params.selectionText);
        
        menu.append(new MenuItem({
          label: 'Copy',
          click: () => clipboard.writeText(params.selectionText),
        }));
        
        // Search with user's default search engine
        // Request the search engine from renderer via sync call
        menu.append(new MenuItem({
          label: `Search for "${truncatedText}"`,
          click: () => {
            // Ask renderer for default search engine and search
            this.mainWindow.webContents.send('get-search-url-for-query', { 
              query: params.selectionText,
              openInNewTab: true
            });
          },
        }));
        
        // Search in Mini Player using default search engine
        menu.append(new MenuItem({
          label: `Search in Mini Tab: "${truncatedText}"`,
          click: () => {
            // Ask renderer for default search engine and open in mini player
            this.mainWindow.webContents.send('get-search-url-for-query', { 
              query: params.selectionText,
              openInMiniPlayer: true
            });
          },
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
              const { dialog } = require('electron');
              const path = require('path');
              const fs = require('fs');
              const { ipcMain } = require('electron');
              
              const srcURL = params.srcURL;
              
              // Handle data: URLs differently
              if (srcURL.startsWith('data:')) {
                console.log('[TabManager] Saving data: URL image');
                // Parse data URL: data:[<mediatype>][;base64],<data>
                const matches = srcURL.match(/^data:([^;,]+)?(?:;base64)?,(.*)$/);
                if (matches) {
                  const mimeType = matches[1] || 'image/png';
                  const data = matches[2];
                  const ext = mimeType.split('/')[1] || 'png';
                  const defaultName = `image.${ext}`;
                  
                  const { filePath } = await dialog.showSaveDialog(this.mainWindow, {
                    defaultPath: defaultName,
                    filters: [
                      { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'] },
                      { name: 'All Files', extensions: ['*'] }
                    ]
                  });
                  
                  if (filePath) {
                    // Show saving popup
                    if (tab.view && !tab.view.webContents.isDestroyed()) {
                      this.injectSavePopup(tab.view.webContents, path.basename(filePath), 'Saving...');
                    }
                    
                    const buffer = Buffer.from(data, 'base64');
                    fs.writeFileSync(filePath, buffer);
                    console.log('[TabManager] Saved data: URL image to', filePath);
                    
                    // Show completion popup
                    if (tab.view && !tab.view.webContents.isDestroyed()) {
                      this.injectSavePopup(tab.view.webContents, path.basename(filePath), 'Saved!', true);
                      // Auto-remove after 2 seconds
                      setTimeout(() => {
                        if (tab.view && !tab.view.webContents.isDestroyed()) {
                          this.removeSavePopup(tab.view.webContents);
                        }
                      }, 2000);
                    }
                    
                    // Register with download manager via callback
                    if (this.registerDownloadCallback) {
                      this.registerDownloadCallback({
                        filename: path.basename(filePath),
                        savePath: filePath,
                        totalBytes: buffer.length,
                        mimeType,
                        url: srcURL.substring(0, 100), // Truncate data URL for storage
                      });
                    }
                  }
                }
                return;
              }
              
              // Handle blob: URLs - download using webContents (will go through DownloadManager)
              if (srcURL.startsWith('blob:')) {
                console.log('[TabManager] Saving blob: URL image via downloadURL');
                if (tab.view && !tab.view.webContents.isDestroyed()) {
                  // Use the BrowserView's session to trigger download
                  tab.view.webContents.downloadURL(srcURL);
                }
                return;
              }
              
              // Regular HTTP(S) URLs - trigger via downloadURL so it goes through DownloadManager
              if (tab.view && !tab.view.webContents.isDestroyed()) {
                console.log('[TabManager] Saving HTTP image via downloadURL');
                tab.view.webContents.downloadURL(srcURL);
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

  // ==================== SPOTIFY FIX ====================
  // Spotify Web Player uses window.open() for internal navigation which creates new windows in Electron
  // This fix overrides window.open() to handle navigation internally without creating new windows
  private async injectSpotifyFix(tab: Tab, url: string): Promise<void> {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    if (!url.includes('spotify.com')) return;
    
    const webContents = tab.view.webContents;
    
    try {
      await webContents.executeJavaScript(`
        (function() {
          // Prevent double injection
          if (window.__lockinSpotifyFix) return;
          window.__lockinSpotifyFix = true;
          
          console.log('[Lockin] Injecting Spotify window.open fix');
          
          // Store original window.open
          const originalWindowOpen = window.open;
          
          // Create a fake window object that Spotify expects
          function createFakeWindow(url) {
            const fakeWin = {
              closed: false,
              opener: window,
              location: { href: url || '' },
              document: document,
              focus: function() { console.log('[Lockin] Fake window focus'); },
              blur: function() {},
              close: function() { this.closed = true; console.log('[Lockin] Fake window close'); },
              postMessage: function(msg, origin) { console.log('[Lockin] Fake window postMessage:', msg); },
              addEventListener: function() {},
              removeEventListener: function() {},
            };
            return fakeWin;
          }
          
          // Override window.open
          window.open = function(url, target, features) {
            console.log('[Lockin] Spotify window.open intercepted:', url, target);
            
            // If no URL or about:blank, return fake window (likely for SDK/popup communication)
            if (!url || url === 'about:blank' || url === '') {
              console.log('[Lockin] Returning fake window for empty URL');
              return createFakeWindow(url);
            }
            
            // If it's a Spotify URL, handle navigation
            if (url.includes('spotify.com')) {
              console.log('[Lockin] Spotify internal URL - checking type');
              
              // Check if it's an authentication or external link
              if (url.includes('/login') || url.includes('/authorize') || 
                  url.includes('accounts.spotify.com') || url.includes('/oauth')) {
                console.log('[Lockin] Auth URL detected - allowing popup');
                return originalWindowOpen.call(window, url, target, features);
              }
              
              // For internal navigation (tracks, albums, playlists, etc.)
              // Use history.pushState to navigate without page reload
              try {
                const urlObj = new URL(url);
                const path = urlObj.pathname + urlObj.search + urlObj.hash;
                
                // Try to use Spotify's internal router if available
                if (window.history && window.history.pushState) {
                  window.history.pushState({}, '', path);
                  window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
                  console.log('[Lockin] Used pushState for:', path);
                }
              } catch (e) {
                console.error('[Lockin] Navigation error:', e);
              }
              
              return createFakeWindow(url);
            }
            
            // For external URLs, open in default browser or new tab
            console.log('[Lockin] External URL - passing through');
            return originalWindowOpen.call(window, url, target, features);
          };
          
          console.log('[Lockin] Spotify window.open fix installed');
        })();
      `);
      
      console.log('[TabManager] Spotify fix injected');
    } catch (error) {
      console.error('[TabManager] Failed to inject Spotify fix:', error);
    }
  }

  // Inject enabled extension scripts into the page
  // Inject comprehensive YouTube filter - hide recommendations, AI-powered content filtering
  // NOTE: YouTube is allowed by default (no distraction alert) but we still filter individual videos
  private async injectYouTubeFilter(tab: Tab, url: string): Promise<void> {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    // Only filter regular YouTube, NOT YouTube Music (music.youtube.com)
    if (!url.includes('youtube.com') || url.includes('music.youtube.com')) return;
    if (!this.currentSession) return;
    
    // YouTube is allowed by default - we ALWAYS run video filtering regardless of whitelist
    // The whitelist only prevents the "distraction" popup, not video filtering
    
    const sessionGoal = this.currentSession.goal || '';
    
    // Inject CSS and JS to hide recommendations + filter search results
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
          
          /* Style for off-topic search results */
          .lockin-yt-blurred {
            position: relative !important;
            opacity: 0.2 !important;
            filter: blur(5px) grayscale(100%) !important;
            max-height: 100px !important;
            overflow: hidden !important;
            transition: all 0.3s ease !important;
          }
          .lockin-yt-blurred:hover {
            opacity: 0.35 !important;
            filter: blur(3px) grayscale(50%) !important;
          }
          .lockin-yt-overlay {
            position: absolute !important;
            top: 50% !important;
            left: 50% !important;
            transform: translate(-50%, -50%) !important;
            z-index: 100 !important;
            display: flex !important;
            flex-direction: column !important;
            align-items: center !important;
            pointer-events: none !important;
          }
          .lockin-yt-label {
            font-size: 10px !important;
            color: rgba(255,255,255,0.7) !important;
            background: rgba(30, 30, 46, 0.9) !important;
            padding: 4px 8px !important;
            border-radius: 4px !important;
            font-family: -apple-system, sans-serif !important;
          }
          .lockin-yt-actions {
            display: flex !important;
            gap: 4px !important;
            margin-top: 4px !important;
            pointer-events: auto !important;
          }
          .lockin-yt-btn {
            font-size: 9px !important;
            color: rgba(255,255,255,0.4) !important;
            background: transparent !important;
            border: none !important;
            cursor: pointer !important;
            padding: 2px 4px !important;
          }
          .lockin-yt-btn:hover { color: rgba(255,255,255,0.8) !important; }
          .lockin-yt-btn.allow { color: rgba(74, 222, 128, 0.4) !important; }
          .lockin-yt-btn.allow:hover { color: rgba(74, 222, 128, 0.8) !important; }
          .lockin-yt-sep { color: rgba(255,255,255,0.2) !important; font-size: 9px !important; }
          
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
        
        // YouTube search results filter with infinite scroll support
        const SESSION_KEYWORDS = ${JSON.stringify(this.currentSession?.goal?.toLowerCase().split(/\\s+/).filter((w: string) => w.length > 3) || [])};
        const GOAL = "${sessionGoal.replace(/"/g, '').replace(/\\/g, '\\\\').slice(0, 100)}".toLowerCase();
        
        function shouldHideYTResult(title) {
          if (!GOAL || GOAL.length < 3) return false;
          
          const lowerTitle = (title || '').toLowerCase();
          
          // If title contains any goal keyword, don't hide
          for (var i = 0; i < SESSION_KEYWORDS.length; i++) {
            if (lowerTitle.includes(SESSION_KEYWORDS[i])) return false;
          }
          
          // Check for entertainment patterns
          const entertainmentPatterns = ['prank', 'challenge', 'vlog', 'mukbang', 'asmr', 'reaction', 'unboxing', 'haul', 'try on', 'get ready with me', 'storytime', 'drama', 'tea', 'exposed'];
          for (var j = 0; j < entertainmentPatterns.length; j++) {
            if (lowerTitle.includes(entertainmentPatterns[j])) return true;
          }
          
          return false;
        }
        
        var ytUnblockedDomains = new Set();
        
        function filterYTSearchResults() {
          // Only filter on search pages
          if (!window.location.pathname.includes('/results')) return;
          
          var results = document.querySelectorAll('ytd-video-renderer:not(.lockin-yt-processed), ytd-playlist-renderer:not(.lockin-yt-processed)');
          
          results.forEach(function(el) {
            el.classList.add('lockin-yt-processed');
            var titleEl = el.querySelector('#video-title, #title-wrapper h3, yt-formatted-string#video-title');
            var title = titleEl ? titleEl.textContent : '';
            
            if (shouldHideYTResult(title)) {
              el.classList.add('lockin-yt-blurred');
              el.style.position = 'relative';
              
              // Add subtle overlay with buttons
              var overlay = document.createElement('div');
              overlay.className = 'lockin-yt-overlay';
              
              var label = document.createElement('div');
              label.className = 'lockin-yt-label';
              label.textContent = '🔒 Off-topic';
              overlay.appendChild(label);
              
              var actions = document.createElement('div');
              actions.className = 'lockin-yt-actions';
              
              var viewBtn = document.createElement('button');
              viewBtn.className = 'lockin-yt-btn';
              viewBtn.textContent = 'view';
              viewBtn.onclick = function(e) {
                e.preventDefault();
                e.stopPropagation();
                el.classList.remove('lockin-yt-blurred');
                overlay.remove();
                ytUnblockedDomains.add('youtube.com');
                console.log('__LOCKIN_UNBLOCK_SESSION__youtube.com');
              };
              actions.appendChild(viewBtn);
              
              var sep = document.createElement('span');
              sep.className = 'lockin-yt-sep';
              sep.textContent = '·';
              actions.appendChild(sep);
              
              var allowBtn = document.createElement('button');
              allowBtn.className = 'lockin-yt-btn allow';
              allowBtn.textContent = 'allow';
              allowBtn.onclick = function(e) {
                e.preventDefault();
                e.stopPropagation();
                el.classList.remove('lockin-yt-blurred');
                overlay.remove();
                console.log('__LOCKIN_ADD_WHITELIST__youtube.com');
                // Remove all blurs since YouTube is now allowed
                document.querySelectorAll('.lockin-yt-blurred').forEach(function(blurred) {
                  blurred.classList.remove('lockin-yt-blurred');
                  var o = blurred.querySelector('.lockin-yt-overlay');
                  if (o) o.remove();
                });
              };
              actions.appendChild(allowBtn);
              
              overlay.appendChild(actions);
              el.appendChild(overlay);
            }
          });
        }
        
        // Initial filter
        filterYTSearchResults();
        
        // Watch for infinite scroll
        var ytFilterTimeout;
        var ytObserver = new MutationObserver(function() {
          clearTimeout(ytFilterTimeout);
          ytFilterTimeout = setTimeout(filterYTSearchResults, 150);
        });
        
        var ytContainer = document.querySelector('ytd-search, #contents, #content') || document.body;
        ytObserver.observe(ytContainer, { childList: true, subtree: true });
        
        // Re-filter on scroll
        var ytScrollTimeout;
        window.addEventListener('scroll', function() {
          clearTimeout(ytScrollTimeout);
          ytScrollTimeout = setTimeout(filterYTSearchResults, 200);
        }, { passive: true });
        
        console.log('[Lockin YouTube] CSS + search filter injected');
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
    
    // Skip if YouTube is whitelisted
    if (contentFilter.isAllowed(url) || contentFilter.isAllowed('youtube.com')) {
      console.log('[YouTube AI] Skipping video check - domain whitelisted');
      return;
    }
    
    // Wait for page to load and get video info
    setTimeout(async () => {
      // Safety check - tab might be closed during timeout
      if (!tab.view || tab.view.webContents.isDestroyed()) return;
      
      try {
        const videoInfo = await tab.view.webContents.executeJavaScript(`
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
        
        // QUICK KEYWORD CHECK: If title contains goal keywords, allow immediately
        const lowerTitle = title.toLowerCase();
        const lowerGoal = sessionGoal.toLowerCase();
        const goalWords = lowerGoal.split(/\s+/).filter((w: string) => w.length >= 3);
        
        for (const word of goalWords) {
          if (lowerTitle.includes(word)) {
            console.log(`[YouTube AI] Video title contains goal keyword "${word}" - ALLOWING`);
            return; // Don't show any blocking overlay
          }
        }
        
        // EDUCATIONAL CHECK: If video appears educational, allow it
        const educationalPatterns = [
          /tutorial|how to|learn|explained|education|course|lecture|lesson/i,
          /documentary|analysis|crash course|beginner|introduction|basics/i,
        ];
        for (const pattern of educationalPatterns) {
          if (pattern.test(title)) {
            console.log(`[YouTube AI] Educational video detected: "${title}" - ALLOWING`);
            return; // Don't block educational content
          }
        }
        
        // Call AI to check relevance (only for non-obvious cases)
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
              btnDiv.style.cssText = 'display: flex; gap: 12px; justify-content: center; flex-wrap: wrap;';
              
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
              
              // Subtle "always allow" link at bottom
              const allowDiv = document.createElement('div');
              allowDiv.style.cssText = 'margin-top: 24px; opacity: 0.5; transition: opacity 0.2s;';
              allowDiv.onmouseenter = function() { allowDiv.style.opacity = '0.8'; };
              allowDiv.onmouseleave = function() { allowDiv.style.opacity = '0.5'; };
              
              const allowLink = document.createElement('button');
              allowLink.style.cssText = 'background: none; border: none; color: rgba(74, 222, 128, 0.6); font-size: 11px; cursor: pointer; text-decoration: underline; text-underline-offset: 3px;';
              allowLink.textContent = 'always allow youtube.com';
              allowLink.title = 'Add YouTube to your whitelist';
              allowLink.onclick = function() {
                console.log('__LOCKIN_ADD_WHITELIST__youtube.com');
                warning.remove();
              };
              allowDiv.appendChild(allowLink);
              content.appendChild(allowDiv);
              
              warning.appendChild(content);
              document.body.appendChild(warning);
            })();
          `;
          // Safety check again - tab might have been closed during AI check
          if (tab.view && !tab.view.webContents.isDestroyed()) {
            await tab.view.webContents.executeJavaScript(blockScript);
          }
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
      const prompt = `You help students/professionals stay focused. User's goal: "${sessionGoal}"

Analyze this YouTube video:
- Title: "${title}"
- Channel: "${channel}"
- Description: "${description.slice(0, 150)}"

RULES:
- ALLOW: Educational videos, tutorials, lectures, documentaries, crash courses, explainers
- ALLOW: Videos that could reasonably help with the goal (even tangentially)
- ALLOW: Reference/study content, how-to videos, analysis/reviews
- BLOCK ONLY: Pure entertainment (gaming streams, memes, pranks, vlogs, TikTok compilations)
- If uncertain, ALLOW - don't block learning opportunities

Respond with JSON: {"relevant": true/false, "reason": "brief explanation"}`;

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

  /**
   * Handle music platform detection and registration/unregistration
   * Covers all edge cases:
   * 1. Direct navigation to music platforms
   * 2. SPA navigation within music platforms (YouTube watch pages, Spotify playlists)
   * 3. User searches for music and starts playing
   * 4. Tab navigates away from music platform
   * 5. Dynamic content loading (media elements added after page load)
   */
  private handleMusicPlatformChange(tab: Tab, url: string): void {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    
    const musicService = getMusicVisualizerService();
    const isMusic = isMusicPlatform(url);
    const wasMusic = musicService.isTabRegistered(tab.id);
    
    if (isMusic && !wasMusic) {
      // New music platform detected - register
      console.log(`[TabManager] Music platform detected: ${url.substring(0, 60)}`);
      musicService.registerTab(tab.id, tab.view, url).catch(err => {
        console.log('[TabManager] Music tab registration failed:', err.message);
      });
    } else if (isMusic && wasMusic) {
      // Still on music platform but URL changed (e.g., new song, playlist switch)
      // Notify music service of URL change for potential re-initialization
      musicService.handleUrlChange(tab.id, url);
    } else if (!isMusic && wasMusic) {
      // Navigated away from music platform - unregister
      console.log(`[TabManager] Left music platform: ${tab.id}`);
      musicService.unregisterTab(tab.id);
    }
    
    // Special handling: Check for media elements after a delay
    // This catches cases where user searches for music and clicks play
    // (e.g., YouTube video page, SoundCloud track page)
    if (isMusic) {
      setTimeout(() => {
        if (!tab.view || tab.view.webContents.isDestroyed()) return;
        // Re-check if media is now playing (handles lazy-loaded players)
        tab.view.webContents.executeJavaScript(`
            (function() {
            const video = document.querySelector('video');
            const audio = document.querySelector('audio');
            return {
              hasMedia: !!(video || audio),
              isPlaying: (video && !video.paused) || (audio && !audio.paused)
            };
          })();
        `).then((result: { hasMedia: boolean; isPlaying: boolean }) => {
          if (result.hasMedia && !musicService.isTabRegistered(tab.id)) {
            console.log('[TabManager] Late media detection - registering music tab');
            musicService.registerTab(tab.id, tab.view!, url).catch(() => {});
          }
        }).catch(() => {});
      }, 2000); // Check 2 seconds after navigation for dynamic content
    }
  }

  // AI-powered content scanning to hide irrelevant results - Works on ALL search engines EXCEPT Perplexity
  private async performAIContentScan(tab: Tab, url: string): Promise<void> {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    if (!this.currentSession) return;
    
    const sessionGoal = this.currentSession.goal || '';
    const lowerUrl = url.toLowerCase();
    
    // SKIP Perplexity - it's an AI assistant, not a search engine we should filter
    if (lowerUrl.includes('perplexity.ai')) {
      console.log('[AI Scan] Skipping Perplexity - AI assistant mode');
      return;
    }
    
    // Check if this is a search engine we should filter
    // Must have a search query parameter to be considered a search page
    const hasSearchQuery = /[?&](q|query|search_query|p|wd|word|text)=/i.test(url);
    const isSearchDomain = 
      lowerUrl.includes('google.') ||
      lowerUrl.includes('bing.com') ||
      lowerUrl.includes('duckduckgo.com') ||
      lowerUrl.includes('yahoo.com') ||
      lowerUrl.includes('brave.com') ||
      lowerUrl.includes('ecosia.org') ||
      lowerUrl.includes('startpage.com') ||
      lowerUrl.includes('qwant.com') ||
      lowerUrl.includes('yandex.') ||
      lowerUrl.includes('baidu.com') ||
      lowerUrl.includes('you.com') ||
      lowerUrl.includes('kagi.com') ||
      lowerUrl.includes('perplexity.ai') ||
      lowerUrl.includes('mojeek.com') ||
      lowerUrl.includes('swisscows.com') ||
      lowerUrl.includes('searx.') ||
      lowerUrl.includes('metager.org');
    const isSearchEngine = isSearchDomain && hasSearchQuery;
    
    if (!isSearchEngine && !lowerUrl.includes('youtube.com/results')) {
      return; // Not a search page
    }
    
    console.log('[AI Scan] Starting universal scan for:', url, 'Goal:', sessionGoal);
    
    // Universal Search AI Scan - FIRE AND FORGET (non-blocking)
    if (isSearchEngine) {
      console.log('[Search AI] Starting non-blocking scan...');
      
      // PIPELINE: Fire and forget - don't block UI
      this.runSearchFilterPipeline(tab, sessionGoal).catch(e => 
        console.log('[Search AI] Pipeline error (non-blocking):', e?.message)
      );
    }
    
    // YouTube AI Scan - FIRE AND FORGET (non-blocking)
    if (url.includes('youtube.com/results')) {
      console.log('[YouTube AI] Starting non-blocking scan...');
      
      // Extract search query
      const searchMatch = url.match(/search_query=([^&]+)/);
      const searchQuery = searchMatch ? decodeURIComponent(searchMatch[1].replace(/\+/g, ' ')) : '';
      
      // Check if YouTube is whitelisted - skip warning but still filter videos
      const isYouTubeWhitelisted = contentFilter.isAllowed('youtube.com') || contentFilter.isAllowed(url);
      if (isYouTubeWhitelisted) {
        console.log('[YouTube AI] YouTube is whitelisted - skipping warning, filtering videos only');
        this.runYouTubeFilterPipeline(tab, sessionGoal).catch(() => {});
        return;
      }
      
      // FAST keyword check (instant, no AI)
      const goalWords = sessionGoal.toLowerCase().split(/\s+/).filter(w => w.length >= 3);
      const queryLower = searchQuery.toLowerCase();
      const matchesGoal = goalWords.some(w => queryLower.includes(w));
      
      if (matchesGoal) {
        console.log('[YouTube AI] Query matches goal - allowing');
        // Fire and forget video filtering
        this.runYouTubeFilterPipeline(tab, sessionGoal).catch(() => {});
        return;
      }
      
      // Check if this search was already dismissed (user clicked "View Anyway" before)
      if (this.aiService.isSearchQueryDismissed(`yt:${searchQuery}`)) {
        console.log('[YouTube AI] Query was dismissed - skipping warning');
        // User dismissed before, so just filter videos without showing warning
        this.runYouTubeFilterPipeline(tab, sessionGoal).catch(() => {});
        return;
      }
      
      // For non-matching queries, do a quick AI check
      const queryRelevance = await this.checkYouTubeSearchQueryRelevanceFast(searchQuery, sessionGoal);
      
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
              window.__lockinYTDismissed = "${searchQuery.replace(/"/g, '\\"')}";
              console.log('[Lockin] User chose View Anyway - skipping all video filtering');
            };
          })();
        `;
        
        try {
          // Safety check - tab might have been closed
          if (!tab.view || tab.view.webContents.isDestroyed()) return;
          await tab.view.webContents.executeJavaScript(blockScript);
          
          // Record this as blocked content access
          this.recordBlockedContentAccess(searchQuery, url);
          
          // Poll to check if user dismissed the warning (clicked View Anyway)
          const checkDismissed = setInterval(async () => {
            try {
              if (!tab.view || tab.view.webContents.isDestroyed()) {
                clearInterval(checkDismissed);
                return;
              }
              const dismissed = await tab.view.webContents.executeJavaScript(`window.__lockinYTDismissed || null`);
              if (dismissed) {
                // User clicked "View Anyway" - dismiss this query so it won't show again
                this.aiService.dismissDomain(`search:yt:${dismissed}`);
                console.log('[YouTube AI] Query dismissed for session:', dismissed);
                clearInterval(checkDismissed);
              }
            } catch {
              clearInterval(checkDismissed);
            }
          }, 500);
          
          // Stop polling after 30 seconds
          setTimeout(() => clearInterval(checkDismissed), 30000);
          
          console.log('[YouTube AI] Warning shown - waiting for user action');
        } catch (e) {
          console.error('[YouTube AI] Failed to show warning:', e);
        }
        return;
      }
      
      // Search is related - filter individual videos (non-blocking)
      console.log('[YouTube AI] Search related - starting filter pipeline');
      this.runYouTubeFilterPipeline(tab, sessionGoal).catch(() => {});
    }
  }
  
  // Fast YouTube query check - uses ADAPTIVE filtering based on session specificity
  private async checkYouTubeSearchQueryRelevanceFast(
    searchQuery: string,
    sessionGoal: string
  ): Promise<{ relevant: boolean; reason: string }> {
    try {
      // Get FULL session context
      const sessionContext = this.currentSession?.context || '';
      const sessionFiles = this.currentSession?.files || [];
      const fileSummaries = sessionFiles.length > 0
        ? sessionFiles.slice(0, 3).map((f: any) => f.summary || f.name).join('; ')
        : '';
      
      // Calculate specificity score
      const goalWords = sessionGoal.trim().split(/\s+/).length;
      const hasContext = sessionContext.length > 10;
      const hasFiles = fileSummaries.length > 10;
      const specificityScore = (goalWords >= 2 ? 1 : 0) + (hasContext ? 1 : 0) + (hasFiles ? 1 : 0);
      
      // Build full context
      let fullContext = `Goal: "${sessionGoal}"`;
      if (hasContext) fullContext += `\nContext: ${sessionContext.slice(0, 100)}`;
      if (hasFiles) fullContext += `\nTopics: ${fileSummaries.slice(0, 100)}`;
      
      // Adaptive prompt - generous interpretation of "related"
      let rule: string;
      if (specificityScore >= 2) {
        rule = `Does "${searchQuery}" have ANY connection to the goal/context/topics? (tutorials, concepts, background = yes)`;
      } else if (specificityScore === 1) {
        rule = `Is "${searchQuery}" in the same field as "${sessionGoal}"?`;
      } else {
        rule = `Does "${searchQuery}" have anything to do with "${sessionGoal}"?`;
      }
      
      const prompt = `${fullContext}\n${rule} Reply: yes or no`;
      
      const resp = await this.aiService.chat([{role:'user',content:prompt}], 0.1);
      const isNo = resp.toLowerCase().includes('no');
      return { relevant: !isNo, reason: isNo ? 'Not related to goal' : '' };
    } catch {
      return { relevant: true, reason: '' }; // Allow on error
    }
  }
  
  // YouTube filter pipeline - non-blocking
  private async runYouTubeFilterPipeline(tab: Tab, sessionGoal: string): Promise<void> {
    await new Promise(r => setTimeout(r, 800)); // Wait for videos to load
    
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    
    // Inject CSS and scroll observer for infinite scroll
    tab.view.webContents.executeJavaScript(`
      (function() {
        if (document.getElementById('lockin-yt-css')) return;
        const s = document.createElement('style');
        s.id = 'lockin-yt-css';
        s.textContent = '.lockin-yt-hidden{opacity:0.15!important;filter:blur(6px)!important;pointer-events:none!important}';
        document.head.appendChild(s);
        
        // Store session goal for re-filtering
        window.__lockinYTGoal = ${JSON.stringify(sessionGoal)};
        window.__lockinYTIndex = 0;
        
        // Set up MutationObserver to watch for new videos (multiple containers)
        if (!window.__lockinYTObserver) {
          window.__lockinYTObserver = new MutationObserver(() => {
            window.__lockinYTNewContent = true;
          });
          // Watch multiple containers for YouTube content changes
          const containers = document.querySelectorAll('ytd-search, ytd-browse, #contents, #content, ytd-page-manager, body');
          containers.forEach(container => {
            if (container) {
              window.__lockinYTObserver.observe(container, { childList: true, subtree: true });
            }
          });
        }
        
        // Also trigger on navigation events
        if (!window.__lockinYTNavListener) {
          window.__lockinYTNavListener = true;
          window.addEventListener('popstate', () => { window.__lockinYTNewContent = true; });
          window.addEventListener('yt-navigate-finish', () => { window.__lockinYTNewContent = true; });
        }
      })();
    `).catch(() => {});
    
    // Initial filter + set up periodic re-check for new content
    await this.filterYouTubeVideos(tab, sessionGoal);
    
    // Set up interval to check for new content (every 1.5 seconds for 90 seconds - synced with search)
    let checkCount = 0;
    const maxChecks = 60;
    const intervalId = setInterval(async () => {
      checkCount++;
      
      // Safe check - verify tab, view, and webContents are all valid before proceeding
      try {
        if (checkCount >= maxChecks || !this.currentSession) {
          this.filterIntervals.delete(intervalId);
          clearInterval(intervalId);
          return;
        }
        
        // Safely check if webContents exists and is not destroyed
        const webContents = tab?.view?.webContents;
        if (!webContents || webContents.isDestroyed()) {
          this.filterIntervals.delete(intervalId);
          clearInterval(intervalId);
          return;
        }
        
        // Check for new content OR if there are unprocessed video elements
        const needsRefilter = await webContents.executeJavaScript(`
          (function() {
            const hasNew = window.__lockinYTNewContent;
            window.__lockinYTNewContent = false;
            // Also check if there are video elements without data-li attribute
            const unprocessedVideos = document.querySelectorAll('ytd-video-renderer:not([data-li]), ytd-rich-item-renderer:not([data-li])').length;
            return hasNew || unprocessedVideos > 0;
          })();
        `);
        
        if (needsRefilter) {
          console.log('[YouTube] New/unprocessed content detected, re-filtering...');
          await this.filterYouTubeVideos(tab, sessionGoal);
        }
      } catch {
        this.filterIntervals.delete(intervalId);
        clearInterval(intervalId);
      }
    }, 1500);
    
    // Track this interval so it can be cleaned up
    this.filterIntervals.add(intervalId);
  }
  
  // Helper to filter YouTube videos (called initially and on new content)
  // Uses FULL session context: goal + additional context + reference file summaries
  private async filterYouTubeVideos(tab: Tab, sessionGoal: string): Promise<void> {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    
    // Get FULL session context for intelligent filtering
    const sessionContext = this.currentSession?.context || '';
    const sessionFiles = this.currentSession?.files || [];
    const fileSummaries = sessionFiles.length > 0
      ? sessionFiles.slice(0, 5).map((f: any) => f.summary || f.name).join('; ')
      : '';
    
    // Calculate specificity score
    const goalWords = sessionGoal.trim().split(/\s+/).length;
    const hasContext = sessionContext.length > 10;
    const hasFiles = fileSummaries.length > 10;
    const specificityScore = (goalWords >= 2 ? 1 : 0) + (hasContext ? 1 : 0) + (hasFiles ? 1 : 0);
    
    // Build full context string for prompts
    let fullContext = `Goal: "${sessionGoal}"`;
    if (hasContext) fullContext += `\nContext: ${sessionContext.slice(0, 150)}`;
    if (hasFiles) fullContext += `\nReference topics: ${fileSummaries.slice(0, 200)}`;
    
    // Extract unprocessed video titles
    let videosJson = '[]';
    try {
      videosJson = await tab.view.webContents.executeJavaScript(`
        (function() {
          const v = [];
          let idx = window.__lockinYTIndex || 0;
          document.querySelectorAll('ytd-video-renderer, ytd-rich-item-renderer').forEach((el) => {
            if (el.getAttribute('data-li')) return;
            el.setAttribute('data-li', idx);
            const t = el.querySelector('#video-title')?.textContent?.trim() || '';
            if (t.length > 3) v.push({i: idx, t: t.slice(0,60)});
            idx++;
          });
          window.__lockinYTIndex = idx;
          return JSON.stringify(v.slice(0,20));
        })();
      `);
    } catch { return; }
    
    let videos: Array<{i: number, t: string}> = [];
    try {
      videos = JSON.parse(videosJson);
    } catch {
      console.error('[YouTube] Failed to parse videos JSON');
      return;
    }
    if (!Array.isArray(videos) || videos.length === 0) return;
    
    console.log('[YouTube] Filtering', videos.length, 'new videos');
    
    // Build prompt with FULL context and adaptive filtering
    const titles = videos.map((v: {i:number,t:string}) => `${v.i}:${v.t}`).join('|');
    
    let filterRule: string;
    if (specificityScore >= 2) {
      filterRule = `ONLY hide videos with ZERO connection to goal/context/references. Allow tutorials, lectures, explanations.`;
    } else if (specificityScore === 1) {
      filterRule = `ONLY hide videos completely unrelated to "${sessionGoal}". Allow anything in this subject.`;
    } else {
      filterRule = `ONLY hide videos that have nothing to do with "${sessionGoal}".`;
    }
    
    const prompt = `${fullContext}
Videos: ${titles}

${filterRule}
Reply with indices to hide (comma-separated) or "none":`;
    
    // Fire-and-forget with graceful network error handling
    this.aiService.chat([{role:'user',content:prompt}], 0.1, 6000).then(resp => {
      // Empty response means AI failed/timed out - allow all content
      if (!resp || resp.trim() === '') {
        console.log('[YouTube] AI returned empty - allowing all content');
        return;
      }
      
      console.log('[YouTube] AI:', resp.slice(0, 50));
      
      if (resp.toLowerCase().includes('none')) return;
      
      const nums = resp.match(/\d+/g);
      if (!nums) return;
      
      const validIndices = videos.map((v: {i:number,t:string}) => v.i);
      const indices = nums.map(n => parseInt(n)).filter(n => !isNaN(n) && validIndices.includes(n));
      if (indices.length === 0) return;
      
      if (tab.view && !tab.view.webContents.isDestroyed()) {
        tab.view.webContents.executeJavaScript(`
          ${JSON.stringify(indices)}.forEach(i => {
            const el = document.querySelector('[data-li="'+i+'"]');
            if (el) el.classList.add('lockin-yt-hidden');
          });
        `).catch(() => {});
        
        // Record each blocked video as a distraction
        if (this.currentSession) {
          const blockedTitles = videos.filter((v: {i:number,t:string}) => indices.includes(v.i)).map((v: {i:number,t:string}) => v.t);
          for (const title of blockedTitles) {
            this.sessionManager.recordDistraction(
              this.currentSession.id,
              `youtube:${title.slice(0,50)}`,
              `Off-topic YouTube video filtered: "${title.slice(0,50)}"`
            );
          }
        }
      }
      console.log('[YouTube] Hidden:', indices);
    }).catch(() => {
      // Network/AI error - silently allow all content
      console.log('[YouTube] AI call failed - allowing all content');
    });
  }
  
  /**
   * SEARCH FILTER PIPELINE - Completely non-blocking
   * 
   * Steps:
   * 1. Wait for page to load (500ms)
   * 2. Inject CSS (instant)
   * 3. Extract results (instant) 
   * 4. Send to AI in parallel batches (non-blocking)
   * 5. Apply filters as AI responds (streaming)
   */
  private async runSearchFilterPipeline(tab: Tab, sessionGoal: string): Promise<void> {
    // Step 1: Small delay for page content
    await new Promise(r => setTimeout(r, 500));
    
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    
    // Step 2: Inject CSS and scroll observer (instant)
    await tab.view.webContents.executeJavaScript(`
      (function() {
        if (document.getElementById('lockin-filter-css')) return;
        const s = document.createElement('style');
        s.id = 'lockin-filter-css';
        s.textContent = '.lockin-hidden{opacity:0.1!important;filter:blur(8px)!important;pointer-events:none!important;position:relative!important}.lockin-badge{position:absolute!important;top:4px!important;right:4px!important;background:#ef4444!important;color:#fff!important;padding:2px 8px!important;font-size:10px!important;border-radius:4px!important;z-index:100!important}';
        document.head.appendChild(s);
        
        // Store session goal and index for re-filtering
        window.__lockinSearchGoal = ${JSON.stringify(sessionGoal)};
        window.__lockinSearchIndex = 0;
        
        // Set up MutationObserver to watch for new results (infinite scroll, tab changes)
        if (!window.__lockinSearchObserver) {
          window.__lockinSearchObserver = new MutationObserver(() => {
            window.__lockinSearchNewContent = true;
          });
          // Watch multiple containers - main content + body for tab switches
          const containers = document.querySelectorAll('#search, #rso, #b_results, .results, main, #main, #center_col, #appbar, body');
          containers.forEach(container => {
            if (container) {
              window.__lockinSearchObserver.observe(container, { childList: true, subtree: true });
            }
          });
        }
        
        // Also trigger on URL hash changes (for Google tabs like Videos, Short videos)
        if (!window.__lockinHashListener) {
          window.__lockinHashListener = true;
          window.addEventListener('popstate', () => { window.__lockinSearchNewContent = true; });
          window.addEventListener('hashchange', () => { window.__lockinSearchNewContent = true; });
        }
      })();
    `).catch(() => {});
    
    // Initial filter + set up periodic re-check for new content
    await this.applySearchFilters(tab, sessionGoal);
    
    // Set up interval to check for new content (every 1.5 seconds for 90 seconds)
    let checkCount = 0;
    const maxChecks = 60;
    const intervalId = setInterval(async () => {
      checkCount++;
      
      // Safe check - verify tab, view, and webContents are all valid before proceeding
      try {
        if (checkCount >= maxChecks || !this.currentSession) {
          this.filterIntervals.delete(intervalId);
          clearInterval(intervalId);
          return;
        }
        
        // Safely check if webContents exists and is not destroyed
        const webContents = tab?.view?.webContents;
        if (!webContents || webContents.isDestroyed()) {
          this.filterIntervals.delete(intervalId);
          clearInterval(intervalId);
          return;
        }
        
        // Check for new content OR if there are unprocessed elements
        const needsRefilter = await webContents.executeJavaScript(`
          (function() {
            const hasNew = window.__lockinSearchNewContent;
            window.__lockinSearchNewContent = false;
            // Also check if there are video elements without data-li-vid attribute
            const unprocessedVideos = document.querySelectorAll('.iRPxbe:not([data-li-vid]), .X5OiLe:not([data-li-vid]), .RzdJxc:not([data-li-vid]), g-inner-card:not([data-li-vid]), [data-snc]:not([data-li-vid])').length;
            return hasNew || unprocessedVideos > 0;
      })();
        `);
        
        if (needsRefilter) {
          console.log('[Search] New/unprocessed content detected, re-filtering...');
          await this.applySearchFilters(tab, sessionGoal);
        }
      } catch {
        this.filterIntervals.delete(intervalId);
        clearInterval(intervalId);
      }
    }, 1500);
    
    // Track this interval so it can be cleaned up
    this.filterIntervals.add(intervalId);
  }
  
  // Helper to apply search result filters (called initially and on new content)
  // Uses FULL session context: goal + additional context + reference file summaries
  private async applySearchFilters(tab: Tab, sessionGoal: string): Promise<void> {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    
    // CRITICAL: Extract the search query and check if it's related to the goal
    // If search query matches/contains goal or vice versa, skip ALL filtering
    const currentUrl = tab.view.webContents.getURL();
    const searchQuery = this.extractSearchQuery(currentUrl);
    
    if (searchQuery) {
      const queryLower = searchQuery.toLowerCase().trim();
      const goalLower = sessionGoal.toLowerCase().trim();
      const goalWords = goalLower.split(/\s+/);
      
      // Check if query matches goal, or goal words appear in query, or query words appear in goal
      const queryMatchesGoal = 
        queryLower.includes(goalLower) ||  // Query contains goal
        goalLower.includes(queryLower) ||  // Goal contains query
        goalWords.some(w => w.length > 2 && queryLower.includes(w)) ||  // Goal word in query
        queryLower.split(/\s+/).some(w => w.length > 2 && goalLower.includes(w));  // Query word in goal
      
      if (queryMatchesGoal) {
        console.log(`[Filter] SKIP: Search query "${searchQuery}" matches goal "${sessionGoal}" - allowing all results`);
        return; // Don't filter - query is on-topic
      }
    }
    
    // Get FULL session context for intelligent filtering
    const sessionContext = this.currentSession?.context || '';
    const sessionFiles = this.currentSession?.files || [];
    
    // Build file summaries string
    const fileSummaries = sessionFiles.length > 0
      ? sessionFiles.slice(0, 5).map((f: any) => f.summary || f.name).join('; ')
      : '';
    
    // Extract unprocessed results - supports all major search engines
    const resultsJson = await tab.view.webContents.executeJavaScript(`
      (function() {
        const r = [];
        const h = location.hostname;
        let idx = window.__lockinSearchIndex || 0;
        
        // Comprehensive selectors for all major search engines
        let sel = '';
        if (h.includes('google.')) {
          sel = '#search .g, #rso .g, .MjjYud, [data-initq], .related-question-pair';
        } else if (h.includes('bing.')) {
          sel = '.b_algo, .b_ans, .b_caption';
        } else if (h.includes('duckduckgo.')) {
          sel = 'article[data-testid="result"], .result, .results--main article';
        } else if (h.includes('yahoo.')) {
          sel = '.algo, .dd, .searchCenterMiddle li';
        } else if (h.includes('brave.')) {
          sel = '.snippet, .card, [data-type="web"]';
        } else if (h.includes('ecosia.')) {
          sel = '.result, .mainline-top, [data-test-id="mainline-result"]';
        } else if (h.includes('startpage.')) {
          sel = '.w-gl__result, .result, .search-result';
        } else if (h.includes('qwant.')) {
          sel = '[data-testid="webResult"], .result, .web-result';
        } else if (h.includes('yandex.')) {
          sel = '.serp-item, .organic, .b-serp-item';
        } else if (h.includes('baidu.')) {
          sel = '.result, .c-container, .result-op';
        } else if (h.includes('you.com')) {
          sel = '[data-testid="web-result"], .result, .search-result-item';
        } else if (h.includes('kagi.')) {
          sel = '.search-result, .__sri, .result';
        } else if (h.includes('perplexity.')) {
          sel = '[data-testid="source"], .source, .result-item';
        } else if (h.includes('mojeek.')) {
          sel = '.results-standard li, .result';
        } else if (h.includes('swisscows.')) {
          sel = '.result, .item-web';
        } else if (h.includes('searx.') || h.includes('searxng.')) {
          sel = '.result, article.result';
        } else if (h.includes('metager.')) {
          sel = '.result, .mg-result';
        } else {
          sel = '.result, .search-result, article, [class*="result"], .organic';
        }
        
        document.querySelectorAll(sel).forEach((el) => {
          if (el.getAttribute('data-li')) return;
          el.setAttribute('data-li', idx);
          const t = el.querySelector('h3,h2,h1,.title,[data-initq],a[href] > span,a > div')?.textContent?.trim() || 
                    el.textContent?.trim()?.slice(0,80) || '';
          if (t.length > 3) r.push({i: idx, t: t.slice(0,80)});
          idx++;
        });
        window.__lockinSearchIndex = idx;
        return JSON.stringify(r.slice(0,20));
      })();
    `).catch(() => '[]');
    
    let results: Array<{i: number, t: string}> = [];
    try {
      results = JSON.parse(resultsJson);
    } catch {
      console.error('[Filter] Failed to parse search results JSON');
          return;
        }
    if (!Array.isArray(results) || results.length === 0) return;
    
    console.log('[Filter] Filtering', results.length, 'new results');
    
    // AI analysis - split into 2 parallel batches for speed
    const mid = Math.ceil(results.length / 2);
    const batch1 = results.slice(0, mid);
    const batch2 = results.slice(mid);
    
    const analyzeAndApply = async (batch: Array<{i: number, t: string}>) => {
      if (batch.length === 0) return;
      
      const titles = batch.map(r => `${r.i}:${r.t}`).join('|');
      
      // ADAPTIVE INTELLIGENCE: Specificity determined by ALL inputs
      // More inputs = more specific filtering
      const goalWords = sessionGoal.trim().split(/\s+/).length;
      const hasContext = sessionContext.length > 10;
      const hasFiles = fileSummaries.length > 10;
      
      // Specificity score: 0 = very broad, 3 = very specific
      const specificityScore = (goalWords >= 2 ? 1 : 0) + (hasContext ? 1 : 0) + (hasFiles ? 1 : 0);
      
      // Build the full context string
      let fullContext = `Goal: "${sessionGoal}"`;
      if (hasContext) fullContext += `\nContext: ${sessionContext.slice(0, 150)}`;
      if (hasFiles) fullContext += `\nReference topics: ${fileSummaries.slice(0, 200)}`;
      
      let filterRule: string;
      if (specificityScore >= 2) {
        // FOCUSED: User provided detailed goal + context or files
        filterRule = `ONLY hide results with ZERO connection to the goal/context/references.
Allow: tutorials, articles, explanations, examples, related concepts, background info, anything educational about this field.`;
      } else if (specificityScore === 1) {
        // MODERATE: User provided some detail
        filterRule = `ONLY hide results completely unrelated to "${sessionGoal}".
Allow: anything in this subject area, related topics, educational content.`;
      } else {
        // BROAD: Single word goal
        filterRule = `ONLY hide results that have absolutely nothing to do with "${sessionGoal}".
Allow: anything remotely connected to this field.`;
      }
      
      const prompt = `${fullContext}
Results: ${titles}

${filterRule}
Reply with indices to hide (comma-separated) or "none":`;
      
      try {
        // 6 second timeout for search filtering - graceful on network issues
        const resp = await this.aiService.chat([{role:'user',content:prompt}], 0.1, 6000);
        
        // Empty response means AI failed/timed out - allow all content
        if (!resp || resp.trim() === '') {
          console.log('[Filter] AI returned empty - allowing all content');
          return;
        }
        
        console.log('[Filter] AI:', resp.slice(0, 50));
        
        if (resp.toLowerCase().includes('none')) return;
        
        const nums = resp.match(/\d+/g);
        if (!nums) return;
        
        const validIndices = batch.map(b => b.i);
        const indices = nums.map(n => parseInt(n)).filter(n => !isNaN(n) && validIndices.includes(n));
        if (indices.length === 0) return;
        
        if (tab.view && !tab.view.webContents.isDestroyed()) {
          tab.view.webContents.executeJavaScript(`
            ${JSON.stringify(indices)}.forEach(i => {
              const el = document.querySelector('[data-li="'+i+'"]');
              if (el && !el.classList.contains('lockin-hidden')) {
                el.classList.add('lockin-hidden');
                const b = document.createElement('div');
                b.className = 'lockin-badge';
                b.textContent = '🔒 Off-topic';
                el.style.position = 'relative';
                el.appendChild(b);
              }
            });
          `).catch(() => {});
          
          // Record each blocked result as a distraction
          if (this.currentSession) {
            const blockedTitles = batch.filter(b => indices.includes(b.i)).map(b => b.t);
            for (const title of blockedTitles) {
              this.sessionManager.recordDistraction(
                this.currentSession.id,
                `search-result:${title.slice(0,50)}`,
                `Off-topic search result filtered: "${title.slice(0,50)}"`
              );
            }
          }
        }
        
        console.log('[Filter] Hidden:', indices);
      } catch {
        // Error - silently continue
      }
    };
    
    // Fire-and-forget: don't await, let it run in background
    Promise.all([analyzeAndApply(batch1), analyzeAndApply(batch2)])
      .then(() => console.log('[Filter] Batch done'))
      .catch(() => {});
    
    // Also filter special sections (videos, shopping, news) for all search engines
    this.filterSearchSpecialSections(tab, sessionGoal).catch(() => {});
  }
  
  // Filter special sections (Videos, Shopping, News) across ALL search engines
  // Uses FULL session context: goal + additional context + reference file summaries
  private async filterSearchSpecialSections(
    tab: Tab, 
    sessionGoal: string
  ): Promise<void> {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;
    
    // CRITICAL: Check if search query matches goal - if so, be very permissive
    const currentUrl = tab.view.webContents.getURL();
    const searchQuery = this.extractSearchQuery(currentUrl);
    let queryMatchesGoal = false;
    
    if (searchQuery) {
      const queryLower = searchQuery.toLowerCase().trim();
      const goalLower = sessionGoal.toLowerCase().trim();
      const goalWords = goalLower.split(/\s+/);
      
      queryMatchesGoal = 
        queryLower.includes(goalLower) ||  // Query contains goal
        goalLower.includes(queryLower) ||  // Goal contains query
        goalWords.some(w => w.length > 2 && queryLower.includes(w)) ||  // Goal word in query
        queryLower.split(/\s+/).some(w => w.length > 2 && goalLower.includes(w));  // Query word in goal
    }
    
    // Get FULL session context for intelligent filtering
    const sessionContext = this.currentSession?.context || '';
    const sessionFiles = this.currentSession?.files || [];
    const fileSummaries = sessionFiles.length > 0
      ? sessionFiles.slice(0, 5).map((f: any) => f.summary || f.name).join('; ')
      : '';
    
    // Calculate specificity score
    const numGoalWords = sessionGoal.trim().split(/\s+/).length;
    const hasContext = sessionContext.length > 10;
    const hasFiles = fileSummaries.length > 10;
    const specificityScore = (numGoalWords >= 2 ? 1 : 0) + (hasContext ? 1 : 0) + (hasFiles ? 1 : 0);
    
    // Build full context string for prompts
    let fullContext = `Goal: "${sessionGoal}"`;
    if (hasContext) fullContext += `\nContext: ${sessionContext.slice(0, 150)}`;
    if (hasFiles) fullContext += `\nReference topics: ${fileSummaries.slice(0, 200)}`;
    
    // Check if session needs shopping (from goal and context)
    const goalLower = sessionGoal.toLowerCase();
    const contextLower = sessionContext.toLowerCase();
    
    const shoppingKeywords = ['shop', 'buy', 'purchase', 'price', 'product', 'order', 'cart', 'amazon', 'ebay', 'store', 'retail', 'ecommerce', 'e-commerce', 'merchant', 'sale', 'deal', 'discount', 'coupon'];
    const needsShopping = shoppingKeywords.some(kw => goalLower.includes(kw) || contextLower.includes(kw));
    
    console.log('[Filter] Shopping needed:', needsShopping, 'Goal:', sessionGoal.slice(0, 30), 'Specificity:', specificityScore, 'QueryMatchesGoal:', queryMatchesGoal);
    
    // Extract special section content with UNIFIED selectors for all search engines
    const sectionsJson = await tab.view.webContents.executeJavaScript(`
      (function() {
        const sections = { videos: [], shopping: [], news: [] };
        const h = location.hostname.toLowerCase();
        
        // ========== VIDEO SELECTORS (per search engine) ==========
        let videoSel = '';
        if (h.includes('google.')) {
          // Comprehensive: includes "Short videos" tab, video carousel, video results
          videoSel = '[data-ved] g-inner-card, .HD8Pae, .mnr-c video-voyager, .g-blk .MjjYud[data-attrid*="video"], .islrc .isv-r, [data-lpage] .g, g-scrolling-carousel g-inner-card, .iRPxbe, .X5OiLe, .RzdJxc, .ftSUBd, [data-snc], .eA0Zlc, div[jsname="Cpkphb"], .ct3b9e, .ivg-i, .P94G9b';
        } else if (h.includes('bing.')) {
          videoSel = '.mc_vtvc, .mc_vtvc_meta, .dg_u, .vidPrev, .vr_section .b_vidAns, .ans_nws .nws_cwrp';
        } else if (h.includes('duckduckgo.')) {
          videoSel = '[data-testid="video-result"], .tile--vid, .module--carousel__item, .result--video';
        } else if (h.includes('yahoo.')) {
          videoSel = '.vr-box, .dd.algo-video, .compVideoList li, .vrcnt';
        } else if (h.includes('brave.')) {
          videoSel = '[data-type="video"], .video-card, .video-snippet, .video-result';
        } else if (h.includes('ecosia.')) {
          videoSel = '.video-result, .mainline-video, [data-test-id="video-result"]';
        } else if (h.includes('startpage.')) {
          videoSel = '.video-item, .w-gl__result--video, .result--video';
        } else if (h.includes('qwant.')) {
          videoSel = '[data-testid="videoResult"], .video-result, .result--video';
        } else if (h.includes('yandex.')) {
          videoSel = '.serp-item_card, .VideoThumb, .MMVideoPlayer, .VideoViewer';
        } else if (h.includes('baidu.')) {
          videoSel = '.op-short-video-pc, .c-result-content video, .video-list li';
        } else if (h.includes('you.com')) {
          videoSel = '[data-testid="video-result"], .video-result, .video-card';
        } else {
          // Generic fallback
          videoSel = '[class*="video"], [data-type="video"], .video-result, .vid-item';
        }
        
        // ========== SHOPPING SELECTORS (per search engine) ==========
        let shopSel = '';
        if (h.includes('google.')) {
          shopSel = '.sh-dgr__grid-result, .sh-dgr__content, .commercial-unit-desktop-rhs, .pla-unit, .Cu6iyd, [data-docid], .mnr-c.g.pla-hovercard-container-wide, .sh-pr__product-results';
        } else if (h.includes('bing.')) {
          shopSel = '.pa_item, .br-item, .b_slidebar .slide, .b_ans.b_mop .mc_vtvc, .pa_products, .prodDetls, .pa_carousel';
        } else if (h.includes('duckduckgo.')) {
          shopSel = '[data-testid="product-result"], .tile--product, .product-card, .module--products';
        } else if (h.includes('yahoo.')) {
          shopSel = '.compProdList li, .dd.algo-product, .product-item, .shopping-result';
        } else if (h.includes('brave.')) {
          shopSel = '[data-type="product"], .product-card, .shopping-snippet';
        } else if (h.includes('ecosia.')) {
          shopSel = '.product-result, [data-test-id="product-result"], .shopping-card';
        } else if (h.includes('yandex.')) {
          shopSel = '.MarketProducts, .ProductCard, .ShopList-Item, .serp-item_type_market';
        } else if (h.includes('baidu.')) {
          shopSel = '.ec_wise_ad, .c-container-card, .ec_pc_container';
              } else {
          // Generic fallback
          shopSel = '[class*="product"], [class*="shopping"], [data-type="product"], .product-card, .shop-item';
        }
        
        // ========== NEWS SELECTORS (per search engine) ==========
        let newsSel = '';
        if (h.includes('google.')) {
          newsSel = '.WlydOe, .JJZKK, .ftSUBd, [data-hveid] .SoaBEf, .dbsr, g-section-with-header[data-attrid*="news"], .MkXWrd, .card-section[data-hveid]';
        } else if (h.includes('bing.')) {
          newsSel = '.ans_nws .nws_cwrp, .b_ans.b_nws, .news-card, .na_t, .nws_link';
        } else if (h.includes('duckduckgo.')) {
          newsSel = '[data-testid="news-result"], .tile--news, .result--news, .module--news';
        } else if (h.includes('yahoo.')) {
          newsSel = '.dd.algo-news, .NewsArticle, .compNews li, .ov-a';
        } else if (h.includes('brave.')) {
          newsSel = '[data-type="news"], .news-card, .news-snippet';
        } else if (h.includes('ecosia.')) {
          newsSel = '.news-result, [data-test-id="news-result"], .mainline-news';
        } else if (h.includes('startpage.')) {
          newsSel = '.news-item, .w-gl__result--news, .result--news';
        } else if (h.includes('qwant.')) {
          newsSel = '[data-testid="newsResult"], .news-result, .result--news';
        } else if (h.includes('yandex.')) {
          newsSel = '.NewsResult, .serp-item_type_news, .news-story';
        } else if (h.includes('baidu.')) {
          newsSel = '.result-op[tpl="news"], .c-result-content.news, .news-list li';
        } else {
          // Generic fallback
          newsSel = '[class*="news"], [data-type="news"], .news-result, .news-item';
        }
        
        // ========== EXTRACT VIDEOS ==========
        if (videoSel) {
          let vidIdx = window.__lockinVidIdx || 0;
          document.querySelectorAll(videoSel).forEach((el) => {
            // Skip if already processed or is a regular search result
            if (el.getAttribute('data-li-vid') || el.getAttribute('data-li')) return;
            el.setAttribute('data-li-vid', 'v' + vidIdx);
            // Comprehensive title extraction for all video formats including Google Short videos
            const title = el.querySelector('h3, h4, [role="heading"], .title, a[title], .video-title, .mc_vtvc_title, .DhN8Cf, .fc9yUc, .cHaqb, .yt-core-attributed-string, span[role="text"], .uo4vr')?.textContent?.trim() ||
                          el.querySelector('a')?.getAttribute('aria-label') ||
                          el.getAttribute('aria-label') ||
                          el.getAttribute('title') ||
                          el.textContent?.trim()?.slice(0, 60) || '';
            if (title.length > 3) {
              sections.videos.push({ id: 'v' + vidIdx, t: title.slice(0, 60) });
              console.log('[Lockin] Video found:', 'v' + vidIdx, title.slice(0, 40));
            }
            vidIdx++;
          });
          window.__lockinVidIdx = vidIdx;
        }
        
        // ========== EXTRACT SHOPPING ==========
        if (shopSel) {
          let shopIdx = window.__lockinShopIdx || 0;
          document.querySelectorAll(shopSel).forEach((el) => {
            // Skip if already processed or is a regular search result
            if (el.getAttribute('data-li-shop') || el.getAttribute('data-li')) return;
            el.setAttribute('data-li-shop', 's' + shopIdx);
            const title = el.querySelector('h3, h4, .title, .product-title, .pa_title, a[title], .Xjkr3b')?.textContent?.trim() || 
                          el.getAttribute('title') ||
                          el.textContent?.trim()?.slice(0, 60) || '';
            if (title.length > 3) sections.shopping.push({ id: 's' + shopIdx, t: title.slice(0, 60) });
            shopIdx++;
          });
          window.__lockinShopIdx = shopIdx;
        }
        
        // ========== EXTRACT NEWS ==========
        if (newsSel) {
          let newsIdx = window.__lockinNewsIdx || 0;
          document.querySelectorAll(newsSel).forEach((el) => {
            // Skip if already processed or is a regular search result
            if (el.getAttribute('data-li-news') || el.getAttribute('data-li')) return;
            el.setAttribute('data-li-news', 'n' + newsIdx);
            const title = el.querySelector('h3, h4, [role="heading"], .title, .news-title, a[title], .mCBkyc')?.textContent?.trim() || 
                          el.getAttribute('title') ||
                          el.textContent?.trim()?.slice(0, 80) || '';
            if (title.length > 3) sections.news.push({ id: 'n' + newsIdx, t: title.slice(0, 80) });
            newsIdx++;
          });
          window.__lockinNewsIdx = newsIdx;
        }
        
        return JSON.stringify(sections);
          })();
    `).catch(() => '{"videos":[],"shopping":[],"news":[]}');
    
    let sections: { videos: Array<{id: string, t: string}>, shopping: Array<{id: string, t: string}>, news: Array<{id: string, t: string}> };
    try {
      sections = JSON.parse(sectionsJson);
    } catch {
      console.error('[Filter] Failed to parse special sections JSON');
          return;
        }
    if (!sections || typeof sections !== 'object') return;
    sections.videos = sections.videos || [];
    sections.shopping = sections.shopping || [];
    sections.news = sections.news || [];
    console.log('[Filter] Special sections - Videos:', sections.videos.length, 'Shopping:', sections.shopping.length, 'News:', sections.news.length);
    
    // If query matches goal, only filter shopping (user explicitly wants that blocked)
    if (queryMatchesGoal) {
      console.log('[Filter] Query matches goal - skipping video/news filtering, only blocking shopping if needed');
    }
    
    // SHOPPING: Block entirely unless session needs it
    if (!needsShopping && sections.shopping.length > 0) {
      console.log('[Filter] Blocking', sections.shopping.length, 'shopping items (not needed for goal)');
      await tab.view.webContents.executeJavaScript(`
        document.querySelectorAll('[data-li-shop]').forEach(el => {
          if (!el.classList.contains('lockin-hidden')) {
            el.classList.add('lockin-hidden');
            el.style.position = 'relative';
            const b = document.createElement('div');
            b.className = 'lockin-badge';
            b.textContent = '🛒 Shopping blocked';
            el.appendChild(b);
          }
        });
      `).catch(() => {});
      
      // Record as distraction
      if (this.currentSession) {
        this.sessionManager.recordDistraction(
          this.currentSession.id,
          'search-shopping',
          `Shopping results blocked (${sections.shopping.length} items) - not related to session goal`
        );
      }
    }
    
    // VIDEOS: Filter using FULL session context
    // Skip filtering if query matches goal - all videos are likely relevant
    if (sections.videos.length > 0 && !queryMatchesGoal) {
      const videoTitles = sections.videos.map((v: {id: string, t: string}) => `${v.id}:${v.t}`).join('|');
      
      let filterRule: string;
      if (specificityScore >= 2) {
        filterRule = `ONLY hide videos with ZERO connection to goal/context/references. Allow tutorials, lectures, explanations, related topics.`;
      } else if (specificityScore === 1) {
        filterRule = `ONLY hide videos completely unrelated to "${sessionGoal}". Allow anything in this subject area.`;
      } else {
        filterRule = `ONLY hide videos that have nothing to do with "${sessionGoal}".`;
      }
      
      const prompt = `${fullContext}
Videos: ${videoTitles}

${filterRule}
Reply with IDs to hide (v0,v1...) or "none":`;
      
      // Fire-and-forget with graceful network error handling (6s timeout)
      this.aiService.chat([{role: 'user', content: prompt}], 0.1, 6000).then(resp => {
        // Empty response means AI failed/timed out - allow all videos
        if (!resp || resp.trim() === '') {
          console.log('[Filter] Video AI returned empty - allowing all videos');
          return;
        }
        
        console.log('[Filter] Video AI:', resp.slice(0, 50));
        if (resp.toLowerCase().includes('none')) return;
        
        const idsToHide = resp.match(/v\d+/g) || [];
        if (idsToHide.length === 0) return;
        
        if (tab.view && !tab.view.webContents.isDestroyed()) {
          tab.view.webContents.executeJavaScript(`
            ${JSON.stringify(idsToHide)}.forEach(id => {
              const el = document.querySelector('[data-li-vid="'+id+'"]');
              if (el && !el.classList.contains('lockin-hidden')) {
                el.classList.add('lockin-hidden');
                el.style.position = 'relative';
                const b = document.createElement('div');
                b.className = 'lockin-badge';
                b.textContent = '📹 Off-topic';
                el.appendChild(b);
              }
            });
          `).catch(() => {});
          
          // Record video distractions
          if (this.currentSession) {
            const blockedVideos = sections.videos.filter((v: {id: string, t: string}) => (idsToHide as string[]).includes(v.id));
            for (const vid of blockedVideos) {
              this.sessionManager.recordDistraction(
                this.currentSession.id,
                `video:${vid.t.slice(0, 40)}`,
                `Off-topic video filtered: "${vid.t.slice(0, 40)}"`
              );
            }
          }
        }
      }).catch(() => {
        // Network/AI error - silently allow all videos
        console.log('[Filter] Video AI call failed - allowing all videos');
      });
    }
    
    // NEWS: Filter using FULL session context
    // Skip filtering if query matches goal - all news is likely relevant
    if (sections.news.length > 0 && !queryMatchesGoal) {
      const newsTitles = sections.news.map((n: {id: string, t: string}) => `${n.id}:${n.t}`).join('|');
      
      let newsFilterRule: string;
      if (specificityScore >= 2) {
        newsFilterRule = `ONLY hide news with ZERO connection to goal/context/references. Allow industry news, related events.`;
      } else if (specificityScore === 1) {
        newsFilterRule = `ONLY hide news completely unrelated to "${sessionGoal}". Allow anything in this field.`;
      } else {
        newsFilterRule = `ONLY hide news that has nothing to do with "${sessionGoal}".`;
      }
      
      const prompt = `${fullContext}
News: ${newsTitles}

${newsFilterRule}
Reply with IDs to hide (n0,n1...) or "none":`;
      
      // Fire-and-forget with graceful network error handling (6s timeout)
      this.aiService.chat([{role: 'user', content: prompt}], 0.1, 6000).then(resp => {
        // Empty response means AI failed/timed out - allow all news
        if (!resp || resp.trim() === '') {
          console.log('[Filter] News AI returned empty - allowing all news');
          return;
        }
        
        console.log('[Filter] News AI:', resp.slice(0, 50));
        if (resp.toLowerCase().includes('none')) return;
        
        const idsToHide = resp.match(/n\d+/g) || [];
        if (idsToHide.length === 0) return;
        
        if (tab.view && !tab.view.webContents.isDestroyed()) {
          tab.view.webContents.executeJavaScript(`
            ${JSON.stringify(idsToHide)}.forEach(id => {
              const el = document.querySelector('[data-li-news="'+id+'"]');
              if (el && !el.classList.contains('lockin-hidden')) {
                el.classList.add('lockin-hidden');
                el.style.position = 'relative';
                const b = document.createElement('div');
                b.className = 'lockin-badge';
                b.textContent = '📰 Off-topic';
                el.appendChild(b);
              }
            });
          `).catch(() => {});
          
          // Record news distractions
          if (this.currentSession) {
            const blockedNews = sections.news.filter((n: {id: string, t: string}) => (idsToHide as string[]).includes(n.id));
            for (const news of blockedNews) {
              this.sessionManager.recordDistraction(
                this.currentSession.id,
                `news:${news.t.slice(0, 40)}`,
                `Off-topic news filtered: "${news.t.slice(0, 40)}"`
              );
            }
          }
        }
      }).catch(() => {
        // Network/AI error - silently allow all news
        console.log('[Filter] News AI call failed - allowing all news');
      });
    }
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
  // ============================================================
  // INFINITE SCROLL FOR GOOGLE SEARCH
  // Works globally (no focus session required)
  // ============================================================
  
  // Minimal CSS only for infinite scroll UI elements
  private readonly INFINITE_SCROLL_CSS = `
    /* Hide pagination - we use infinite scroll */
    #botstuff .AaVjTc,
    .SJajHc, .fl,
    #pnnext, #pnprev,
    [aria-label="Page navigation"],
    table#nav {
      display: none !important;
    }
    
    /* Loading indicator */
    .lockin-loading-more {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 32px 20px;
      gap: 12px;
      color: #5f6368;
      font-size: 14px;
      font-family: Google Sans, Roboto, Arial, sans-serif;
    }
    
    .lockin-spinner {
      width: 20px;
      height: 20px;
      border: 2px solid #dadce0;
      border-top-color: #1a73e8;
      border-radius: 50%;
      animation: lockin-spin 0.8s linear infinite;
    }
    
    @keyframes lockin-spin {
      to { transform: rotate(360deg); }
    }
    
    /* New results fade in */
    .lockin-new-result {
      animation: lockin-fade-in 0.3s ease-out;
    }
    
    @keyframes lockin-fade-in {
      from { opacity: 0; transform: translateY(15px); }
      to { opacity: 1; transform: translateY(0); }
    }
    
    /* Error/end message */
    .lockin-scroll-message {
      text-align: center;
      padding: 24px 20px;
      color: #70757a;
      font-size: 13px;
      font-family: Google Sans, Roboto, Arial, sans-serif;
    }
  `;
  
  // Infinite scroll JavaScript - truly infinite, works globally
  private readonly INFINITE_SCROLL_SCRIPT = `
      (function() {
      // Prevent duplicate initialization
      if (window.__lockinInfiniteScroll) return;
      window.__lockinInfiniteScroll = true;
      
      // State
      let isLoading = false;
      let currentStart = parseInt(new URL(window.location.href).searchParams.get('start') || '0', 10);
      let hasMoreResults = true;
      let consecutiveErrors = 0;
      const resultsPerPage = 10;
      
      // Find results container
      function getContainer() {
        return document.querySelector('#rso') || document.querySelector('#search');
      }
      
      // Build next page URL
      function getNextPageUrl() {
        const nextStart = currentStart + resultsPerPage;
        const url = new URL(window.location.href);
        url.searchParams.set('start', String(nextStart));
        return url.toString();
      }
      
      // Create loading indicator
      function showLoading() {
        let loader = document.querySelector('.lockin-loading-more');
        if (loader) return loader;
        
        loader = document.createElement('div');
        loader.className = 'lockin-loading-more';
        loader.innerHTML = '<div class="lockin-spinner"></div><span>Loading more...</span>';
        
        const container = getContainer();
        if (container) {
          container.parentNode.insertBefore(loader, container.nextSibling);
        }
        return loader;
      }
      
      function hideLoading() {
        const loader = document.querySelector('.lockin-loading-more');
        if (loader) loader.remove();
      }
      
      // Show message
      function showMessage(text) {
        hideLoading();
        const existing = document.querySelector('.lockin-scroll-message');
        if (existing) existing.remove();
        
        const msg = document.createElement('div');
        msg.className = 'lockin-scroll-message';
        msg.textContent = text;
        
        const container = getContainer();
        if (container) {
          container.parentNode.insertBefore(msg, container.nextSibling);
        }
      }
      
      // Extract organic results from HTML
      function extractResults(doc) {
        const selectors = [
          '#rso > .g',
          '#rso > .MjjYud',
          '#rso > div > .g',
          '#rso > div > .MjjYud',
          '#rso .g:not(.g-blk):not([data-text-ad])',
          '.srg > .g'
        ];
        
        let results = [];
        for (const selector of selectors) {
          const found = doc.querySelectorAll(selector);
          if (found.length > 0) {
            results = Array.from(found);
            break;
          }
        }
        
        // Filter out ads
        return results.filter(el => {
          const isAd = el.querySelector('[data-text-ad]') ||
                       el.classList.contains('uEierd') ||
                       el.closest('[data-text-ad]');
          return !isAd;
        });
      }
      
      // Load more results
      async function loadMore() {
        if (isLoading || !hasMoreResults) return;
        
        isLoading = true;
        showLoading();
        
        try {
          const nextUrl = getNextPageUrl();
          console.log('[Lockin] Loading:', nextUrl);
          
          const response = await fetch(nextUrl, {
            credentials: 'include',
            headers: { 'Accept': 'text/html' }
          });
          
          if (!response.ok) throw new Error('HTTP ' + response.status);
          
          const html = await response.text();
          
          // Check for CAPTCHA or blocks
          if (html.includes('unusual traffic') || html.includes('captcha') || html.includes('/sorry/')) {
            console.log('[Lockin] Rate limited, pausing');
            showMessage('Scroll paused. Please wait a moment.');
            hasMoreResults = false;
            return;
          }
          
          const parser = new DOMParser();
          const doc = parser.parseFromString(html, 'text/html');
          const newResults = extractResults(doc);
          
          console.log('[Lockin] Found', newResults.length, 'results');
          
          if (newResults.length === 0) {
            hasMoreResults = false;
            showMessage('No more results');
            return;
          }
          
          // Append results
          const container = getContainer();
          if (container) {
            hideLoading();
            
            newResults.forEach((result, index) => {
              const clone = result.cloneNode(true);
              clone.classList.add('lockin-new-result');
              clone.style.animationDelay = (index * 25) + 'ms';
              container.appendChild(clone);
            });
            
            currentStart += resultsPerPage;
            consecutiveErrors = 0;
            
            // Notify AI filter if active
            if (typeof window.__lockinSearchNewContent !== 'undefined') {
              window.__lockinSearchNewContent = true;
            }
          }
        } catch (error) {
          console.error('[Lockin] Error:', error);
          consecutiveErrors++;
          hideLoading();
          
          if (consecutiveErrors >= 3) {
            showMessage('Unable to load more results');
            hasMoreResults = false;
          }
        }
        
        isLoading = false;
      }
      
      // Throttled scroll handler
      let scrollTimer = null;
      
      function onScroll() {
        if (scrollTimer || !hasMoreResults) return;
        
        scrollTimer = setTimeout(() => {
          scrollTimer = null;
          
          const scrollY = window.scrollY;
          const windowHeight = window.innerHeight;
          const docHeight = document.documentElement.scrollHeight;
          
          // Trigger at 80% scroll
          if ((scrollY + windowHeight) / docHeight > 0.8) {
            loadMore();
          }
        }, 100);
      }
      
      // Initialize
      window.addEventListener('scroll', onScroll, { passive: true });
      console.log('[Lockin] Infinite scroll ready');
      })();
    `;
  
  // Track injected tabs for infinite scroll
  private infiniteScrollInjectedTabs = new Set<string>();
  
  // Inject infinite scroll (works globally, no session required)
  private async injectSearchFilterCSS(tab: Tab, url: string): Promise<void> {
    this.safeExecute(tab.id, async (wc) => {
      const hostname = new URL(url).hostname.toLowerCase();
      // Only Google search pages
      if (!hostname.includes('google.') || !url.includes('/search')) return;
      
      // Avoid duplicate injection
      const injectionKey = `${tab.id}-${url.split('&start=')[0]}`;
      if (this.infiniteScrollInjectedTabs.has(injectionKey)) return;
      
      // Inject CSS and script sequentially
      await wc.insertCSS(this.INFINITE_SCROLL_CSS);
      await wc.executeJavaScript(this.INFINITE_SCROLL_SCRIPT);
      
      this.infiniteScrollInjectedTabs.add(injectionKey);
      console.log('[Lockin] Infinite scroll enabled for Google search');
    }).catch(() => {});
  }
  
  // Cleanup (not really needed anymore since no styling)
  private async removeFocusModeCSS(tab: Tab): Promise<void> {
    // Clear tracking for this tab
    for (const key of this.infiniteScrollInjectedTabs) {
      if (key.startsWith(tab.id)) {
        this.infiniteScrollInjectedTabs.delete(key);
      }
    }
  }
  
  // Alias for backward compatibility
  private async injectGoogleSearchFilter(tab: Tab, url: string): Promise<void> {
    return this.injectSearchFilterCSS(tab, url);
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
        // Check if this is a search page - filtering is now handled by performAIContentScan → runSearchFilterPipeline
        // This avoids duplicate AI calls
        if (contentFilter.isSearchEngine(url)) {
          console.log(`[Lockin] Search page detected - filtering handled by performAIContentScan`);
          this.sessionManager.recordVisit(this.currentSession.id, url, true);
          return;
        }

        // Skip analysis for always-allowed pages
        if (this.isAllowedPage(url)) {
          console.log(`[Lockin] Allowed: ${url}`);
          this.sessionManager.recordVisit(this.currentSession.id, url, true);
          return;
        }

        // For whitelisted domains: skip distraction alerts but still run video filtering for YouTube
        if (contentFilter.isAllowed(url)) {
          console.log(`[Lockin] Whitelisted domain - skipping distraction analysis: ${url}`);
          this.sessionManager.recordVisit(this.currentSession.id, url, true);
          
          // BUT still run YouTube video filtering even for whitelisted YouTube
          if (url.includes('youtube.com/results') || url.includes('youtube.com/watch')) {
            console.log(`[Lockin] Whitelisted YouTube - still running video filter`);
            // Don't return - let the YouTube filter pipeline run below
          } else {
            return;
          }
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

        // Use AI service to analyze content relevance (pass all session context including files)
        const analysis = await this.aiService.analyzeContent(
          url,
          pageInfo.content || '',
          this.currentSession.context || '',
          this.currentSession.goal,
          this.currentSession.files || []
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

  // Check if URL is an OAuth/authentication flow that needs popup behavior
  private isOAuthUrl(url: string): boolean {
    // Null/empty check
    if (!url || typeof url !== 'string') return false;
    
    const lowerUrl = url.toLowerCase();
    
    // Google-specific auth domains and paths (comprehensive)
    const googleAuthPatterns = [
      'accounts.google.com',
      'accounts.youtube.com',
      'myaccount.google.com',
      'google.com/accounts',
      'google.com/o/oauth2',
      'googleapis.com/oauth2',
      'googleapis.com/auth',
      'gstatic.com/accounts',
      'google.com/signin',
      'google.com/ServiceLogin',
      'google.com/CheckCookie',
      'google.com/_/signin',
      'google.com/recaptcha', // ReCAPTCHA during auth
      'google.com/v3/signin',
      'content.googleapis.com',
    ];
    
    // Check Google patterns first (most common)
    for (const pattern of googleAuthPatterns) {
      if (lowerUrl.includes(pattern)) {
        console.log(`[TabManager] Detected Google auth URL: ${pattern}`);
        return true;
      }
    }
    
    // Common OAuth provider domains
    const oauthDomains = [
      'appleid.apple.com',
      'login.microsoftonline.com',
      'login.live.com',
      'login.windows.net',
      'facebook.com/login',
      'facebook.com/dialog',
      'facebook.com/v',  // Facebook API versioned endpoints
      'connect.facebook.net',
      'api.twitter.com/oauth',
      'twitter.com/i/oauth',
      'x.com/i/oauth',
      'github.com/login',
      'github.com/sessions',
      'discord.com/oauth',
      'discord.com/api/oauth',
      'discord.com/login',
      // LinkedIn auth (comprehensive - LinkedIn has complex auth flows)
      'linkedin.com/oauth',
      'linkedin.com/uas/login',
      'linkedin.com/uas/authenticate',
      'linkedin.com/uas/',  // All UAS endpoints
      'linkedin.com/checkpoint',  // Security checkpoint
      'linkedin.com/authwall',  // Auth wall redirect
      'linkedin.com/login',
      'linkedin.com/signup',
      'www.linkedin.com/oauth',
      'www.linkedin.com/uas',
      'www.linkedin.com/checkpoint',
      'www.linkedin.com/authwall',
      'www.linkedin.com/login',
      'auth0.com',
      'okta.com',
      '.okta.com',  // Custom Okta domains
      'onelogin.com',
      'login.yahoo.com',
      'api.amazon.com/auth',
      'amazon.com/ap/signin',
      'amazon.com/ap/oa',
      'paypal.com/signin',
      'paypal.com/webapps/auth',
      'stripe.com/oauth',
      'checkout.stripe.com',
      'connect.stripe.com',
      'js.stripe.com', // Stripe JS auth
      'sso.',  // Generic SSO subdomains
      'auth.',  // Generic auth subdomains
      'login.',  // Generic login subdomains
      'id.',  // Generic identity subdomains
      'account.',  // Generic account subdomains
      'signin.',  // Generic signin subdomains
      'clerk.', // Clerk auth
      'supabase.', // Supabase auth
      'firebase', // Firebase auth
      'cognito', // AWS Cognito
      'securetoken.googleapis.com', // Firebase auth tokens
      
      // Pinterest auth
      'pinterest.com/login', 'pinterest.com/oauth',
      'api.pinterest.com/oauth', 'api.pinterest.com/v',
      'trk.pinterest.com', // Pinterest tracking (needed for auth)
      's.pinimg.com', // Pinterest resources
      
      // OpenAI / ChatGPT auth
      'auth0.openai.com', 'auth.openai.com', 'openai.com/auth',
      'chat.openai.com/auth', 'chatgpt.com/auth',
      'platform.openai.com/login', 'platform.openai.com/signup',
      'openai.com/api/auth', 'api.openai.com/auth',
      
      // Anthropic / Claude auth
      'claude.ai/login', 'claude.ai/auth', 'anthropic.com/login',
      
      // Other AI services auth
      'bard.google.com', 'gemini.google.com',
      'copilot.microsoft.com', 'bing.com/chat',
    ];
    
    // OAuth URL patterns (in path or query string)
    const oauthPatterns = [
      '/oauth', '/oauth2', '/authorize', '/auth/callback',
      '/signin', '/sign-in', '/sign_in', '/login', '/sso',
      'response_type=', 'client_id=', 'redirect_uri=',
      '/connect/authorize', '/api/auth',
      '/openid/', '/saml/', '/oidc/',
      'state=', 'nonce=', // OAuth state parameters
      '/consent', '/grant', '/permission',
      '/identity/', '/idp/',
      'access_type=', 'scope=', // OAuth params
      '/gsi/', // Google Sign-In
      'prompt=consent', 'prompt=select_account',
      '/o/oauth', '/v2/auth', '/v1/auth',
      'continue=', // Google continue parameter
      'flowName=', // Google flow parameter
      '/callback', '/return', '/complete', // Generic callback patterns
      'code=', 'token=', // OAuth response params
      '/ServiceLogin', '/signin/v2', // Google specific
      'accounts.google', // Google accounts
    ];
    
    // Check domain match
    for (const domain of oauthDomains) {
      if (lowerUrl.includes(domain)) {
        return true;
      }
    }
    
    // Check URL patterns
    for (const pattern of oauthPatterns) {
      if (lowerUrl.includes(pattern)) {
        return true;
      }
    }
    
    return false;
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

      // Track if the search query itself is off-topic (for strict filtering)
      let isQueryOffTopic = false;

      // PHASE 1: AI analysis of the search query itself
      if (searchQuery && this.currentSession) {
        // CHECK KEYWORD WHITELIST FIRST - skip analysis if query contains whitelisted keyword
        if (contentFilter.containsWhitelistedKeyword(searchQuery)) {
          console.log(`[Lockin] Search query "${searchQuery}" contains whitelisted keyword - SKIPPING analysis`);
        } else {
          // QUICK CHECK: Does query have ANY relation to goal?
          const goalLower = this.currentSession.goal.toLowerCase();
          const queryLower = searchQuery.toLowerCase();
          const goalWords = goalLower.split(/\s+/).filter(w => w.length >= 3);
          const hasKeywordOverlap = goalWords.some(gw => queryLower.includes(gw) || gw.includes(queryLower));
          
          // Skip AI for obviously related queries
          if (hasKeywordOverlap) {
            console.log(`[Lockin] Search query "${searchQuery}" matches goal keywords - ALLOWING`);
          } else {
            // FIRE-AND-FORGET: Don't await AI - let it run in background (non-blocking)
            const sessionGoal = this.currentSession.goal;
            const sessionContext = this.currentSession.context || '';
            const sessionFiles = this.currentSession.files || [];
            console.log(`[Lockin] Analyzing search query: "${searchQuery}" for goal: "${sessionGoal}"`);
            
            this.aiService.analyzeSearchQuery(searchQuery, sessionGoal, sessionContext, sessionFiles)
              .then(queryAnalysis => {
        console.log(`[Lockin] Query analysis result:`, JSON.stringify(queryAnalysis));

                if (queryAnalysis.isOffTopic) {
                  console.log(`[Lockin] OFF-TOPIC SEARCH: "${searchQuery}" - filtering enabled, showWarning: ${queryAnalysis.showWarning}`);
          
                  // Send warning notification ONLY if showWarning is true (not dismissed)
                  if (queryAnalysis.showWarning && this.canSendIPC()) {
          this.mainWindow.webContents.send('search-warning', {
            query: searchQuery,
                      warning: queryAnalysis.warning || `"${searchQuery}" doesn't seem related to "${sessionGoal}"`,
                      goal: sessionGoal,
            url: url,
          });
                  }
                  
                  // Update query relevance after AI responds
                  contentFilter.setQueryRelevance(false, searchQuery);
                }
              })
              .catch(() => {
                // AI error - allow by default
                console.log(`[Lockin] AI error for query "${searchQuery}" - allowing`);
              });
          }
        }
      }

      // Note: We still track query relevance but no longer use strict mode
      // Normal intelligent filtering will apply to individual results
      contentFilter.setQueryRelevance(!isQueryOffTopic, searchQuery);

      // PHASE 2: Immediate domain filtering (fast, no AI wait)
      const blockedDomains = contentFilter.getBlockedDomainsForSearch();
      console.log(`[Lockin] LAYER 2: Session context set: ${!!contentFilter.getSessionContext()}, blocked domains: ${blockedDomains.length}`);
      
      if (blockedDomains.length > 0 && tab.view && !tab.view.webContents.isDestroyed()) {
        const filterScript = contentFilter.generateSearchFilterScript(blockedDomains);
        try {
          await tab.view.webContents.executeJavaScript(filterScript);
          console.log(`[Lockin] LAYER 2 FAST: Injected filter for ${blockedDomains.length} known domains`);
        } catch (err) {
          console.error(`[Lockin] LAYER 2 ERROR: Script injection failed:`, err);
        }
      } else if (blockedDomains.length === 0) {
        console.log(`[Lockin] LAYER 2: No domains to filter (session active: ${!!this.currentSession})`);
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
            // Filter out whitelisted, session-unblocked, and educational domains
            const aiBlockedItems = analyzed
              .filter(r => r.isDistraction)
              .map(r => {
                try { 
                  const urlObj = new URL(r.url);
                  const hostname = urlObj.hostname.replace('www.', '').toLowerCase();
                  const fullUrl = r.url.toLowerCase();
                  
                  // PRIORITY: Skip if whitelisted or session-unblocked
                  if (contentFilter.isAllowed(r.url)) {
                    return null;
                  }
                  
                  // NEVER block educational/work platforms (smart pattern detection - no hardcoded names)
                  const isEducationalPlatform = 
                    // Educational domain TLDs
                    /\.(edu|ac\.[a-z]{2}|edu\.[a-z]{2}|k12\.[a-z]{2})$/.test(hostname) ||
                    // LMS URL patterns (universal across all LMS platforms)
                    /\/(d2l|lms|learn|courses?|classes?|modules?|assignments?|grades?|syllabus|enrollment|my-?courses?|student|portal)\//i.test(fullUrl) ||
                    // LMS query parameters (universal)
                    /[?&](ou|course_?id|class_?id|module_?id)=/i.test(fullUrl) ||
                    // Documentation URL patterns
                    /\/(docs?|documentation|api|reference|guide|wiki|help)\//i.test(fullUrl) ||
                    // Reference/Q&A domains (by URL structure, not names)
                    /\/(questions?|answers?|ask|discuss|forum|thread)\//i.test(fullUrl) ||
                    // Productivity URL patterns
                    /\/(document|spreadsheet|presentation|calendar|mail|drive|meeting)\//i.test(fullUrl);
                  
                  if (isEducationalPlatform) {
                    console.log(`[Lockin] Skipping block for educational platform: ${hostname}`);
                    return null;
                  }
                  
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
    
    // FIRST: Mute audio SYNCHRONOUSLY - this is instant and prevents sound from continuing
    if (tab.view && !tab.view.webContents.isDestroyed()) {
      try {
        // CRITICAL: Mute first - this is synchronous and immediate
        tab.view.webContents.setAudioMuted(true);
        console.log(`[TabManager] closeTabInternal: Muted tab ${tabId}`);
        
        // Then pause media elements (cleanup, may not complete before destroy)
        tab.view.webContents.executeJavaScript(`
          (function() {
            try {
              // Pause all video elements
              document.querySelectorAll('video').forEach(v => {
                v.pause();
                v.src = '';
                v.load();
              });
              // Pause all audio elements
              document.querySelectorAll('audio').forEach(a => {
                a.pause();
                a.src = '';
                a.load();
              });
              // Stop any MediaSession
              if (navigator.mediaSession) {
                navigator.mediaSession.playbackState = 'none';
              }
            } catch(e) {}
          })();
        `).catch(() => {});
        console.log(`[TabManager] closeTabInternal: Sent stop media for tab ${tabId}`);
      } catch {
        // WebContents may be destroyed
      }
    }
    
    // Unregister from music visualizer service if this was a music tab
    try {
      const musicService = getMusicVisualizerService();
      if (musicService.isTabRegistered(tabId)) {
        musicService.unregisterTab(tabId);
        console.log(`[TabManager] closeTabInternal: Unregistered music tab ${tabId}`);
      }
    } catch {
      // Music service may not be initialized
    }
    
    // Remove view from window
    if (tab.view) {
      try {
        if (!tab.view.webContents.isDestroyed()) {
          tab.view.webContents.stop(); // Stop all pending operations
        }
        this.mainWindow.removeBrowserView(tab.view);
        
        // VIBRANCY: Unregister from vibrancy mode
        const boostService = getBoostService();
        boostService.unregisterVibrancyView(tab.view);
        
        // Use a slight delay before nulling to allow Electron to detach cleanly
        const viewToDestroy = tab.view;
        tab.view = null;
        
        // Clean up memory
        setTimeout(() => {
          try {
            // Only destroy if it still exists and hasn't been destroyed yet
            if (viewToDestroy && viewToDestroy.webContents && !viewToDestroy.webContents.isDestroyed()) {
              (viewToDestroy.webContents as any).destroy();
            }
          } catch (e) {
            // Ignore errors during final cleanup
          }
        }, 500);
        
        console.log(`[TabManager] closeTabInternal: Removed and scheduled view destruction for tab ${tabId}`);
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

    // Close the window when last tab is closed
    if (remainingTabs.length === 0) {
      console.log('[TabManager] Last tab closed, closing window');
      this.activeTabId = null;
      try {
        if (!this.mainWindow.isDestroyed()) {
          this.mainWindow.close();
        }
      } catch (error) {
        console.error('[TabManager] Failed to close window:', error);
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

  // Debounce state for rapid tab switching
  private switchTabTimeout: NodeJS.Timeout | null = null;
  private pendingSwitchTabId: string | null = null;
  private lastSwitchTime = 0;
  private readonly SWITCH_DEBOUNCE_MS = 50; // 50ms debounce for rapid switching
  
  switchTab(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    
    // If switching to the same tab, ignore
    if (tabId === this.activeTabId) return;

    const now = Date.now();
    const timeSinceLastSwitch = now - this.lastSwitchTime;
    
    // If switching very rapidly (< 50ms), debounce to prevent overload
    if (timeSinceLastSwitch < this.SWITCH_DEBOUNCE_MS) {
      // Clear any pending switch
      if (this.switchTabTimeout) {
        clearTimeout(this.switchTabTimeout);
      }
      
      // Store the pending tab ID and schedule the switch
      this.pendingSwitchTabId = tabId;
      this.switchTabTimeout = setTimeout(() => {
        this.switchTabTimeout = null;
        if (this.pendingSwitchTabId) {
          const pendingId = this.pendingSwitchTabId;
          this.pendingSwitchTabId = null;
          this.switchTabInternal(pendingId);
        }
      }, this.SWITCH_DEBOUNCE_MS);
      
      return;
    }
    
    // Normal switch (not rapid)
    this.switchTabInternal(tabId);
  }
  
  private switchTabInternal(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    
    // If switching to the same tab, ignore
    if (tabId === this.activeTabId) return;
    
    this.lastSwitchTime = Date.now();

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
    // Also skip if webContentBlocked is true (e.g., during startup animation)
    const hasRealUrl = tab.url && !tab.url.startsWith('data:') && !tab.url.startsWith('lockin://');
    if (tab.view && hasRealUrl && !this.webContentBlocked) {
      // VIBRANCY: Apply vibrancy color BEFORE showing the view to prevent flash
      const boostService = getBoostService();
      if (boostService.isVibrancyModeEnabled()) {
        // CRITICAL: Invalidate stale CSS key - the page may have changed while tab was hidden
        boostService.invalidateVibrancyCSS(tab.view);
        // Register view for vibrancy updates
        boostService.registerVibrancyView(tab.view);
        // Apply vibrancy immediately (async but fire-and-forget for speed)
        boostService.applyVibrancyToView(tab.view).catch(() => {});
      }
      
      this.mainWindow.addBrowserView(tab.view);
      this.updateViewBounds(tab);
      
      // OPTIMIZATION: Defer heavy operations during rapid switching
      // Only inject scripts and apply boost after a delay to prevent overload
      if (this.pendingSwitchTabId === null) {
        // No pending switch, safe to do full work
        setTimeout(() => {
          // Double-check tab is still active before injecting
          if (this.activeTabId === tabId && tab.view && !tab.view.webContents.isDestroyed()) {
            // Re-inject extensions to refresh any overlay content (like Notes)
            this.injectExtensionScripts(tab, tab.url);
            // Also reapply boost to ensure consistent styling after tab switch
            this.applyBoostToTab(tab, tab.url);
          }
        }, 100); // 100ms delay for script injection
      }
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
      const tab = this.tabs.get(this.activeTabId);
      
      // If active tab has no view (showing internal URL like default page),
      // create a BrowserView for it before navigating
      if (tab && !tab.view) {
        console.log(`[TabManager] Active tab has no view, creating BrowserView for navigation`);
        const view = new BrowserView({
          webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            webviewTag: true,
            sandbox: false,
            partition: 'persist:lockin',
            autoplayPolicy: 'user-gesture-required',
          },
        });
        tab.view = view;
        this.setupViewEvents(tab);
        this.mainWindow.addBrowserView(view);
        this.updateViewBounds(tab);
      }
      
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
    // Skip adding view if webContentBlocked (e.g., during startup animation)
    if (!views.includes(tab.view) && isRealUrl && !this.webContentBlocked) {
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

    // SPOTIFY: Set Chrome user agent to bypass Electron detection
    const isSpotifyUrl = finalUrl.includes('spotify.com') || finalUrl.includes('spotifycdn.com') || finalUrl.includes('scdn.co');
    if (isSpotifyUrl) {
      const chromeUserAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
      tab.view.webContents.setUserAgent(chromeUserAgent);
      console.log('[TabManager] Set Chrome user agent for Spotify navigation');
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
    if (!tab) {
      console.log('[TabManager] reload: No active tab');
      return;
    }
    
    // For internal URLs (lockin://) or tabs without views, notify renderer to reload
    if (!tab.view || tab.url?.startsWith('lockin://')) {
      console.log('[TabManager] reload: Internal tab or no view, sending reload signal to renderer');
      if (this.canSendIPC()) {
        this.mainWindow.webContents.send('reload-internal-page');
      }
      return;
    }
    
    if (tab.view.webContents.isDestroyed()) {
      console.log('[TabManager] reload: WebContents is destroyed, recreating view');
      // Try to recreate the view and reload
      try {
        this.navigateTab(tab.id, tab.url);
      } catch (error) {
        console.error('[TabManager] reload: Failed to recreate tab:', error);
      }
      return;
    }
    
    const currentUrl = tab.view.webContents.getURL();
    console.log('[TabManager] reload: Reloading tab', tab.id);
    console.log('[TabManager] reload: Current URL:', currentUrl);
    console.log('[TabManager] reload: Tab URL:', tab.url);
    
    try {
      // Use reloadIgnoringCache for a hard reload - this ensures fresh content
      tab.view.webContents.reloadIgnoringCache();
      console.log('[TabManager] reload: reloadIgnoringCache called successfully');
    } catch (error) {
      console.error('[TabManager] reload: Error with reloadIgnoringCache:', error);
      // Fallback 1: try regular reload
      try {
        tab.view.webContents.reload();
        console.log('[TabManager] reload: regular reload called as fallback');
      } catch (error2) {
        console.error('[TabManager] reload: Regular reload also failed:', error2);
        // Fallback 2: try to navigate to the same URL
        try {
          const urlToLoad = currentUrl || tab.url;
          console.log('[TabManager] reload: Navigating to URL as final fallback:', urlToLoad);
          this.navigateTab(tab.id, urlToLoad);
        } catch (navError) {
          console.error('[TabManager] reload: Fallback navigation also failed:', navError);
        }
      }
    }
  }

  stop(): void {
    const tab = this.getActiveTabInternal();
    tab?.view?.webContents.stop();
  }

  // Find in page - with options and result callback
  findInPage(text: string, options?: { forward?: boolean; findNext?: boolean }): void {
    const tab = this.getActiveTabInternal();
    if (tab?.view && text) {
      this.findText = text;
      
      // Set up one-time listener for find results
      const handleFoundInPage = (_event: any, result: { matches: number; activeMatchOrdinal: number; finalUpdate: boolean }) => {
        if (result.finalUpdate && this.canSendIPC()) {
          this.mainWindow.webContents.send('find-result', {
            matches: result.matches,
            activeMatchOrdinal: result.activeMatchOrdinal,
          });
        }
      };
      
      // Remove old listener and add new one
      tab.view.webContents.removeAllListeners('found-in-page');
      tab.view.webContents.on('found-in-page', handleFoundInPage);
      
      tab.view.webContents.findInPage(text, {
        forward: options?.forward ?? true,
        findNext: options?.findNext ?? false,
      });
    }
  }

  findNext(): void {
    const tab = this.getActiveTabInternal();
    if (tab?.view && this.findText) {
      this.findInPage(this.findText, { forward: true, findNext: true });
    }
  }

  findPrevious(): void {
    const tab = this.getActiveTabInternal();
    if (tab?.view && this.findText) {
      this.findInPage(this.findText, { forward: false, findNext: true });
    }
  }

  stopFind(action: 'clearSelection' | 'keepSelection' | 'activateSelection' = 'clearSelection'): void {
    const tab = this.getActiveTabInternal();
    if (tab?.view) {
      tab.view.webContents.removeAllListeners('found-in-page');
      tab.view.webContents.stopFindInPage(action);
      this.findText = '';
    }
  }

  // ============= FIND IN PAGE =============
  private findBarInterval: ReturnType<typeof setInterval> | null = null;
  private findBarTabId: string | null = null;
  private findBarHandler: ((event: Electron.Event, result: Electron.Result) => void) | null = null;

  async showFindBar(): Promise<void> {
    const tab = this.getActiveTabInternal();
    if (!tab?.view) return;
    
    this.closeFindBar();
    this.findBarTabId = tab.id;
    
    const webContents = tab.view.webContents;
    console.log('[Find] Opening');
    
    // Inject UI using Shadow DOM to prevent find-in-page from highlighting input text
    try {
      await webContents.executeJavaScript(`
(function(){
  var host = document.getElementById('_fbh_');
  if(host) { host.shadowRoot.getElementById('_fbi_').focus(); return; }
  
  host = document.createElement('div');
  host.id = '_fbh_';
  host.style.cssText = 'all:initial;position:fixed;top:0;right:0;z-index:2147483647;pointer-events:none';
  document.body.appendChild(host);
  
  var shadow = host.attachShadow({mode:'open'});
  shadow.innerHTML = \`
    <style>
      * { box-sizing: border-box; }
      #_fbc_ {
        position:fixed;top:12px;right:16px;
        display:flex;align-items:center;gap:8px;
        padding:10px 14px;
        background:rgba(26,26,30,0.98);
        border-radius:12px;
        border:1px solid rgba(255,255,255,0.1);
        box-shadow:0 8px 32px rgba(0,0,0,0.6);
        font-family:system-ui,-apple-system,sans-serif;
        pointer-events:auto;
        opacity:0;
        transform:translateY(-8px);
        animation:_fbfade_ 0.15s ease-out forwards;
      }
      @keyframes _fbfade_ {
        to { opacity:1; transform:translateY(0); }
      }
      #_fbc_.closing {
        animation:_fbout_ 0.12s ease-in forwards;
      }
      @keyframes _fbout_ {
        to { opacity:0; transform:translateY(-8px); }
      }
      input {
        width:200px;padding:8px 12px;
        font-size:14px;
        background:rgba(255,255,255,0.08);
        border:1px solid rgba(255,255,255,0.12);
        border-radius:8px;
        color:#fff;
        outline:none;
        font-family:inherit;
      }
      input:focus { border-color:rgba(255,255,255,0.25); }
      input::placeholder { color:rgba(255,255,255,0.35); }
      .info {
        font-size:12px;
        color:rgba(255,255,255,0.5);
        min-width:50px;
        text-align:center;
      }
      button {
        width:28px;height:28px;
        background:none;border:none;
        color:rgba(255,255,255,0.5);
        cursor:pointer;
        font-size:16px;
        border-radius:6px;
        display:flex;align-items:center;justify-content:center;
        transition:background 0.1s, color 0.1s;
      }
      button:hover { background:rgba(255,255,255,0.1); color:#fff; }
      button:disabled { opacity:0.3; cursor:default; }
    </style>
    <div id="_fbc_">
      <input id="_fbi_" type="text" placeholder="Find on page..." spellcheck="false" autocomplete="off">
      <span id="_fbs_" class="info"></span>
      <button id="_fbp_" type="button">▲</button>
      <button id="_fbn_" type="button">▼</button>
      <button id="_fbx_" type="button">✕</button>
    </div>
  \`;
  
  var inp = shadow.getElementById('_fbi_');
  var info = shadow.getElementById('_fbs_');
  var btnP = shadow.getElementById('_fbp_');
  var btnN = shadow.getElementById('_fbn_');
  var btnX = shadow.getElementById('_fbx_');
  var container = shadow.getElementById('_fbc_');
  
  window._fb_ = { q: [], m: 0, a: 0 };
  
  var debounce;
  inp.addEventListener('input', function() {
    clearTimeout(debounce);
    debounce = setTimeout(function() {
      window._fb_.q.push({ c: 's', t: inp.value });
    }, 120);
  });
  
  inp.addEventListener('keydown', function(e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      window._fb_.q.push({ c: e.shiftKey ? 'p' : 'n', t: inp.value });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      window._fb_.q.push({ c: 'x' });
    }
  });
  
  btnP.addEventListener('mousedown', function(e) { e.preventDefault(); });
  btnN.addEventListener('mousedown', function(e) { e.preventDefault(); });
  btnX.addEventListener('mousedown', function(e) { e.preventDefault(); });
  
  btnP.addEventListener('click', function() { window._fb_.q.push({ c: 'p', t: inp.value }); });
  btnN.addEventListener('click', function() { window._fb_.q.push({ c: 'n', t: inp.value }); });
  btnX.addEventListener('click', function() { window._fb_.q.push({ c: 'x' }); });
  
  // Update function called from main process
  window._fb_.update = function(matches, active) {
    window._fb_.m = matches;
    window._fb_.a = active;
    if (matches > 0) {
      info.textContent = active + '/' + matches;
      info.style.color = 'rgba(255,255,255,0.5)';
    } else if (inp.value) {
      info.textContent = 'No match';
      info.style.color = '#ef4444';
    } else {
      info.textContent = '';
    }
    btnP.disabled = btnN.disabled = matches <= 1;
  };
  
  window._fb_.close = function() {
    container.classList.add('closing');
    setTimeout(function() { host.remove(); delete window._fb_; }, 120);
  };
  
  setTimeout(function() { inp.focus(); }, 50);
})();
      `);
    } catch (e) {
      console.log('[Find] Inject failed:', e);
      return;
    }
    
    // Setup found-in-page handler
    this.findBarHandler = (_, result) => {
      if (!result.finalUpdate) return;
      const t = this.tabs.get(this.findBarTabId || '');
      if (t?.view && !t.view.webContents.isDestroyed()) {
        t.view.webContents.executeJavaScript(
          `if(window._fb_&&window._fb_.update)window._fb_.update(${result.matches},${result.activeMatchOrdinal});`
        ).catch(() => {});
      }
    };
    webContents.on('found-in-page', this.findBarHandler);
    
    // Polling - less frequent for better performance
    let lastSearch = '';
    let searched = false;
    this.findBarInterval = setInterval(async () => {
      const t = this.tabs.get(this.findBarTabId || '');
      if (!t?.view || t.view.webContents.isDestroyed()) {
        this.closeFindBar();
        return;
      }
      const wc = t.view.webContents;
      try {
        const cmds = await wc.executeJavaScript(`(function(){if(!window._fb_)return null;var q=window._fb_.q;window._fb_.q=[];return q;})()`);
        if (cmds === null) { this.closeFindBar(); return; }
        
        for (const cmd of cmds) {
          if (cmd.c === 'x') {
            this.closeFindBar();
            return;
          }
          if (cmd.c === 's') {
            if (cmd.t) {
              lastSearch = cmd.t;
              searched = true;
              wc.findInPage(cmd.t);
            } else {
              wc.stopFindInPage('clearSelection');
              searched = false;
              lastSearch = '';
              wc.executeJavaScript(`if(window._fb_&&window._fb_.update)window._fb_.update(0,0);`).catch(() => {});
            }
          }
          if (cmd.c === 'n' && cmd.t) {
            if (searched && cmd.t === lastSearch) {
              wc.findInPage(cmd.t, { forward: true, findNext: true });
            } else {
              lastSearch = cmd.t;
              searched = true;
              wc.findInPage(cmd.t);
            }
          }
          if (cmd.c === 'p' && cmd.t) {
            if (searched && cmd.t === lastSearch) {
              wc.findInPage(cmd.t, { forward: false, findNext: true });
            } else {
              lastSearch = cmd.t;
              searched = true;
              wc.findInPage(cmd.t);
            }
          }
        }
      } catch (e) {
        this.closeFindBar();
      }
    }, 200); // Slower polling = better performance
    
    console.log('[Find] Ready');
  }

  private closeFindBar(): void {
    if (this.findBarInterval) {
      clearInterval(this.findBarInterval);
      this.findBarInterval = null;
    }
    const t = this.tabs.get(this.findBarTabId || '');
    if (t?.view && !t.view.webContents.isDestroyed()) {
      const wc = t.view.webContents;
      wc.stopFindInPage('clearSelection');
      if (this.findBarHandler) {
        wc.removeListener('found-in-page', this.findBarHandler);
      }
      // Trigger fade out animation then remove
      wc.executeJavaScript(`if(window._fb_&&window._fb_.close)window._fb_.close();`).catch(() => {});
    }
    this.findBarTabId = null;
    this.findBarHandler = null;
  }

  hideFindBar(): void {
    this.closeFindBar();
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

  // Note: We check each view's actual bounds rather than using a global cache
  // because each view needs its own bounds set when switched to

  private updateViewBounds(tab: Tab, force: boolean = false): void {
    if (!tab.view) return;

    // Check if window is valid
    if (this.mainWindow.isDestroyed()) return;

    const bounds = this.mainWindow.getContentBounds();
    
    // Validate bounds to prevent invalid dimensions
    // Account for both left sidebar and right sidebar (boost panel)
    const width = Math.max(1, bounds.width - this.sidebarWidth - this.rightSidebarWidth);
    const height = Math.max(1, bounds.height - this.topBarHeight);
    
    const newBounds = {
      x: this.sidebarWidth,
      y: this.topBarHeight,
      width,
      height,
    };
    
    console.log(`[TabManager] updateViewBounds: window=${bounds.width}x${bounds.height}, leftSidebar=${this.sidebarWidth}, rightSidebar=${this.rightSidebarWidth}, topBar=${this.topBarHeight}, force=${force}`);
    console.log(`[TabManager] Calculated view bounds: x=${newBounds.x}, y=${newBounds.y}, w=${newBounds.width}, h=${newBounds.height}`);
    
    // Get the current bounds of THIS specific view to check if update is needed
    // (Don't use global lastBounds cache - it causes issues with new views)
    const currentViewBounds = tab.view.getBounds();
    
    console.log(`[TabManager] Current view bounds: x=${currentViewBounds.x}, y=${currentViewBounds.y}, w=${currentViewBounds.width}, h=${currentViewBounds.height}`);
    
    // Skip only if THIS view already has the correct bounds (unless force is true)
    if (!force) {
      const boundsMatch = currentViewBounds.x === newBounds.x &&
          currentViewBounds.y === newBounds.y &&
          currentViewBounds.width === newBounds.width &&
          currentViewBounds.height === newBounds.height;
          
      if (boundsMatch) {
        console.log(`[TabManager] Bounds already match, skipping update`);
        return;
      }
    }
    
    // Web content starts after sidebar, no gap
    console.log(`[TabManager] Setting new bounds: x=${newBounds.x}, y=${newBounds.y}, w=${newBounds.width}, h=${newBounds.height}`);
    tab.view.setBounds(newBounds);
    
    // NOTE: We don't use setAutoResize at all. Calling setBounds() clears
    // auto-resize settings in Electron, so we rely entirely on manual setBounds
    // calls from resize/resized events for reliable behavior.
  }

  updateAllViewBounds(force: boolean = false): void {
    const activeTab = this.getActiveTabInternal();
    if (activeTab) {
      this.updateViewBounds(activeTab, force);
    }
  }
  
  // Force update bounds - always sets bounds even if they appear unchanged
  forceUpdateAllViewBounds(): void {
    this.updateAllViewBounds(true);
  }

  // Hide BrowserView so modals can appear on top
  hideWebContent(): void {
    this.webContentBlocked = true; // Block any future addBrowserView calls
    // Remove ALL BrowserViews to ensure nothing blocks UI interactions
    const views = this.mainWindow.getBrowserViews();
    console.log(`[TabManager] hideWebContent - removing ${views.length} views, blocking future adds`);
    for (const view of views) {
      this.mainWindow.removeBrowserView(view);
    }
  }

  // Show BrowserView again after modal closes
  showWebContent(): void {
    this.webContentBlocked = false; // Allow BrowserView to be added again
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
    if (this.mainWindow.isDestroyed()) return;

    // Use getContentBounds for consistency with updateViewBounds
    const bounds = this.mainWindow.getContentBounds();
    const newTopY = this.topBarHeight + extraTopSpace;
    
    console.log(`[TabManager] pushDownWebContent - adding ${extraTopSpace}px space at top`);
    
    const width = Math.max(1, bounds.width - this.sidebarWidth - this.rightSidebarWidth);
    const height = Math.max(1, bounds.height - newTopY);
    
    activeTab.view.setBounds({
      x: this.sidebarWidth,
      y: newTopY,
      width,
      height,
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

        // CRITICAL: Add scoped styles that override ALL boost CSS
        var styleEl = document.createElement('style');
        var colorCSS = ${colorsJson}.map(function(c, i) {
          return '#lockin-color-picker button:nth-child(' + (i+1) + ') { background: ' + c + ' !important; background-color: ' + c + ' !important; }';
        }).join(' ');
        
        styleEl.textContent = '#lockin-create-album-modal { position: fixed !important; inset: 0 !important; z-index: 999999 !important; display: flex !important; align-items: center !important; justify-content: center !important; font-family: -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif !important; }' +
          '#lockin-create-album-modal .lockin-album-box { background: linear-gradient(145deg, rgba(30,30,42,0.98) 0%, rgba(18,18,26,0.98) 100%) !important; backdrop-filter: blur(20px) !important; -webkit-backdrop-filter: blur(20px) !important; border: 1px solid rgba(255,255,255,0.08) !important; border-radius: 20px !important; padding: 28px !important; width: 340px !important; box-shadow: 0 30px 70px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.05) inset !important; }' +
          '#lockin-create-album-modal h3 { margin: 0 0 20px !important; color: white !important; font-size: 20px !important; font-weight: 600 !important; background: transparent !important; }' +
          '#lockin-create-album-modal input { width: 100% !important; padding: 14px 16px !important; background: rgba(255,255,255,0.05) !important; border: 1px solid rgba(255,255,255,0.1) !important; border-radius: 12px !important; color: white !important; font-size: 14px !important; outline: none !important; box-sizing: border-box !important; margin-bottom: 20px !important; }' +
          '#lockin-color-picker { display: flex !important; flex-wrap: wrap !important; gap: 10px !important; background: transparent !important; }' +
          '#lockin-color-picker button { width: 28px !important; height: 28px !important; border-radius: 50% !important; border: 2px solid transparent !important; cursor: pointer !important; transition: transform 0.15s ease !important; }' +
          colorCSS +
          '#lockin-create-album-modal [data-lockin-btn="cancel"] { flex: 1 !important; padding: 12px !important; background: transparent !important; border: none !important; color: rgba(255,255,255,0.6) !important; font-size: 14px !important; cursor: pointer !important; border-radius: 12px !important; }' +
          '#lockin-create-album-modal [data-lockin-btn="create"] { flex: 1 !important; padding: 12px !important; background: #6366f1 !important; border: none !important; color: white !important; font-size: 14px !important; font-weight: 500 !important; cursor: pointer !important; border-radius: 12px !important; }';
        modal.appendChild(styleEl);

        // Create inner box with slide up animation
        var box = document.createElement('div');
        box.className = 'lockin-album-box';
        box.style.cssText = 'background:linear-gradient(145deg,rgba(30,30,42,0.98) 0%,rgba(18,18,26,0.98) 100%) !important;backdrop-filter:blur(20px) !important;-webkit-backdrop-filter:blur(20px) !important;border:1px solid rgba(255,255,255,0.08) !important;border-radius:20px !important;padding:28px !important;width:340px !important;box-shadow:0 30px 70px rgba(0,0,0,0.5),0 0 0 1px rgba(255,255,255,0.05) inset !important;opacity:0;transform:translateY(20px) scale(0.95);transition:opacity 0.25s ease,transform 0.25s ease !important;';
        box.onclick = function(e) { e.stopPropagation(); };

        // Title
        var title = document.createElement('h3');
        title.textContent = 'Create Album';
        title.style.cssText = 'margin:0 0 20px !important;color:white !important;font-size:20px !important;font-weight:600 !important;letter-spacing:-0.3px !important;background:transparent !important;';
        box.appendChild(title);

        // Input
        var input = document.createElement('input');
        input.type = 'text';
        input.id = 'lockin-album-name-input';
        input.placeholder = 'Album name...';
        input.style.cssText = 'width:100% !important;padding:14px 16px !important;background:rgba(255,255,255,0.05) !important;border:1px solid rgba(255,255,255,0.1) !important;border-radius:12px !important;color:white !important;font-size:14px !important;outline:none !important;box-sizing:border-box !important;margin-bottom:20px !important;transition:border-color 0.15s ease,box-shadow 0.15s ease !important;';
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
        colorSection.style.cssText = 'margin-bottom:24px !important;background:transparent !important;';

        var colorLabel = document.createElement('div');
        colorLabel.style.cssText = 'color:rgba(255,255,255,0.5) !important;font-size:12px !important;margin-bottom:12px !important;display:flex !important;align-items:center !important;gap:6px !important;background:transparent !important;';
        colorLabel.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.555C21.965 6.012 17.461 2 12 2z"/></svg> Choose color';
        colorSection.appendChild(colorLabel);

        var colorPicker = document.createElement('div');
        colorPicker.id = 'lockin-color-picker';
        colorPicker.style.cssText = 'display:flex !important;flex-wrap:wrap !important;gap:10px !important;background:transparent !important;';

        var colors = ${colorsJson};
        for (var i = 0; i < colors.length; i++) {
          (function(color) {
            var btn = document.createElement('button');
            btn.setAttribute('data-color', color);
            btn.setAttribute('data-lockin-color-btn', 'true');
            // Use setProperty for !important to work properly
            btn.style.setProperty('width', '28px', 'important');
            btn.style.setProperty('height', '28px', 'important');
            btn.style.setProperty('min-width', '28px', 'important');
            btn.style.setProperty('min-height', '28px', 'important');
            btn.style.setProperty('border-radius', '50%', 'important');
            btn.style.setProperty('border', '2px solid transparent', 'important');
            btn.style.setProperty('background', color, 'important');
            btn.style.setProperty('background-color', color, 'important');
            btn.style.setProperty('cursor', 'pointer', 'important');
            btn.style.setProperty('transition', 'transform 0.15s ease', 'important');
            btn.style.setProperty('display', 'inline-block', 'important');
            btn.style.setProperty('padding', '0', 'important');
            btn.style.setProperty('margin', '0', 'important');
            btn.style.setProperty('box-sizing', 'border-box', 'important');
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
        btnRow.style.cssText = 'display:flex !important;gap:12px !important;background:transparent !important;';

        var cancelBtn = document.createElement('button');
        cancelBtn.textContent = 'Cancel';
        cancelBtn.setAttribute('data-lockin-btn', 'cancel');
        cancelBtn.style.cssText = 'flex:1 !important;padding:12px !important;background:transparent !important;border:none !important;color:rgba(255,255,255,0.6) !important;font-size:14px !important;cursor:pointer !important;border-radius:12px !important;transition:all 0.15s ease !important;';
        cancelBtn.onmouseover = function() { this.style.setProperty('color', 'white', 'important'); this.style.setProperty('background', 'rgba(255,255,255,0.05)', 'important'); };
        cancelBtn.onmouseout = function() { this.style.setProperty('color', 'rgba(255,255,255,0.6)', 'important'); this.style.setProperty('background', 'transparent', 'important'); };
        cancelBtn.onclick = function() { window.__lockinCloseCreateAlbum(); };
        btnRow.appendChild(cancelBtn);

        var createBtn = document.createElement('button');
        createBtn.textContent = 'Create';
        createBtn.setAttribute('data-lockin-btn', 'create');
        createBtn.style.cssText = 'flex:1 !important;padding:12px !important;background:#6366f1 !important;border:none !important;color:white !important;font-size:14px !important;font-weight:500 !important;cursor:pointer !important;border-radius:12px !important;transition:all 0.15s ease !important;';
        createBtn.onmouseover = function() { this.style.setProperty('background', '#5558e3', 'important'); };
        createBtn.onmouseout = function() { this.style.setProperty('background', '#6366f1', 'important'); };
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

    console.log('[TabManager] Injecting context menu with', options.items.length, 'items');
    
    // Filter out empty label items (header items with no action)
    const validItems = options.items.filter(item => item.label && (item.action || item.label === '---'));
    console.log('[TabManager] Valid menu items:', validItems.map(i => i.label).join(' | '));
    
    const itemsJson = JSON.stringify(validItems);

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
        menu.style.cssText = 'position:fixed;right:16px;top:16px;background:linear-gradient(135deg,rgba(26,26,36,0.98) 0%,rgba(13,13,18,0.98) 100%);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:6px;min-width:200px;max-height:calc(100vh - 100px);overflow-y:auto;box-shadow:0 20px 60px rgba(0,0,0,0.4),0 0 0 1px rgba(255,255,255,0.05) inset;z-index:999999;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;opacity:0;transform:translateX(10px);transition:opacity 0.15s ease,transform 0.15s ease;';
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

  // Track last synced state to avoid redundant sync calls
  private lastSyncedState: Map<string, { url: string; title: string }> = new Map();

  // Safe check if we can send IPC messages
  private canSendIPC(): boolean {
    try {
      return this.mainWindow && 
             !this.mainWindow.isDestroyed() && 
             this.mainWindow.webContents && 
             !this.mainWindow.webContents.isDestroyed();
    } catch {
      return false;
    }
  }

  private notifyTabUpdate(tab: Tab): void {
    // Safety check - prevent "Object has been destroyed" error
    if (!this.canSendIPC()) {
      return;
    }
    
    // Optimization: Batch multiple rapid tab updates (e.g., title + favicon + loading state)
    // This reduces IPC overhead by ~60-80% during page loads
    this.pendingTabUpdates.set(tab.id, tab);
    
    if (this.tabUpdateDebounceTimer) {
      return; // Already scheduled
    }
    
    // Flush updates after 16ms (one animation frame) - imperceptible delay
    this.tabUpdateDebounceTimer = setTimeout(() => {
      this.tabUpdateDebounceTimer = null;
      this.flushPendingTabUpdates();
    }, 16);
  }
  
  private flushPendingTabUpdates(): void {
    if (!this.canSendIPC() || this.pendingTabUpdates.size === 0) {
      this.pendingTabUpdates.clear();
      return;
    }
    
    try {
      // Send all pending updates
      for (const [, tab] of this.pendingTabUpdates) {
        this.mainWindow.webContents.send('tab-updated', {
          ...tab,
          view: null,
        });
        
        // Sync URL/title changes to cloud
        if (this.onTabSyncCallback && tab.url && !tab.url.startsWith('lockin://')) {
          const lastState = this.lastSyncedState.get(tab.id);
          const hasUrlChanged = lastState?.url !== tab.url;
          const hasTitleChanged = lastState?.title !== tab.title;
          
          if (hasUrlChanged || hasTitleChanged) {
            this.lastSyncedState.set(tab.id, { url: tab.url, title: tab.title });
            const { view: _, ...tabWithoutView } = tab;
            this.onTabSyncCallback('updated', tabWithoutView);
          }
        }
      }
      this.pendingTabUpdates.clear();
    } catch (error) {
      // Silently ignore - window/tab is likely being destroyed
      this.pendingTabUpdates.clear();
    }
  }

  // Throttle active tab change notifications during rapid switching
  private activeTabChangedDebounceTimer: NodeJS.Timeout | null = null;
  private pendingActiveTabChange: Tab | null = null;
  
  private notifyActiveTabChanged(tab: Tab): void {
    // Safety check - prevent "Object has been destroyed" error
    if (!this.canSendIPC()) {
      return;
    }
    
    // Throttle rapid active tab changes (50ms)
    this.pendingActiveTabChange = tab;
    
    if (this.activeTabChangedDebounceTimer) {
      // Already have a pending notification, it will use the latest tab
      return;
    }
    
    this.activeTabChangedDebounceTimer = setTimeout(() => {
      this.activeTabChangedDebounceTimer = null;
      const pendingTab = this.pendingActiveTabChange;
      this.pendingActiveTabChange = null;
      
      if (!pendingTab || !this.canSendIPC()) return;
      
      try {
        this.mainWindow.webContents.send('active-tab-changed', {
          ...pendingTab,
          view: null,
        });
      } catch (error) {
        // Silently ignore - window/tab is likely being destroyed
      }
    }, 50); // 50ms throttle for rapid switching
  }
  
  private notifyTabsChanged(): void {
    // Safety check - prevent "Object has been destroyed" error
    if (!this.canSendIPC()) {
      return;
    }
    
    // Optimization: Debounce tabs-changed events (e.g., rapid tab reordering)
    if (this.tabsChangedDebounceTimer) {
      clearTimeout(this.tabsChangedDebounceTimer);
    }
    
    this.tabsChangedDebounceTimer = setTimeout(() => {
      this.tabsChangedDebounceTimer = null;
      if (!this.canSendIPC()) return;
      
      try {
        this.mainWindow.webContents.send('tabs-changed', this.getTabs());
      } catch (error) {
        // Silently ignore
      }
    }, 16); // One animation frame
  }
}

