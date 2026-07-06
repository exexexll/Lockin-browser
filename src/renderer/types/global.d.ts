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
      toggleSidebar: (expanded: boolean) => Promise<boolean>;
      onSidebarWidthUpdate: (callback: (width: number) => void) => () => void;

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

      // Content Filter Whitelist
      getContentWhitelist: () => Promise<string[]>;
      addToContentWhitelist: (domain: string) => Promise<boolean>;
      removeFromContentWhitelist: (domain: string) => Promise<boolean>;
      unblockForSession: (url: string) => Promise<boolean>;
      isWhitelisted: (url: string) => Promise<boolean>;
      onWhitelistUpdated: (callback: (list: string[]) => void) => () => void;
      
      // Keyword Whitelist (for search terms)
      getKeywordWhitelist: () => Promise<string[]>;
      addKeywordToWhitelist: (keyword: string) => Promise<boolean>;
      removeKeywordFromWhitelist: (keyword: string) => Promise<boolean>;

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
        results?: any[]; // Full source results (added in latest update)
        keyInsights?: string[]; // Key insights from research
      }>>;
      getResearchById?: (id: string) => Promise<any>;
      
      // Multi-window management
      createNewWindow?: (options?: { 
        url?: string; 
        inheritSession?: boolean;
        newSession?: { goal: string; context?: string };
        isBreakout?: boolean;
      }) => Promise<number>;
      reorderTabs?: (tabIds: string[]) => void;
      
      // Focus Lock
      focusLockGetRunningApps?: () => Promise<Array<{ name: string; bundleId: string; icon?: string; isAllowed: boolean }>>;
      focusLockActivate?: (data: { sessionId: string; allowedApps: string[] }) => Promise<boolean>;
      focusLockDeactivate?: (force?: boolean) => Promise<boolean>;
      focusLockForceUnlock?: () => Promise<boolean>;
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
      
      // ============= Sid 2.0 Research Events =============
      onSidResearchStart?: (callback: (data: { requestId: string; query: string }) => void) => (() => void);
      onSidResearchProgress?: (callback: (data: { requestId: string; progress: number; stage: string; message?: string }) => void) => (() => void);
      onSidResearchResult?: (callback: (data: { requestId: string; query: string; results: any[]; summary?: string; sources?: string[] }) => void) => (() => void);
      onSidResearchError?: (callback: (data: { requestId: string; error: { code: string; message: string } }) => void) => (() => void);
      
      // Tool Calling Events (for multi-step agentic tool execution)
      onSidToolCallStart?: (callback: (event: { id: string; toolName: string; parameters: Record<string, any>; status: string; timestamp: number; stepNumber?: number; totalSteps?: number }) => void) => (() => void);
      onSidToolCallProgress?: (callback: (event: { id: string; toolName: string; status: string; stepNumber?: number; totalSteps?: number }) => void) => (() => void);
      onSidToolCallComplete?: (callback: (event: { id: string; toolName?: string; result?: any; timestamp?: number }) => void) => (() => void);
      onSidToolCallError?: (callback: (event: { id: string; toolName?: string; error: string; timestamp?: number }) => void) => (() => void);
      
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

      // Default Browser
      isDefaultBrowser?: () => Promise<boolean>;
      setAsDefaultBrowser?: () => Promise<boolean>;
      openDefaultBrowserSettings?: () => Promise<boolean>;
      
      // Toast and network notifications
      onShowToast?: (callback: (data: { message: string; type: 'success' | 'error' }) => void) => (() => void);
      onNetworkError?: (callback: (data: { tabId: string; error: string }) => void) => (() => void);
      onReloadInternalPage?: (callback: () => void) => (() => void);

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

      // Sid 2.0 Orchestrator
      sidOrchestratorStatus?: () => Promise<{
        isConnected: boolean;
        isConnecting: boolean;
        connectionState: 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
        reconnectAttempts: number;
        lastHeartbeat: number;
        hasJwtToken: boolean;
      }>;
      
      // Sid 2.0 Voice Command & Research APIs
      sidSendVoiceCommand?: (command: {
        transcript: string;
        mode?: 'regular' | 'deep-research';
        context?: { currentUrl?: string; activeTab?: any };
      }) => Promise<{ success: boolean; data?: any; error?: { message: string } }>;
      
      sidStartResearch?: (query: string, mode?: 'regular' | 'deep-research', sources?: string[]) => Promise<{
        success: boolean;
        requestId?: string;
        error?: { message: string };
      }>;

      // ============= Sid Chat History (Persistence) =============
      sidChatGetConversations?: (profileId?: string, limit?: number) => Promise<Array<{
        id: string;
        title: string;
        created_at: string;
        updated_at: string;
        profile_id?: string;
        mode: 'voice' | 'text';
        is_pinned: boolean;
      }>>;
      
      sidChatGetOrCreateCurrent?: (profileId?: string) => Promise<{
        conversation: {
          id: string;
          title: string;
          created_at: string;
          updated_at: string;
          profile_id?: string;
          mode: 'voice' | 'text';
          is_pinned: boolean;
        } | null;
        messages: Array<{
          id: string;
          conversation_id: string;
          role: 'user' | 'assistant';
          content: string;
          timestamp: string;
          metadata?: string;
        }>;
      }>;
      
      sidChatCreateConversation?: (data: { title?: string; profileId?: string; mode?: 'voice' | 'text' }) => Promise<{
        success: boolean;
        conversationId?: string;
        error?: string;
      }>;
      
      sidChatGetMessages?: (conversationId: string, limit?: number) => Promise<Array<{
        id: string;
        conversation_id: string;
        role: 'user' | 'assistant';
        content: string;
        timestamp: string;
        metadata?: string;
      }>>;
      
      sidChatAddMessage?: (data: { 
        conversationId: string; 
        role: 'user' | 'assistant'; 
        content: string;
        metadata?: Record<string, any>;
      }) => Promise<{ success: boolean; messageId?: string; error?: string }>;
      
      sidChatUpdateConversation?: (conversationId: string, updates: { title?: string; is_pinned?: boolean }) => Promise<{
        success: boolean;
        error?: string;
      }>;
      
      sidChatDeleteConversation?: (conversationId: string) => Promise<{
        success: boolean;
        error?: string;
      }>;
      
      sidChatClearMessages?: (conversationId: string) => Promise<{
        success: boolean;
        error?: string;
      }>;
      
      sidChatClearAllHistory?: (profileId?: string) => Promise<{
        success: boolean;
        error?: string;
      }>;

      // Sid 2.0 Research Events
      onSidResearchStart?: (callback: (data: { requestId: string; query: string }) => void) => (() => void);
      onSidResearchProgress?: (callback: (data: { requestId: string; progress: number; stage: string; message?: string }) => void) => (() => void);
      onSidResearchResult?: (callback: (data: { requestId: string; query: string; results: any[]; summary?: string; sources?: string[] }) => void) => (() => void);
      onSidResearchError?: (callback: (data: { requestId: string; error: { code: string; message: string } }) => void) => (() => void);
      
      // Tool Calling Events (for multi-step agentic tool execution)
      onSidToolCallStart?: (callback: (event: { id: string; toolName: string; parameters: Record<string, any>; status: string; timestamp: number; stepNumber?: number; totalSteps?: number }) => void) => (() => void);
      onSidToolCallProgress?: (callback: (event: { id: string; toolName: string; status: string; stepNumber?: number; totalSteps?: number }) => void) => (() => void);
      onSidToolCallComplete?: (callback: (event: { id: string; toolName?: string; result?: any; timestamp?: number }) => void) => (() => void);
      onSidToolCallError?: (callback: (event: { id: string; toolName?: string; error: string; timestamp?: number }) => void) => (() => void);

      // Voice Services - STT (Speech-to-Text)
      voiceSttTranscribe?: (request: { audioData: ArrayBuffer; language?: string; prompt?: string }) => Promise<{
        text: string;
        language?: string;
        duration?: number;
        confidence?: number;
      }>;
      voiceSttStatus?: () => Promise<{ isInitialized: boolean; provider: string }>;

      // Voice Services - TTS (Text-to-Speech)
      voiceTtsGenerate?: (request: { text: string; config?: any }) => Promise<{ audioData: ArrayBuffer; format: string }>;
      voiceTtsGenerateStreamStart?: (request: { text: string; provider?: string; voice?: string; speed?: number }) => Promise<{ requestId: string }>;
      voiceTtsStatus?: () => Promise<{ isInitialized: boolean; providers: string[] }>;
      voiceTtsGetVoices?: (provider?: string) => Promise<Array<{ id: string; name: string; provider: string; gender?: string }>>;

      // Voice Services - TTS Events
      onVoiceTtsStreamChunk?: (callback: (data: { chunk: string; sequence: number; isFirst: boolean; isLast: boolean }) => void) => (() => void);
      onVoiceTtsStreamComplete?: (callback: () => void) => (() => void);
      onVoiceTtsStreamError?: (callback: (data: { error: string }) => void) => (() => void);

      // Voice Services - Realtime (Speech-to-Speech)
      voiceRealtimeConnect?: (config?: {
        voice?: 'alloy' | 'echo' | 'fable' | 'onyx' | 'nova' | 'shimmer';
        instructions?: string;
        temperature?: number;
      }) => Promise<{ success: boolean }>;
      voiceRealtimeDisconnect?: () => Promise<void>;
      voiceRealtimeSendAudio?: (data: { audio: string }) => Promise<void>;
      voiceRealtimeCommitAudio?: () => Promise<void>;
      voiceRealtimeClearAudio?: () => Promise<void>;
      voiceRealtimeInterrupt?: () => Promise<void>;
      voiceRealtimeSendText?: (text: string) => Promise<void>;
      voiceRealtimeStatus?: () => Promise<{ isConnected: boolean; isConnecting: boolean }>;

      // Voice Services - Realtime Events
      onVoiceRealtimeConnected?: (callback: () => void) => (() => void);
      onVoiceRealtimeDisconnected?: (callback: () => void) => (() => void);
      onVoiceRealtimeAudioDelta?: (callback: (data: { audio: string; responseId: string }) => void) => (() => void);
      onVoiceRealtimeAudioDone?: (callback: () => void) => (() => void);
      onVoiceRealtimeTranscript?: (callback: (data: { transcript: string; isFinal: boolean; role: 'user' | 'assistant' }) => void) => (() => void);
      onVoiceRealtimeError?: (callback: (data: { error: string }) => void) => (() => void);

      // Current URL
      getCurrentUrl?: () => Promise<string>;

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

      // ============= Music Visualizer =============
      // Playback controls
      musicControl?: (command: { action: string; tabId: string; time?: number; level?: number }) => Promise<boolean>;
      musicPlay?: (tabId: string) => Promise<boolean>;
      musicPause?: (tabId: string) => Promise<boolean>;
      musicToggle?: (tabId: string) => Promise<boolean>;
      musicNext?: (tabId: string) => Promise<boolean>;
      musicPrevious?: (tabId: string) => Promise<boolean>;
      musicSeek?: (tabId: string, time: number) => Promise<boolean>;
      musicVolume?: (tabId: string, level: number) => Promise<boolean>;

      // Vibrancy
      toggleMusicVibrancy?: (tabId: string) => Promise<boolean>;
      
      // Visualization
      setMusicVisualization?: (tabId: string, type: string) => Promise<boolean>;
      
      // State queries
      getMusicState?: (tabId: string) => Promise<any>;
      getAllMusicTabs?: () => Promise<any[]>;
      getMusicVibrancy?: () => Promise<any>;
      
      // Desktop media (Spotify/Apple Music desktop apps)
      activateDesktopMusicApp?: () => Promise<boolean>;
      hideDesktopMusicTab?: (tabId: string) => Promise<boolean>;
      
      // Event listeners
      onMusicStateUpdate?: (callback: (state: any) => void) => () => void;
      onMusicAudioData?: (callback: (data: { tabId: string; audioData: any }) => void) => () => void;
      onMusicTrackChanged?: (callback: (data: { tabId: string; track: any }) => void) => () => void;
      onMusicPlaybackChanged?: (callback: (data: { tabId: string; playback: any }) => void) => () => void;
      onMusicArtworkChanged?: (callback: (data: { tabId: string; artwork: any }) => void) => () => void;
      onMusicColorsExtracted?: (callback: (data: { tabId: string; colors: any }) => void) => () => void;
      onMusicVibrancyChanged?: (callback: (state: any) => void) => () => void;
      onMusicTabRemoved?: (callback: (data: { tabId: string }) => void) => () => void;

      // ============= Mini Player =============
      // Open content in mini player
      openInMiniPlayer?: (tabId: string) => Promise<string | null>;
      openUrlInMiniPlayer?: (data: { url: string; title?: string; sourceTabId?: string }) => Promise<string>;
      
      // Mini player controls
      miniPlayerClose?: () => Promise<void>;
      miniPlayerShow?: () => Promise<void>;
      miniPlayerHide?: () => Promise<void>;
      miniPlayerToggle?: () => Promise<void>;
      miniPlayerIsVisible?: () => Promise<boolean>;
      
      // Mini player tab management
      miniPlayerAddTab?: (url: string) => Promise<string>;
      miniPlayerCloseTab?: (tabId: string) => Promise<void>;
      miniPlayerSwitchTab?: (tabId: string) => Promise<void>;
      miniPlayerGetTabs?: () => Promise<Array<{ id: string; url: string; title: string; favicon: string; isActive: boolean }>>;
      miniPlayerRestoreToTab?: (tabId?: string) => Promise<void>;
      
      // Mini player size modes
      miniPlayerMinimize?: () => Promise<void>;
      miniPlayerExpand?: () => Promise<void>;
      miniPlayerRestore?: () => Promise<void>;
      miniPlayerToggleSize?: () => Promise<void>;
      
      // Mini player state
      miniPlayerGetState?: () => Promise<{
        isVisible: boolean;
        position: { x: number; y: number };
        size: { width: number; height: number };
        sizeMode: 'normal' | 'minimized' | 'expanded';
        vibrancyColor: string;
        tabs: Array<{ id: string; url: string; title: string; favicon: string; isActive: boolean }>;
      }>;
      
      // Mini player event listeners
      onMiniPlayerTabsUpdated?: (callback: (tabs: any[]) => void) => () => void;
      onMiniPlayerVibrancyUpdate?: (callback: (color: { hex: string; rgb: string }) => void) => () => void;
      onMiniPlayerStateChanged?: (callback: (state: any) => void) => () => void;
      onMiniPlayerOpenRequest?: (callback: (data: { url: string; title: string }) => void) => () => void;
      onGetSearchUrlForQuery?: (callback: (data: { query: string; openInNewTab?: boolean; openInMiniPlayer?: boolean }) => void) => () => void;
      
      // ==================== CLEANSE ====================
      
      // Start cleanse process
      cleanseStart?: (tabId: string) => Promise<{ sessionId: string; status: 'started' | 'error'; error?: string }>;
      
      // Get cleanse progress
      cleanseGetProgress?: (sessionId: string) => Promise<{ sessionId: string; stage: string; progress: number; message: string } | null>;
      
      // Get cleansed document
      cleanseGetDocument?: (sessionId: string) => Promise<{ document: CleanseDocument | null; error?: string }>;
      
      // Ask question about document
      cleanseAsk?: (request: { sessionId: string; question: string }) => Promise<void>;
      
      // Cancel ongoing cleanse
      cleanseCancel?: (sessionId: string) => Promise<{ success: boolean }>;
      
      // Copy document content
      cleanseCopy?: (sessionId: string, format: 'markdown' | 'html' | 'text') => Promise<{ success: boolean; content?: string; error?: string }>;
      
      // Get session
      cleanseGetSession?: (sessionId: string) => Promise<CleanseSession | null>;
      
      // Get session for tab
      cleanseGetSessionForTab?: (tabId: string) => Promise<CleanseSession | null>;
      
      // Check if URL is a search engine page
      cleanseIsSearchPage?: (url: string) => Promise<boolean>;
      
      // Get cached cleanse document for URL
      cleanseGetCached?: (url: string) => Promise<CleanseDocument | null>;
      
      // Clear cleanse session for a tab (on domain change)
      cleanseClearForTab?: (tabId: string) => Promise<{ success: boolean }>;
      
      // Event listeners
      onCleanseProgress?: (callback: (data: { sessionId: string; stage: string; progress: number; message: string }) => void) => () => void;
      onCleanseAnswerChunk?: (callback: (data: { sessionId: string; chunk: string; done: boolean; citations?: CleanseCitation[] }) => void) => () => void;
      
      // ==================== SID 2.0 MEMORY ====================
      // Persistent memory for voice assistant - remembers all conversations and browser activity
      
      // Initialize memory service
      memoryInitialize?: () => Promise<MemoryIPCResponse>;
      
      // Conversation memory
      memoryStoreMessage?: (message: Omit<ConversationMemory, 'id'>) => Promise<MemoryIPCResponse>;
      memoryGetSessionHistory?: (sessionId: string, limit?: number) => Promise<MemoryIPCResponse>;
      memoryGetRecentMessages?: (limit?: number) => Promise<MemoryIPCResponse>;
      memorySearchConversations?: (query: string, options?: { limit?: number; timeRange?: { start?: number; end?: number } }) => Promise<MemoryIPCResponse>;
      memoryGetByTopic?: (topic: string, limit?: number) => Promise<MemoryIPCResponse>;
      
      // Semantic memory (user facts)
      memoryStoreFact?: (fact: { category: string; fact: string; confidence: number; sourceIds: string[] }) => Promise<MemoryIPCResponse>;
      memoryGetFactsByCategory?: (category: string) => Promise<MemoryIPCResponse>;
      memoryGetAllFacts?: (minConfidence?: number) => Promise<MemoryIPCResponse>;
      
      // Browser memory
      memoryStoreBrowserActivity?: (activity: Omit<BrowserMemory, 'id'>) => Promise<MemoryIPCResponse>;
      memoryGetBrowserHistory?: (limit?: number) => Promise<MemoryIPCResponse>;
      memoryGetFrequentSites?: (limit?: number) => Promise<MemoryIPCResponse>;
      memorySearchBrowserHistory?: (query: string, limit?: number) => Promise<MemoryIPCResponse>;
      memoryStoreSearchQuery?: (query: string) => Promise<MemoryIPCResponse>;
      memoryGetRecentSearches?: (limit?: number) => Promise<MemoryIPCResponse>;
      
      // Context building for AI
      memoryBuildContext?: (options?: { currentQuery?: string; sessionId?: string; maxTokens?: number; includeUserFacts?: boolean; includeBrowserHistory?: boolean }) => Promise<MemoryIPCResponse>;
      memoryGetContextPrompt?: (options?: { currentQuery?: string; sessionId?: string; maxTokens?: number }) => Promise<MemoryIPCResponse>;
      memoryGetBrowserState?: () => Promise<MemoryIPCResponse>;
      
      // Memory management
      memoryGetStats?: () => Promise<MemoryIPCResponse>;
      memoryClearAll?: () => Promise<MemoryIPCResponse>;
      memoryClearConversations?: () => Promise<MemoryIPCResponse>;
      memoryClearBrowser?: () => Promise<MemoryIPCResponse>;
      memoryExport?: () => Promise<MemoryIPCResponse>;
      
      // Memory event listeners
      onMemoryMessageStored?: (callback: (message: ConversationMemory) => void) => () => void;
      onMemoryFactStored?: (callback: (fact: SemanticMemory) => void) => () => void;
      onMemoriesCleared?: (callback: () => void) => () => void;
      
      // ============= Browser Automation (AI-powered) =============
      // Execute a browser action using natural language
      autoAct?: (params: { 
        instruction: string; 
        tabId?: string; 
        waitForNavigation?: boolean; 
        timeout?: number;
      }) => Promise<{
        success: boolean;
        action?: string;
        element?: { selector: string; tagName: string; text?: string };
        error?: string;
      }>;
      
      // Extract structured data from the page using natural language
      autoExtract?: (params: { 
        instruction: string; 
        schema?: any; 
        tabId?: string;
      }) => Promise<{
        success: boolean;
        data?: any;
        error?: string;
      }>;
      
      // Discover interactive elements on the page
      autoObserve?: (params?: { 
        instruction?: string; 
        tabId?: string; 
        maxElements?: number;
      }) => Promise<{
        success: boolean;
        elements?: Array<{
          type: string;
          text?: string;
          selector: string;
          role?: string;
        }>;
        suggestedActions?: Array<{
          action: string;
          description: string;
          confidence: number;
        }>;
        error?: string;
      }>;
      
      // Execute a multi-step task using AI planning
      autoExecuteTask?: (params: { 
        goal: string; 
        tabId?: string; 
        maxSteps?: number;
      }) => Promise<{
        success: boolean;
        taskId?: string;
        goal?: string;
        status?: string;
        totalSteps?: number;
        completedSteps?: number;
        steps?: Array<{
          instruction: string;
          status: string;
          error?: string;
        }>;
        duration?: number;
        error?: string;
      }>;
      
      // Cancel an automation task
      autoCancelTask?: (taskId: string) => Promise<{ success: boolean; error?: string }>;
      
      // Get automation service status
      autoStatus?: () => Promise<{ isAvailable: boolean; hasAI: boolean; activeTasks: number }>;
      
      // Automation events
      onAutomationProgress?: (callback: (data: { 
        taskId: string; 
        step: number; 
        totalSteps: number; 
        instruction: string; 
        status: string;
      }) => void) => () => void;
      onAutomationComplete?: (callback: (data: { 
        taskId: string; 
        success: boolean; 
        results: any[];
      }) => void) => () => void;
      onAutomationError?: (callback: (data: { 
        taskId: string; 
        error: string; 
        step?: any;
      }) => void) => () => void;
    };
  }
  
  // Cleanse types
  interface CleanseDocument {
    id: string;
    title: string;
    summary: string;
    readTime: number;
    content: CleanseContentBlock[];
    sourceMap: CleanseSourceReference[];
    topics: string[];
    metadata: {
      url: string;
      domain: string;
      extractedAt: number;
      wordCount: number;
      language: string;
    };
  }
  
  interface CleanseContentBlock {
    id: string;
    type: 'heading' | 'paragraph' | 'image' | 'video' | 'quote' | 'list' | 'code';
    content: string | { src: string; alt?: string; caption?: string };
    level?: number;
    sourceRef: string;
  }
  
  interface CleanseSourceReference {
    id: string;
    originalText: string;
    location: string;
  }
  
  interface CleanseCitation {
    refId: string;
    quote: string;
    relevance: number;
  }
  
  interface CleanseSession {
    id: string;
    tabId: string;
    url: string;
    stage: 'idle' | 'capturing' | 'extracting' | 'restructuring' | 'complete' | 'error';
    progress: number;
    document: CleanseDocument | null;
    messages: CleanseQAMessage[];
    error?: string;
    createdAt?: number;
    updatedAt?: number;
  }
  
  interface CleanseQAMessage {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    citations?: CleanseCitation[];
    timestamp: number;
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

  // ==================== SID 2.0 MEMORY TYPES ====================
  
  interface ConversationMemory {
    id: string;
    sessionId: string;
    timestamp: number;
    role: 'user' | 'assistant' | 'system';
    content: string;
    topics: string[];
    sentiment: 'positive' | 'negative' | 'neutral';
    importance: number;
    browserContext?: {
      activeUrl?: string;
      activeTitle?: string;
      tabCount?: number;
    };
    tokenCount: number;
    metadata?: Record<string, any>;
  }

  interface SemanticMemory {
    id: string;
    category: string;
    fact: string;
    confidence: number;
    sourceIds: string[];
    createdAt: number;
    updatedAt: number;
    confirmations: number;
  }

  interface BrowserMemory {
    id: string;
    type: 'history' | 'bookmark' | 'tab_session' | 'download' | 'search';
    url?: string;
    title?: string;
    content?: string;
    timestamp: number;
    visitCount?: number;
    duration?: number;
    metadata?: Record<string, any>;
  }

  interface MemoryContext {
    recentMessages: ConversationMemory[];
    relevantPastConversations: ConversationMemory[];
    userFacts: SemanticMemory[];
    browserHistory: BrowserMemory[];
    currentBrowserState?: {
      tabs: Array<{ url: string; title: string; isActive: boolean }>;
      recentSearches: string[];
      frequentSites: Array<{ url: string; visitCount: number }>;
    };
    totalTokens: number;
  }

  interface MemoryStats {
    totalConversations: number;
    totalMessages: number;
    totalSemanticFacts: number;
    totalBrowserEntries: number;
    oldestMemory: number | null;
    newestMemory: number | null;
    storageSize: number;
  }

  interface BrowserState {
    tabs: Array<{
      id: number;
      url: string;
      title: string;
      isActive: boolean;
      isPinned: boolean;
      lastAccessed: number;
      favicon?: string;
      groupId?: string;
      groupName?: string;
    }>;
    activeTab: {
      id: number;
      url: string;
      title: string;
      isActive: boolean;
      isPinned: boolean;
      lastAccessed: number;
    } | null;
    sessions: Array<{
      id: string;
      name: string;
      tabCount: number;
      createdAt: number;
      lastAccessed: number;
      tags?: string[];
    }>;
    recentHistory: BrowserMemory[];
    patterns: {
      topDomains: Array<{ domain: string; visits: number; avgDuration: number }>;
      peakHours: number[];
      commonSearches: string[];
      frequentGroups: string[];
      avgTabCount: number;
    };
    focusLockActive: boolean;
    timestamp: number;
  }

  interface MemoryIPCResponse {
    success: boolean;
    data?: any;
    error?: string;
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
