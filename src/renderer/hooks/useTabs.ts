import { useState, useEffect, useCallback } from 'react';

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

  useEffect(() => {
    // Initial load
    loadTabs();

    // Subscribe to tab changes
    const unsubTabsChanged = window.lockin.onTabsChanged((newTabs: Tab[]) => {
      setTabs(newTabs);
      const active = newTabs.find(t => t.isActive);
      setActiveTab(active || null);
    });

    const unsubTabUpdated = window.lockin.onTabUpdated((updatedTab: Tab) => {
      setTabs(prev => prev.map(t => t.id === updatedTab.id ? updatedTab : t));
      if (updatedTab.isActive) {
        setActiveTab(updatedTab);
      }
    });

    const unsubActiveTabChanged = window.lockin.onActiveTabChanged((tab: Tab) => {
      setActiveTab(tab);
      setTabs(prev => prev.map(t => ({
        ...t,
        isActive: t.id === tab.id
      })));
    });

    return () => {
      unsubTabsChanged();
      unsubTabUpdated();
      unsubActiveTabChanged();
    };
  }, []);

  const loadTabs = async () => {
    const [tabsData, activeTabData] = await Promise.all([
      window.lockin.getTabs(),
      window.lockin.getActiveTab(),
    ]);
    setTabs(tabsData);
    setActiveTab(activeTabData);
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

