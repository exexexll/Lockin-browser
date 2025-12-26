export {};

declare global {
  interface Window {
    lockin: {
      // Window controls
      minimize: () => void;
      maximize: () => void;
      close: () => void;
      isFullscreen: () => Promise<boolean>;
      onFullscreenChange: (callback: (isFullscreen: boolean) => void) => (() => void);

      // Navigation
      navigate: (url: string) => void;
      goBack: () => void;
      goForward: () => void;
      refresh: () => void;
      stop: () => void;

      // Sidebar
      toggleSidebar: (expanded: boolean) => void;

      // Session management
      createSession: (data: { goal: string; context: string; files?: string[] }) => Promise<any>;
      endSession: (sessionId: string) => Promise<any>;
      getSessions: () => Promise<any[]>;
      getCurrentSession: () => Promise<any>;
      getSessionStats: (sessionId: string) => Promise<any>;
      onSessionStarted?: (callback: (session: any) => void) => (() => void);
      onSessionEnded?: (callback: (data: { sessionId: string; summary: any }) => void) => (() => void);
      onSessionsUpdated?: (callback: (sessions: any[]) => void) => (() => void);

      // Profile management
      createProfile: (data: { name: string; email: string; password: string }) => Promise<any>;
      login: (data: { email: string; password: string }) => Promise<any>;
      logout: () => Promise<any>;
      getProfiles: () => Promise<any[]>;
      getCurrentProfile: () => Promise<any>;
      switchProfile: (profileId: string) => Promise<any>;

      // Browser import
      getAvailableBrowsers: () => Promise<any[]>;
      importBrowserData: (data: { browser: string; options: any }) => Promise<any>;

      // Privacy
      getPrivacySettings: () => Promise<any>;
      updatePrivacySettings: (settings: any) => Promise<any>;
      clearBrowsingData: (options: any) => Promise<any>;

      // Theme
      getTheme: () => Promise<any>;
      setTheme: (theme: any) => Promise<any>;

      // AI settings
      setOpenAIKey: (key: string) => Promise<boolean>;
      getOpenAIKey: () => Promise<string>;

      // File dialog
      openFileDialog: () => Promise<string[]>;

      // Event listeners
      onUrlChanged: (callback: (url: string) => void) => () => void;
      onTitleChanged: (callback: (title: string) => void) => () => void;
      onLoadingChanged: (callback: (loading: boolean) => void) => () => void;
      onDistractionDetected: (callback: (data: any) => void) => () => void;
      onThemeChanged: (callback: (theme: any) => void) => () => void;
      
      // Album events
      onShowAlbumPicker?: (callback: (data: { selectedText: string; sourceUrl: string; sourceTitle: string; openCreateModal?: boolean }) => void) => () => void;
      onAlbumItemAdded?: (callback: (data: { albumId: string; albumName: string }) => void) => () => void;
      
      // Album management
      getAlbums?: () => Promise<any[]>;
      addAlbumItem?: (data: { albumId: string; text: string; sourceUrl?: string; sourceTitle?: string }) => Promise<any>;
      
      // Tab Albums (tab grouping/folders)
      getTabAlbums?: () => Promise<Array<{
        id: string;
        name: string;
        color: string;
        isExpanded: boolean;
        isVisible: boolean;
        position: number;
        tabIds: string[];
        createdAt: string;
        updatedAt: string;
        createdBy: 'user' | 'ai';
        aiCategory?: string;
      }>>;
      createTabAlbum?: (data: { name: string; color?: string; createdBy?: 'user' | 'ai'; aiCategory?: string }) => Promise<any>;
      getTabAlbum?: (id: string) => Promise<any>;
      updateTabAlbum?: (id: string, updates: any) => Promise<any>;
      toggleTabAlbumExpansion?: (id: string) => Promise<any>;
      deleteTabAlbum?: (id: string) => Promise<void>;
      addTabToAlbum?: (albumId: string, tabId: string) => Promise<void>;
      removeTabFromAlbum?: (tabId: string) => Promise<void>;
      getAlbumForTab?: (tabId: string) => Promise<any>;
      getUnalbumizedTabIds?: () => Promise<string[]>;
      
      // AI Research History  
      saveResearchHistory?: (data: { 
        query: string; 
        refinedQuery: string | null; 
        summary: string; 
        totalResults: number; 
        albumsCreated: string[]; 
        chatHistory: any[] 
      }) => Promise<string>;
      getResearchHistory?: (limit?: number) => Promise<Array<{
        id: string;
        query: string;
        refinedQuery?: string;
        summary: string;
        totalResults: number;
        albumsCreated: string[];
        createdAt: string;
        deviceType: string;
        chatHistory: any[];
      }>>;
      getResearchById?: (id: string) => Promise<any>;
      
      // Multi-window management
      createNewWindow?: (options?: { url?: string }) => Promise<number>;
      reorderTabs?: (tabIds: string[]) => void;
      
      // Focus Lock
      focusLockGetRunningApps?: () => Promise<Array<{ name: string; bundleId: string; icon?: string; isAllowed: boolean }>>;
      focusLockActivate?: (data: { sessionId: string; allowedApps: string[] }) => Promise<boolean>;
      focusLockDeactivate?: (force?: boolean) => Promise<boolean>;
      focusLockGetState?: () => Promise<{
        isLocked: boolean;
        sessionId: string | null;
        allowedApps: string[];
        hiddenWindows: string[];
        lockedAt: Date | null;
      }>;
      focusLockIsLocked?: () => Promise<boolean>;
      onFocusLockStateChanged?: (callback: (state: any) => void) => (() => void);
      onFocusLockViolation?: (callback: (data: { app: string; message: string }) => void) => (() => void);
      
      // Ghost Autocomplete
      ghostPaste?: () => Promise<{ success: boolean }>;

      // AI Research Concierge
      createResearch?: (query: string, options?: { maxResults?: number; targetDeviceIds?: string[] }) => Promise<any>;
      getResearchStatus?: (workspaceId: string) => Promise<any>;
      getResearchWorkspaces?: () => Promise<any[]>;
      cancelResearch?: (workspaceId: string) => Promise<void>;

      // Streaming Research API - provides typewriter effect for text
      createResearchStreaming?: (query: string, requestId: string) => Promise<{ started: boolean; requestId?: string; error?: string }>;
      cancelResearchStreaming?: (requestId: string) => Promise<{ cancelled: boolean }>;
      
      // Streaming research event listener (single channel for all events)
      onResearchEvent?: (callback: (event: { type: string; requestId: string; data: any }) => void) => () => void;
      
      // Streaming follow-up API - contextual chat with existing results
      followUpStreaming?: (
        requestId: string,
        originalQuery: string,
        chatHistory: Array<{ role: 'user' | 'assistant'; content: string }>,
        followUpQuestion: string,
        currentResults: any[]
      ) => Promise<{ started: boolean; error?: string }>;
      
      // Follow-up streaming event listener
      onFollowUpEvent?: (callback: (event: { type: string; requestId: string; data: any }) => void) => () => void;

      // Device Sync
      getDevices?: () => Promise<{
        devices: Array<{
          id: string;
          name: string;
          type: 'desktop' | 'mobile' | 'web';
          platform: string;
          isOnline: boolean;
          lastSeenAt: string;
          currentTab?: { url: string; title: string; favicon?: string };
          tabCount: number;
        }>;
        currentDeviceId: string | null;
        isConnected: boolean;
        lastSyncAt: string | null;
        pendingChanges: number;
      }>;
      syncNow?: () => Promise<void>;
      sendTabToDevice?: (deviceId: string, url: string, title: string) => Promise<void>;
      onDeviceUpdate?: (callback: (device: any) => void) => (() => void);
      onSyncStatusUpdate?: (callback: (status: any) => void) => (() => void);
      
      // Cloud Authentication
      authLogin?: (email: string, password: string) => Promise<{ success: boolean; user?: any; error?: string }>;
      authRegister?: (email: string, password: string, name: string) => Promise<{ success: boolean; user?: any; error?: string }>;
      authLogout?: () => Promise<{ success: boolean }>;
      getAuthStatus?: () => Promise<{ isAuthenticated: boolean; user?: any }>;
      devBypassAuth?: () => Promise<{ success: boolean; user?: any; error?: string }>;

      // Utilities
      getCurrentUrl?: () => Promise<string>;
      
      // Toast and network notifications
      onShowToast?: (callback: (data: { message: string; type: 'success' | 'error' }) => void) => (() => void);
      onNetworkError?: (callback: (data: { tabId: string; error: string }) => void) => (() => void);

      // Built-in Extensions
      getExtensions?: () => Promise<BuiltInExtension[]>;
      getExtension?: (id: string) => Promise<BuiltInExtension | null>;
      toggleExtension?: (id: string) => Promise<boolean>;
      updateExtensionConfig?: (id: string, config: Record<string, any>) => Promise<void>;
      addUserExtension?: (data: { name: string; description: string; code: string; matchPatterns?: string[] }) => Promise<BuiltInExtension>;
      deleteExtension?: (id: string) => Promise<void>;
      reinjectExtension?: (id: string) => Promise<boolean>;

      // Sid AI Companion
      sidEnable?: () => Promise<{ success: boolean }>;
      sidDisable?: () => Promise<{ success: boolean }>;
      sidIsActive?: () => Promise<boolean>;
      sidGetConfig?: () => Promise<{
        enabled: boolean;
        mode: 'focus' | 'companion' | 'hybrid';
        sassLevel: 'mild' | 'medium' | 'savage';
        popupFrequency: 'low' | 'medium' | 'high';
        enableCamera: boolean;
        enableOCR: boolean;
        distractionThreshold: number;
        cooldownAfterDismiss: number;
        cooldownAfterConversation: number;
        maxPopupsPerHour: number;
        quietHoursStart?: number;
        quietHoursEnd?: number;
        proactiveChat: boolean;
        shareInsights: boolean;
        rememberEverything: boolean;
      }>;
      sidUpdateConfig?: (config: any) => Promise<{ success: boolean }>;
      sidGetStats?: () => Promise<{
        totalInteractions: number;
        totalConversations: number;
        dismissRate: string;
        relationshipLevel: number;
        currentMood: string;
        topDistractionSites: Array<{ site: string; count: number }>;
      }>;
      sidGetMemoryContext?: () => Promise<any>;
      sidGetFullContext?: () => Promise<{
        userProfile: any;
        emotionalState: any;
        browsingContext: any;
        recentInteractions: any[];
        browserContext: string;
        config: any;
        isActive: boolean;
      }>;
      sidSendMessage?: (message: string) => Promise<{
        success: boolean;
        response?: string;
        popupId?: string;
        error?: string;
      }>;

      // Chrome Extensions (Web Store)
      chromeExt?: {
        // Get all installed Chrome extensions
        getAll: () => Promise<ChromeExtension[]>;
        // Get single extension
        get: (extensionId: string) => Promise<ChromeExtension | null>;
        // Get quick toggle extensions
        getQuickToggle: () => Promise<ChromeExtension[]>;
        // Get enabled extensions
        getEnabled: () => Promise<ChromeExtension[]>;
        // Install from Web Store
        install: (extensionId: string) => Promise<ChromeExtensionInstallResult>;
        // Install from local directory
        installLocal: () => Promise<ChromeExtensionInstallResult>;
        // Uninstall extension
        uninstall: (extensionId: string) => Promise<boolean>;
        // Enable extension
        enable: (extensionId: string) => Promise<boolean>;
        // Disable extension
        disable: (extensionId: string) => Promise<boolean>;
        // Toggle extension
        toggle: (extensionId: string) => Promise<boolean>;
        // Set quick toggle state
        setQuickToggle: (extensionId: string, enabled: boolean) => Promise<boolean>;
        // Grant permissions
        grantPermissions: (extensionId: string) => Promise<boolean>;
        // Deny permissions (removes extension)
        denyPermissions: (extensionId: string) => Promise<void>;
        // Get permission descriptions
        getPermissionDescriptions: (permissions: string[]) => Promise<Array<{ permission: string; description: string }>>;
        // Open extension popup
        openPopup: (extensionId: string, anchorBounds?: { x: number; y: number; width: number; height: number }) => Promise<void>;
        // Open extension options
        openOptions: (extensionId: string) => Promise<void>;
        // Check for updates
        checkUpdates: () => Promise<Array<{ extensionId: string; currentVersion: string; newVersion: string }>>;
        // Update extension
        update: (extensionId: string) => Promise<ChromeExtensionInstallResult>;
        // Search Web Store
        searchWebStore: (query: string) => Promise<WebStoreExtension[]>;
        // Get popular extensions
        getPopular: () => Promise<WebStoreExtension[]>;
        // Get Web Store extension details
        getWebStoreDetails: (extensionId: string) => Promise<WebStoreExtension | null>;
        // Get Web Store categories
        getCategories: () => Promise<WebStoreCategory[]>;
        // Listen for install progress
        onInstallProgress: (callback: (data: ChromeExtensionProgress) => void) => (() => void);
        // Listen for update progress
        onUpdateProgress: (callback: (data: ChromeExtensionProgress) => void) => (() => void);
        // Listen for extension state changes
        onExtensionUpdated: (callback: (extension: ChromeExtension) => void) => (() => void);
        // Listen for reload required (when extension is disabled)
        onReloadRequired: (callback: (data: { extensionId: string; extensionName: string; action: string }) => void) => (() => void);
      };
    };
  }

  // Built-in Extension type
  interface BuiltInExtension {
    id: string;
    name: string;
    description: string;
    version: string;
    icon: string;
    author: string;
    type: 'builtin' | 'user';
    enabled: boolean;
    config: Record<string, any>;
    createdAt: string;
  }

  // Chrome Extension types
  interface ChromeExtension {
    id: string;
    webStoreId?: string;
    name: string;
    version: string;
    description: string;
    author: string;
    iconPath?: string;
    iconBase64?: string;
    manifestVersion: 2 | 3;
    source: 'webstore' | 'local' | 'url';
    installedAt: string;
    updatedAt: string;
    localPath: string;
    enabled: boolean;
    loaded: boolean;
    quickToggle: boolean;
    permissions: string[];
    hostPermissions: string[];
    permissionsGranted: boolean;
    webStoreUrl?: string;
    rating?: number;
    userCount?: string;
    hasPopup: boolean;
    hasOptions: boolean;
    hasBackground: boolean;
    hasContentScripts: boolean;
  }

  interface ChromeExtensionInstallResult {
    success: boolean;
    extension?: ChromeExtension;
    error?: string;
    requiresPermission?: boolean;
    permissions?: string[];
  }

  interface ChromeExtensionProgress {
    extensionId: string;
    phase: 'downloading' | 'extracting' | 'verifying' | 'complete' | 'error';
    progress: number;
    message: string;
  }

  interface WebStoreExtension {
    id: string;
    name: string;
    shortName?: string;
    description: string;
    version: string;
    author: string;
    authorUrl?: string;
    iconUrl: string;
    largeIconUrl?: string;
    screenshotUrls?: string[];
    rating: number;
    ratingCount: number;
    userCount: string;
    userCountNumber: number;
    category: string;
    categorySlug: string;
    lastUpdated?: string;
    size?: string;
    languages?: string[];
    permissions?: string[];
    offeredBy: string;
    websiteUrl?: string;
    privacyPolicyUrl?: string;
    isFeatured?: boolean;
    manifestVersion?: number;
    webStoreUrl: string;
  }

  interface WebStoreCategory {
    name: string;
    slug: string;
    iconUrl?: string;
  }
}

// Image module declarations
declare module '*.png' {
  const value: string;
  export default value;
}

declare module '*.jpg' {
  const value: string;
  export default value;
}

declare module '*.jpeg' {
  const value: string;
  export default value;
}

declare module '*.svg' {
  const value: string;
  export default value;
}
