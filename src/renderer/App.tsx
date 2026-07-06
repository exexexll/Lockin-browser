import React, { useState, useEffect, useLayoutEffect, useCallback, lazy, Suspense, memo, useMemo, useRef } from 'react';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import TabBar from './components/TabBar';
import BookmarksBar from './components/BookmarksBar';
import FindBar from './components/FindBar';
import WelcomeScreen from './components/WelcomeScreen';
import PasswordSavePrompt from './components/PasswordSavePrompt';
import Toast, { ToastData } from './components/Toast';
import StartupAnimation, { startupAnimationUtils } from './components/StartupAnimation';
import DefaultBrowserPrompt, { 
  shouldShowDefaultBrowserPrompt, 
  markDefaultBrowserPromptShown,
  dismissDefaultBrowserPromptPermanently 
} from './components/DefaultBrowserPrompt';
import { SEARCH_ENGINES, getSelectedSearchEngine } from './components/WelcomeScreen';

import { useTheme } from './hooks/useTheme';
import { useSession } from './hooks/useSession';
import { useProfile } from './hooks/useProfile';
import { useTabs } from './hooks/useTabs';
import { useMusicVisualizer } from './hooks/useMusicVisualizer';
import { preloadAllComponents, throttle } from './utils/preload';

// Music Visualizer Components
import { BrowserVibrancy } from './components/MusicVisualizer/BrowserVibrancy';

// Lazy load heavy components - they load on demand, not at startup
const SessionModal = lazy(() => import('./components/SessionModal'));
const SettingsModal = lazy(() => import('./components/SettingsModal'));
const ProfileModal = lazy(() => import('./components/ProfileModal'));
const ImportModal = lazy(() => import('./components/ImportModal'));
const HistoryModal = lazy(() => import('./components/HistoryModal'));
const AlbumPanel = lazy(() => import('./components/AlbumPanel'));
const ExtensionPanel = lazy(() => import('./components/ExtensionPanel'));
const FocusLockModal = lazy(() => import('./components/FocusLockModal'));
const DeviceSyncPanel = lazy(() => import('./components/DeviceSyncPanel'));
const TabAlbumsPanel = lazy(() => import('./components/TabAlbumsPanel'));
const SessionDetails = lazy(() => import('./components/SessionDetails'));
const DistractionAlert = lazy(() => import('./components/DistractionAlert'));
const SearchWarning = lazy(() => import('./components/SearchWarning'));
const OfflineGame = lazy(() => import('./components/OfflineGame'));
const DownloadsPanel = lazy(() => import('./components/DownloadsPanel'));
import BoostSidebar from './components/BoostSidebar';
import { CleanseOverlay, useCleanse } from './components/Cleanse';

declare global {
  interface Window {
    lockin: any;
  }
}

// Loading fallback - only shown for heavy components that aren't preloaded
const LoadingFallback = memo(() => (
  <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
    <div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full loading-spinner" />
  </div>
));

// Invisible fallback for preloaded components - no spinner shown
const InvisibleFallback = memo(() => null);

