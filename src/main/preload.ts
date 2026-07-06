import { contextBridge, ipcRenderer } from 'electron';

// Debug: Log when preload is loaded
console.log('[Preload] Loading preload.ts - followUp APIs should be available');

contextBridge.exposeInMainWorld('lockin', {
  // Window controls
  minimize: () => ipcRenderer.send('window-minimize'),
  maximize: () => ipcRenderer.send('window-maximize'),
  close: () => ipcRenderer.send('window-close'),
  isFullscreen: () => ipcRenderer.invoke('is-fullscreen'),
  onFullscreenChange: (callback: (isFullscreen: boolean) => void) => {
    const listener = (_: any, isFullscreen: boolean) => callback(isFullscreen);
    ipcRenderer.on('fullscreen-changed', listener);
    return () => ipcRenderer.removeListener('fullscreen-changed', listener);
  },
  
  // Multi-window management
  createNewWindow: (options?: { 
    url?: string; 
    inheritSession?: boolean;
    newSession?: { goal: string; context?: string };
    isBreakout?: boolean; // When true, marks window as a detached tab window
  }) => ipcRenderer.invoke('create-new-window', options),
  getWindows: () => ipcRenderer.invoke('get-windows'),
  getAllWindows: () => ipcRenderer.invoke('get-all-windows'),
  minimizeWindow: (windowId: number) => ipcRenderer.send('minimize-window', windowId),
  restoreWindow: (windowId: number) => ipcRenderer.send('restore-window', windowId),
  focusWindow: (windowId: number) => ipcRenderer.send('focus-window', windowId),
  closeWindow: (windowId: number) => ipcRenderer.send('close-window', windowId),
  closeOtherWindow: (windowId: number) => ipcRenderer.send('close-other-window', windowId),
  onWindowsListUpdated: (callback: (windows: any[]) => void) => {
    const listener = (_: any, windows: any[]) => callback(windows);
    ipcRenderer.on('windows-list-updated', listener);
    return () => ipcRenderer.removeListener('windows-list-updated', listener);
  },
  onWindowSessionSet: (callback: (session: any) => void) => {
    const listener = (_: any, session: any) => callback(session);
    ipcRenderer.on('window-session-set', listener);
    return () => ipcRenderer.removeListener('window-session-set', listener);
  },
  detachTab: (tabData: { url: string; title: string }) => ipcRenderer.invoke('detach-tab', tabData),
  reorderTabs: (tabIds: string[]) => ipcRenderer.send('reorder-tabs', tabIds),
  onWindowsChanged: (callback: (windows: any[]) => void) => {
    const handler = (_: any, windows: any[]) => callback(windows);
    ipcRenderer.on('windows-changed', handler);
    return () => ipcRenderer.removeListener('windows-changed', handler);
  },
  onOpenUrl: (callback: (url: string) => void) => {
    const handler = (_: any, url: string) => callback(url);
    ipcRenderer.on('open-url', handler);
    return () => ipcRenderer.removeListener('open-url', handler);
  },
  onNavigateToUrl: (callback: (url: string) => void) => {
    const handler = (_: any, url: string) => callback(url);
    ipcRenderer.on('navigate-to-url', handler);
    return () => ipcRenderer.removeListener('navigate-to-url', handler);
  },

  // Tab management
  createTab: (url?: string, syncedTabId?: string, afterTabId?: string) => ipcRenderer.invoke('create-tab', url, syncedTabId, afterTabId),
  closeTab: (tabId: string) => ipcRenderer.invoke('close-tab', tabId),
  switchTab: (tabId: string) => ipcRenderer.invoke('switch-tab', tabId),
  getTabs: () => ipcRenderer.invoke('get-tabs'),
  getActiveTab: () => ipcRenderer.invoke('get-active-tab'),
  updateTabBounds: (data: { sidebarWidth: number; topBarHeight: number }) => 
    ipcRenderer.send('update-tab-bounds', data),
  
  // Hide/show web content (for modals)
  hideWebContent: () => ipcRenderer.send('hide-web-content'),
  showWebContent: () => ipcRenderer.send('show-web-content'),
  
  // Push down/restore web content (overlay without hiding)
  pushDownWebContent: (extraTopSpace: number) => ipcRenderer.send('push-down-web-content', extraTopSpace),
  restoreWebContentPosition: () => ipcRenderer.send('restore-web-content-position'),
  
  // Inject overlay modals into BrowserView (appears on top without hiding)
  injectCreateAlbumModal: (colors: string[]) => ipcRenderer.send('inject-create-album-modal', colors),
  removeOverlayModal: (modalId: string) => ipcRenderer.send('remove-overlay-modal', modalId),
  
  // Listen for album creation from injected modal
  onAlbumCreatedFromOverlay: (callback: (data: { name: string; color: string }) => void) => {
    const handler = (_: any, data: { name: string; color: string }) => callback(data);
    ipcRenderer.on('album-created-from-overlay', handler);
    return () => ipcRenderer.removeListener('album-created-from-overlay', handler);
  },
  
  // Inject context menu into BrowserView
  injectContextMenu: (options: { x: number; y: number; items: Array<{ label: string; action: string; icon?: string }> }) => 
    ipcRenderer.send('inject-context-menu', options),
  closeInjectedContextMenu: () => ipcRenderer.send('close-injected-context-menu'),
  
  // Listen for context menu action
  onContextMenuAction: (callback: (action: string) => void) => {
    const handler = (_: any, action: string) => callback(action);
    ipcRenderer.on('context-menu-action', handler);
    return () => ipcRenderer.removeListener('context-menu-action', handler);
  },

  // Navigation
  navigate: (url: string) => ipcRenderer.send('navigate', url),
  goBack: () => ipcRenderer.send('go-back'),
  goForward: () => ipcRenderer.send('go-forward'),
  refresh: () => ipcRenderer.send('refresh'),
  stop: () => ipcRenderer.send('stop'),

  // Find in page - injected find bar that appears inside the webpage
  showFindBar: () => ipcRenderer.send('show-find-bar'),
  hideFindBar: () => ipcRenderer.send('hide-find-bar'),
  
  // Find in page functions (used by injected find bar)
  findInPage: (text: string, options?: { forward?: boolean; findNext?: boolean }) => 
    ipcRenderer.send('find-in-page', text, options),
  findNext: () => ipcRenderer.send('find-next'),
  findPrevious: () => ipcRenderer.send('find-previous'),
  stopFind: (action?: 'clearSelection' | 'keepSelection' | 'activateSelection') => 
    ipcRenderer.send('stop-find', action),
  onFindResult: (callback: (event: any, result: { matches: number; activeMatchOrdinal: number }) => void) => {
    ipcRenderer.on('find-result', callback);
    return () => ipcRenderer.removeListener('find-result', callback);
  },

  // Zoom
  zoomIn: () => ipcRenderer.send('zoom-in'),
  zoomOut: () => ipcRenderer.send('zoom-out'),
  zoomReset: () => ipcRenderer.send('zoom-reset'),
  getZoom: () => ipcRenderer.invoke('get-zoom'),

  // Sidebar - MUST be invoke (synchronous) to set sidebarTransitioning BEFORE update-tab-bounds fires
  toggleSidebar: (expanded: boolean) => ipcRenderer.invoke('sidebar-toggle', expanded),
  
  // Listen for sidebar width updates from main process animation
  onSidebarWidthUpdate: (callback: (width: number) => void) => {
    const handler = (_event: any, width: number) => callback(width);
    ipcRenderer.on('sidebar-width-update', handler);
    return () => ipcRenderer.removeListener('sidebar-width-update', handler);
  },

  // Session management
  createSession: (data: { goal: string; context: string; files?: string[]; targetDuration?: number }) => 
    ipcRenderer.invoke('create-session', data),
  endSession: (sessionId: string) => ipcRenderer.invoke('end-session', sessionId),
  getSessions: () => ipcRenderer.invoke('get-sessions'),
  getCurrentSession: () => ipcRenderer.invoke('get-current-session'),
  getSessionStats: (sessionId: string) => ipcRenderer.invoke('get-session-stats', sessionId),
  getSessionDetails: (sessionId: string) => ipcRenderer.invoke('get-session-details', sessionId),
  getFocusScore: (sessionId: string) => ipcRenderer.invoke('get-focus-score', sessionId),
  getLiveStats: (sessionId: string) => ipcRenderer.invoke('get-live-stats', sessionId),
  
  // Enhanced session controls
  pauseSession: () => ipcRenderer.invoke('pause-session'),
  resumeSession: () => ipcRenderer.invoke('resume-session'),
  isSessionPaused: () => ipcRenderer.invoke('is-session-paused'),
  setBreakReminders: (enabled: boolean) => ipcRenderer.invoke('set-break-reminders', enabled),
  getActiveSessionTime: (sessionId: string) => ipcRenderer.invoke('get-active-session-time', sessionId),
  
  // Session change listeners (for multi-window sync)
  onSessionStarted: (callback: (session: any) => void) => {
    const listener = (_: any, session: any) => callback(session);
    ipcRenderer.on('session-started', listener);
    return () => ipcRenderer.removeListener('session-started', listener);
  },
  onSessionEnded: (callback: (data: { sessionId: string; summary: any }) => void) => {
    const listener = (_: any, data: any) => callback(data);
    ipcRenderer.on('session-ended', listener);
    return () => ipcRenderer.removeListener('session-ended', listener);
  },
  onSessionPaused: (callback: (sessionId: string) => void) => {
    const listener = (_: any, sessionId: string) => callback(sessionId);
    ipcRenderer.on('session-paused', listener);
    return () => ipcRenderer.removeListener('session-paused', listener);
  },
  onSessionResumed: (callback: (sessionId: string) => void) => {
    const listener = (_: any, sessionId: string) => callback(sessionId);
    ipcRenderer.on('session-resumed', listener);
    return () => ipcRenderer.removeListener('session-resumed', listener);
  },
  onSessionRecovered: (callback: (session: any) => void) => {
    const listener = (_: any, session: any) => callback(session);
    ipcRenderer.on('session-recovered', listener);
    return () => ipcRenderer.removeListener('session-recovered', listener);
  },
  onBreakReminder: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('break-reminder', listener);
    return () => ipcRenderer.removeListener('break-reminder', listener);
  },
  onSessionsUpdated: (callback: (sessions: any[]) => void) => {
    const listener = (_: any, sessions: any[]) => callback(sessions);
    ipcRenderer.on('sessions-updated', listener);
    return () => ipcRenderer.removeListener('sessions-updated', listener);
  },

  // Focus Lock
  focusLockGetRunningApps: () => ipcRenderer.invoke('focus-lock-get-running-apps'),
  focusLockActivate: (data: { sessionId: string; allowedApps: string[] }) => 
    ipcRenderer.invoke('focus-lock-activate', data),
  focusLockDeactivate: (force?: boolean) => ipcRenderer.invoke('focus-lock-deactivate', force),
  focusLockForceUnlock: () => ipcRenderer.invoke('focus-lock-force-unlock'),
  focusLockGetState: () => ipcRenderer.invoke('focus-lock-get-state'),
  focusLockIsLocked: () => ipcRenderer.invoke('focus-lock-is-locked'),
  onFocusLockStateChanged: (callback: (state: any) => void) => {
    const listener = (_: any, state: any) => callback(state);
    ipcRenderer.on('focus-lock-state-changed', listener);
    return () => ipcRenderer.removeListener('focus-lock-state-changed', listener);
  },
  onFocusLockViolation: (callback: (data: { app: string; message: string }) => void) => {
    const listener = (_: any, data: any) => callback(data);
    ipcRenderer.on('focus-lock-violation', listener);
    return () => ipcRenderer.removeListener('focus-lock-violation', listener);
  },
  onFocusLockDeactivatedByMobile: (callback: (data: { deviceId: string }) => void) => {
    const listener = (_: any, data: any) => callback(data);
    ipcRenderer.on('focus-lock-deactivated-by-mobile', listener);
    return () => ipcRenderer.removeListener('focus-lock-deactivated-by-mobile', listener);
  },
  sendFocusLockToMobile: (settings: {
    enabled: boolean;
    allowedUrls?: string[];
    allowedDomains: string[];
    allowedApps?: string[];
    sessionId: string;
    strictMode?: boolean;
    durationMinutes?: number | null;
    sessionGoal?: string;
  }) => ipcRenderer.invoke('send-focus-lock-to-mobile', settings),
  
  // Mobile Apps Detection
  getMobileInstalledApps: () => ipcRenderer.invoke('get-mobile-installed-apps'),
  requestMobileAppsRefresh: () => ipcRenderer.invoke('request-mobile-apps-refresh'),
  onMobileAppsUpdated: (callback: (apps: any[]) => void) => {
    const listener = (_: any, apps: any) => callback(apps);
    ipcRenderer.on('mobile-apps-updated', listener);
    return () => ipcRenderer.removeListener('mobile-apps-updated', listener);
  },

  // Bookmarks
  addBookmark: (data: { url: string; title: string; folder?: string }) => 
    ipcRenderer.invoke('add-bookmark', data),
  getBookmarks: () => ipcRenderer.invoke('get-bookmarks'),
  deleteBookmark: (id: string) => ipcRenderer.invoke('delete-bookmark', id),
  removeBookmark: (url: string) => ipcRenderer.invoke('remove-bookmark-by-url', url),
  getBookmarkFolders: () => ipcRenderer.invoke('get-bookmark-folders'),
  createBookmarkFolder: (name: string) => ipcRenderer.invoke('create-bookmark-folder', name),

  // Albums
  getAlbums: () => ipcRenderer.invoke('get-albums'),
  createAlbum: (data: { name: string; type: string; customPrompt?: string }) => 
    ipcRenderer.invoke('create-album', data),
  getAlbum: (id: string) => ipcRenderer.invoke('get-album', id),
  updateAlbum: (id: string, updates: any) => ipcRenderer.invoke('update-album', id, updates),
  deleteAlbum: (id: string) => ipcRenderer.invoke('delete-album', id),
  addAlbumItem: (data: { albumId: string; text: string; sourceUrl: string; sourceTitle: string }) => 
    ipcRenderer.invoke('add-album-item', data),
  getAlbumItems: (albumId: string) => ipcRenderer.invoke('get-album-items', albumId),
  toggleAlbumItem: (itemId: string) => ipcRenderer.invoke('toggle-album-item', itemId),
  deleteAlbumItem: (itemId: string) => ipcRenderer.invoke('delete-album-item', itemId),
  searchAlbumItems: (query: string) => ipcRenderer.invoke('search-album-items', query),
  getAlbumPresets: () => ipcRenderer.invoke('get-album-presets'),
  onShowCreateAlbum: (callback: (data: { selectedText: string }) => void) => {
    ipcRenderer.on('show-create-album', (_, data) => callback(data));
  },
  onShowAlbumPicker: (callback: (data: { selectedText: string; sourceUrl: string; sourceTitle: string; openCreateModal?: boolean; targetAlbumId?: string }) => void) => {
    ipcRenderer.on('show-album-picker', (_, data) => callback(data));
    return () => ipcRenderer.removeAllListeners('show-album-picker');
  },
  onAlbumItemAdded: (callback: (data: { albumId: string; albumName: string }) => void) => {
    ipcRenderer.on('album-item-added', (_, data) => callback(data));
    return () => ipcRenderer.removeAllListeners('album-item-added');
  },

  // Tab Albums (tab grouping/folders)
  getTabAlbums: () => ipcRenderer.invoke('get-tab-albums'),
  createTabAlbum: (data: { name: string; color?: string; createdBy?: 'user' | 'ai'; aiCategory?: string }) => 
    ipcRenderer.invoke('create-tab-album', data),
  getTabAlbum: (id: string) => ipcRenderer.invoke('get-tab-album', id),
  updateTabAlbum: (id: string, updates: any) => ipcRenderer.invoke('update-tab-album', id, updates),
  toggleTabAlbumExpansion: (id: string) => ipcRenderer.invoke('toggle-tab-album-expansion', id),
  deleteTabAlbum: (id: string) => ipcRenderer.invoke('delete-tab-album', id),
  addTabToAlbum: (albumId: string, tabId: string) => ipcRenderer.invoke('add-tab-to-album', albumId, tabId),
  removeTabFromAlbum: (tabId: string) => ipcRenderer.invoke('remove-tab-from-album', tabId),
  getAlbumForTab: (tabId: string) => ipcRenderer.invoke('get-album-for-tab', tabId),
  getUnalbumizedTabIds: () => ipcRenderer.invoke('get-unalbumized-tab-ids'),
  onTabAlbumsChanged: (callback: (albums: any[]) => void) => {
    const handler = (_: any, albums: any[]) => callback(albums);
    ipcRenderer.on('tab-albums-changed', handler);
    return () => ipcRenderer.removeListener('tab-albums-changed', handler);
  },
  
  // AI Research History
  saveResearchHistory: (data: { 
    query: string; 
    refinedQuery: string | null; 
    summary: string; 
    totalResults: number; 
    albumsCreated: string[]; 
    chatHistory: any[] 
  }) => ipcRenderer.invoke('save-research-history', data),
  getResearchHistory: (limit?: number) => ipcRenderer.invoke('get-research-history', limit),
  getResearch: (id: string) => ipcRenderer.invoke('get-research', id),

  // YouTube AI Filtering
  filterYouTubeVideos: (videos: Array<{ title: string; channel: string }>, sessionGoal: string) => 
    ipcRenderer.invoke('filter-youtube-videos', videos, sessionGoal),

  // Extensions (Built-in)
  getExtensions: () => ipcRenderer.invoke('get-extensions'),
  getExtension: (id: string) => ipcRenderer.invoke('get-extension', id),
  toggleExtension: (id: string) => ipcRenderer.invoke('toggle-extension', id),
  updateExtensionConfig: (id: string, config: Record<string, any>) => 
    ipcRenderer.invoke('update-extension-config', id, config),
  addUserExtension: (data: { name: string; description: string; code: string; matchPatterns?: string[] }) => 
    ipcRenderer.invoke('add-user-extension', data),
  deleteExtension: (id: string) => ipcRenderer.invoke('delete-extension', id),
  reinjectExtension: (id: string) => ipcRenderer.invoke('reinject-extension', id),
  getGhostSuggestion: (context: string) => ipcRenderer.invoke('get-ghost-suggestion', context),
  ghostPaste: () => ipcRenderer.invoke('ghost-paste'),

  // Chrome Extensions (Web Store)
  chromeExt: {
    // Get all installed Chrome extensions
    getAll: () => ipcRenderer.invoke('chrome-ext-get-all'),
    // Get single extension
    get: (extensionId: string) => ipcRenderer.invoke('chrome-ext-get', extensionId),
    // Get quick toggle extensions
    getQuickToggle: () => ipcRenderer.invoke('chrome-ext-get-quick-toggle'),
    // Get enabled extensions
    getEnabled: () => ipcRenderer.invoke('chrome-ext-get-enabled'),
    // Install from Web Store
    install: (extensionId: string) => ipcRenderer.invoke('chrome-ext-install', extensionId),
    // Install from local directory
    installLocal: () => ipcRenderer.invoke('chrome-ext-install-local'),
    // Uninstall extension
    uninstall: (extensionId: string) => ipcRenderer.invoke('chrome-ext-uninstall', extensionId),
    // Enable extension
    enable: (extensionId: string) => ipcRenderer.invoke('chrome-ext-enable', extensionId),
    // Disable extension
    disable: (extensionId: string) => ipcRenderer.invoke('chrome-ext-disable', extensionId),
    // Toggle extension
    toggle: (extensionId: string) => ipcRenderer.invoke('chrome-ext-toggle', extensionId),
    // Set quick toggle state
    setQuickToggle: (extensionId: string, enabled: boolean) => 
      ipcRenderer.invoke('chrome-ext-set-quick-toggle', extensionId, enabled),
    // Grant permissions
    grantPermissions: (extensionId: string) => ipcRenderer.invoke('chrome-ext-grant-permissions', extensionId),
    // Deny permissions (removes extension)
    denyPermissions: (extensionId: string) => ipcRenderer.invoke('chrome-ext-deny-permissions', extensionId),
    // Get permission descriptions
    getPermissionDescriptions: (permissions: string[]) => 
      ipcRenderer.invoke('chrome-ext-get-permission-descriptions', permissions),
    // Open extension popup
    openPopup: (extensionId: string, anchorBounds?: { x: number; y: number; width: number; height: number }) => 
      ipcRenderer.invoke('chrome-ext-open-popup', extensionId, anchorBounds),
    // Open extension options
    openOptions: (extensionId: string) => ipcRenderer.invoke('chrome-ext-open-options', extensionId),
    // Check for updates
    checkUpdates: () => ipcRenderer.invoke('chrome-ext-check-updates'),
    // Update extension
    update: (extensionId: string) => ipcRenderer.invoke('chrome-ext-update', extensionId),
    // Search Web Store
    searchWebStore: (query: string) => ipcRenderer.invoke('chrome-ext-search-webstore', query),
    // Get popular extensions
    getPopular: () => ipcRenderer.invoke('chrome-ext-get-popular'),
    // Get Web Store extension details
    getWebStoreDetails: (extensionId: string) => ipcRenderer.invoke('chrome-ext-get-webstore-details', extensionId),
    // Get Web Store categories
    getCategories: () => ipcRenderer.invoke('chrome-ext-get-categories'),
    // Listen for install progress
    onInstallProgress: (callback: (data: { extensionId: string; phase: string; progress: number; message: string }) => void) => {
      const handler = (_: any, data: any) => callback(data);
      ipcRenderer.on('chrome-ext-install-progress', handler);
      return () => ipcRenderer.removeListener('chrome-ext-install-progress', handler);
    },
    // Listen for update progress
    onUpdateProgress: (callback: (data: { extensionId: string; phase: string; progress: number; message: string }) => void) => {
      const handler = (_: any, data: any) => callback(data);
      ipcRenderer.on('chrome-ext-update-progress', handler);
      return () => ipcRenderer.removeListener('chrome-ext-update-progress', handler);
    },
    // Listen for extension state changes
    onExtensionUpdated: (callback: (extension: any) => void) => {
      const handler = (_: any, ext: any) => callback(ext);
      ipcRenderer.on('chrome-extension-updated', handler);
      return () => ipcRenderer.removeListener('chrome-extension-updated', handler);
    },
    // Listen for reload required (when extension is disabled, page needs reload)
    onReloadRequired: (callback: (data: { extensionId: string; extensionName: string; action: string }) => void) => {
      const handler = (_: any, data: any) => callback(data);
      ipcRenderer.on('chrome-extension-reload-required', handler);
      return () => ipcRenderer.removeListener('chrome-extension-reload-required', handler);
    },
  },

  // History
  getHistory: (options?: { limit?: number; search?: string; startDate?: string; endDate?: string }) => 
    ipcRenderer.invoke('get-history', options || {}),
  getGroupedHistory: (options?: { limit?: number; sessionId?: string; groupBy?: 'hour' | 'day' | 'domain' }) =>
    ipcRenderer.invoke('get-grouped-history', options || {}),
  deleteHistoryItem: (id: number) => ipcRenderer.invoke('delete-history-item', id),
  clearHistory: (options?: { startDate?: string; endDate?: string }) => 
    ipcRenderer.invoke('clear-history', options),

  // Concentration tracking
  getConcentrationStats: (tabId: string) => ipcRenderer.invoke('get-concentration-stats', tabId),
  getSessionConcentration: (sessionId: string) => ipcRenderer.invoke('get-session-concentration', sessionId),

  // Downloads
  getDownloads: () => ipcRenderer.invoke('get-downloads'),
  pauseDownload: (id: string) => ipcRenderer.invoke('pause-download', id),
  resumeDownload: (id: string) => ipcRenderer.invoke('resume-download', id),
  cancelDownload: (id: string) => ipcRenderer.invoke('cancel-download', id),
  openDownload: (filePath: string) => ipcRenderer.invoke('open-download', filePath),
  showDownloadInFolder: (filePath: string) => ipcRenderer.invoke('show-download-in-folder', filePath),
  downloadUrl: (url: string) => ipcRenderer.invoke('download-url', url),

  // Profile management
  createProfile: (data: { name: string; email: string; password: string; avatar?: string }) => 
    ipcRenderer.invoke('create-profile', data),
  login: (data: { email: string; password: string }) => ipcRenderer.invoke('login', data),
  logout: () => ipcRenderer.invoke('logout'),
  getProfiles: () => ipcRenderer.invoke('get-profiles'),
  getCurrentProfile: () => ipcRenderer.invoke('get-current-profile'),
  switchProfile: (profileId: string) => ipcRenderer.invoke('switch-profile', profileId),
  updateProfile: (data: { id: string; name?: string; avatar?: string }) => 
    ipcRenderer.invoke('update-profile', data),
  deleteProfile: (profileId: string) => ipcRenderer.invoke('delete-profile', profileId),

  // Browser import
  getAvailableBrowsers: () => ipcRenderer.invoke('get-available-browsers'),
  importBrowserData: (data: { browser: string; options: any }) => 
    ipcRenderer.invoke('import-browser-data', data),
  getChromeProfiles: () => ipcRenderer.invoke('get-chrome-profiles'),
  importAllChromeData: () => ipcRenderer.invoke('import-all-chrome-data'),
  importPasswordsCSV: () => ipcRenderer.invoke('import-passwords-csv'),
  getPasswordExportInstructions: () => ipcRenderer.invoke('get-password-export-instructions'),

  // Privacy
  getPrivacySettings: () => ipcRenderer.invoke('get-privacy-settings'),
  updatePrivacySettings: (settings: any) => ipcRenderer.invoke('update-privacy-settings', settings),
  clearBrowsingData: (options: any) => ipcRenderer.invoke('clear-browsing-data', options),

  // Content Filter Whitelist
  getContentWhitelist: () => ipcRenderer.invoke('get-content-whitelist'),
  addToContentWhitelist: (domain: string) => ipcRenderer.invoke('add-to-content-whitelist', domain),
  removeFromContentWhitelist: (domain: string) => ipcRenderer.invoke('remove-from-content-whitelist', domain),
  unblockForSession: (url: string) => ipcRenderer.invoke('unblock-for-session', url),
  isWhitelisted: (url: string) => ipcRenderer.invoke('is-whitelisted', url),
  
  // Keyword Whitelist (for search terms)
  getKeywordWhitelist: () => ipcRenderer.invoke('get-keyword-whitelist'),
  addKeywordToWhitelist: (keyword: string) => ipcRenderer.invoke('add-keyword-to-whitelist', keyword),
  removeKeywordFromWhitelist: (keyword: string) => ipcRenderer.invoke('remove-keyword-from-whitelist', keyword),
  onWhitelistUpdated: (callback: (list: string[]) => void) => {
    const handler = (_: any, list: string[]) => callback(list);
    ipcRenderer.on('whitelist-updated', handler);
    return () => ipcRenderer.removeListener('whitelist-updated', handler);
  },

  // Theme
  getTheme: () => ipcRenderer.invoke('get-theme'),
  setTheme: (theme: any) => ipcRenderer.invoke('set-theme', theme),

  // AI settings
  setOpenAIKey: (key: string) => ipcRenderer.invoke('set-openai-key', key),
  getOpenAIKey: () => ipcRenderer.invoke('get-openai-key'),
  testOpenAIKey: (key: string) => ipcRenderer.invoke('test-openai-key', key),

  // Password manager
  saveCredentials: (data: { domain: string; username: string; password: string }) =>
    ipcRenderer.invoke('save-credentials', data),
  getCredentials: (domain: string) => ipcRenderer.invoke('get-credentials', domain),
  getAllPasswords: () => ipcRenderer.invoke('get-all-passwords'),
  deletePassword: (id: string) => ipcRenderer.invoke('delete-password', id),
  hasCredentials: (domain: string) => ipcRenderer.invoke('has-credentials', domain),
  
  // Autofill
  saveAutofill: (data: { fieldType: string; fieldName: string; value: string }) =>
    ipcRenderer.invoke('save-autofill', data),
  getAutofill: (fieldType: string) => ipcRenderer.invoke('get-autofill', fieldType),

  // File dialog
  openFileDialog: () => ipcRenderer.invoke('open-file-dialog'),

  // Page actions
  captureScreenshot: () => ipcRenderer.invoke('capture-screenshot'),
  printPage: () => ipcRenderer.invoke('print-page'),
  savePage: () => ipcRenderer.invoke('save-page'),

  // Event listeners
  onTabsChanged: (callback: (tabs: any[]) => void) => {
    const handler = (_: any, tabs: any[]) => callback(tabs);
    ipcRenderer.on('tabs-changed', handler);
    return () => ipcRenderer.removeListener('tabs-changed', handler);
  },
  onTabUpdated: (callback: (tab: any) => void) => {
    const handler = (_: any, tab: any) => callback(tab);
    ipcRenderer.on('tab-updated', handler);
    return () => ipcRenderer.removeListener('tab-updated', handler);
  },
  onActiveTabChanged: (callback: (tab: any) => void) => {
    const handler = (_: any, tab: any) => callback(tab);
    ipcRenderer.on('active-tab-changed', handler);
    return () => ipcRenderer.removeListener('active-tab-changed', handler);
  },
  onUrlChanged: (callback: (url: string) => void) => {
    const handler = (_: any, url: string) => callback(url);
    ipcRenderer.on('url-changed', handler);
    return () => ipcRenderer.removeListener('url-changed', handler);
  },
  onTitleChanged: (callback: (title: string) => void) => {
    const handler = (_: any, title: string) => callback(title);
    ipcRenderer.on('title-changed', handler);
    return () => ipcRenderer.removeListener('title-changed', handler);
  },
  onLoadingChanged: (callback: (loading: boolean) => void) => {
    const handler = (_: any, loading: boolean) => callback(loading);
    ipcRenderer.on('loading-changed', handler);
    return () => ipcRenderer.removeListener('loading-changed', handler);
  },
  onDistractionDetected: (callback: (data: any) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('distraction-detected', handler);
    return () => ipcRenderer.removeListener('distraction-detected', handler);
  },
  onSearchWarning: (callback: (data: { query: string; warning: string; goal: string }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('search-warning', handler);
    return () => ipcRenderer.removeListener('search-warning', handler);
  },
  onShowPasswordPrompt: (callback: (data: { url: string; username: string; password: string }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('show-password-prompt', handler);
    return () => ipcRenderer.removeListener('show-password-prompt', handler);
  },
  dismissDomain: (url: string) => ipcRenderer.invoke('dismiss-domain', url),
  onThemeChanged: (callback: (theme: any) => void) => {
    const handler = (_: any, theme: any) => callback(theme);
    ipcRenderer.on('theme-changed', handler);
    return () => ipcRenderer.removeListener('theme-changed', handler);
  },
  onDownloadUpdated: (callback: (download: any) => void) => {
    const handler = (_: any, download: any) => callback(download);
    ipcRenderer.on('download-updated', handler);
    return () => ipcRenderer.removeListener('download-updated', handler);
  },
  onDownloadsChanged: (callback: (downloads: any[]) => void) => {
    const handler = (_: any, downloads: any[]) => callback(downloads);
    ipcRenderer.on('downloads-changed', handler);
    return () => ipcRenderer.removeListener('downloads-changed', handler);
  },
  onDownloadStarted: (callback: (download: any) => void) => {
    const handler = (_: any, download: any) => callback(download);
    ipcRenderer.on('download-started', handler);
    return () => ipcRenderer.removeListener('download-started', handler);
  },
  onDownloadCompleted: (callback: (download: any) => void) => {
    const handler = (_: any, download: any) => callback(download);
    ipcRenderer.on('download-completed', handler);
    return () => ipcRenderer.removeListener('download-completed', handler);
  },
  onFocusUrlBar: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('focus-url-bar', handler);
    return () => ipcRenderer.removeListener('focus-url-bar', handler);
  },
  onOpenFind: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('open-find', handler);
    return () => ipcRenderer.removeListener('open-find', handler);
  },
  onAddBookmark: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('add-bookmark', handler);
    return () => ipcRenderer.removeListener('add-bookmark', handler);
  },
  onOpenHistory: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('open-history', handler);
    return () => ipcRenderer.removeListener('open-history', handler);
  },
  onOpenDownloads: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('open-downloads', handler);
    return () => ipcRenderer.removeListener('open-downloads', handler);
  },
  onToggleBookmarks: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('toggle-bookmarks', handler);
    return () => ipcRenderer.removeListener('toggle-bookmarks', handler);
  },
  onCloseModals: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('close-modals', handler);
    return () => ipcRenderer.removeListener('close-modals', handler);
  },

  // AI Research Concierge
  createResearch: (query: string) => ipcRenderer.invoke('create-research', query),
  
  // Streaming Research API - provides typewriter effect for text
  createResearchStreaming: (query: string, requestId: string) => 
    ipcRenderer.invoke('create-research-streaming', query, requestId),
  cancelResearchStreaming: (requestId: string) => 
    ipcRenderer.invoke('cancel-research-streaming', requestId),
  
  // Streaming research event listeners - using GLOBAL channels with requestId in payload
  // This is more reliable than dynamic channel names with contextBridge
  onResearchEvent: (callback: (event: { type: string; requestId: string; data: any }) => void) => {
    const handler = (_: any, event: { type: string; requestId: string; data: any }) => {
      callback(event);
    };
    ipcRenderer.on('research-stream-event', handler);
    return () => ipcRenderer.removeListener('research-stream-event', handler);
  },

  // Streaming follow-up API - contextual chat with existing results
  followUpStreaming: (
    requestId: string,
    originalQuery: string,
    chatHistory: Array<{ role: 'user' | 'assistant'; content: string }>,
    followUpQuestion: string,
    currentResults: any[]
  ) => ipcRenderer.invoke(
    'followup-research-streaming', 
    requestId, 
    originalQuery, 
    chatHistory, 
    followUpQuestion, 
    currentResults
  ),
  
  // Follow-up streaming event listeners
  onFollowUpEvent: (callback: (event: { type: string; requestId: string; data: any }) => void) => {
    const handler = (_: any, event: { type: string; requestId: string; data: any }) => {
      callback(event);
    };
    ipcRenderer.on('followup-stream-event', handler);
    return () => ipcRenderer.removeListener('followup-stream-event', handler);
  },

  // ============= Authentication =============
  authLogin: (email: string, password: string) => {
    console.log('[Preload] authLogin called with:', email);
    return ipcRenderer.invoke('auth-login', email, password);
  },
  authRegister: (email: string, password: string, name: string) => {
    console.log('[Preload] authRegister called with:', email);
    return ipcRenderer.invoke('auth-register', email, password, name);
  },
  authLogout: () => ipcRenderer.invoke('auth-logout'),
  getAuthStatus: () => ipcRenderer.invoke('auth-status'),
  devBypassAuth: () => {
    console.log('[Preload] DEV BYPASS: calling dev-bypass-auth');
    return ipcRenderer.invoke('dev-bypass-auth');
  },

  // ============= Device Sync =============
  getDevices: () => ipcRenderer.invoke('get-devices'),
  syncNow: () => ipcRenderer.invoke('sync-now'),
  sendTabToDevice: (deviceId: string, url: string, title: string) => 
    ipcRenderer.invoke('send-tab-to-device', deviceId, url, title),

  // ============= Unified Sync (ALL devices together) =============
  getSyncedTabs: () => ipcRenderer.invoke('get-synced-tabs'),
  getSyncedHistory: () => ipcRenderer.invoke('get-synced-history'),

  // Sync event listeners
  onSyncedTabsUpdated: (callback: (tabs: any[]) => void) => {
    const handler = (_: any, tabs: any[]) => callback(tabs);
    ipcRenderer.on('synced-tabs-updated', handler);
    return () => ipcRenderer.removeListener('synced-tabs-updated', handler);
  },
  onSyncedDevicesUpdated: (callback: (devices: any[]) => void) => {
    const handler = (_: any, devices: any[]) => callback(devices);
    ipcRenderer.on('synced-devices-updated', handler);
    return () => ipcRenderer.removeListener('synced-devices-updated', handler);
  },
  onSyncedHistoryUpdated: (callback: (history: any[]) => void) => {
    const handler = (_: any, history: any[]) => callback(history);
    ipcRenderer.on('synced-history-updated', handler);
    return () => ipcRenderer.removeListener('synced-history-updated', handler);
  },
  onSyncStatusChanged: (callback: (status: { isConnected: boolean }) => void) => {
    const handler = (_: any, status: { isConnected: boolean }) => callback(status);
    ipcRenderer.on('sync-status-changed', handler);
    return () => ipcRenderer.removeListener('sync-status-changed', handler);
  },
  onShowToast: (callback: (data: { message: string; type: 'success' | 'error' }) => void) => {
    const handler = (_: any, data: { message: string; type: 'success' | 'error' }) => callback(data);
    ipcRenderer.on('show-toast', handler);
    return () => ipcRenderer.removeListener('show-toast', handler);
  },
  onNetworkError: (callback: (data: { tabId: string; error: string }) => void) => {
    const handler = (_: any, data: { tabId: string; error: string }) => callback(data);
    ipcRenderer.on('network-error', handler);
    return () => ipcRenderer.removeListener('network-error', handler);
  },
  onReloadInternalPage: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('reload-internal-page', handler);
    return () => ipcRenderer.removeListener('reload-internal-page', handler);
  },

  // ============= Utilities =============
  getCurrentUrl: () => ipcRenderer.invoke('get-current-url'),

  // ============= Default Browser =============
  isDefaultBrowser: () => ipcRenderer.invoke('is-default-browser'),
  setAsDefaultBrowser: () => ipcRenderer.invoke('set-as-default-browser'),
  openDefaultBrowserSettings: () => ipcRenderer.invoke('open-default-browser-settings'),

  // ============= Sid AI Companion =============
  sidEnable: () => ipcRenderer.invoke('sid-enable'),
  sidDisable: () => ipcRenderer.invoke('sid-disable'),
  sidIsActive: () => ipcRenderer.invoke('sid-is-active'),
  sidGetConfig: () => ipcRenderer.invoke('sid-get-config'),
  sidUpdateConfig: (config: any) => ipcRenderer.invoke('sid-update-config', config),
  sidGetStats: () => ipcRenderer.invoke('sid-get-stats'),
  sidGetMemoryContext: () => ipcRenderer.invoke('sid-get-memory-context'),
  sidGetFullContext: () => ipcRenderer.invoke('sid-get-full-context'),
  sidSendMessage: (message: string | { type: string; data?: any; timestamp?: number }) => 
    ipcRenderer.invoke('sid-send-message', typeof message === 'string' ? message : JSON.stringify(message)),
  
  // Send structured message to Sid 2.0 orchestrator
  sidSendVoiceCommand: (command: { 
    transcript: string; 
    mode?: 'regular' | 'deep-research';
    context?: { currentUrl?: string; activeTab?: any };
  }) => ipcRenderer.invoke('sid-voice-command', command),
  
  // Research operations
  sidStartResearch: (query: string, mode?: 'regular' | 'deep-research', sources?: string[]) =>
    ipcRenderer.invoke('sid-start-research', { query, mode, sources }),

  // ============= Sid Chat History (Persistence) =============
  sidChatGetConversations: (profileId?: string, limit?: number) =>
    ipcRenderer.invoke('sid-chat-get-conversations', profileId, limit),
  
  sidChatGetOrCreateCurrent: (profileId?: string) =>
    ipcRenderer.invoke('sid-chat-get-or-create-current', profileId),
  
  sidChatCreateConversation: (data: { title?: string; profileId?: string; mode?: 'voice' | 'text' }) =>
    ipcRenderer.invoke('sid-chat-create-conversation', data),
  
  sidChatGetMessages: (conversationId: string, limit?: number) =>
    ipcRenderer.invoke('sid-chat-get-messages', conversationId, limit),
  
  sidChatAddMessage: (data: { 
    conversationId: string; 
    role: 'user' | 'assistant'; 
    content: string;
    metadata?: Record<string, any>;
  }) => ipcRenderer.invoke('sid-chat-add-message', data),
  
  sidChatUpdateConversation: (conversationId: string, updates: { title?: string; is_pinned?: boolean }) =>
    ipcRenderer.invoke('sid-chat-update-conversation', conversationId, updates),
  
  sidChatDeleteConversation: (conversationId: string) =>
    ipcRenderer.invoke('sid-chat-delete-conversation', conversationId),
  
  sidChatClearMessages: (conversationId: string) =>
    ipcRenderer.invoke('sid-chat-clear-messages', conversationId),
  
  sidChatClearAllHistory: (profileId?: string) =>
    ipcRenderer.invoke('sid-chat-clear-all-history', profileId),

  // ============= Voice Services (Sid 2.0) =============
  // STT (Speech-to-Text)
  voiceSttTranscribe: (request: { audioData: ArrayBuffer; language?: string; prompt?: string }) =>
    ipcRenderer.invoke('voice:stt:transcribe', request),
  voiceSttStatus: () => ipcRenderer.invoke('voice:stt:status'),
  voiceSttValidateApiKey: (apiKey?: string) => ipcRenderer.invoke('voice:stt:validate-api-key', apiKey),

  // TTS (Text-to-Speech)
  voiceTtsGenerate: (request: { text: string; config?: any }) =>
    ipcRenderer.invoke('voice:tts:generate', request),
  voiceTtsGenerateStreamStart: (request: { text: string; config?: any }) =>
    ipcRenderer.invoke('voice:tts:generate-stream-start', request),
  voiceTtsStatus: () => ipcRenderer.invoke('voice:tts:status'),
  voiceTtsGetVoices: (provider?: string) => ipcRenderer.invoke('voice:tts:get-voices', provider),

  // Realtime Voice (Speech-to-Speech)
  voiceRealtimeConnect: (config?: any) => ipcRenderer.invoke('voice:realtime:connect', config),
  voiceRealtimeDisconnect: () => ipcRenderer.invoke('voice:realtime:disconnect'),
  voiceRealtimeStartConversation: () => ipcRenderer.invoke('voice:realtime:start-conversation'),
  voiceRealtimeSendAudio: (audioData: ArrayBuffer) => ipcRenderer.invoke('voice:realtime:send-audio', audioData),
  voiceRealtimeCommitAudio: () => ipcRenderer.invoke('voice:realtime:commit-audio'),
  voiceRealtimeClearAudio: () => ipcRenderer.invoke('voice:realtime:clear-audio'),
  voiceRealtimeInterrupt: () => ipcRenderer.invoke('voice:realtime:interrupt'),
  voiceRealtimeSendText: (text: string) => ipcRenderer.invoke('voice:realtime:send-text', text),
  voiceRealtimeSubmitFunctionResult: (callId: string, result: any) =>
    ipcRenderer.invoke('voice:realtime:submit-function-result', callId, result),
  voiceRealtimeStatus: () => ipcRenderer.invoke('voice:realtime:status'),
  voiceRealtimeUpdateConfig: (config: any) => ipcRenderer.invoke('voice:realtime:update-config', config),

  // Combined Status
  voiceStatus: () => ipcRenderer.invoke('voice:status'),

  // Voice Events (for TTS streaming and Realtime)
  onVoiceTtsStreamChunk: (callback: (event: { requestId: string; chunk: any }) => void) => {
    const handler = (_: any, data: { requestId: string; chunk: any }) => callback(data);
    ipcRenderer.on('voice:tts:stream-chunk', handler);
    return () => ipcRenderer.removeListener('voice:tts:stream-chunk', handler);
  },
  onVoiceTtsStreamComplete: (callback: (event: { requestId: string }) => void) => {
    const handler = (_: any, data: { requestId: string }) => callback(data);
    ipcRenderer.on('voice:tts:stream-complete', handler);
    return () => ipcRenderer.removeListener('voice:tts:stream-complete', handler);
  },
  onVoiceTtsStreamError: (callback: (event: { requestId: string; error: any }) => void) => {
    const handler = (_: any, data: { requestId: string; error: any }) => callback(data);
    ipcRenderer.on('voice:tts:stream-error', handler);
    return () => ipcRenderer.removeListener('voice:tts:stream-error', handler);
  },
  onVoiceRealtimeConnected: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('voice:realtime:connected', handler);
    return () => ipcRenderer.removeListener('voice:realtime:connected', handler);
  },
  onVoiceRealtimeDisconnected: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('voice:realtime:disconnected', handler);
    return () => ipcRenderer.removeListener('voice:realtime:disconnected', handler);
  },
  onVoiceRealtimeSpeechStarted: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('voice:realtime:speech-started', handler);
    return () => ipcRenderer.removeListener('voice:realtime:speech-started', handler);
  },
  onVoiceRealtimeSpeechStopped: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('voice:realtime:speech-stopped', handler);
    return () => ipcRenderer.removeListener('voice:realtime:speech-stopped', handler);
  },
  onVoiceRealtimeAudioChunk: (callback: (chunk: { data: ArrayBuffer; timestamp: number; sequence: number }) => void) => {
    const handler = (_: any, chunk: { data: ArrayBuffer; timestamp: number; sequence: number }) => callback(chunk);
    ipcRenderer.on('voice:realtime:audio-chunk', handler);
    return () => ipcRenderer.removeListener('voice:realtime:audio-chunk', handler);
  },
  onVoiceRealtimeAudioDelta: (callback: (data: { audio: string; responseId: string }) => void) => {
    const handler = (_: any, data: { audio: string; responseId: string }) => callback(data);
    ipcRenderer.on('voice:realtime:audio-delta', handler);
    return () => ipcRenderer.removeListener('voice:realtime:audio-delta', handler);
  },
  onVoiceRealtimeAudioDone: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('voice:realtime:audio-done', handler);
    return () => ipcRenderer.removeListener('voice:realtime:audio-done', handler);
  },
  onVoiceRealtimeAudioComplete: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('voice:realtime:audio-complete', handler);
    return () => ipcRenderer.removeListener('voice:realtime:audio-complete', handler);
  },
  onVoiceRealtimeTranscript: (callback: (transcript: string) => void) => {
    const handler = (_: any, transcript: string) => callback(transcript);
    ipcRenderer.on('voice:realtime:transcript', handler);
    return () => ipcRenderer.removeListener('voice:realtime:transcript', handler);
  },
  onVoiceRealtimeResponseTranscript: (callback: (transcript: string) => void) => {
    const handler = (_: any, transcript: string) => callback(transcript);
    ipcRenderer.on('voice:realtime:response-transcript', handler);
    return () => ipcRenderer.removeListener('voice:realtime:response-transcript', handler);
  },
  onVoiceRealtimeFunctionCall: (callback: (call: { name: string; arguments: any }) => void) => {
    const handler = (_: any, call: { name: string; arguments: any }) => callback(call);
    ipcRenderer.on('voice:realtime:function-call', handler);
    return () => ipcRenderer.removeListener('voice:realtime:function-call', handler);
  },
  onVoiceRealtimeError: (callback: (error: any) => void) => {
    const handler = (_: any, error: any) => callback(error);
    ipcRenderer.on('voice:realtime:error', handler);
    return () => ipcRenderer.removeListener('voice:realtime:error', handler);
  },

  // ============= Sid 2.0 Orchestrator =============
  sidOrchestratorStatus: () => ipcRenderer.invoke('sid-orchestrator-status'),

  // ============= Sid 2.0 Research Events =============
  onSidResearchStart: (callback: (data: { requestId: string; query: string }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('sid:research:start', handler);
    return () => ipcRenderer.removeListener('sid:research:start', handler);
  },
  onSidResearchProgress: (callback: (data: { requestId: string; progress: number; stage: string; message?: string }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('sid:research:progress', handler);
    return () => ipcRenderer.removeListener('sid:research:progress', handler);
  },
  onSidResearchResult: (callback: (data: { requestId: string; query: string; results: any[]; summary?: string; sources?: string[] }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('sid:research:result', handler);
    return () => ipcRenderer.removeListener('sid:research:result', handler);
  },
  onSidResearchError: (callback: (data: { requestId: string; error: { code: string; message: string } }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('sid:research:error', handler);
    return () => ipcRenderer.removeListener('sid:research:error', handler);
  },
  
  // Research streaming chunk (for typewriter effect)
  onSidResearchChunk: (callback: (chunk: string) => void) => {
    const handler = (_: any, chunk: string) => callback(chunk);
    ipcRenderer.on('sid:research:chunk', handler);
    return () => ipcRenderer.removeListener('sid:research:chunk', handler);
  },
  
  // Research key insight received
  onSidResearchInsight: (callback: (insight: string) => void) => {
    const handler = (_: any, insight: string) => callback(insight);
    ipcRenderer.on('sid:research:insight', handler);
    return () => ipcRenderer.removeListener('sid:research:insight', handler);
  },
  
  // Research sources received
  onSidResearchSources: (callback: (sources: any[]) => void) => {
    const handler = (_: any, sources: any[]) => callback(sources);
    ipcRenderer.on('sid:research:sources', handler);
    return () => ipcRenderer.removeListener('sid:research:sources', handler);
  },

  // ============= Tool Calling Events =============
  // Tool call started
  onSidToolCallStart: (callback: (event: { id: string; toolName: string; parameters: Record<string, any>; status: string; timestamp: number; stepNumber?: number; totalSteps?: number }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('sid:tool:call:start', handler);
    return () => ipcRenderer.removeListener('sid:tool:call:start', handler);
  },
  // Tool call progress/status update
  onSidToolCallProgress: (callback: (event: { id: string; toolName: string; status: string; stepNumber?: number; totalSteps?: number }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('sid:tool:call:progress', handler);
    return () => ipcRenderer.removeListener('sid:tool:call:progress', handler);
  },
  // Tool call completed
  onSidToolCallComplete: (callback: (event: { id: string; toolName?: string; result?: any; timestamp?: number }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('sid:tool:call:complete', handler);
    return () => ipcRenderer.removeListener('sid:tool:call:complete', handler);
  },
  // Tool call error
  onSidToolCallError: (callback: (event: { id: string; toolName?: string; error: string; timestamp?: number }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('sid:tool:call:error', handler);
    return () => ipcRenderer.removeListener('sid:tool:call:error', handler);
  },

  // ============= Browser Automation (AI-powered) =============
  // Execute a browser action using natural language
  autoAct: (params: { instruction: string; tabId?: string; waitForNavigation?: boolean; timeout?: number }) =>
    ipcRenderer.invoke('automation:act', params),
  
  // Extract structured data from the page using natural language
  autoExtract: (params: { instruction: string; schema?: any; tabId?: string }) =>
    ipcRenderer.invoke('automation:extract', params),
  
  // Discover interactive elements on the page
  autoObserve: (params?: { instruction?: string; tabId?: string; maxElements?: number }) =>
    ipcRenderer.invoke('automation:observe', params || {}),
  
  // Execute a multi-step task using AI planning
  autoExecuteTask: (params: { goal: string; tabId?: string; maxSteps?: number }) =>
    ipcRenderer.invoke('automation:execute-task', params),
  
  // Cancel an automation task
  autoCancelTask: (taskId: string) => ipcRenderer.invoke('automation:cancel-task', taskId),
  
  // Get automation service status
  autoStatus: () => ipcRenderer.invoke('automation:status'),
  
  // Automation events
  onAutomationProgress: (callback: (data: { taskId: string; step: number; totalSteps: number; instruction: string; status: string }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('automation:progress', handler);
    return () => ipcRenderer.removeListener('automation:progress', handler);
  },
  onAutomationComplete: (callback: (data: { taskId: string; success: boolean; results: any[] }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('automation:complete', handler);
    return () => ipcRenderer.removeListener('automation:complete', handler);
  },
  onAutomationError: (callback: (data: { taskId: string; error: string; step?: any }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('automation:error', handler);
    return () => ipcRenderer.removeListener('automation:error', handler);
  },

  // ============= Music Visualizer =============
  // Playback controls
  musicControl: (command: { action: string; tabId: string; time?: number; level?: number }) => 
    ipcRenderer.invoke('music:control', command),
  musicPlay: (tabId: string) => ipcRenderer.invoke('music:control', { action: 'play', tabId }),
  musicPause: (tabId: string) => ipcRenderer.invoke('music:control', { action: 'pause', tabId }),
  musicToggle: (tabId: string) => ipcRenderer.invoke('music:control', { action: 'toggle', tabId }),
  musicNext: (tabId: string) => ipcRenderer.invoke('music:control', { action: 'next', tabId }),
  musicPrevious: (tabId: string) => ipcRenderer.invoke('music:control', { action: 'previous', tabId }),
  musicSeek: (tabId: string, time: number) => ipcRenderer.invoke('music:control', { action: 'seek', tabId, time }),
  musicVolume: (tabId: string, level: number) => ipcRenderer.invoke('music:control', { action: 'volume', tabId, level }),

  // Vibrancy
  toggleMusicVibrancy: (tabId: string) => ipcRenderer.invoke('music:toggle-vibrancy', { tabId }),
  
  // Visualization
  setMusicVisualization: (tabId: string, type: string) => 
    ipcRenderer.invoke('music:set-visualization', { tabId, type }),
  
  // State queries
  getMusicState: (tabId: string) => ipcRenderer.invoke('music:get-state', tabId),
  getAllMusicTabs: () => ipcRenderer.invoke('music:get-all-tabs'),
  getMusicVibrancy: () => ipcRenderer.invoke('music:get-vibrancy'),
  
  // Desktop media (Spotify/Apple Music desktop apps)
  activateDesktopMusicApp: () => ipcRenderer.invoke('music:activate-desktop-app'),
  hideDesktopMusicTab: (tabId: string) => ipcRenderer.invoke('music:hide-desktop-tab', tabId),
  
  // Event listeners
  onMusicStateUpdate: (callback: (state: any) => void) => {
    const handler = (_: any, state: any) => callback(state);
    ipcRenderer.on('music:state-update', handler);
    return () => ipcRenderer.removeListener('music:state-update', handler);
  },
  onMusicAudioData: (callback: (data: { tabId: string; audioData: any }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('music:audio-data', handler);
    return () => ipcRenderer.removeListener('music:audio-data', handler);
  },
  onMusicTrackChanged: (callback: (data: { tabId: string; track: any }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('music:track-changed', handler);
    return () => ipcRenderer.removeListener('music:track-changed', handler);
  },
  onMusicPlaybackChanged: (callback: (data: { tabId: string; playback: any }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('music:playback-changed', handler);
    return () => ipcRenderer.removeListener('music:playback-changed', handler);
  },
  onMusicArtworkChanged: (callback: (data: { tabId: string; artwork: any }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('music:artwork-changed', handler);
    return () => ipcRenderer.removeListener('music:artwork-changed', handler);
  },
  onMusicColorsExtracted: (callback: (data: { tabId: string; colors: any }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('music:colors-extracted', handler);
    return () => ipcRenderer.removeListener('music:colors-extracted', handler);
  },
  onMusicVibrancyChanged: (callback: (state: any) => void) => {
    const handler = (_: any, state: any) => callback(state);
    ipcRenderer.on('music:vibrancy-changed', handler);
    return () => ipcRenderer.removeListener('music:vibrancy-changed', handler);
  },
  onMusicTabRemoved: (callback: (data: { tabId: string }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('music:tab-removed', handler);
    return () => ipcRenderer.removeListener('music:tab-removed', handler);
  },

  // ============= Mini Player =============
  // Open content in mini player
  openInMiniPlayer: (tabId: string) => ipcRenderer.invoke('mini-player:open-tab', tabId),
  openUrlInMiniPlayer: (data: { url: string; title?: string; sourceTabId?: string }) => 
    ipcRenderer.invoke('mini-player:open', data),
  
  // Mini player controls
  miniPlayerClose: () => ipcRenderer.invoke('mini-player:close'),
  miniPlayerShow: () => ipcRenderer.invoke('mini-player:show'),
  miniPlayerHide: () => ipcRenderer.invoke('mini-player:hide'),
  miniPlayerToggle: () => ipcRenderer.invoke('mini-player:toggle'),
  miniPlayerIsVisible: () => ipcRenderer.invoke('mini-player:is-visible'),
  
  // Cross-window tab transfer
  miniPlayerGetBounds: () => ipcRenderer.invoke('mini-player:get-bounds'),
  miniPlayerIsPointInside: (point: { x: number; y: number }) => ipcRenderer.invoke('mini-player:is-point-inside', point),
  miniPlayerTransferTabFromMain: (data: { url: string; title?: string }) => ipcRenderer.invoke('mini-player:transfer-tab-from-main', data),
  
  // Mini player tab management
  miniPlayerAddTab: (url: string) => ipcRenderer.invoke('mini-player:add-tab', url),
  miniPlayerCloseTab: (tabId: string) => ipcRenderer.invoke('mini-player:close-tab', tabId),
  miniPlayerSwitchTab: (tabId: string) => ipcRenderer.invoke('mini-player:switch-tab', tabId),
  miniPlayerGetTabs: () => ipcRenderer.invoke('mini-player:get-tabs'),
  miniPlayerRestoreToTab: (tabId?: string) => ipcRenderer.invoke('mini-player:restore-to-tab', tabId),
  miniPlayerUpdateTabTitle: (tabId: string, title: string) => 
    ipcRenderer.send('mini-player:update-tab-title', tabId, title),
  miniPlayerUpdateTabFavicon: (tabId: string, favicon: string) => 
    ipcRenderer.send('mini-player:update-tab-favicon', tabId, favicon),
  
  // Mini player size modes
  miniPlayerMinimize: () => ipcRenderer.invoke('mini-player:minimize'),
  miniPlayerExpand: () => ipcRenderer.invoke('mini-player:expand'),
  miniPlayerRestore: () => ipcRenderer.invoke('mini-player:restore'),
  miniPlayerToggleSize: () => ipcRenderer.invoke('mini-player:toggle-size'),
  
  // Mini player state
  miniPlayerGetState: () => ipcRenderer.invoke('mini-player:get-state'),
  miniPlayerSetPosition: (pos: { x: number; y: number }) => 
    ipcRenderer.invoke('mini-player:set-position', pos),
  miniPlayerSetSize: (size: { width: number; height: number }) => 
    ipcRenderer.invoke('mini-player:set-size', size),
  
  // Mini player event listeners
  onMiniPlayerTabsUpdated: (callback: (tabs: any[]) => void) => {
    const handler = (_: any, tabs: any[]) => callback(tabs);
    ipcRenderer.on('mini-player:tabs-updated', handler);
    return () => ipcRenderer.removeListener('mini-player:tabs-updated', handler);
  },
  onMiniPlayerVibrancyUpdate: (callback: (color: { hex: string; rgb: string }) => void) => {
    const handler = (_: any, color: { hex: string; rgb: string }) => callback(color);
    ipcRenderer.on('mini-player:vibrancy-update', handler);
    return () => ipcRenderer.removeListener('mini-player:vibrancy-update', handler);
  },
  onMiniPlayerStateChanged: (callback: (state: any) => void) => {
    const handler = (_: any, state: any) => callback(state);
    ipcRenderer.on('mini-player:state-changed', handler);
    return () => ipcRenderer.removeListener('mini-player:state-changed', handler);
  },
  
  // Open mini player from context menu
  onMiniPlayerOpenRequest: (callback: (data: { url: string; title: string }) => void) => {
    const handler = (_: any, data: { url: string; title: string }) => callback(data);
    ipcRenderer.on('mini-player:open', handler);
    return () => ipcRenderer.removeListener('mini-player:open', handler);
  },
  
  // Handle search URL requests from context menu
  onGetSearchUrlForQuery: (callback: (data: { query: string; openInNewTab?: boolean; openInMiniPlayer?: boolean }) => void) => {
    const handler = (_: any, data: { query: string; openInNewTab?: boolean; openInMiniPlayer?: boolean }) => callback(data);
    ipcRenderer.on('get-search-url-for-query', handler);
    return () => ipcRenderer.removeListener('get-search-url-for-query', handler);
  },
  
  // ==================== BOOST APIS ====================
  
  // Boost CRUD
  boostGetAll: () => ipcRenderer.invoke('boost:get-all'),
  boostGetForUrl: (url: string) => ipcRenderer.invoke('boost:get-for-url', url),
  boostCreate: (urlPattern: string, name?: string) => ipcRenderer.invoke('boost:create', urlPattern, name),
  boostUpdate: (id: string, updates: any) => ipcRenderer.invoke('boost:update', id, updates),
  boostDelete: (id: string) => ipcRenderer.invoke('boost:delete', id),
  
  // Boost presets and options
  boostGetPresets: () => ipcRenderer.invoke('boost:get-presets'),
  boostGetFonts: () => ipcRenderer.invoke('boost:get-fonts'),
  boostApplyPreset: (boostId: string, presetId: string) => ipcRenderer.invoke('boost:apply-preset', boostId, presetId),
  
  // Apply boost to current tab
  boostApplyToTab: (tabId: string) => ipcRenderer.invoke('boost:apply-to-tab', tabId),
  
  // Boost window (floating window)
  boostWindowOpen: (data: { url: string; tabId: string }) => ipcRenderer.invoke('boost-window:open', data),
  boostWindowClose: () => ipcRenderer.invoke('boost-window:close'),
  boostWindowToggle: (data: { url: string; tabId: string }) => ipcRenderer.invoke('boost-window:toggle', data),
  boostWindowIsVisible: () => ipcRenderer.invoke('boost-window:is-visible'),
  
  // Boost sidebar (right panel) - new approach
  setRightSidebarWidth: (width: number) => ipcRenderer.send('set-right-sidebar-width', width),
  
  // Boost convenience aliases for BoostSidebar component
  getBoostForUrl: (url: string) => ipcRenderer.invoke('boost:get-for-url', url),
  createBoost: (urlPattern: string, name?: string) => ipcRenderer.invoke('boost:create', urlPattern, name),
  updateBoost: (id: string, updates: any) => ipcRenderer.invoke('boost:update', id, updates),
  deleteBoost: (id: string) => ipcRenderer.invoke('boost:delete', id),
  applyBoostToTab: (tabId: string, boostId?: string) => ipcRenderer.invoke('boost:apply-to-tab', tabId, boostId),
  
  // Vibrancy mode - sync boost with music visualizer
  boostVibrancyEnable: (tabId?: string) => ipcRenderer.invoke('boost:vibrancy-enable', tabId),
  boostVibrancyDisable: () => ipcRenderer.invoke('boost:vibrancy-disable'),
  boostVibrancyStatus: () => ipcRenderer.invoke('boost:vibrancy-status'),
  boostVibrancyColor: () => ipcRenderer.invoke('boost:vibrancy-color'),
  
  // Listen for vibrancy color changes (for default page background)
  onBoostVibrancyColorChange: (callback: (color: string) => void) => {
    const handler = (_: any, color: string) => callback(color);
    ipcRenderer.on('boost:vibrancy-color-changed', handler);
    return () => ipcRenderer.removeListener('boost:vibrancy-color-changed', handler);
  },
  
  // ==================== CLEANSE APIS ====================
  
  // Start cleanse process for a tab
  cleanseStart: (tabId: string) => ipcRenderer.invoke('cleanse:start', tabId),
  
  // Get cleanse progress
  cleanseGetProgress: (sessionId: string) => ipcRenderer.invoke('cleanse:progress', sessionId),
  
  // Get cleansed document
  cleanseGetDocument: (sessionId: string) => ipcRenderer.invoke('cleanse:get-document', sessionId),
  
  // Ask question about document
  cleanseAsk: (request: { sessionId: string; question: string }) => 
    ipcRenderer.invoke('cleanse:ask', request),
  
  // Cancel ongoing cleanse
  cleanseCancel: (sessionId: string) => ipcRenderer.invoke('cleanse:cancel', sessionId),
  
  // Copy document content
  cleanseCopy: (sessionId: string, format: 'markdown' | 'html' | 'text') => 
    ipcRenderer.invoke('cleanse:copy', sessionId, format),
  
  // Get session by ID
  cleanseGetSession: (sessionId: string) => ipcRenderer.invoke('cleanse:get-session', sessionId),
  
  // Get session for a tab
  cleanseGetSessionForTab: (tabId: string) => ipcRenderer.invoke('cleanse:get-session-for-tab', tabId),
  
  // Check if URL is a search engine page
  cleanseIsSearchPage: (url: string) => ipcRenderer.invoke('cleanse:is-search-page', url),
  
  // Get cached cleanse document for URL
  cleanseGetCached: (url: string) => ipcRenderer.invoke('cleanse:get-cached', url),
  
  // Clear cleanse session for a tab (on domain change)
  cleanseClearForTab: (tabId: string) => ipcRenderer.invoke('cleanse:clear-for-tab', tabId),
  
  // Listen for cleanse progress updates
  onCleanseProgress: (callback: (data: { sessionId: string; stage: string; progress: number; message: string }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('cleanse:progress', handler);
    return () => ipcRenderer.removeListener('cleanse:progress', handler);
  },
  
  // Listen for cleanse Q&A answer chunks (streaming)
  onCleanseAnswerChunk: (callback: (data: { sessionId: string; chunk: string; done: boolean; citations?: any[] }) => void) => {
    const handler = (_: any, data: any) => callback(data);
    ipcRenderer.on('cleanse:answer-chunk', handler);
    return () => ipcRenderer.removeListener('cleanse:answer-chunk', handler);
  },
  
  // ==================== SID 2.0 MEMORY APIS ====================
  // Persistent memory for voice assistant - remembers all conversations and browser activity
  
  // Initialize memory service
  memoryInitialize: () => ipcRenderer.invoke('memory:initialize'),
  
  // Conversation memory
  memoryStoreMessage: (message: {
    sessionId: string;
    timestamp: number;
    role: 'user' | 'assistant' | 'system';
    content: string;
    topics?: string[];
    sentiment?: 'positive' | 'negative' | 'neutral';
    importance?: number;
    browserContext?: { activeUrl?: string; activeTitle?: string; tabCount?: number };
    tokenCount?: number;
    metadata?: Record<string, any>;
  }) => ipcRenderer.invoke('memory:store-message', message),
  
  memoryGetSessionHistory: (sessionId: string, limit?: number) => 
    ipcRenderer.invoke('memory:get-session-history', sessionId, limit),
  
  memoryGetRecentMessages: (limit?: number) => 
    ipcRenderer.invoke('memory:get-recent-messages', limit),
  
  memorySearchConversations: (query: string, options?: { 
    limit?: number; 
    timeRange?: { start?: number; end?: number } 
  }) => ipcRenderer.invoke('memory:search-conversations', query, options),
  
  memoryGetByTopic: (topic: string, limit?: number) => 
    ipcRenderer.invoke('memory:get-by-topic', topic, limit),
  
  // Semantic memory (user facts)
  memoryStoreFact: (fact: { 
    category: string; 
    fact: string; 
    confidence: number; 
    sourceIds: string[] 
  }) => ipcRenderer.invoke('memory:store-fact', fact),
  
  memoryGetFactsByCategory: (category: string) => 
    ipcRenderer.invoke('memory:get-facts-by-category', category),
  
  memoryGetAllFacts: (minConfidence?: number) => 
    ipcRenderer.invoke('memory:get-all-facts', minConfidence),
  
  // Browser memory
  memoryStoreBrowserActivity: (activity: {
    type: 'history' | 'bookmark' | 'tab_session' | 'download' | 'search';
    url?: string;
    title?: string;
    content?: string;
    timestamp: number;
    visitCount?: number;
    duration?: number;
    metadata?: Record<string, any>;
  }) => ipcRenderer.invoke('memory:store-browser-activity', activity),
  
  memoryGetBrowserHistory: (limit?: number) => 
    ipcRenderer.invoke('memory:get-browser-history', limit),
  
  memoryGetFrequentSites: (limit?: number) => 
    ipcRenderer.invoke('memory:get-frequent-sites', limit),
  
  memorySearchBrowserHistory: (query: string, limit?: number) => 
    ipcRenderer.invoke('memory:search-browser-history', query, limit),
  
  memoryStoreSearchQuery: (query: string) => 
    ipcRenderer.invoke('memory:store-search-query', query),
  
  memoryGetRecentSearches: (limit?: number) => 
    ipcRenderer.invoke('memory:get-recent-searches', limit),
  
  // Context building for AI
  memoryBuildContext: (options?: {
    currentQuery?: string;
    sessionId?: string;
    maxTokens?: number;
    includeUserFacts?: boolean;
    includeBrowserHistory?: boolean;
  }) => ipcRenderer.invoke('memory:build-context', options),
  
  memoryGetContextPrompt: (options?: {
    currentQuery?: string;
    sessionId?: string;
    maxTokens?: number;
  }) => ipcRenderer.invoke('memory:get-context-prompt', options),
  
  memoryGetBrowserState: () => ipcRenderer.invoke('memory:get-browser-state'),
  
  // Memory management
  memoryGetStats: () => ipcRenderer.invoke('memory:get-stats'),
  memoryClearAll: () => ipcRenderer.invoke('memory:clear-all'),
  memoryClearConversations: () => ipcRenderer.invoke('memory:clear-conversations'),
  memoryClearBrowser: () => ipcRenderer.invoke('memory:clear-browser'),
  memoryExport: () => ipcRenderer.invoke('memory:export'),
  
  // Memory event listeners
  onMemoryMessageStored: (callback: (message: any) => void) => {
    const handler = (_: any, message: any) => callback(message);
    ipcRenderer.on('memory:message-stored', handler);
    return () => ipcRenderer.removeListener('memory:message-stored', handler);
  },
  onMemoryFactStored: (callback: (fact: any) => void) => {
    const handler = (_: any, fact: any) => callback(fact);
    ipcRenderer.on('memory:fact-stored', handler);
    return () => ipcRenderer.removeListener('memory:fact-stored', handler);
  },
  onMemoriesCleared: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('memory:cleared', handler);
    return () => ipcRenderer.removeListener('memory:cleared', handler);
  },
});

// Also expose as electronAPI for mini player window
contextBridge.exposeInMainWorld('electronAPI', {
  // Mini player specific APIs (for use in mini player window)
  getMiniPlayerTabs: () => ipcRenderer.invoke('mini-player:get-tabs'),
  miniPlayerAddTab: (url: string) => ipcRenderer.invoke('mini-player:add-tab', url),
  miniPlayerSwitchTab: (tabId: string) => ipcRenderer.invoke('mini-player:switch-tab', tabId),
  miniPlayerCloseTab: (tabId: string) => ipcRenderer.invoke('mini-player:close-tab', tabId),
  miniPlayerRestoreToTab: (tabId?: string) => ipcRenderer.invoke('mini-player:restore-to-tab', tabId),
  miniPlayerMinimize: () => ipcRenderer.invoke('mini-player:minimize'),
  miniPlayerExpand: () => ipcRenderer.invoke('mini-player:expand'),
  miniPlayerToggleSize: () => ipcRenderer.invoke('mini-player:toggle-size'),
  miniPlayerClose: () => ipcRenderer.invoke('mini-player:close'),
  miniPlayerUpdateTabTitle: (tabId: string, title: string) => 
    ipcRenderer.send('mini-player:update-tab-title', tabId, title),
  miniPlayerUpdateTabFavicon: (tabId: string, favicon: string) => 
    ipcRenderer.send('mini-player:update-tab-favicon', tabId, favicon),
  startWindowDrag: () => ipcRenderer.send('mini-player:start-drag'),
  
  // Event listeners
  onMiniPlayerTabsUpdated: (callback: (tabs: any[]) => void) => {
    const handler = (_: any, tabs: any[]) => callback(tabs);
    ipcRenderer.on('mini-player:tabs-updated', handler);
    return () => ipcRenderer.removeListener('mini-player:tabs-updated', handler);
  },
  onMiniPlayerVibrancyUpdate: (callback: (color: { hex: string; rgb: string }) => void) => {
    const handler = (_: any, color: { hex: string; rgb: string }) => callback(color);
    ipcRenderer.on('mini-player:vibrancy-update', handler);
    return () => ipcRenderer.removeListener('mini-player:vibrancy-update', handler);
  },
});
