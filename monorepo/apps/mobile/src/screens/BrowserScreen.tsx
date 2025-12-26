import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  StatusBar,
  Share,
  Keyboard,
  Dimensions,
  Animated,
  FlatList,
  Image,
  Platform,
  ScrollView,
  KeyboardAvoidingView,
  Alert,
} from 'react-native';
import { WebView, WebViewNavigation, ShouldStartLoadRequest, WebViewOpenWindowEvent } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
// TapGestureHandler removed - doesn't work well with WebView
import { COLORS, SPACING, RADIUS, FONT_SIZES } from '../constants/theme';
import { syncService, Tab } from '../services/sync';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
const URL_BAR_HEIGHT_FULL = 52; // Increased from 44
const URL_BAR_HEIGHT_COMPACT = 40; // Increased from 32
const BOTTOM_BAR_HEIGHT = 50;

// User agent to bypass Google/search engine bot detection - use latest real browser signatures
// These match actual Safari/Chrome mobile user agents exactly to avoid detection
const USER_AGENT = Platform.select({
  ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1.1 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 14; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.6167.143 Mobile Safari/537.36',
  default: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1.1 Mobile/15E148 Safari/604.1',
});

// JavaScript to inject to bypass bot detection (hides WebView fingerprints)
const ANTI_BOT_INJECTION = `
(function() {
  // Override webdriver detection
  Object.defineProperty(navigator, 'webdriver', { get: () => false });
  
  // Override plugins (empty in WebView, non-empty in real browser)
  Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
  
  // Override languages
  Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
  
  // Override permissions API
  const originalQuery = window.navigator.permissions?.query;
  if (originalQuery) {
    window.navigator.permissions.query = (parameters) => (
      parameters.name === 'notifications' ?
        Promise.resolve({ state: Notification.permission }) :
        originalQuery(parameters)
    );
  }
  
  // Override chrome runtime (often checked)
  window.chrome = { runtime: {} };
  
  // Prevent automation detection via outerWidth/outerHeight mismatch
  Object.defineProperty(window, 'outerWidth', { get: () => window.innerWidth });
  Object.defineProperty(window, 'outerHeight', { get: () => window.innerHeight });
  
  true;
})();
`;
const CARD_WIDTH = SCREEN_WIDTH * 0.75;
const CARD_MARGIN = 10;