function App() {
  const [sidebarExpanded, setSidebarExpanded] = useState(false); // Start collapsed
  const [showSessionModal, setShowSessionModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showAlbumsPanel, setShowAlbumsPanel] = useState(false);
  const [albumPickerData, setAlbumPickerData] = useState<{ selectedText: string; sourceUrl: string; sourceTitle: string; targetAlbumId?: string; initialSelectedAlbumId?: string } | null>(null);
  const [toasts, setToasts] = useState<ToastData[]>([]);
  const [showExtensionsPanel, setShowExtensionsPanel] = useState(false);
  const [showDownloads, setShowDownloads] = useState(false);
  const [showBookmarksBar, setShowBookmarksBar] = useState(true);
  const [showFindBar, setShowFindBar] = useState(false);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [showTopBarMenu, setShowTopBarMenu] = useState(false);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [distraction, setDistraction] = useState<any>(null);
  const [searchWarning, setSearchWarning] = useState<{ query: string; warning: string; goal: string; url?: string } | null>(null);
  const [passwordPrompt, setPasswordPrompt] = useState<{ url: string; username: string; password: string } | null>(null);
  const [bookmarks, setBookmarks] = useState<{ url: string; title: string }[]>([]);
  // DEDICATED state for star icon - updated SYNCHRONOUSLY on click, no derived values
  const [starFilledForUrl, setStarFilledForUrl] = useState<string | null>(null);
  const [googleAccounts, setGoogleAccounts] = useState<{ email: string; name: string; picture?: string; isActive: boolean }[]>([]);
  const [showFocusLockModal, setShowFocusLockModal] = useState(false);
  const [focusLockActive, setFocusLockActive] = useState(false);
  const [showDeviceSyncPanel, setShowDeviceSyncPanel] = useState(false);
  const [showTabAlbumsPanel, setShowTabAlbumsPanel] = useState(false);
  const [sessionSettings, setSessionSettings] = useState({ showWelcomePageDuringSession: true });
  const [isSyncConnected, setIsSyncConnected] = useState(false);
  const [isBookmarksCollapsed, setIsBookmarksCollapsed] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [showOfflineGame, setShowOfflineGame] = useState(false);
  const [showBoostPanel, setShowBoostPanel] = useState(false);
  const [activeView, setActiveView] = useState<'browse' | 'agent'>('browse');
  
  // Startup animation - show for first-time users or if setting enabled
  const [showStartupAnimation, setShowStartupAnimation] = useState(() => {
    return startupAnimationUtils.shouldShowAnimation();
  });

  // Default browser prompt - shown occasionally on welcome page
  const [showDefaultBrowserPrompt, setShowDefaultBrowserPrompt] = useState(false);

  // CRITICAL: Hide web content IMMEDIATELY if startup animation is active
  // This must run before any other effects to prevent BrowserView from covering the animation
  useLayoutEffect(() => {
    if (showStartupAnimation) {
      window.lockin?.hideWebContent?.();
    }
  }, []); // Empty deps - only run once on mount

  const { theme, setTheme, accentColor, translucentColor } = useTheme();
  const { currentSession, sessions, startSession, endSession, refreshSessions } = useSession();
  const { currentProfile, profiles, login, logout, createProfile, switchProfile } = useProfile();
  const { tabs, activeTab, createTab, closeTab, switchTab: baseSwitchTab } = useTabs();
  
  // Music visualizer hook - manages vibrancy state (music controls moved to TabBar)
  const { vibrancy, musicTabs } = useMusicVisualizer();
  
  // Desktop music tab IDs (Spotify, Apple Music desktop apps)
  const DESKTOP_TAB_PREFIX = 'desktop-';
  
  // Create synthetic tabs for desktop music sources
  const desktopMusicTabs = useMemo(() => {
    return musicTabs
      .filter(mt => mt.tabId.startsWith(DESKTOP_TAB_PREFIX))
      .map(mt => ({
        id: mt.tabId,
        url: mt.platform === 'spotify' ? 'spotify://open' : 'music://open',
        title: mt.track?.title && mt.track?.artist 
          ? `${mt.track.title} - ${mt.track.artist}`
          : mt.platform === 'spotify' ? 'Spotify' : 'Apple Music',
        favicon: mt.artwork?.url || (mt.platform === 'spotify' 
          ? 'https://open.spotify.com/favicon.ico' 
          : 'https://music.apple.com/favicon.ico'),
        isLoading: false,
        canGoBack: false,
        canGoForward: false,
        isActive: false,
        zoomLevel: 1,
        isDesktopMusic: true,
      }));
  }, [musicTabs]);
  
  // Track desktop tab positions (persisted in state)
  const [desktopTabPositions, setDesktopTabPositions] = useState<Map<string, number>>(new Map());
  
  // Combined tabs: regular tabs + desktop music tabs (with user-defined positions)
  const combinedTabs = useMemo(() => {
    const result = [...tabs];
    
    // Insert desktop tabs at their saved positions, or at the end
    for (const desktopTab of desktopMusicTabs) {
      const savedPosition = desktopTabPositions.get(desktopTab.id);
      if (savedPosition !== undefined && savedPosition < result.length) {
        result.splice(savedPosition, 0, desktopTab);
      } else {
        result.push(desktopTab);
      }
    }
    
    return result;
  }, [tabs, desktopMusicTabs, desktopTabPositions]);
  
  // Enhanced switchTab that handles desktop music tabs
  const switchTab = useCallback(async (tabId: string) => {
    if (tabId.startsWith(DESKTOP_TAB_PREFIX)) {
      // Desktop music tab - bring the app to front
      console.log('[App] Activating desktop music app for tab:', tabId);
      try {
        await window.lockin?.activateDesktopMusicApp?.();
      } catch (e) {
        console.error('[App] Failed to activate desktop app:', e);
      }
      return;
    }
    // Regular tab
    await baseSwitchTab(tabId);
  }, [baseSwitchTab]);
  
  // Cleanse hook - AI page extraction (pass current URL for domain change detection)
  const cleanse = useCleanse(activeTab?.id || null, activeTab?.url);
  const [showCleanseView, setShowCleanseView] = useState(false);
  const [showOriginalPage, setShowOriginalPage] = useState(false); // Toggle to view original while cleanse is active
  
  // Store cleanse view state per tab - persists when switching tabs
  const cleanseViewStatePerTab = useRef<Map<string, boolean>>(new Map());
  const prevTabId = useRef<string | null>(null);
  
  // Helper to check if URL is a blocked page locally
  const isBlockedUrl = useCallback((url: string | null | undefined): boolean => {
    if (!url || url === '' || url === 'about:blank') return true;
    const blockedPatterns = [
      /^about:/, /^chrome:/, /^chrome-extension:/, /^electron:/, /^file:/,
      /^data:/, /^javascript:/, /^blob:/, /^lockin:/
    ];
    return blockedPatterns.some(p => p.test(url));
  }, []);
  
  // Save cleanse view state when switching tabs, restore when coming back
  useEffect(() => {
    const currentTabId = activeTab?.id || null;
    const currentUrl = activeTab?.url;
    
    // Save state for previous tab before switching
    if (prevTabId.current && prevTabId.current !== currentTabId) {
      cleanseViewStatePerTab.current.set(prevTabId.current, showCleanseView);
    }
    
    // Restore state for new tab - BUT check if URL is blocked first
    if (currentTabId && currentTabId !== prevTabId.current) {
      // Don't restore cleanse view for blocked/default pages
      if (isBlockedUrl(currentUrl)) {
        setShowCleanseView(false);
        cleanseViewStatePerTab.current.set(currentTabId, false);
      } else {
        const savedState = cleanseViewStatePerTab.current.get(currentTabId) ?? false;
        setShowCleanseView(savedState);
      }
      setShowOriginalPage(false); // Always reset original page toggle
    }
    
    prevTabId.current = currentTabId;
  }, [activeTab?.id, activeTab?.url, isBlockedUrl]); // Include URL to react to navigation
  
  // Clear cleanse view when document is cleared (domain change) OR when canCleanse becomes false
  useEffect(() => {
    // Clear if no document/processing and we're showing cleanse
    if (!cleanse.hasDocument && !cleanse.isProcessing && showCleanseView) {
      setShowCleanseView(false);
      setShowOriginalPage(false);
      // Also clear per-tab state
      if (activeTab?.id) {
        cleanseViewStatePerTab.current.set(activeTab.id, false);
      }
    }
    // Also clear if we navigated to a blocked/search page (canCleanse is false)
    if (!cleanse.canCleanse && showCleanseView && !cleanse.isProcessing) {
      console.log('[App] Navigated to blocked page, clearing cleanse view');
      setShowCleanseView(false);
      setShowOriginalPage(false);
      if (activeTab?.id) {
        cleanseViewStatePerTab.current.set(activeTab.id, false);
      }
    }
  }, [cleanse.hasDocument, cleanse.isProcessing, cleanse.canCleanse, showCleanseView, activeTab?.id]);
  
  // Auto-show cleanse view IMMEDIATELY when cleanse starts (not just when complete)
  useEffect(() => {
    if (cleanse.isProcessing && !showCleanseView) {
      // Show overlay immediately when processing starts
      setShowCleanseView(true);
      setShowOriginalPage(false); // Reset to show cleanse view
      // Also save to per-tab state
      if (activeTab?.id) {
        cleanseViewStatePerTab.current.set(activeTab.id, true);
      }
      // Web content visibility handled by main effect
    }
  }, [cleanse.isProcessing, showCleanseView, activeTab?.id]);
  
  // Toggle between original page and cleanse view
  const handleToggleOriginal = useCallback(() => {
    setShowOriginalPage(prev => {
      const newVal = !prev;
      if (newVal) {
        // Show original page - reveal BrowserView
        window.lockin?.showWebContent?.();
      } else {
        // Show cleanse view - hide BrowserView
        window.lockin?.hideWebContent?.();
      }
      return newVal;
    });
  }, []);
  
  // Boost vibrancy mode - for search page backgrounds
  const [boostVibrancyColor, setBoostVibrancyColor] = useState<string | null>(null);
  const [boostVibrancyEnabled, setBoostVibrancyEnabled] = useState(false);
  
  // Fetch boost color when cleanse view opens or becomes visible
  useEffect(() => {
    if (showCleanseView || cleanse.isProcessing) {
      // Re-fetch current boost color when cleanse overlay opens
      // Always fetch color regardless of vibrancy mode - user can set colors manually too
      window.lockin?.boostVibrancyStatus?.().then((status: boolean) => {
        setBoostVibrancyEnabled(status || false);
      });
      window.lockin?.boostVibrancyColor?.().then((color: string | null) => {
        setBoostVibrancyColor(color);
      });
    }
  }, [showCleanseView, cleanse.isProcessing]);
  
  // Listen for boost vibrancy color changes
  useEffect(() => {
    // Check initial vibrancy status
    window.lockin?.boostVibrancyStatus?.().then((status: boolean) => {
      setBoostVibrancyEnabled(status || false);
    });
    // Always fetch boost color on mount (user can set colors manually without vibrancy mode)
    window.lockin?.boostVibrancyColor?.().then((color: string | null) => {
      setBoostVibrancyColor(color);
    });
    
    // Listen for vibrancy/boost color changes
    const unsubscribe = window.lockin?.onBoostVibrancyColorChange?.((color: string) => {
      if (color && color.length > 0) {
        setBoostVibrancyColor(color);
      } else {
        // Empty color = no color set
        setBoostVibrancyColor(null);
      }
    });
    
    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  // Focus mode - ESC to exit
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && focusMode) {
        setFocusMode(false);
      }
      if (e.key === 'F11') {
        e.preventDefault();
        setFocusMode(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [focusMode]);

  // Keyboard navigation for view switching
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // If we're focused on the sidebar or its vicinity
      const isSidebarFocused = document.activeElement?.closest('.sidebar-container');
      
      if (isSidebarFocused) {
        if (e.key === 'ArrowLeft') {
          setActiveView('browse');
        } else if (e.key === 'ArrowRight') {
          setActiveView('agent');
        }
      }
    };
    
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  // Handle startup animation complete
  const handleStartupAnimationComplete = useCallback(() => {
    startupAnimationUtils.markAsSeen();
    setShowStartupAnimation(false);
  }, []);

  // Prevent default context menu
  useEffect(() => {
    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };
    document.addEventListener('contextmenu', handleContextMenu);
    return () => document.removeEventListener('contextmenu', handleContextMenu);
  }, []);

  // Performance: Make scroll and touch events passive for smoother scrolling
  useEffect(() => {
    // Override default event listener options to be passive
    const originalAddEventListener = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function(type, listener, options) {
      let opts = options;
      if (type === 'wheel' || type === 'touchstart' || type === 'touchmove') {
        if (typeof opts === 'boolean') {
          opts = { capture: opts, passive: true };
        } else if (typeof opts === 'object') {
          opts = { ...opts, passive: opts.passive !== false };
        } else {
          opts = { passive: true };
        }
      }
      return originalAddEventListener.call(this, type, listener, opts);
    };
    
    return () => {
      EventTarget.prototype.addEventListener = originalAddEventListener;
    };
  }, []);

  // Memoize overlay state to prevent unnecessary recalculations
  const anyOverlayOpen = useMemo(() => 
    showSessionModal || showSettingsModal || showProfileModal || 
    showImportModal || showHistoryModal || showAlbumsPanel || showExtensionsPanel || 
    showAccountMenu || showTopBarMenu || showDownloads || 
    showFocusLockModal || showDeviceSyncPanel || showTabAlbumsPanel ||
    selectedSessionId !== null || distraction !== null || searchWarning !== null,
    [showSessionModal, showSettingsModal, showProfileModal, showImportModal, showHistoryModal,
     showAlbumsPanel, showExtensionsPanel, showAccountMenu, showTopBarMenu, showDownloads,
     showFocusLockModal, showDeviceSyncPanel, showTabAlbumsPanel,
     selectedSessionId, distraction, searchWarning]
  );

  // Track last sent layout values to prevent redundant IPC calls
  const lastLayoutRef = useRef<{ sidebarWidth: number; topBarHeight: number } | null>(null);
  const pendingUpdateRef = useRef<number | null>(null);

  // Single stable update effect - completely non-blocking with requestAnimationFrame
  useEffect(() => {
    // Cancel any pending update
    if (pendingUpdateRef.current !== null) {
      cancelAnimationFrame(pendingUpdateRef.current);
    }
    
    // Schedule update outside of React's render cycle
    pendingUpdateRef.current = requestAnimationFrame(() => {
      // Calculate layout inside RAF to read fresh values
      let sidebarWidth = 0;
      let topBarHeight = 0;

      if (focusMode) {
        sidebarWidth = 0;
        topBarHeight = 28;
      } else {
        sidebarWidth = sidebarExpanded ? 320 : 12;
        let bookmarksBarHeight = 0;
        if (showBookmarksBar) {
          bookmarksBarHeight = isBookmarksCollapsed ? 17 : 33;
        }
        topBarHeight = 41 + 53 + bookmarksBarHeight;
      }
      
      // Skip if values haven't changed
      const last = lastLayoutRef.current;
      if (last && last.sidebarWidth === sidebarWidth && last.topBarHeight === topBarHeight) {
        return;
      }
      
      lastLayoutRef.current = { sidebarWidth, topBarHeight };
      
      // Fire and forget - don't wait for result
      try {
        window.lockin.updateTabBounds({ sidebarWidth, topBarHeight });
      } catch (e) {
        // Ignore errors - layout updates are non-critical
      }
    });
    
    // Cleanup on unmount
    return () => {
      if (pendingUpdateRef.current !== null) {
        cancelAnimationFrame(pendingUpdateRef.current);
      }
    };
  }, [focusMode, sidebarExpanded, showBookmarksBar, isBookmarksCollapsed]);

  // Initialize and preload ALL components immediately
  useEffect(() => {
    refreshSessions();
    loadBookmarks();
    
    // Preload all components immediately - no waiting
    // This eliminates loading spinners when opening sidebar items
    preloadAllComponents();
  }, []);

  // Check if we should show default browser prompt on welcome page
  useEffect(() => {
    let isCancelled = false; // Prevent race conditions
    
    const checkDefaultBrowser = async () => {
      // Only show on welcome/default page (no URL or internal URL)
      const isWelcomePage = !activeTab?.url || 
                           activeTab.url === '' || 
                           activeTab.url.startsWith('lockin://') ||
                           activeTab.url.startsWith('data:');
      
      if (!isWelcomePage) {
        setShowDefaultBrowserPrompt(false);
        return;
      }

      // Don't show during startup animation or if modals are open
      if (showStartupAnimation || showSessionModal || showSettingsModal) {
        return;
      }

      // First check frequency/dismissal (doesn't require IPC)
      if (!shouldShowDefaultBrowserPrompt()) {
        return;
      }

      // Check if effect was cancelled (component unmounted or deps changed)
      if (isCancelled) return;

      // Then check if already default browser (with graceful fallback)
      try {
        if (window.lockin?.isDefaultBrowser) {
          const isDefault = await window.lockin.isDefaultBrowser();
          if (isCancelled) return; // Check again after async
          if (isDefault) {
            setShowDefaultBrowserPrompt(false);
            return;
          }
        }
        // If IPC not available, still show prompt - user can dismiss
      } catch (error) {
        // IPC error - still show prompt since we can't verify default status
        console.log('[DefaultBrowserPrompt] Could not check default status:', error);
      }

      // Final check before showing
      if (isCancelled) return;
      
      // Show the prompt
      markDefaultBrowserPromptShown();
      setShowDefaultBrowserPrompt(true);
    };

    // 3 second delay to let the page settle and feel less aggressive
    const timer = setTimeout(checkDefaultBrowser, 3000);
    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [activeTab?.url, showStartupAnimation, showSessionModal, showSettingsModal]);

  // Track online/offline status
  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      setShowOfflineGame(false);
      window.lockin.showWebContent(); // Show BrowserView again when back online
    };
    const handleOffline = () => {
      setIsOffline(true);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const unsubNetworkError = window.lockin.onNetworkError?.((data: { tabId: string; error: string }) => {
      if (!navigator.onLine || data.error.includes('ERR_INTERNET_DISCONNECTED') || data.error.includes('ERR_NAME_NOT_RESOLVED')) {
        window.lockin.hideWebContent(); // Hide BrowserView so offline game is visible
        setShowOfflineGame(true);
      }
    });

    // Handle internal page reload (for lockin:// URLs that don't have BrowserViews)
    const unsubReloadInternal = window.lockin.onReloadInternalPage?.(() => {
      console.log('[App] Reload internal page requested');
      // Force re-render by refreshing tabs data
      window.lockin.getTabs?.().then(() => {
        // Trigger a re-render
        window.location.reload();
      });
    });

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      unsubNetworkError?.();
      unsubReloadInternal?.();
    };
  }, []);

  // Listen for toasts from main process
  useEffect(() => {
    const unsubscribe = window.lockin.onShowToast?.((data: { message: string; type: 'success' | 'error' }) => {
      setToasts(prev => [...prev, {
        id: Date.now().toString(),
        type: data.type,
        message: data.message,
      }]);
    });
    return () => unsubscribe?.();
  }, []);

  // Listen for extension reload required
  useEffect(() => {
    const unsubscribe = window.lockin.chromeExt?.onReloadRequired?.((data: { extensionId: string; extensionName: string; action: string }) => {
      window.lockin.refresh?.();
      setToasts(prev => [...prev, {
        id: Date.now().toString(),
        type: 'success' as const,
        message: `${data.extensionName} disabled. Page reloaded.`,
      }]);
    });
    return () => unsubscribe?.();
  }, []);

  // Load bookmarks
  const loadBookmarks = useCallback(async () => {
    try {
      const bm = await window.lockin.getBookmarks?.();
      if (bm) setBookmarks(bm);
    } catch {}
  }, []);

  useEffect(() => {
    // Reset star state when URL changes and load bookmarks
    setStarFilledForUrl(null);
    loadBookmarks();
  }, [activeTab?.url, loadBookmarks]);

  // Reset session settings when session ends
  useEffect(() => {
    if (!currentSession) {
      setSessionSettings({ showWelcomePageDuringSession: true });
    }
  }, [currentSession]);

  // Check if current URL is bookmarked from database
  const isUrlInBookmarks = React.useMemo(() => {
    const url = activeTab?.url;
    if (!url || !url.startsWith('http')) {
      return false;
    }
    if (!bookmarks || bookmarks.length === 0) {
      return false;
    }
    return bookmarks.some(b => {
      if (!b?.url) return false;
      if (b.url === url) return true;
      try {
        const normalizeUrl = (u: string) => {
          const parsed = new URL(u);
          return parsed.hostname.toLowerCase() + parsed.pathname.replace(/\/+$/, '').toLowerCase();
        };
        return normalizeUrl(b.url) === normalizeUrl(url);
      } catch {
        return false;
      }
    });
  }, [activeTab?.url, bookmarks]);

  // FINAL bookmark state: starFilledForUrl overrides database state for instant feedback
  const isCurrentUrlBookmarked = starFilledForUrl === activeTab?.url ? true : 
                                  starFilledForUrl === `!${activeTab?.url}` ? false : 
                                  isUrlInBookmarks;

  // Show welcome screen
  const hasRealUrl = activeTab?.url && !activeTab.url.startsWith('data:') && !activeTab.url.startsWith('lockin://');
  const shouldHideWelcomeDuringSession = currentSession && !sessionSettings.showWelcomePageDuringSession;
  const showWelcomeScreen = !hasRealUrl && !showAccountMenu && !shouldHideWelcomeDuringSession;
  
  useEffect(() => {
    // Hide web content when any modal/overlay is visible
    // CRITICAL: For cleanse, only hide AFTER capturing stage completes (backend needs view attached)
    // During 'capturing' stage, the backend is running executeJavaScript on the BrowserView
    // Also, if user toggled to show original page, keep BrowserView visible
    const cleanseReadyToHide = cleanse.isProcessing && cleanse.stage !== 'capturing' && cleanse.stage !== 'idle';
    const cleanseWantsHide = (showCleanseView || cleanseReadyToHide) && !showOriginalPage;
    
    const shouldHideContent = showStartupAnimation || showSessionModal || showSettingsModal || showProfileModal || 
        showImportModal || showHistoryModal || showAlbumsPanel || showExtensionsPanel || 
        showAccountMenu || showTopBarMenu || showDownloads || 
        showFocusLockModal || showDeviceSyncPanel || showTabAlbumsPanel ||
        selectedSessionId !== null || distraction !== null || searchWarning !== null ||
        cleanseWantsHide;
    
    if (shouldHideContent) {
      window.lockin.hideWebContent();
    } else {
      window.lockin.showWebContent();
    }
  }, [showStartupAnimation, showSessionModal, showSettingsModal, showProfileModal, showImportModal, showHistoryModal, 
      showAlbumsPanel, showExtensionsPanel, showAccountMenu, showTopBarMenu, showDownloads, 
      showFocusLockModal, showDeviceSyncPanel, showTabAlbumsPanel,
      selectedSessionId, distraction, searchWarning, showCleanseView, cleanse.isProcessing, cleanse.stage, showOriginalPage]);

  // Handle URL navigation from new window
  useEffect(() => {
    const unsub = window.lockin.onNavigateToUrl?.((url: string) => {
      handleNavigate(url);
    });
    return () => unsub?.();
  }, []);

  // Event listeners
  useEffect(() => {
    const unsubDistraction = window.lockin.onDistractionDetected((data: any) => {
      setDistraction(data);
    });

    const unsubSearchWarning = window.lockin.onSearchWarning?.((data: { query: string; warning: string; goal: string; url?: string }) => {
      setSearchWarning(data);
    });

    const unsubPasswordPrompt = window.lockin.onShowPasswordPrompt?.((data: { url: string; username: string; password: string }) => {
      setPasswordPrompt(data);
    });

    const unsubFocusLockState = window.lockin.onFocusLockStateChanged?.((state: any) => {
      setFocusLockActive(state.isLocked);
    });
    
    const unsubFocusLockViolation = window.lockin.onFocusLockViolation?.((data: { app: string; message: string }) => {
      setToasts(prev => [...prev, {
        id: Date.now().toString(),
        type: 'error' as const,
        message: data.message,
      }]);
    });
    
    const unsubFocusUrl = window.lockin.onFocusUrlBar(() => {});
    const unsubOpenFind = window.lockin.onOpenFind(() => setShowFindBar(true));
    const unsubAddBookmark = window.lockin.onAddBookmark(() => {
      if (activeTab?.url) {
        window.lockin.addBookmark({ url: activeTab.url, title: activeTab.title });
      }
    });
    const unsubOpenHistory = window.lockin.onOpenHistory(() => setShowHistoryModal(true));
    const unsubOpenDownloads = window.lockin.onOpenDownloads(() => {
      window.lockin.hideWebContent(); // Hide BrowserView immediately
      setShowDownloads(true);
    });
    
    // AUTO-OPEN Downloads panel when a download starts
    const unsubDownloadStarted = window.lockin.onDownloadStarted?.((download: any) => {
      console.log('[App] Download started, auto-opening downloads panel:', download?.filename);
      setShowDownloads(true);
    });
    
    // Handle downloads completed via context menu (Save Image As, etc.)
    const unsubDownloadCompleted = window.lockin.onDownloadCompleted?.((download: any) => {
      console.log('[App] Context menu download completed:', download?.filename);
      // Show downloads panel - DownloadsPanel will refresh on mount
      setShowDownloads(true);
    });
    const unsubToggleBookmarks = window.lockin.onToggleBookmarks(() => setShowBookmarksBar(prev => !prev));
    const unsubCloseModals = window.lockin.onCloseModals(() => {
      setShowSessionModal(false);
      setShowSettingsModal(false);
      setShowProfileModal(false);
      setShowImportModal(false);
      setShowHistoryModal(false);
      setShowDownloads(false);
      setShowFindBar(false);
      setSelectedSessionId(null);
      setDistraction(null);
    });
    
    const handleAlbumPicker = (data: { selectedText: string; sourceUrl: string; sourceTitle: string; openCreateModal?: boolean; targetAlbumId?: string }) => {
      setAlbumPickerData(data);
      setShowAlbumsPanel(true);
    };
    const unsubAlbumPicker = window.lockin.onShowAlbumPicker?.(handleAlbumPicker);

    const unsubAlbumItemAdded = window.lockin.onAlbumItemAdded?.((data: { albumId: string; albumName: string }) => {
      setToasts(prev => [...prev, { 
        id: Date.now().toString(), 
        type: 'success', 
        message: 'Added to album',
        albumName: data.albumName
      }]);
    });

    // Handle mini player open requests from context menu
    const unsubMiniPlayerOpen = window.lockin.onMiniPlayerOpenRequest?.((data: { url: string; title: string }) => {
      window.lockin.openUrlInMiniPlayer?.(data);
    });

    // Handle search URL requests from context menu - uses user's default search engine
    const unsubSearchUrlQuery = window.lockin.onGetSearchUrlForQuery?.((data: { query: string; openInNewTab?: boolean; openInMiniPlayer?: boolean }) => {
      const selectedEngine = getSelectedSearchEngine();
      const engineConfig = SEARCH_ENGINES[selectedEngine];
      const searchUrl = `${engineConfig.url}${encodeURIComponent(data.query)}`;
      
      if (data.openInMiniPlayer) {
        // Open search in mini player
        window.lockin.openUrlInMiniPlayer?.({ 
          url: searchUrl, 
          title: `Search: ${data.query.substring(0, 30)}${data.query.length > 30 ? '...' : ''}`
        });
      } else if (data.openInNewTab) {
        // Open search in new tab
        window.lockin.createTab?.(searchUrl);
      }
    });

    return () => {
      unsubDistraction();
      unsubSearchWarning?.();
      unsubPasswordPrompt?.();
      unsubFocusLockState?.();
      unsubFocusLockViolation?.();
      unsubFocusUrl();
      unsubOpenFind();
      unsubAddBookmark();
      unsubOpenHistory();
      unsubOpenDownloads();
      unsubDownloadStarted?.();
      unsubDownloadCompleted?.();
      unsubToggleBookmarks();
      unsubCloseModals();
      unsubAlbumPicker?.();
      unsubAlbumItemAdded?.();
      unsubMiniPlayerOpen?.();
      unsubSearchUrlQuery?.();
    };
  }, []);

  const handleSidebarToggle = useCallback(async (expanded: boolean) => {
    // Notify main process to animate viewport bounds
    await window.lockin.toggleSidebar(expanded);
    setSidebarExpanded(expanded);
  }, []);

  const handleStartSession = async (goal: string, context: string, files: string[], settings?: { 
    showWelcomePageDuringSession: boolean;
  }) => {
    await startSession(goal, context, files);
    setShowSessionModal(false);
    if (settings) {
      setSessionSettings({ showWelcomePageDuringSession: settings.showWelcomePageDuringSession });
    }
  };

  const handleEndSession = async () => {
    if (currentSession) {
      await endSession(currentSession.id);
    }
  };

  const handleViewSessionDetails = (sessionId: string) => {
    setSelectedSessionId(sessionId);
  };

  const lastInternalUrlRef = React.useRef<{ url: string; time: number } | null>(null);

  const handleNavigate = useCallback((url: string) => {
    if (url.startsWith('lockin://')) {
      const now = Date.now();
      if (lastInternalUrlRef.current && 
          lastInternalUrlRef.current.url === url && 
          now - lastInternalUrlRef.current.time < 1000) {
        return;
      }
      lastInternalUrlRef.current = { url, time: now };
      
      const baseUrl = url.split('?')[0];
      const existingTab = tabs.find(t => t.url.split('?')[0] === baseUrl);
      
      if (existingTab) {
        switchTab(existingTab.id);
        return;
      }
      
      if (url.startsWith('lockin://research')) {
        createTab(url, undefined, activeTab?.id);
      }
      return;
    }
    window.lockin.navigate(url);
  }, [createTab, activeTab?.id, tabs, switchTab]);

  // Apply theme
  useEffect(() => {
    document.documentElement.style.setProperty('--lockin-accent', accentColor);
    document.documentElement.style.setProperty('--translucent-color', translucentColor);
    
    const hex = accentColor.replace('#', '');
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    document.documentElement.style.setProperty('--lockin-accent-rgb', `${r}, ${g}, ${b}`);
  }, [accentColor, translucentColor]);

  const hasActiveSession = !!currentSession;
  const showWelcome = showWelcomeScreen;

  // Track previous vibrancy state and colors for seamless transitions
  const prevVibrancyActive = useRef(vibrancy.isActive);
  const [lastVibrancyGradient, setLastVibrancyGradient] = useState<string | null>(null);
  const [vibrancyJustDisabled, setVibrancyJustDisabled] = useState(false);
  const [suppressTransition, setSuppressTransition] = useState(false);
  
  // Store the last known vibrancy gradient when active
  useEffect(() => {
    if (vibrancy.isActive && vibrancy.colors?.gradient) {
      setLastVibrancyGradient(vibrancy.colors.gradient);
    }
  }, [vibrancy.isActive, vibrancy.colors]);
  
  // Detect vibrancy mode toggle - track when it was just disabled
  useEffect(() => {
    if (vibrancy.isActive !== prevVibrancyActive.current) {
      // Track if vibrancy was just disabled (going from true to false)
      const wasJustDisabled = prevVibrancyActive.current === true && vibrancy.isActive === false;
      setVibrancyJustDisabled(wasJustDisabled);
      
      // Mode changed - suppress transition for instant switch
      setSuppressTransition(true);
      prevVibrancyActive.current = vibrancy.isActive;
      
      // Re-enable transition after a short delay
      const timer = setTimeout(() => {
        setVibrancyJustDisabled(false);
        setSuppressTransition(false);
      }, 150); // 150ms to allow for proper handoff
      
      return () => clearTimeout(timer);
    }
  }, [vibrancy.isActive]);
  
  // Compute background - priority: Music vibrancy > Last vibrancy (when just disabled) > Boost vibrancy > Default
  const backgroundStyle = useMemo(() => {
    // 1. Music vibrancy when active
    if (vibrancy.isActive && vibrancy.colors) {
      return vibrancy.colors.gradient;
    }
    // 2. When vibrancy JUST turned off, use last known gradient to prevent flash
    // This ensures no gap between overlay disappearing and new background
    if (lastVibrancyGradient && vibrancyJustDisabled) {
      return lastVibrancyGradient;
    }
    // 3. Boost vibrancy mode (mild album color for default page)
    if (boostVibrancyEnabled && boostVibrancyColor) {
      return boostVibrancyColor;
    }
    // 4. Default gradient
    return `linear-gradient(135deg, ${translucentColor} 0%, rgba(10, 10, 15, 0.95) 50%, ${translucentColor} 100%)`;
  }, [vibrancy.isActive, vibrancy.colors, boostVibrancyEnabled, boostVibrancyColor, translucentColor, lastVibrancyGradient, vibrancyJustDisabled]);

  return (
    <div 
      className="h-full flex flex-col relative overflow-hidden"
      style={{
        background: backgroundStyle,
        filter: theme.monochromeMode ? 'grayscale(100%)' : 'none',
        // Instant switch when toggling vibrancy mode, smooth for song changes
        transition: suppressTransition ? 'none' : 'background 0.5s ease-out',
      }}
    >
      {/* Browser Vibrancy Effect - Shows animated gradient when music vibrancy is active */}
      <BrowserVibrancy vibrancy={vibrancy} />
      
      {/* Startup Animation */}
      {showStartupAnimation && (
        <StartupAnimation onComplete={handleStartupAnimationComplete} />
      )}

      {/* Translucent border effect */}
      <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 100 }}>
        <div className="absolute inset-x-0 top-0 h-[2px]" style={{ background: `linear-gradient(90deg, transparent, ${accentColor}40, transparent)` }} />
        <div className="absolute inset-x-0 bottom-0 h-[2px]" style={{ background: `linear-gradient(90deg, transparent, ${accentColor}40, transparent)` }} />
        <div className="absolute inset-y-0 left-0 w-[2px]" style={{ background: `linear-gradient(180deg, transparent, ${accentColor}40, transparent)` }} />
        <div className="absolute inset-y-0 right-0 w-[2px]" style={{ background: `linear-gradient(180deg, transparent, ${accentColor}40, transparent)` }} />
      </div>

      <div className="flex-1 flex overflow-hidden relative z-10">
        {/* Sidebar - Now an overlay that doesn't affect layout */}
        {!focusMode && (
          <Sidebar
            expanded={sidebarExpanded}
            onToggle={handleSidebarToggle}
            currentSession={currentSession}
            sessions={sessions}
            onNewSession={() => setShowSessionModal(true)}
            onEndSession={handleEndSession}
            onViewSession={handleViewSessionDetails}
            currentProfile={currentProfile}
            onProfileClick={() => setShowProfileModal(true)}
            onSettingsClick={() => setShowSettingsModal(true)}
            onImportClick={() => setShowImportModal(true)}
            onHistoryClick={() => setShowHistoryModal(true)}
            onAlbumsClick={() => setShowTabAlbumsPanel(true)}
            onExtensionsClick={() => setShowExtensionsPanel(true)}
            onFocusLockClick={() => setShowFocusLockModal(true)}
            focusLockActive={focusLockActive}
            onShowToast={(message, type) => {
              setToasts(prev => [...prev, {
                id: Date.now().toString(),
                type: type as 'success' | 'error',
                message,
              }]);
            }}
            grayscaleLogo={theme.grayscaleLogo}
            onDeviceSyncClick={() => setShowDeviceSyncPanel(true)}
            isSyncConnected={isSyncConnected}
            vibrancyColor={vibrancy.isActive ? vibrancy.colors?.vibrant : null}
            activeView={activeView}
            onViewChange={setActiveView}
          />
        )}

        {/* Browser area */}
        <div className="flex-1 flex flex-col min-w-0 w-full">
          <TabBar
            tabs={combinedTabs}
            activeTabId={activeTab?.id || null}
            onTabClick={switchTab}
            onTabClose={async (tabId) => {
              // Desktop music tabs - hide from UI (app keeps playing)
              if (tabId.startsWith(DESKTOP_TAB_PREFIX)) {
                console.log('[App] Hiding desktop music tab:', tabId);
                try {
                  await window.lockin?.hideDesktopMusicTab?.(tabId);
                } catch (e) {
                  console.error('[App] Failed to hide desktop tab:', e);
                }
                return;
              }
              closeTab(tabId);
            }}
            onNewTab={() => createTab(undefined, undefined, activeTab?.id)}
            onDetachTab={async (tabId, url, title) => {
              try {
                // IMPORTANT: Remove from album FIRST before creating new window
                // This ensures the tab doesn't carry album association
                await window.lockin?.removeTabFromAlbum?.(tabId);
                
                // Create new window WITHOUT inheriting albums (isBreakout flag)
                await window.lockin.createNewWindow?.({ url, isBreakout: true });
                
                // Then close the original tab
                closeTab(tabId);
              } catch (error) {
                console.error('[App] Failed to detach tab:', error);
              }
            }}
            onReorderTabs={(tabIds) => {
              // Save desktop tab positions and filter them out for main process
              const newDesktopPositions = new Map<string, number>();
              const regularTabIds: string[] = [];
              
              tabIds.forEach((id, index) => {
                if (id.startsWith(DESKTOP_TAB_PREFIX)) {
                  newDesktopPositions.set(id, index);
                } else {
                  regularTabIds.push(id);
                }
              });
              
              // Update local desktop tab positions
              if (newDesktopPositions.size > 0) {
                setDesktopTabPositions(newDesktopPositions);
              }
              
              // Only send regular tabs to main process
              if (regularTabIds.length > 0) {
                window.lockin.reorderTabs?.(regularTabIds);
              }
            }}
            focusMode={focusMode}
            onToggleFocusMode={() => setFocusMode(prev => !prev)}
          />

          {/* Top bar */}
          {!focusMode && (
          <div className="relative z-50">
          <TopBar
            url={activeTab?.url || ''}
            title={activeTab?.title || 'New Tab'}
            isLoading={activeTab?.isLoading || false}
            canGoBack={activeTab?.canGoBack || false}
            canGoForward={activeTab?.canGoForward || false}
            hasSession={hasActiveSession}
            zoomLevel={activeTab?.zoomLevel || 1}
            onNavigate={handleNavigate}
            onBack={() => window.lockin.goBack()}
            onForward={() => window.lockin.goForward()}
            onRefresh={() => window.lockin.refresh()}
            onStop={() => window.lockin.stop()}
            onAddBookmark={() => {
              if (activeTab?.url) {
                const url = activeTab.url;
                const title = activeTab.title || activeTab.url;
                const wasBookmarked = isCurrentUrlBookmarked;
                
                // INSTANT VISUAL: Set dedicated star state FIRST - this is synchronous
                // Using "!" prefix for removal so we can distinguish add vs remove
                setStarFilledForUrl(wasBookmarked ? `!${url}` : url);
                
                // Also update bookmarks array for other UI elements
                if (wasBookmarked) {
                  setBookmarks(prev => prev.filter(b => b?.url !== url));
                } else {
                  setBookmarks(prev => [...prev, { url, title }]);
                }
                
                // Sync with database
                (async () => {
                  try {
                    if (wasBookmarked) {
                      await window.lockin.removeBookmark?.(url);
                    } else {
                      await window.lockin.addBookmark({ url, title });
                    }
                    // Clear override after successful sync - bookmarks array now has correct data
                    setStarFilledForUrl(null);
                  } catch (error) {
                    console.error('[Bookmarks] Sync failed:', error);
                    setStarFilledForUrl(null);
                    loadBookmarks(); // Rollback to actual database state
                  }
                })();
              }
            }}
            isBookmarked={isCurrentUrlBookmarked}
            accounts={googleAccounts}
            activeAccount={googleAccounts.find(a => a.isActive) || null}
            onSwitchAccount={(email) => {
              setGoogleAccounts(prev => prev.map(a => ({ ...a, isActive: a.email === email })));
              window.lockin.refresh?.();
            }}
            onAddAccount={() => handleNavigate('https://accounts.google.com/signin')}
            onSignOut={(email) => {
              setGoogleAccounts(prev => prev.filter(a => a.email !== email));
            }}
            onZoomIn={() => window.lockin.zoomIn()}
            onZoomOut={() => window.lockin.zoomOut()}
            onZoomReset={() => window.lockin.zoomReset()}
            onOpenDownloads={() => {
              window.lockin.hideWebContent(); // Hide BrowserView immediately
              setShowDownloads(true);
            }}
            onAccountMenuToggle={setShowAccountMenu}
            onMenuToggle={setShowTopBarMenu}
            onStartResearch={async (query) => {
              // Route research to Sid sidebar
              try {
                await window.lockin?.sidStartResearch?.(query, 'regular');
                // Expand sidebar to show research results
                if (!sidebarExpanded) setSidebarExpanded(true);
              } catch (e) {
                console.error('[App] Failed to start research:', e);
              }
            }}
            onOpenBoost={async () => {
              const newState = !showBoostPanel;
              setShowBoostPanel(newState);
              // Notify main process to resize viewport
              window.lockin?.setRightSidebarWidth?.(newState ? 280 : 0);
            }}
            isBoostActive={showBoostPanel}
            // Cleanse feature
            onStartCleanse={() => {
              if (activeTab?.id && !cleanse.isProcessing && cleanse.canCleanse) {
                cleanse.startCleanse(activeTab.id);
              }
            }}
            onToggleCleanse={(show) => {
              setShowCleanseView(show);
              // Also save to per-tab state map
              if (activeTab?.id) {
                cleanseViewStatePerTab.current.set(activeTab.id, show);
              }
              // Web content visibility handled by main effect
            }}
            isCleanseProcessing={cleanse.isProcessing}
            hasCleanseDocument={cleanse.hasDocument}
            showCleanseView={showCleanseView}
            canCleanse={cleanse.canCleanse}
          />
          </div>
          )}

          {/* Bookmarks bar */}
          {!focusMode && showBookmarksBar && (
            <BookmarksBar 
              onNavigate={handleNavigate}
              isCollapsed={isBookmarksCollapsed}
              onToggleCollapse={() => setIsBookmarksCollapsed(prev => !prev)}
            />
          )}

          {/* Find bar - CSS animation instead of Framer Motion */}
            {showFindBar && (
            <div className="animate-slide-up">
              <FindBar onClose={() => setShowFindBar(false)} />
            </div>
            )}

          {/* Password Save Prompt */}
          <PasswordSavePrompt
            data={passwordPrompt}
            onSave={async (data) => {
              await window.lockin.passwordManager?.saveCredentials(data.url, data.username, data.password);
              setPasswordPrompt(null);
            }}
            onDismiss={() => setPasswordPrompt(null)}
          />

          {/* Web content area */}
          <div className="flex-1 relative min-h-0 bg-[#0a0a0f]">
            {/* Fade overlay */}
              {anyOverlayOpen && (
              <div 
                className="absolute inset-0 z-10 pointer-events-none animate-fade-in"
                  style={{ background: 'rgba(10, 10, 15, 0.95)' }}
                />
              )}
            {showWelcome && (
              <div className="absolute inset-0 z-20">
                <WelcomeScreen 
                  onStartSession={() => setShowSessionModal(true)} 
                  onStartResearch={async (query) => {
                    // Route research to Sid sidebar instead of creating a special tab
                    // This triggers research via the orchestrator which shows results in the sidebar
                    try {
                      await window.lockin?.sidStartResearch?.(query, 'regular');
                      // Expand sidebar to show research results
                      if (!sidebarExpanded) {
                        setSidebarExpanded(true);
                      }
                    } catch (e) {
                      console.error('[App] Failed to start research:', e);
                    }
                  }}
                  backgroundImage={theme.welcomeBackground}
                  backgroundDim={theme.welcomeBackgroundDim}
                  accentColor={accentColor}
                />
              </div>
            )}
            {/* Offline Game */}
            {showOfflineGame && (
              <div className="absolute inset-0 z-30">
                <Suspense fallback={<LoadingFallback />}>
                  <OfflineGame 
                    onRetry={() => {
                      setShowOfflineGame(false);
                      window.lockin.showWebContent(); // Show BrowserView again
                      window.lockin.refresh();
                  }}
                />
                </Suspense>
              </div>
            )}
            
            {/* Cleanse Overlay - AI page extraction (shows immediately during processing) */}
            {(showCleanseView || cleanse.isProcessing) && (
              <div className="absolute inset-0 z-40">
                <CleanseOverlay
                  key={`cleanse-${activeTab?.id || 'none'}`}
                  document={cleanse.document}
                  messages={cleanse.messages}
                  isAsking={cleanse.isAsking}
                  streamingResponse={cleanse.streamingResponse}
                  onAsk={cleanse.askQuestion}
                  onClose={() => {
                    setShowCleanseView(false);
                    setShowOriginalPage(false);
                    // Also save to per-tab state map
                    if (activeTab?.id) {
                      cleanseViewStatePerTab.current.set(activeTab.id, false);
                    }
                    // Web content visibility handled by main effect
                  }}
                  vibrancyColors={
                    vibrancy.isActive ? vibrancy.colors : 
                    (boostVibrancyEnabled && boostVibrancyColor) ? {
                      vibrant: boostVibrancyColor,
                      darkVibrant: boostVibrancyColor,
                      muted: boostVibrancyColor,
                      darkMuted: boostVibrancyColor,
                    } : null
                  }
                  isLoading={cleanse.stage !== 'idle' && cleanse.stage !== 'complete' && cleanse.stage !== 'error'}
                  progress={cleanse.progress}
                />
              </div>
            )}
          </div>
        </div>

        {/* Boost Sidebar - Right side panel for website customization */}
        <BoostSidebar
          isOpen={showBoostPanel}
          onClose={() => {
            setShowBoostPanel(false);
            window.lockin?.setRightSidebarWidth?.(0);
          }}
          currentUrl={activeTab?.url || ''}
          currentTabId={activeTab?.id || ''}
        />
      </div>

      {/* Downloads panel - Fixed overlay that needs BrowserView hidden */}
          {showDownloads && (
        <Suspense fallback={<InvisibleFallback />}>
            <DownloadsPanel onClose={() => setShowDownloads(false)} />
        </Suspense>
          )}

      {/* Boost Panel - Now uses native floating window via boost-window.ts */}

      {/* Modals - All preloaded, invisible fallback to prevent flash */}
      <Suspense fallback={<InvisibleFallback />}>
        {showSessionModal && (
          <SessionModal
            onClose={() => setShowSessionModal(false)}
            onStart={handleStartSession}
            accentColor={vibrancy.isActive && vibrancy.colors?.vibrant ? vibrancy.colors.vibrant : accentColor}
          />
        )}
        {showSettingsModal && (
          <SettingsModal
            onClose={() => setShowSettingsModal(false)}
            theme={theme}
            onThemeChange={setTheme}
          />
        )}
        {showProfileModal && (
          <ProfileModal
            onClose={() => setShowProfileModal(false)}
            currentProfile={currentProfile}
            profiles={profiles}
            onLogin={login}
            onLogout={logout}
            onCreateProfile={createProfile}
            onSwitchProfile={switchProfile}
          />
        )}
        {showImportModal && (
          <ImportModal onClose={() => setShowImportModal(false)} />
        )}
        {showHistoryModal && (
          <HistoryModal 
            onClose={() => setShowHistoryModal(false)} 
            onNavigate={(url) => {
              handleNavigate(url);
              setShowHistoryModal(false);
            }}
          />
        )}
        {showAlbumsPanel && (
        <AlbumPanel 
          isOpen={showAlbumsPanel} 
          onClose={() => {
            setShowAlbumsPanel(false);
            setAlbumPickerData(null);
          }}
          initialSelectedText={albumPickerData?.selectedText}
          initialSourceUrl={albumPickerData?.sourceUrl}
          initialSourceTitle={albumPickerData?.sourceTitle}
          targetCalendarAlbumId={albumPickerData?.targetAlbumId}
          initialSelectedAlbumId={albumPickerData?.initialSelectedAlbumId}
        />
        )}
        {showExtensionsPanel && (
        <ExtensionPanel 
          isOpen={showExtensionsPanel} 
          onClose={() => setShowExtensionsPanel(false)}
        />
        )}
        {showFocusLockModal && (
        <FocusLockModal
          isOpen={showFocusLockModal}
          onClose={() => setShowFocusLockModal(false)}
          sessionId={currentSession?.id || ''}
          sessionGoal={currentSession?.goal}
          onActivate={(allowedApps) => {
            setFocusLockActive(true);
            setToasts(prev => [...prev, {
              id: Date.now().toString(),
              type: 'success' as const,
              message: 'Focus Lock activated. Other apps are now hidden.',
            }]);
          }}
        />
        )}
        {showDeviceSyncPanel && (
        <DeviceSyncPanel
          isOpen={showDeviceSyncPanel}
          onClose={() => setShowDeviceSyncPanel(false)}
          onSendTab={(deviceId, url, title) => {
            window.lockin.sendTabToDevice?.(deviceId, url, title);
            setToasts(prev => [...prev, {
              id: Date.now().toString(),
              type: 'success' as const,
              message: 'Tab sent to device',
            }]);
          }}
        />
        )}
        {showTabAlbumsPanel && (
        <TabAlbumsPanel
          isOpen={showTabAlbumsPanel}
          onClose={() => setShowTabAlbumsPanel(false)}
          onNavigate={handleNavigate}
          onOpenContentAlbum={(albumId) => {
            setAlbumPickerData({ selectedText: '', sourceUrl: '', sourceTitle: '', initialSelectedAlbumId: albumId });
            setShowAlbumsPanel(true);
            setShowTabAlbumsPanel(false);
          }}
          tabs={tabs}
        />
        )}
        {selectedSessionId && (
          <SessionDetails
            sessionId={selectedSessionId}
            onClose={() => setSelectedSessionId(null)}
          />
        )}
        {distraction && (
          <DistractionAlert
            distraction={distraction}
            onDismiss={() => setDistraction(null)}
            onGoBack={() => {
              window.lockin.goBack();
              setDistraction(null);
            }}
          />
        )}
      </Suspense>
      
      {/* Search Warning */}
      {searchWarning && (
        <Suspense fallback={<InvisibleFallback />}>
        <SearchWarning
          query={searchWarning.query}
          warning={searchWarning.warning}
          goal={searchWarning.goal}
          url={searchWarning.url || activeTab?.url}
          onDismiss={() => setSearchWarning(null)}
          onGoBack={() => {
            window.lockin.goBack();
            setSearchWarning(null);
          }}
        />
        </Suspense>
      )}

      {/* Default Browser Prompt */}
      {showDefaultBrowserPrompt && (
        <DefaultBrowserPrompt
          onDismiss={() => setShowDefaultBrowserPrompt(false)}
          onNeverShowAgain={() => {
            dismissDefaultBrowserPromptPermanently();
            setShowDefaultBrowserPrompt(false);
          }}
        />
      )}

      {/* Toast Notifications */}
      <Toast 
        toasts={toasts} 
        onDismiss={(id) => setToasts(prev => prev.filter(t => t.id !== id))} 
      />

    </div>
  );
}

export default App;
