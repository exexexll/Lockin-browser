import { useState, useEffect, useCallback, useMemo } from 'react';
import { syncService, Tab, TabGroup, Device } from '../services/sync';

interface TabsState {
  tabs: Tab[];
  tabGroups: TabGroup[];
  devices: Device[];
  selectedDeviceId: string | null;
  isConnected: boolean;
  isLoading: boolean;
}

export function useTabs() {
  const [state, setState] = useState<TabsState>({
    tabs: [],
    tabGroups: [],
    devices: [],
    selectedDeviceId: null,
    isConnected: false,
    isLoading: true,
  });

  useEffect(() => {
    // Subscribe to sync events
    const unsubTabs = syncService.on('tabs:updated', (tabs) => {
      setState(prev => ({ ...prev, tabs, isLoading: false }));
    });

    const unsubConnected = syncService.on('connected', () => {
      setState(prev => ({ ...prev, isConnected: true }));
    });

    const unsubDisconnected = syncService.on('disconnected', () => {
      setState(prev => ({ ...prev, isConnected: false }));
    });

    const unsubDeviceOnline = syncService.on('device:online', (device) => {
      setState(prev => {
        const devices = [...prev.devices.filter(d => d.id !== device.id), device];
        return { ...prev, devices };
      });
    });

    const unsubDeviceOffline = syncService.on('device:offline', (deviceId) => {
      setState(prev => {
        const devices = prev.devices.map(d => 
          d.id === deviceId ? { ...d, is_online: false } : d
        );
        return { ...prev, devices };
      });
    });

    // Load initial data
    setState(prev => ({
      ...prev,
      tabs: syncService.getCachedTabs(),
      tabGroups: syncService.getCachedGroups(),
      devices: syncService.getCachedDevices(),
      isConnected: syncService.isOnline(),
      isLoading: false,
    }));

    // Auto-select first online desktop device
    const onlineDesktops = syncService.getCachedDevices()
      .filter(d => d.type === 'desktop' && d.is_online);
    if (onlineDesktops.length > 0) {
      setState(prev => ({ ...prev, selectedDeviceId: onlineDesktops[0].id }));
    }

    return () => {
      unsubTabs();
      unsubConnected();
      unsubDisconnected();
      unsubDeviceOnline();
      unsubDeviceOffline();
    };
  }, []);

  const setSelectedDevice = useCallback((deviceId: string) => {
    setState(prev => ({ ...prev, selectedDeviceId: deviceId }));
  }, []);

  const getGroupedTabs = useCallback((deviceId: string) => {
    const deviceTabs = state.tabs.filter(t => t.device_id === deviceId);
    const grouped = new Map<string | null, Tab[]>();

    for (const tab of deviceTabs) {
      const groupId = tab.group_id || null;
      if (!grouped.has(groupId)) {
        grouped.set(groupId, []);
      }
      grouped.get(groupId)!.push(tab);
    }

    // Sort tabs within each group by position
    for (const tabs of grouped.values()) {
      tabs.sort((a, b) => a.position - b.position);
    }

    return grouped;
  }, [state.tabs]);

  const sendTabCommand = useCallback(async (action: string, payload?: any) => {
    if (state.selectedDeviceId) {
      await syncService.sendCommand(state.selectedDeviceId, action, payload);
    }
  }, [state.selectedDeviceId]);

  return {
    ...state,
    setSelectedDevice,
    getGroupedTabs,
    sendTabCommand,
  };
}

// Store for global state (Zustand-like pattern without the dependency)
interface TabsStoreState extends TabsState {
  setTabs: (tabs: Tab[]) => void;
  setDevices: (devices: Device[]) => void;
  setSelectedDeviceId: (id: string | null) => void;
}

let storeState: TabsStoreState = {
  tabs: [],
  tabGroups: [],
  devices: [],
  selectedDeviceId: null,
  isConnected: false,
  isLoading: true,
  setTabs: () => {},
  setDevices: () => {},
  setSelectedDeviceId: () => {},
};

const listeners = new Set<() => void>();

export function useTabsStore(): TabsStoreState {
  const [, forceUpdate] = useState({});

  useEffect(() => {
    const listener = () => forceUpdate({});
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const setTabs = useCallback((tabs: Tab[]) => {
    storeState = { ...storeState, tabs };
    listeners.forEach(l => l());
  }, []);

  const setDevices = useCallback((devices: Device[]) => {
    storeState = { ...storeState, devices };
    listeners.forEach(l => l());
  }, []);

  const setSelectedDeviceId = useCallback((id: string | null) => {
    storeState = { ...storeState, selectedDeviceId: id };
    listeners.forEach(l => l());
  }, []);

  return {
    ...storeState,
    setTabs,
    setDevices,
    setSelectedDeviceId,
  };
}