export default function BrowserScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ url?: string; title?: string; tabId?: string }>();
  const insets = useSafeAreaInsets();
  
  // Calculated heights with safe areas
  const topBarFullHeight = URL_BAR_HEIGHT_FULL + insets.top;
  const topBarCompactHeight = URL_BAR_HEIGHT_COMPACT + insets.top;
  const bottomBarTotalHeight = BOTTOM_BAR_HEIGHT + insets.bottom;
  
  // Current tab state - single source of truth
  const [currentTab, setCurrentTab] = useState<{
    id: string | null;
    url: string;
    title: string;
  }>({
    id: params.tabId || null,
    url: params.url || 'https://www.google.com',
    title: params.title || 'Google',
  });
  
  // Prevent duplicate syncs
  const lastSyncedUrlRef = useRef<string>('');
  const isSyncingRef = useRef(false);
  
  // Remember the last tab we were on before creating a new tab (for positioning)
  const previousTabIdRef = useRef<string | null>(null);
  
  // Tab list for switcher
  const [tabs, setTabs] = useState<Tab[]>([]);
  
  // UI State
  const [inputUrl, setInputUrl] = useState(params.url || '');
  const [isLoading, setIsLoading] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [isUrlFocused, setIsUrlFocused] = useState(false);
  const [progress, setProgress] = useState(0);
  
  // Tab switcher mode
  const [isTabSwitcherMode, setIsTabSwitcherMode] = useState(false);
  const flatListRef = useRef<FlatList>(null);
  
  // Homepage state
  const [showHomepage, setShowHomepage] = useState(!params.url);
  const [homeSearchText, setHomeSearchText] = useState('');
  
  // Sync to device state
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [isSyncingToDesktop, setIsSyncingToDesktop] = useState(false);
  
  // Focus Lock state (controlled by desktop)
  const [focusLockState, setFocusLockState] = useState(syncService.getFocusLockState());
  const [showBlockedOverlay, setShowBlockedOverlay] = useState(false);
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null);
  
  // Animations - all use native driver for smooth 60fps
  const urlBarScale = useRef(new Animated.Value(1)).current; // 1 = full, 0 = compact
  const bottomBarTranslate = useRef(new Animated.Value(0)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;
  const pageScale = useRef(new Animated.Value(1)).current;
  const switcherOpacity = useRef(new Animated.Value(0)).current;
  
  // Scroll tracking
  const scrollY = useRef(0);
  const barsExpanded = useRef(true); // true = full, false = compact/hidden
  
  // Refs
  const webViewRef = useRef<WebView>(null);

  // Load tabs from local storage (not synced to PC)
  const loadTabs = useCallback(() => {
    const localTabs = syncService.getLocalTabs();
    setTabs(localTabs);
  }, []);

  useEffect(() => {
    loadTabs();
    const unsub = syncService.on('tabs:updated', (updatedTabs: Tab[]) => {
      setTabs(updatedTabs);
    });
    return () => unsub();
  }, [loadTabs]);

  // Subscribe to focus lock changes
  useEffect(() => {
    const unsub = syncService.on('focus_lock:changed', (newState: typeof focusLockState) => {
      console.log('[BrowserScreen] Focus lock state changed:', newState);
      setFocusLockState(newState);
      
      // If focus lock was just enabled, check current URL (always strict)
      if (newState.enabled) {
        if (!syncService.isUrlAllowed(currentTab.url)) {
          setBlockedUrl(currentTab.url);
          setShowBlockedOverlay(true);
        }
      } else {
        setShowBlockedOverlay(false);
        setBlockedUrl(null);
      }
    });
    return () => unsub();
  }, [currentTab.url]);
  
  // Handle URL params (when navigating from TabsScreen)
  useEffect(() => {
    if (params.url && params.tabId) {
      console.log('[BrowserScreen] Opening from params:', params.url.substring(0, 50));
      setCurrentTab({
        id: params.tabId,
        url: params.url,
        title: params.title || 'Page',
      });
      setInputUrl(params.url);
      lastSyncedUrlRef.current = params.url;
    }
  }, [params.url, params.title, params.tabId]);
  
  // Progress animation
  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: progress,
      duration: 100,
      useNativeDriver: false,
    }).start();
  }, [progress]);

  // Go to homepage with a fresh state (no tab ID)
  const goToHomepage = useCallback(() => {
    setShowHomepage(true);
    setCurrentTab({
      id: null,
      url: 'about:home',
      title: 'Lockin',
    });
    setInputUrl('');
    lastSyncedUrlRef.current = '';
    setCanGoBack(false);
    setCanGoForward(false);
  }, []);

  // Find current tab index in the list
  const getCurrentTabIndex = useCallback(() => {
    if (!currentTab.id) return -1;
    return tabs.findIndex(t => t.id === currentTab.id);
  }, [currentTab.id, tabs]);

  // Show/hide bars based on scroll
  // - Top bar: shrinks to compact mode (tab count still visible)
  // - Bottom bar: slides down and hides completely
  const animateBars = useCallback((expanded: boolean) => {
    if (barsExpanded.current === expanded) return;
    barsExpanded.current = expanded;
    
    Animated.parallel([
      // Top bar: scale from 1 (full) to 0 (compact)
      Animated.spring(urlBarScale, {
        toValue: expanded ? 1 : 0,
        useNativeDriver: false, // Can't use native driver for height
        tension: 120,
        friction: 12,
      }),
      // Bottom bar: hide completely
      Animated.spring(bottomBarTranslate, {
        toValue: expanded ? 0 : bottomBarTotalHeight + 20,
        useNativeDriver: true,
        tension: 120,
        friction: 12,
      }),
    ]).start();
  }, [urlBarScale, bottomBarTranslate, bottomBarTotalHeight]);

  // Handle scroll
  const handleScroll = useCallback((event: { nativeEvent: { contentOffset: { y: number } } }) => {
    if (isTabSwitcherMode) return;
    
    const currentY = event.nativeEvent.contentOffset.y;
    const diff = currentY - scrollY.current;
    
    if (diff > 15 && currentY > 100) {
      animateBars(false);
    } else if (diff < -15) {
      animateBars(true);
    }
    
    scrollY.current = currentY;
  }, [isTabSwitcherMode, animateBars]);

  // Open tab switcher
  const openTabSwitcher = useCallback(() => {
    loadTabs(); // Refresh tabs before showing
    setIsTabSwitcherMode(true);
    animateBars(true);
    
    Animated.parallel([
      Animated.spring(pageScale, {
        toValue: 0.85,
        useNativeDriver: true,
        tension: 80,
        friction: 10,
      }),
      Animated.timing(switcherOpacity, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start();
    
    // Scroll to current tab after a short delay
    setTimeout(() => {
      const currentIndex = getCurrentTabIndex();
      const maxIndex = tabs.length; // listData has tabs.length + 1 items (including "new tab")
      if (flatListRef.current && currentIndex >= 0 && currentIndex <= maxIndex) {
        try {
          flatListRef.current.scrollToIndex({
            index: currentIndex,
            animated: true,
            viewPosition: 0.5,
          });
        } catch (e) {
          console.warn('scrollToIndex failed:', e);
        }
      }
    }, 150);
  }, [loadTabs, animateBars, getCurrentTabIndex, tabs.length]);

  // Close tab switcher
  const closeTabSwitcher = useCallback(() => {
    Animated.parallel([
      Animated.spring(pageScale, {
        toValue: 1,
        useNativeDriver: true,
        tension: 80,
        friction: 10,
      }),
      Animated.timing(switcherOpacity, {
        toValue: 0,
        duration: 150,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setIsTabSwitcherMode(false);
    });
  }, []);

  // Select a tab from the switcher
  const selectTab = useCallback((tab: Tab) => {
    console.log('[BrowserScreen] Selecting tab:', tab.id, tab.url.substring(0, 50));
    
    // Update current tab state
    setCurrentTab({
      id: tab.id,
      url: tab.url,
      title: tab.title || 'Page',
    });
    setInputUrl(tab.url);
    lastSyncedUrlRef.current = tab.url;
    
    closeTabSwitcher();
  }, [closeTabSwitcher]);

  // Create new tab - opens homepage
  const createNewTab = useCallback(() => {
    console.log('[BrowserScreen] Creating new tab, previous tab was:', currentTab.id);
    // Remember current tab so we can position new tab after it
    previousTabIdRef.current = currentTab.id?.startsWith('local_') ? currentTab.id : null;
    closeTabSwitcher();
    goToHomepage();
  }, [closeTabSwitcher, goToHomepage, currentTab.id]);

  // Close a specific tab (local only - no PC sync)
  const closeSpecificTab = useCallback((tabId: string) => {
    console.log('[BrowserScreen] Closing tab locally:', tabId);
    
    // Remove from local storage
    syncService.removeLocalTab(tabId);
    
    // If we closed the current tab, switch to another
    if (tabId === currentTab.id) {
      const remainingTabs = tabs.filter(t => t.id !== tabId);
      
      if (remainingTabs.length > 0) {
        // Find the previous tab or the first available
        const currentIndex = tabs.findIndex(t => t.id === tabId);
        const newIndex = Math.max(0, currentIndex - 1);
        const newTab = remainingTabs[Math.min(newIndex, remainingTabs.length - 1)];
        
        setCurrentTab({
          id: newTab.id,
          url: newTab.url,
          title: newTab.title || 'Page',
        });
        setInputUrl(newTab.url);
        lastSyncedUrlRef.current = newTab.url;
      } else {
        goToHomepage();
      }
    }
  }, [currentTab.id, tabs, goToHomepage]);

  // Open URL in a new tab (positioned after current tab)
  const openInNewTab = useCallback((url: string, title?: string) => {
    console.log('[BrowserScreen] Opening in new tab:', url.substring(0, 50), 'after tab:', currentTab.id);
    
    try {
      const domain = new URL(url).hostname;
      const favicon = `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;
      
      // Only pass afterTabId if current tab is a local tab (starts with 'local_')
      const afterTabId = currentTab.id?.startsWith('local_') ? currentTab.id : undefined;
      
      // Create new tab positioned after current tab
      const newTab = syncService.addLocalTab(url, title || 'Loading...', favicon, afterTabId);
      console.log('[BrowserScreen] Created new tab:', newTab.id, 'at position:', newTab.position);
      
      // Switch to the new tab
      setCurrentTab({
        id: newTab.id,
        url: url,
        title: title || 'Loading...',
      });
      setInputUrl(url);
      setShowHomepage(false);
      lastSyncedUrlRef.current = url;
    } catch (e: any) {
      console.log('[BrowserScreen] Open in new tab error:', e?.message);
    }
  }, [currentTab.id]);

  // Duplicate the current tab (creates a copy right next to it)
  const duplicateCurrentTab = useCallback(() => {
    if (!currentTab.url || currentTab.url === 'about:home') return;
    
    console.log('[BrowserScreen] Duplicating current tab');
    openInNewTab(currentTab.url, currentTab.title);
  }, [currentTab.url, currentTab.title, openInNewTab]);

  // Add to history and track local tab (not synced to PC)
  const trackNavigation = useCallback(async (pageUrl: string, title: string) => {
    if (!pageUrl.startsWith('http') || pageUrl === 'about:blank') return;
    if (lastSyncedUrlRef.current === pageUrl) return;
    
    try {
      const domain = new URL(pageUrl).hostname;
      const favicon = `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;
      
      // Add to history
      syncService.addHistoryEntry({ url: pageUrl, title, favicon });
      
      // Track local tab
      if (currentTab.id && currentTab.id.startsWith('local_')) {
        // Update existing local tab
        syncService.updateLocalTab(currentTab.id, { url: pageUrl, title, favicon });
      } else {
        // Create new local tab - position after the previous tab we were on (saved in createNewTab)
        // or after the current tab if it's a local tab
        const afterTabId = currentTab.id?.startsWith('local_') 
          ? currentTab.id 
          : previousTabIdRef.current || undefined;
        
        console.log('[BrowserScreen] Creating new tab after:', afterTabId);
        const newTab = syncService.addLocalTab(pageUrl, title, favicon, afterTabId);
        setCurrentTab(prev => ({ ...prev, id: newTab.id }));
        
        // Clear the previous tab ref after using it
        previousTabIdRef.current = null;
      }
      
      lastSyncedUrlRef.current = pageUrl;
    } catch (e: any) {
      console.log('[BrowserScreen] Track navigation error:', e?.message);
    }
  }, [currentTab.id]);

  // Navigation state change
  const handleNavigationStateChange = useCallback((navState: WebViewNavigation) => {
    setCanGoBack(navState.canGoBack);
    setCanGoForward(navState.canGoForward);
    
    if (navState.title) {
      setCurrentTab(prev => ({ ...prev, title: navState.title || prev.title }));
    }
    
    if (navState.url && !isUrlFocused) {
      setInputUrl(navState.url);
      setCurrentTab(prev => ({ ...prev, url: navState.url }));
    }
    
    // Track navigation in local tabs and history
    if (navState.url && !navState.loading && navState.title) {
      trackNavigation(navState.url, navState.title);
    }
  }, [isUrlFocused, trackNavigation]);

  // URL normalization
  const normalizeUrl = useCallback((input: string): string => {
    let cleanUrl = input.trim();
    if (!cleanUrl.includes('.') || cleanUrl.includes(' ')) {
      return `https://www.google.com/search?q=${encodeURIComponent(cleanUrl)}`;
    }
    if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
      cleanUrl = 'https://' + cleanUrl;
    }
    return cleanUrl;
  }, []);

  const handleSubmitUrl = useCallback(() => {
    if (!inputUrl.trim()) return;
    const normalizedUrl = normalizeUrl(inputUrl);
    setShowHomepage(false); // Hide homepage when navigating
    setCurrentTab(prev => ({ ...prev, url: normalizedUrl }));
    setInputUrl(normalizedUrl);
    Keyboard.dismiss();
    setIsUrlFocused(false);
  }, [inputUrl, normalizeUrl]);

  // Handle homepage search - stays on homepage until user submits
  const handleHomeSearch = useCallback(() => {
    if (!homeSearchText.trim()) return;
    const normalizedUrl = normalizeUrl(homeSearchText);
    setShowHomepage(false);
    setCurrentTab(prev => ({ ...prev, url: normalizedUrl }));
    setInputUrl(normalizedUrl);
    setHomeSearchText('');
    Keyboard.dismiss();
  }, [homeSearchText, normalizeUrl]);

  const handleGoBack = useCallback(() => webViewRef.current?.goBack(), []);
  const handleGoForward = useCallback(() => webViewRef.current?.goForward(), []);
  const handleRefresh = useCallback(() => webViewRef.current?.reload(), []);

  const handleShare = useCallback(async () => {
    try {
      await Share.share({
        title: currentTab.title, 
        url: currentTab.url, 
        message: `${currentTab.title}\n${currentTab.url}` 
      });
    } catch (error) {
      console.error('Share error:', error);
    }
  }, [currentTab]);

  // Sync current page to desktop
  const handleSyncToDesktop = useCallback(async () => {
    if (isSyncingToDesktop) return;
    
    setIsSyncingToDesktop(true);
    try {
      // Get desktop device
      const devices = await syncService.getDevices();
      const desktop = devices.find(d => d.type === 'desktop');
      
      if (!desktop) {
        Alert.alert('No Desktop Found', 'Connect your desktop browser to sync tabs.');
        return;
      }
      
      if (!desktop.is_online) {
        Alert.alert('Desktop Offline', 'Your desktop browser is currently offline.');
        return;
      }
      
      // Send tab to desktop
      await syncService.sendCommand(desktop.id, 'open_tabs', {
        tabs: [{
          url: currentTab.url,
          title: currentTab.title,
        }]
      });
      
      Alert.alert('Synced!', `"${currentTab.title}" sent to desktop.`);
    } catch (error: any) {
      Alert.alert('Sync Failed', error.message || 'Failed to sync to desktop');
    } finally {
      setIsSyncingToDesktop(false);
    }
  }, [currentTab, isSyncingToDesktop]);

  // Close current tab button
  const handleCloseCurrentTab = useCallback(() => {
    if (currentTab.id) {
      closeSpecificTab(currentTab.id);
    } else {
      goToHomepage();
    }
  }, [currentTab.id, closeSpecificTab, goToHomepage]);

  const handleViewTabs = useCallback(() => {
    router.push('/(tabs)');
  }, [router]);

  const getDomain = useCallback((urlStr: string): string => {
    try {
      return new URL(urlStr).hostname.replace('www.', '');
    } catch {
      return urlStr;
    }
  }, []);

  // Tab card renderer
  const renderTabCard = useCallback(({ item, index }: { item: Tab | { id: string }; index: number }) => {
    // New tab card
    if (item.id === '__new_tab__') {
      return (
        <TouchableOpacity 
          style={styles.newTabCard} 
          onPress={createNewTab}
          activeOpacity={0.7}
        >
          <View style={styles.newTabIconWrap}>
            <Ionicons name="add" size={32} color={COLORS.primary} />
          </View>
          <Text style={styles.newTabText}>New Tab</Text>
        </TouchableOpacity>
      );
    }
    
    const tab = item as Tab;
    const isActive = tab.id === currentTab.id;
    
    return (
      <TouchableOpacity
        style={[styles.tabCard, isActive && styles.tabCardActive]}
        onPress={() => selectTab(tab)}
        activeOpacity={0.8}
      >
        <View style={styles.tabCardHeader}>
          {tab.favicon && (
            <Image source={{ uri: tab.favicon }} style={styles.tabCardFavicon} />
          )}
          <Text style={styles.tabCardTitle} numberOfLines={1}>
            {tab.title || getDomain(tab.url)}
          </Text>
          <TouchableOpacity 
            style={styles.tabCardClose}
            onPress={(e) => {
              e.stopPropagation();
              closeSpecificTab(tab.id);
            }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="close" size={18} color={COLORS.textMuted} />
          </TouchableOpacity>
        </View>
        <View style={styles.tabCardContent}>
          <Ionicons name="globe-outline" size={40} color={COLORS.textMuted} />
          <Text style={styles.tabCardUrl} numberOfLines={2}>{getDomain(tab.url)}</Text>
        </View>
        {isActive && (
          <View style={styles.activeIndicator}>
            <Text style={styles.activeIndicatorText}>Current</Text>
          </View>
        )}
      </TouchableOpacity>
    );
  }, [currentTab.id, selectTab, closeSpecificTab, createNewTab, getDomain]);

  // Create list data with new tab card at end
  const listData = [...tabs, { id: '__new_tab__' }];

  const getItemLayout = useCallback((_: any, index: number) => ({
    length: CARD_WIDTH + CARD_MARGIN * 2,
    offset: (CARD_WIDTH + CARD_MARGIN * 2) * index,
    index,
  }), []);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.background} translucent />
      
      {/* Tab Switcher Overlay */}
      {isTabSwitcherMode && (
        <Animated.View style={[styles.switcherOverlay, { opacity: switcherOpacity }]}>
          <TouchableOpacity 
            style={styles.switcherBackground} 
            activeOpacity={1} 
            onPress={closeTabSwitcher}
          />
          
          <View style={[styles.switcherHeader, { paddingTop: insets.top + 20 }]}>
            <Text style={styles.switcherTitle}>
              {tabs.length} Tab{tabs.length !== 1 ? 's' : ''}
            </Text>
            <TouchableOpacity onPress={closeTabSwitcher} style={styles.switcherCloseBtn}>
              <Ionicons name="close" size={28} color="#fff" />
            </TouchableOpacity>
          </View>
          
          <FlatList
            ref={flatListRef}
            data={listData}
            renderItem={renderTabCard}
            keyExtractor={(item) => item.id}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabsList}
            snapToInterval={CARD_WIDTH + CARD_MARGIN * 2}
            decelerationRate="fast"
            getItemLayout={getItemLayout}
            onScrollToIndexFailed={(info) => {
              console.warn('scrollToIndex failed:', info);
              // Scroll to a safe index
              const safeIndex = Math.min(info.index, info.highestMeasuredFrameIndex);
              if (flatListRef.current && safeIndex >= 0) {
                flatListRef.current.scrollToIndex({ index: safeIndex, animated: true });
              }
            }}
            initialScrollIndex={Math.min(Math.max(0, getCurrentTabIndex()), tabs.length)}
          />
          
          <Text style={[styles.switcherHint, { paddingBottom: insets.bottom + 20 }]}>
            Swipe to browse • Tap to select
          </Text>
        </Animated.View>
      )}
      
      {/* Main Content Area */}
      <Animated.View 
        style={[
          styles.webViewContainer, 
          { 
            marginTop: topBarFullHeight,
            transform: [{ scale: pageScale }] 
          }
        ]}
      >
        {showHomepage ? (
          /* Custom Homepage - No bottom bar */
          <KeyboardAvoidingView 
            style={styles.homepage} 
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <ScrollView 
              style={styles.homepageScroll}
              contentContainerStyle={[styles.homepageContent, { paddingBottom: insets.bottom + 20 }]}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* Logo */}
              <View style={styles.homeLogo}>
                <Text style={styles.homeLogoText}>Lockin</Text>
                <Text style={styles.homeLogoSubtext}>Browser</Text>
              </View>
              
              {/* Search Box - Functional TextInput */}
              <View style={styles.homeSearchBox}>
                <Ionicons name="search" size={20} color="rgba(255,255,255,0.5)" />
                <TextInput
                  style={styles.homeSearchInput}
                  value={homeSearchText}
                  onChangeText={setHomeSearchText}
                  placeholder="Search or enter URL"
                  placeholderTextColor="rgba(255,255,255,0.4)"
                  onSubmitEditing={handleHomeSearch}
                  returnKeyType="search"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                {homeSearchText.length > 0 && (
                  <TouchableOpacity onPress={() => setHomeSearchText('')}>
                    <Ionicons name="close-circle" size={18} color="rgba(255,255,255,0.4)" />
                  </TouchableOpacity>
                )}
              </View>
              
              {/* Quick Links - 4 per row */}
              <View style={styles.homeQuickLinks}>
                <Text style={styles.homeQuickLinksTitle}>Quick Access</Text>
                <View style={styles.homeQuickLinksGrid}>
                  {[
                    { name: 'Google', url: 'https://google.com', icon: 'logo-google', color: '#4285F4' },
                    { name: 'YouTube', url: 'https://youtube.com', icon: 'logo-youtube', color: '#FF0000' },
                    { name: 'GitHub', url: 'https://github.com', icon: 'logo-github', color: '#fff' },
                    { name: 'Twitter', url: 'https://x.com', icon: 'logo-twitter', color: '#1DA1F2' },
                    { name: 'Reddit', url: 'https://reddit.com', icon: 'logo-reddit', color: '#FF4500' },
                    { name: 'News', url: 'https://news.google.com', icon: 'newspaper-outline', color: '#6366f1' },
                    { name: 'Amazon', url: 'https://amazon.com', icon: 'logo-amazon', color: '#FF9900' },
                    { name: 'LinkedIn', url: 'https://linkedin.com', icon: 'logo-linkedin', color: '#0A66C2' },
                  ].map((link) => (
          <TouchableOpacity
                      key={link.name}
                      style={styles.homeQuickLink}
                      onPress={() => {
                        setShowHomepage(false);
                        setCurrentTab(prev => ({ ...prev, url: link.url }));
                      }}
                    >
                      <View style={[styles.homeQuickLinkIcon, { backgroundColor: `${link.color}20` }]}>
                        <Ionicons name={link.icon as any} size={22} color={link.color} />
                      </View>
                      <Text style={styles.homeQuickLinkText}>{link.name}</Text>
          </TouchableOpacity>
                  ))}
                </View>
              </View>
          
              {/* AI Research Shortcut */}
          <TouchableOpacity
                style={styles.homeAiBtn}
                onPress={() => router.push('/(tabs)/research')}
              >
                <View style={styles.homeAiBtnIcon}>
                  <Ionicons name="sparkles" size={24} color="#fff" />
                </View>
                <View style={styles.homeAiBtnContent}>
                  <Text style={styles.homeAiBtnTitle}>QuickBrowse AI</Text>
                  <Text style={styles.homeAiBtnSubtitle}>Smart search with follow-up questions</Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color="rgba(255,255,255,0.5)" />
          </TouchableOpacity>
          
              {/* Synced Tabs Count */}
              {tabs.length > 0 && (
                <TouchableOpacity style={styles.homeSyncedTabs} onPress={openTabSwitcher}>
                  <Ionicons name="sync" size={16} color="rgba(255,255,255,0.6)" />
                  <Text style={styles.homeSyncedTabsText}>
                    {tabs.length} synced tab{tabs.length !== 1 ? 's' : ''} from your devices
                  </Text>
                </TouchableOpacity>
              )}
            </ScrollView>
          </KeyboardAvoidingView>
        ) : (
          /* WebView */
          <View style={styles.webViewTouchable}>
            <WebView
              ref={webViewRef as React.RefObject<WebView>}
              source={{ uri: currentTab.url }}
              style={styles.webView}
              userAgent={USER_AGENT}
              // Inject anti-bot script to bypass Google/search engine detection
              injectedJavaScript={ANTI_BOT_INJECTION}
              // Additional settings to appear more like a real browser
              cacheEnabled={true}
              incognito={false}
              // Performance and compatibility
              mixedContentMode="compatibility"
              originWhitelist={['*']}
              onNavigationStateChange={(navState) => {
                handleNavigationStateChange(navState);
                // Check focus lock on navigation (always strict)
                if (focusLockState.enabled && navState.url) {
                  if (!syncService.isUrlAllowed(navState.url)) {
                    console.log('[BrowserScreen] Blocked URL:', navState.url);
                    setBlockedUrl(navState.url);
                    setShowBlockedOverlay(true);
                    // Stop loading
                    webViewRef.current?.stopLoading();
                  }
                }
              }}
              onShouldStartLoadWithRequest={(request: ShouldStartLoadRequest) => {
                // Handle target="_blank" links - open in new tab
                if (request.navigationType === 'click' && request.targetFrame === false) {
                  console.log('[BrowserScreen] Opening link in new tab:', request.url.substring(0, 50));
                  openInNewTab(request.url);
                  return false; // Prevent loading in current WebView
                }
                return true; // Allow normal navigation
              }}
              onOpenWindow={(event: WebViewOpenWindowEvent) => {
                // Handle window.open() calls - open in new tab
                console.log('[BrowserScreen] Window.open in new tab:', event.nativeEvent.targetUrl.substring(0, 50));
                openInNewTab(event.nativeEvent.targetUrl);
              }}
              onLoadStart={() => setIsLoading(true)}
              onLoadEnd={() => setIsLoading(false)}
              onLoadProgress={({ nativeEvent }) => setProgress(nativeEvent.progress)}
              onScroll={handleScroll}
              allowsBackForwardNavigationGestures
              allowsInlineMediaPlayback
              mediaPlaybackRequiresUserAction={false}
              javaScriptEnabled
              domStorageEnabled
              sharedCookiesEnabled
              thirdPartyCookiesEnabled
              startInLoadingState
              renderLoading={() => (
                <View style={styles.loadingContainer}>
                  <ActivityIndicator size="large" color={COLORS.primary} />
                </View>
              )}
            />
          </View>
        )}
      </Animated.View>
      
      {/* URL Bar - Frosted glass at top, shrinks to compact mode */}
      <Animated.View 
        style={[
          styles.urlBarContainer, 
          { 
            paddingTop: insets.top,
            height: urlBarScale.interpolate({
              inputRange: [0, 1],
              outputRange: [topBarCompactHeight, topBarFullHeight],
            }),
          }
        ]}
      >
        <BlurView intensity={90} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={styles.urlBarOverlay} />
        
        {/* URL input - fades out in compact mode */}
        <Animated.View 
          style={[
            styles.urlBar,
            { 
              opacity: urlBarScale,
              height: urlBarScale.interpolate({
                inputRange: [0, 1],
                outputRange: [0, URL_BAR_HEIGHT_FULL],
              }),
            }
          ]}
        >
          <View style={[styles.urlInputContainer, isUrlFocused && styles.urlInputFocused]}>
            {!isUrlFocused && (
            <Ionicons 
                name={currentTab.url.startsWith('https') ? 'lock-closed' : 'globe-outline'} 
              size={14} 
                color="rgba(255,255,255,0.5)" 
              style={styles.urlIcon}
            />
            )}
            <TextInput
              style={styles.urlInput}
              value={isUrlFocused ? inputUrl : getDomain(inputUrl || currentTab.url)}
              onChangeText={setInputUrl}
              onFocus={() => {
                setIsUrlFocused(true);
                setInputUrl(currentTab.url);
                animateBars(true);
              }}
              onBlur={() => setIsUrlFocused(false)}
              onSubmitEditing={handleSubmitUrl}
              placeholder="Search or enter URL"
              placeholderTextColor="rgba(255,255,255,0.4)"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              returnKeyType="go"
              selectTextOnFocus
            />
            {isUrlFocused && inputUrl.length > 0 && (
              <TouchableOpacity onPress={() => setInputUrl('')} style={styles.clearBtn}>
                <Ionicons name="close-circle" size={18} color="rgba(255,255,255,0.5)" />
              </TouchableOpacity>
            )}
          </View>
          
          <TouchableOpacity onPress={handleCloseCurrentTab} style={styles.closeBtn}>
            <Ionicons name="close" size={22} color="rgba(255,255,255,0.8)" />
          </TouchableOpacity>
        </Animated.View>
        
        {/* Compact bar - shows domain and tab count */}
        <View style={styles.compactBar}>
          {/* Focus Lock indicator - integrated into compact bar */}
          {focusLockState.enabled && (
            <TouchableOpacity 
              style={styles.compactFocusLock}
              onPress={() => {
                Alert.alert(
                  'Focus Lock Active',
                  'Focus Lock is synced from your desktop. You can turn it off from here or your desktop.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { 
                      text: 'Turn Off', 
                      style: 'destructive',
                      onPress: () => {
                        syncService.turnOffFocusLock();
                        setShowBlockedOverlay(false);
                        setBlockedUrl(null);
                      }
                    },
                  ]
                );
              }}
              activeOpacity={0.7}
            >
              <Ionicons name="lock-closed" size={10} color="#ef4444" />
              <Text style={styles.compactFocusLockText}>Focus</Text>
            </TouchableOpacity>
          )}
          
          <TouchableOpacity 
            style={styles.compactUrlBtn}
            onPress={() => setIsUrlFocused(true)}
            activeOpacity={0.7}
          >
            <Ionicons 
              name={currentTab.url.startsWith('https') ? 'lock-closed' : 'globe-outline'} 
              size={12} 
              color="rgba(255,255,255,0.6)" 
            />
            <Text style={styles.compactUrlText} numberOfLines={1}>
              {getDomain(currentTab.url)}
            </Text>
          </TouchableOpacity>
          
          <TouchableOpacity onPress={openTabSwitcher} style={styles.tabsBtn}>
            <View style={styles.tabsBtnInner}>
              <Text style={styles.tabsBtnText}>{tabs.length || 1}</Text>
            </View>
          </TouchableOpacity>
        </View>
        
        {/* Loading progress bar */}
        {isLoading && (
          <View style={styles.progressBarContainer}>
          <Animated.View 
            style={[
              styles.progressBar,
                { width: progressAnim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) },
              ]} 
            />
          </View>
        )}
      </Animated.View>
      
      {/* Bottom Bar - Hidden on homepage */}
      {!showHomepage && (
        <Animated.View 
          style={[
            styles.bottomBar, 
            { 
              paddingBottom: insets.bottom,
              height: bottomBarTotalHeight,
              transform: [{ translateY: bottomBarTranslate }] 
            }
          ]}
        >
          <BlurView intensity={80} tint="dark" style={StyleSheet.absoluteFill} />
          <View style={styles.bottomBarOverlay} />
          <View style={styles.bottomBarContent}>
            <TouchableOpacity 
              style={[styles.bottomBtn, !canGoBack && styles.bottomBtnDisabled]} 
              onPress={handleGoBack} 
              disabled={!canGoBack}
            >
              <Ionicons name="chevron-back" size={26} color={canGoBack ? '#fff' : 'rgba(255,255,255,0.3)'} />
          </TouchableOpacity>
            
            <TouchableOpacity 
              style={[styles.bottomBtn, !canGoForward && styles.bottomBtnDisabled]} 
              onPress={handleGoForward} 
              disabled={!canGoForward}
            >
              <Ionicons name="chevron-forward" size={26} color={canGoForward ? '#fff' : 'rgba(255,255,255,0.3)'} />
          </TouchableOpacity>
            
            <TouchableOpacity 
              style={[styles.bottomBtn, isSyncingToDesktop && styles.bottomBtnActive]} 
              onPress={handleSyncToDesktop}
              disabled={isSyncingToDesktop}
            >
              <Ionicons name="desktop-outline" size={22} color={isSyncingToDesktop ? COLORS.primary : '#fff'} />
          </TouchableOpacity>
            
            <TouchableOpacity style={styles.bottomBtn} onPress={handleRefresh}>
              <Ionicons name="refresh" size={22} color="#fff" />
          </TouchableOpacity>
        </View>
        </Animated.View>
      )}
      
      {/* Focus Lock Blocked Overlay */}
      {showBlockedOverlay && (
        <View style={styles.blockedOverlay}>
          <BlurView intensity={90} tint="dark" style={styles.blockedBlur}>
            <ScrollView 
              contentContainerStyle={styles.blockedScrollContent}
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.blockedContent}>
                <Ionicons name="lock-closed" size={48} color="#ef4444" />
                <Text style={styles.blockedTitle}>Site Blocked</Text>
                <Text style={styles.blockedMessage}>
                  Focus Lock is active on your desktop. This site is not in your allowed list.
                </Text>
                {blockedUrl && (
                  <Text style={styles.blockedUrl} numberOfLines={2}>
                    {blockedUrl}
                  </Text>
                )}
                
                <View style={styles.blockedAllowed}>
                  <Text style={styles.blockedAllowedLabel}>Allowed domains:</Text>
                  {focusLockState.allowedDomains.length > 0 ? (
                    focusLockState.allowedDomains.map((domain, idx) => (
                      <Text key={idx} style={styles.blockedAllowedItem}>{domain}</Text>
                    ))
                  ) : (
                    <Text style={styles.blockedAllowedItem}>None configured</Text>
                  )}
                </View>
                
                {/* Allowed apps if any */}
                {focusLockState.allowedApps && focusLockState.allowedApps.length > 0 && (
                  <View style={styles.blockedAllowed}>
                    <Text style={styles.blockedAllowedLabel}>Allowed apps:</Text>
                    {focusLockState.allowedApps.map((appId, idx) => (
                      <Text key={idx} style={styles.blockedAllowedItem}>{appId}</Text>
                    ))}
                  </View>
                )}
                
                <View style={styles.blockedButtonRow}>
                  <TouchableOpacity 
                    style={styles.blockedGoBackBtn} 
                    onPress={() => {
                      setShowBlockedOverlay(false);
                      setBlockedUrl(null);
                      if (canGoBack) {
                        webViewRef.current?.goBack();
                      }
                    }}
                  >
                    <Ionicons name="arrow-back" size={16} color="#fff" />
                    <Text style={styles.blockedGoBackText}>Go Back</Text>
                  </TouchableOpacity>
                  
                  <TouchableOpacity 
                    style={styles.turnOffLockBtn} 
                    onPress={() => {
                      Alert.alert(
                        'Turn Off Focus Lock',
                        'This will disable Focus Lock on this device and sync with your desktop.',
                        [
                          { text: 'Cancel', style: 'cancel' },
                          { 
                            text: 'Turn Off', 
                            style: 'destructive',
                            onPress: () => {
                              syncService.turnOffFocusLock();
                              setShowBlockedOverlay(false);
                              setBlockedUrl(null);
                            }
                          },
                        ]
                      );
                    }}
                  >
                    <Ionicons name="lock-open-outline" size={16} color="#ef4444" />
                    <Text style={styles.turnOffLockText}>Turn Off</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </ScrollView>
          </BlurView>
        </View>
      )}
      
            </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#1a1a1f', // Dark background that matches bars
  },
  // Switcher
  switcherOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1000,
    justifyContent: 'center',
  },
  switcherBackground: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.92)',
  },
  switcherHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  switcherTitle: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '700',
  },
  switcherCloseBtn: {
    padding: 8,
  },
  tabsList: {
    paddingHorizontal: (SCREEN_WIDTH - CARD_WIDTH) / 2 - CARD_MARGIN,
    alignItems: 'center',
  },
  tabCard: {
    width: CARD_WIDTH,
    height: SCREEN_HEIGHT * 0.35,
    backgroundColor: '#1a1a1f',
    borderRadius: 12,
    marginHorizontal: CARD_MARGIN,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  tabCardActive: {
    borderColor: COLORS.primary,
    borderWidth: 2,
  },
  tabCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    backgroundColor: 'rgba(255,255,255,0.05)',
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.05)',
  },
  tabCardFavicon: {
    width: 18,
    height: 18,
    borderRadius: 4,
  },
  tabCardTitle: {
    flex: 1,
    color: '#fff',
    fontSize: 13,
    fontWeight: '500',
  },
  tabCardClose: {
    padding: 4,
  },
  tabCardContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#141418',
  },
  tabCardUrl: {
    color: 'rgba(255,255,255,0.4)',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 10,
  },
  activeIndicator: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  activeIndicatorText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '600',
  },
  newTabCard: {
    width: CARD_WIDTH,
    height: SCREEN_HEIGHT * 0.35,
    backgroundColor: '#1a1a1f',
    borderRadius: 12,
    marginHorizontal: CARD_MARGIN,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(99, 102, 241, 0.3)',
  },
  newTabIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(99, 102, 241, 0.15)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  newTabText: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: '500',
    marginTop: 12,
  },
  switcherHint: {
    color: 'rgba(255,255,255,0.4)',
    fontSize: 13,
    textAlign: 'center',
    paddingTop: 16,
    fontWeight: '400',
  },
  // URL Bar - frosted glass at top with compact mode
  urlBarContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 100,
    overflow: 'hidden',
  },
  urlBarOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(20, 20, 25, 0.85)',
  },
  urlBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    gap: 6,
    overflow: 'hidden',
  },
  urlInputContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 34,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  urlInputFocused: {
    borderColor: COLORS.primary,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
  },
  urlIcon: {
    marginRight: 6,
  },
  urlInput: {
    flex: 1,
    color: '#fff',
    fontSize: 14,
    textAlign: 'center',
  },
  clearBtn: {
    padding: 4,
  },
  // Compact bar - always visible
  compactBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    height: URL_BAR_HEIGHT_COMPACT,
  },
  compactUrlBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  compactUrlText: {
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: 13,
    flex: 1,
  },
  tabsBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabsBtnInner: {
    width: 24,
    height: 24,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.9)',
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabsBtnText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
  },
  closeBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressBarContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 3,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  progressBar: {
    height: 3,
    backgroundColor: '#6366f1', // Indigo accent
    borderRadius: 1.5,
  },
  // WebView - positioned below URL bar
  webViewContainer: {
    flex: 1,
    zIndex: 1,
  },
  webViewTouchable: {
    flex: 1,
  },
  webView: {
    flex: 1,
  },
  loadingContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.background,
  },
  // Bottom Bar - frosted glass, overlays content, hides on scroll
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 100,
    overflow: 'hidden',
  },
  bottomBarOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(20, 20, 25, 0.85)',
  },
  bottomBarContent: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingTop: 8,
  },
  bottomBtn: {
    width: 60,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  bottomBtnDisabled: {
    opacity: 0.35,
  },
  bottomBtnActive: {
    backgroundColor: 'rgba(99, 102, 241, 0.2)',
  },
  // Homepage styles
  homepage: {
    flex: 1,
    backgroundColor: '#0a0a0f',
  },
  homepageScroll: {
    flex: 1,
  },
  homepageContent: {
    paddingHorizontal: 24,
    paddingTop: 40,
  },
  homeLogo: {
    alignItems: 'center',
    marginBottom: 40,
  },
  homeLogoText: {
    fontSize: 42,
    fontWeight: '800',
    color: '#fff',
    letterSpacing: -1,
  },
  homeLogoSubtext: {
    fontSize: 16,
    color: 'rgba(255,255,255,0.4)',
    marginTop: -4,
    letterSpacing: 4,
    textTransform: 'uppercase',
  },
  homeSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 4,
    gap: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    marginBottom: 32,
    minHeight: 52,
  },
  homeSearchInput: {
    flex: 1,
    color: '#fff',
    fontSize: 16,
    paddingVertical: 12,
  },
  homeQuickLinks: {
    marginBottom: 32,
  },
  homeQuickLinksTitle: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 16,
  },
  homeQuickLinksGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  homeQuickLink: {
    width: (SCREEN_WIDTH - 48) / 4 - 4,
    alignItems: 'center',
    paddingVertical: 10,
  },
  homeQuickLinkIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  homeQuickLinkText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 11,
    fontWeight: '500',
  },
  homeAiBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(99, 102, 241, 0.15)',
    borderRadius: 16,
    padding: 16,
    gap: 14,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: 'rgba(99, 102, 241, 0.5)',
  },
  homeAiBtnIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#6366f1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  homeAiBtnContent: {
    flex: 1,
  },
  homeAiBtnTitle: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  homeAiBtnSubtitle: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 13,
    marginTop: 2,
  },
  homeSyncedTabs: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
  },
  homeSyncedTabsText: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 13,
  },
  // Focus Lock styles
  blockedOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 9999,
  },
  blockedBlur: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  blockedContent: {
    backgroundColor: 'rgba(20, 20, 28, 0.95)',
    borderRadius: 24,
    padding: 32,
    alignItems: 'center',
    maxWidth: 340,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.3)',
  },
  blockedTitle: {
    color: '#ef4444',
    fontSize: 24,
    fontWeight: '700',
    marginTop: 16,
    marginBottom: 8,
  },
  blockedMessage: {
    color: 'rgba(255, 255, 255, 0.8)',
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 16,
  },
  blockedUrl: {
    color: 'rgba(255, 255, 255, 0.4)',
    fontSize: 12,
    textAlign: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    marginBottom: 16,
    maxWidth: '100%',
  },
  blockedHint: {
    color: 'rgba(255, 255, 255, 0.5)',
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 18,
  },
  blockedAllowed: {
    width: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 12,
    padding: 12,
    marginBottom: 20,
  },
  blockedAllowedLabel: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 8,
  },
  blockedAllowedItem: {
    color: 'rgba(99, 102, 241, 0.9)',
    fontSize: 13,
    paddingVertical: 2,
  },
  blockedGoBackBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    borderRadius: 12,
  },
  blockedGoBackText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  blockedScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  blockedTimeInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(249, 115, 22, 0.1)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    marginTop: 8,
  },
  blockedTimeText: {
    color: '#f97316',
    fontSize: 13,
  },
  blockedButtonRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
    width: '100%',
  },
  turnOffLockBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.4)',
    borderRadius: 12,
  },
  turnOffLockText: {
    color: '#ef4444',
    fontSize: 14,
    fontWeight: '600',
  },
  compactFocusLock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.3)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    marginRight: 6,
  },
  compactFocusLockText: {
    color: '#ef4444',
    fontSize: 10,
    fontWeight: '600',
  },
});
