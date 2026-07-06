import { useState, useEffect, useCallback, useRef } from 'react';

interface Tab {
  id: string;
  url: string;
  title: string;
  favicon: string;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  isActive: boolean;
  zoomLevel: number;
}

export function useTabs() {
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activeTab, setActiveTab] = useState<Tab | null>(null);
  
  // PERFORMANCE: Throttle state updates during rapid changes
  const updateQueueRef = useRef<Map<string, Tab>>(new Map());
  const updateTimerRef = useRef<NodeJS.Timeout | null>(null);
  const lastActiveIdRef = useRef<string | null>(null);

  // Batch tab updates for better performance
  const flushUpdates = useCallback(() => {
    updateTimerRef.current = null;
    const updates = updateQueueRef.current;
    if (updates.size === 0) return;
    
    setTabs(prev => {
      let changed = false;
      const newTabs = prev.map(t => {
        const update = updates.get(t.id);
        if (update) {
          changed = true;
          return update;
        }
        return t;
      });
      updates.clear();
      return changed ? newTabs : prev;
    });
  }, []);

  const queueTabUpdate = useCallback((updatedTab: Tab) => {
    updateQueueRef.current.set(updatedTab.id, updatedTab);
    
    // Update active tab immediately for responsiveness
    // This includes both NEW active tabs AND updates to the current active tab
    if (updatedTab.isActive) {
      lastActiveIdRef.current = updatedTab.id;
      setActiveTab(updatedTab);
    }
    
    // Also update tabs list immediately for title/loading state changes
    // This ensures TabBar shows current state
    setTabs(prev => {
      const idx = prev.findIndex(t => t.id === updatedTab.id);
      if (idx === -1) return prev;
      // Only update if something actually changed
      const oldTab = prev[idx];
      if (oldTab.title === updatedTab.title && 
          oldTab.isLoading === updatedTab.isLoading &&
          oldTab.favicon === updatedTab.favicon) {
        return prev;
      }
      const newTabs = [...prev];
      newTabs[idx] = updatedTab;
      return newTabs;
    });
    
    // Still batch other updates with 32ms debounce for non-critical updates
    if (!updateTimerRef.current) {
      updateTimerRef.current = setTimeout(flushUpdates, 32);
    }
  }, [flushUpdates]);

  useEffect(() => {
    // Initial load
    loadTabs();

    // Subscribe to tab changes
    const unsubTabsChanged = window.lockin.onTabsChanged((newTabs: Tab[]) => {
      setTabs(newTabs);
      const active = newTabs.find(t => t.isActive);
      if (active) {
        lastActiveIdRef.current = active.id;
      }
      setActiveTab(active || null);
    });

    const unsubTabUpdated = window.lockin.onTabUpdated((updatedTab: Tab) => {
      // Use batched updates for better performance
      queueTabUpdate(updatedTab);
    });

    const unsubActiveTabChanged = window.lockin.onActiveTabChanged((tab: Tab) => {
      // Active tab change should be immediate for responsiveness
      lastActiveIdRef.current = tab.id;
      setActiveTab(tab);
      setTabs(prev => {
        // Only update if there's actually a change needed
        const needsUpdate = prev.some(t => t.isActive !== (t.id === tab.id));
        if (!needsUpdate) return prev;
        return prev.map(t => ({
          ...t,
          isActive: t.id === tab.id
        }));
      });
    });

    return () => {
      unsubTabsChanged();
      unsubTabUpdated();
      unsubActiveTabChanged();
      if (updateTimerRef.current) {
        clearTimeout(updateTimerRef.current);
      }
    };
  }, [queueTabUpdate]);

  const loadTabs = async () => {
    const [tabsData, activeTabData] = await Promise.all([
      window.lockin.getTabs(),
      window.lockin.getActiveTab(),
    ]);
    setTabs(tabsData);
    setActiveTab(activeTabData);
    if (activeTabData) {
      lastActiveIdRef.current = activeTabData.id;
    }
  };

  const createTab = useCallback(async (url?: string, syncedTabId?: string, afterTabId?: string) => {
    await window.lockin.createTab(url, syncedTabId, afterTabId);
  }, []);

  const closeTab = useCallback(async (tabId: string) => {
    await window.lockin.closeTab(tabId);
  }, []);

  const switchTab = useCallback(async (tabId: string) => {
    await window.lockin.switchTab(tabId);
  }, []);

  return {
    tabs,
    activeTab,
    createTab,
    closeTab,
    switchTab,
    refreshTabs: loadTabs,
  };
}

