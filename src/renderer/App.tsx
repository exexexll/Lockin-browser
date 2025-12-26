import React, { useState, useEffect, useCallback, lazy, Suspense, memo, useMemo } from 'react';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import TabBar from './components/TabBar';
import BookmarksBar from './components/BookmarksBar';
import FindBar from './components/FindBar';
import WelcomeScreen from './components/WelcomeScreen';
import PasswordSavePrompt from './components/PasswordSavePrompt';
import Toast, { ToastData } from './components/Toast';
import StartupAnimation, { startupAnimationUtils } from './components/StartupAnimation';
import { SEARCH_ENGINES, getSelectedSearchEngine } from './components/WelcomeScreen';

import { useTheme } from './hooks/useTheme';
import { useSession } from './hooks/useSession';
import { useProfile } from './hooks/useProfile';
import { useTabs } from './hooks/useTabs';
import { preloadAllComponents, throttle } from './utils/preload';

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
const ResearchHistoryPanel = lazy(() => import('./components/ResearchHistoryPanel'));
const TabAlbumsPanel = lazy(() => import('./components/TabAlbumsPanel'));
const SessionDetails = lazy(() => import('./components/SessionDetails'));
const DistractionAlert = lazy(() => import('./components/DistractionAlert'));
const SearchWarning = lazy(() => import('./components/SearchWarning'));
const AIResearchResults = lazy(() => import('./components/AIResearchResults'));
const OfflineGame = lazy(() => import('./components/OfflineGame'));
const DownloadsPanel = lazy(() => import('./components/DownloadsPanel'));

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
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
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
  const [googleAccounts, setGoogleAccounts] = useState<{ email: string; name: string; picture?: string; isActive: boolean }[]>([]);
  const [showFocusLockModal, setShowFocusLockModal] = useState(false);
  const [focusLockActive, setFocusLockActive] = useState(false);
  const [showDeviceSyncPanel, setShowDeviceSyncPanel] = useState(false);
  const [showResearchHistory, setShowResearchHistory] = useState(false);
  const [showTabAlbumsPanel, setShowTabAlbumsPanel] = useState(false);
  const [sessionSettings, setSessionSettings] = useState({ showWelcomePageDuringSession: true });
  const [isSyncConnected, setIsSyncConnected] = useState(false);
  const [isBookmarksCollapsed, setIsBookmarksCollapsed] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [showOfflineGame, setShowOfflineGame] = useState(false);
  
  // Startup animation - show for first-time users or if setting enabled
  const [showStartupAnimation, setShowStartupAnimation] = useState(() => {
    return startupAnimationUtils.shouldShowAnimation();
  });

  const { theme, setTheme, accentColor, translucentColor } = useTheme();
  const { currentSession, sessions, startSession, endSession, refreshSessions } = useSession();
  const { currentProfile, profiles, login, logout, createProfile, switchProfile } = useProfile();
  const { tabs, activeTab, createTab, closeTab, switchTab } = useTabs();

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
    showFocusLockModal || showDeviceSyncPanel || showResearchHistory || showTabAlbumsPanel ||
    selectedSessionId !== null || distraction !== null || searchWarning !== null,
    [showSessionModal, showSettingsModal, showProfileModal, showImportModal, showHistoryModal,
     showAlbumsPanel, showExtensionsPanel, showAccountMenu, showTopBarMenu, showDownloads,
     showFocusLockModal, showDeviceSyncPanel, showResearchHistory, showTabAlbumsPanel,
     selectedSessionId, distraction, searchWarning]
  );

  // Calculate and update tab bounds
  const updateLayout = useCallback(() => {
    let sidebarWidth = 0;
    let topBarHeight = 0;

    if (focusMode) {
      sidebarWidth = 0;
      topBarHeight = 28;
    } else {
      sidebarWidth = sidebarExpanded ? 320 : 60;
      let bookmarksBarHeight = 0;
      if (showBookmarksBar) {
        bookmarksBarHeight = isBookmarksCollapsed ? 17 : 33;
      }
      topBarHeight = 41 + 53 + bookmarksBarHeight;
    }

    window.lockin.updateTabBounds({ sidebarWidth, topBarHeight });
  }, [focusMode, sidebarExpanded, showBookmarksBar, isBookmarksCollapsed, anyOverlayOpen]);

  // Throttle layout updates to reduce CPU usage
  const throttledUpdateLayout = useMemo(
    () => throttle(updateLayout, 16), // ~60fps max
    [updateLayout]
  );

  useEffect(() => {
    throttledUpdateLayout();
  }, [throttledUpdateLayout]);

  // Initialize and preload ALL components immediately
  useEffect(() => {
    refreshSessions();
    loadBookmarks();
    
    // Preload all components immediately - no waiting
    // This eliminates loading spinners when opening sidebar items
    preloadAllComponents();
  }, []);

  // Track online/offline status
  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      setShowOfflineGame(false);
    };
    const handleOffline = () => {
      setIsOffline(true);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const unsubNetworkError = window.lockin.onNetworkError?.((data: { tabId: string; error: string }) => {
      if (!navigator.onLine || data.error.includes('ERR_INTERNET_DISCONNECTED') || data.error.includes('ERR_NAME_NOT_RESOLVED')) {
        setShowOfflineGame(true);
      }
    });

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      unsubNetworkError?.();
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
    loadBookmarks();
  }, [activeTab?.url, loadBookmarks]);

  // Reset session settings when session ends
  useEffect(() => {
    if (!currentSession) {
      setSessionSettings({ showWelcomePageDuringSession: true });
    }
  }, [currentSession]);

  // Check if current URL is bookmarked
  const isCurrentUrlBookmarked = React.useMemo(() => {
    const url = activeTab?.url;
    if (!url || !url.startsWith('http') || !bookmarks || bookmarks.length === 0) {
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

  // Show welcome screen
  const hasRealUrl = activeTab?.url && !activeTab.url.startsWith('data:');
  const isResearchTab = activeTab?.url?.startsWith('lockin://research');
  const shouldHideWelcomeDuringSession = currentSession && !sessionSettings.showWelcomePageDuringSession;
  const showWelcomeScreen = !hasRealUrl && !showAccountMenu && !isResearchTab && !shouldHideWelcomeDuringSession;
  
  const researchQueryFromUrl = isResearchTab 
    ? new URLSearchParams(activeTab?.url?.split('?')[1] || '').get('q') || ''
    : '';
  
  useEffect(() => {
    if (showStartupAnimation || showSessionModal || showSettingsModal || showProfileModal || 
        showImportModal || showHistoryModal || showAlbumsPanel || showExtensionsPanel || 
        showAccountMenu || showTopBarMenu || showDownloads || 
        showFocusLockModal || showDeviceSyncPanel || showResearchHistory || showTabAlbumsPanel ||
        selectedSessionId !== null || distraction !== null || searchWarning !== null) {
      window.lockin.hideWebContent();
    } else {
      window.lockin.showWebContent();
    }
  }, [showStartupAnimation, showSessionModal, showSettingsModal, showProfileModal, showImportModal, showHistoryModal, 
      showAlbumsPanel, showExtensionsPanel, showAccountMenu, showTopBarMenu, showDownloads, 
      showFocusLockModal, showDeviceSyncPanel, showResearchHistory, showTabAlbumsPanel,
      selectedSessionId, distraction, searchWarning]);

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
      unsubToggleBookmarks();
      unsubCloseModals();
      unsubAlbumPicker?.();
      unsubAlbumItemAdded?.();
    };
  }, []);

  const handleSidebarToggle = useCallback((expanded: boolean) => {
    setSidebarExpanded(expanded);
    window.lockin.toggleSidebar(expanded);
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

  return (
    <div 
      className="h-full flex flex-col relative overflow-hidden"
      style={{
        background: `linear-gradient(135deg, ${translucentColor} 0%, rgba(10, 10, 15, 0.95) 50%, ${translucentColor} 100%)`,
        filter: theme.monochromeMode ? 'grayscale(100%)' : 'none',
      }}
    >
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
        {/* Sidebar */}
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
          />
        )}

        {/* Browser area */}
        <div className="flex-1 flex flex-col min-w-0 w-full">
          <TabBar
            tabs={tabs}
            activeTabId={activeTab?.id || null}
            onTabClick={switchTab}
            onTabClose={closeTab}
            onNewTab={() => createTab(undefined, undefined, activeTab?.id)}
            onDetachTab={async (tabId, url, title) => {
              try {
                await window.lockin.createNewWindow?.({ url });
                closeTab(tabId);
              } catch (error) {
                console.error('[App] Failed to detach tab:', error);
              }
            }}
            onReorderTabs={(tabIds) => {
              window.lockin.reorderTabs?.(tabIds);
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
            onAddBookmark={async () => {
              if (activeTab?.url) {
                if (isCurrentUrlBookmarked) {
                  await window.lockin.removeBookmark?.(activeTab.url);
                } else {
                  await window.lockin.addBookmark({ url: activeTab.url, title: activeTab.title || activeTab.url });
                }
                loadBookmarks();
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
              createTab(`lockin://research?q=${encodeURIComponent(query)}`, undefined, activeTab?.id);
            }}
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
                    createTab(`lockin://research?q=${encodeURIComponent(query)}`);
                  }}
                  onViewAllResearch={() => setShowResearchHistory(true)}
                  backgroundImage={theme.welcomeBackground}
                  backgroundDim={theme.welcomeBackgroundDim}
                />
              </div>
            )}
            {/* AI Research Tab */}
            {isResearchTab && (
              <div className="absolute inset-0 z-20">
                <Suspense fallback={<LoadingFallback />}>
                <AIResearchResults
                  query={researchQueryFromUrl}
                  onClose={() => {
                    if (activeTab) closeTab(activeTab.id);
                  }}
                  onOpenTabs={async (sources) => {
                      if (!sources || sources.length === 0) return;

                    const categoryMap = new Map<string, { color: string; urls: { url: string; title: string }[] }>();
                    
                    sources.forEach(source => {
                      const category = source.category || 'Research';
                      const existing = categoryMap.get(category) || { 
                        color: source.categoryColor || '#6366f1', 
                        urls: [] 
                      };
                      existing.urls.push({ url: source.url, title: source.title });
                      categoryMap.set(category, existing);
                    });

                    const createdTabs: { albumId: string; tabId: string }[] = [];
                    
                    for (const [categoryName, data] of categoryMap) {
                      try {
                        const album = await window.lockin?.createTabAlbum?.({
                          name: categoryName,
                          color: data.color,
                          createdBy: 'ai',
                          aiCategory: categoryName,
                        });

                        if (album && album.id) {
                            for (const { url } of data.urls) {
                            const newTab = await window.lockin?.createTab?.(url);
                              if (newTab?.id) {
                                createdTabs.push({ albumId: album.id, tabId: newTab.id });
                              }
                            await new Promise(r => setTimeout(r, 100));
                          }
                        }
                      } catch (e) {
                          console.error('[AI Research] Failed to create album:', e);
                      }
                    }

                    await new Promise(r => setTimeout(r, 200));
                    
                    for (const { albumId, tabId } of createdTabs) {
                      try {
                        await window.lockin?.addTabToAlbum?.(albumId, tabId);
                        await new Promise(r => setTimeout(r, 50));
                        } catch (e) {}
                    }

                    setTimeout(() => {
                      if (activeTab) closeTab(activeTab.id);
                    }, 300);
                  }}
                />
                </Suspense>
              </div>
            )}
            {/* Offline Game */}
            {showOfflineGame && (
              <div className="absolute inset-0 z-30">
                <Suspense fallback={<LoadingFallback />}>
                  <OfflineGame 
                    onRetry={() => {
                      setShowOfflineGame(false);
                      window.lockin.refresh();
                  }}
                />
                </Suspense>
              </div>
            )}
          </div>
        </div>

      </div>

      {/* Downloads panel - Fixed overlay that needs BrowserView hidden */}
          {showDownloads && (
        <Suspense fallback={<InvisibleFallback />}>
            <DownloadsPanel onClose={() => setShowDownloads(false)} />
        </Suspense>
          )}

      {/* Modals - All preloaded, invisible fallback to prevent flash */}
      <Suspense fallback={<InvisibleFallback />}>
        {showSessionModal && (
          <SessionModal
            onClose={() => setShowSessionModal(false)}
            onStart={handleStartSession}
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
        {showResearchHistory && (
        <ResearchHistoryPanel
          isOpen={showResearchHistory}
          onClose={() => setShowResearchHistory(false)}
          onSelectResearch={(query) => {
            createTab(`lockin://research?q=${encodeURIComponent(query)}`);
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

      {/* Toast Notifications */}
      <Toast 
        toasts={toasts} 
        onDismiss={(id) => setToasts(prev => prev.filter(t => t.id !== id))} 
      />
    </div>
  );
}

export default App;
