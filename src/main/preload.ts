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
    newSession?: { goal: string; context?: string }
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

  // Find in page
  findInPage: (text: string) => ipcRenderer.send('find-in-page', text),
  findNext: () => ipcRenderer.send('find-next'),
  findPrevious: () => ipcRenderer.send('find-previous'),
  stopFind: () => ipcRenderer.send('stop-find'),

  // Zoom
  zoomIn: () => ipcRenderer.send('zoom-in'),
  zoomOut: () => ipcRenderer.send('zoom-out'),
  zoomReset: () => ipcRenderer.send('zoom-reset'),
  getZoom: () => ipcRenderer.invoke('get-zoom'),

  // Sidebar
  toggleSidebar: (expanded: boolean) => ipcRenderer.send('sidebar-toggle', expanded),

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

  // ============= Utilities =============
  getCurrentUrl: () => ipcRenderer.invoke('get-current-url'),

  // ============= Sid AI Companion =============
  sidEnable: () => ipcRenderer.invoke('sid-enable'),
  sidDisable: () => ipcRenderer.invoke('sid-disable'),
  sidIsActive: () => ipcRenderer.invoke('sid-is-active'),
  sidGetConfig: () => ipcRenderer.invoke('sid-get-config'),
  sidUpdateConfig: (config: any) => ipcRenderer.invoke('sid-update-config', config),
  sidGetStats: () => ipcRenderer.invoke('sid-get-stats'),
  sidGetMemoryContext: () => ipcRenderer.invoke('sid-get-memory-context'),
  sidGetFullContext: () => ipcRenderer.invoke('sid-get-full-context'),
  sidSendMessage: (message: string) => ipcRenderer.invoke('sid-send-message', message),
});
