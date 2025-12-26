import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Image,
  ActivityIndicator,
  Alert,
  Dimensions,
  SafeAreaView,
  Modal,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { syncService, Tab, Device, ResearchResult } from '../services/sync';
import { COLORS, RADIUS, SPACING, FONT_SIZES } from '../constants/theme';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const CARD_MARGIN = 8;
const CARD_WIDTH = (SCREEN_WIDTH - SPACING.md * 2 - CARD_MARGIN) / 2;
const CARD_HEIGHT = CARD_WIDTH * 1.2;

// Album interface (synced with desktop)
interface Album {
  id: string;
  name: string;
  color: string;
  tabs: Tab[];
  isExpanded: boolean;
}

// Color palette for albums
const ALBUM_COLORS = [
  '#6366f1', // Indigo
  '#ec4899', // Pink
  '#f59e0b', // Amber
  '#10b981', // Emerald
  '#8b5cf6', // Violet
  '#06b6d4', // Cyan
  '#ef4444', // Red
  '#22c55e', // Green
];

// Domain colors for standalone tabs
const DOMAIN_COLORS: Record<string, string> = {
  'google.com': '#4285f4',
  'youtube.com': '#ff0000',
  'facebook.com': '#1877f2',
  'github.com': '#333333',
  'reddit.com': '#ff4500',
  'default': COLORS.primary,
};

const getDomainColor = (url: string): string => {
  try {
    const hostname = new URL(url).hostname.replace('www.', '');
    for (const [domain, color] of Object.entries(DOMAIN_COLORS)) {
      if (hostname.includes(domain)) return color;
    }
    let hash = 0;
    for (let i = 0; i < hostname.length; i++) {
      hash = hostname.charCodeAt(i) + ((hash << 5) - hash);
    }
    return `hsl(${Math.abs(hash % 360)}, 60%, 45%)`;
  } catch {
    return DOMAIN_COLORS.default;
  }
};

const getDomain = (urlStr: string): string => {
  try {
    return new URL(urlStr).hostname.replace('www.', '');
  } catch {
    return 'Unknown';
  }
};

export default function TabsScreen() {
  const router = useRouter();
  
  // Desktop tabs from sync
  const [desktopTabs, setDesktopTabs] = useState<Tab[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [standaloneTabs, setStandaloneTabs] = useState<Tab[]>([]);
  
  // Devices
  const [devices, setDevices] = useState<Device[]>([]);
  const [desktopDevice, setDesktopDevice] = useState<Device | null>(null);
  
  // UI state
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [isConnected, setIsConnected] = useState(syncService.isOnline());
  const [desktopOnline, setDesktopOnline] = useState(false);
  
  // Selection state for syncing
  const [selectedTabs, setSelectedTabs] = useState<Set<string>>(new Set());
  const [selectionMode, setSelectionMode] = useState(false);

  // Modals
  const [showNewAlbum, setShowNewAlbum] = useState(false);
  const [newAlbumName, setNewAlbumName] = useState('');
  const [selectedColor, setSelectedColor] = useState(ALBUM_COLORS[0]);
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [tabToMove, setTabToMove] = useState<Tab | null>(null);
  const [showSyncModal, setShowSyncModal] = useState(false);

  // Track tabs being closed to prevent duplicates
  const [closingTabs, setClosingTabs] = useState<Set<string>>(new Set());

  // Load desktop tabs and devices
  const loadDesktopData = useCallback(async () => {
    try {
      // Get all synced tabs from server (these are desktop tabs)
      const allTabs = syncService.getCachedTabs();
      const desktopDeviceTabs = allTabs.filter(t => t.device_id?.includes('desktop'));
      setDesktopTabs(desktopDeviceTabs);
      
      // Only get devices if sync service is online/authenticated
      if (syncService.isOnline()) {
        try {
          const deviceList = await syncService.getDevices();
          setDevices(deviceList);
          
          // Check if desktop is online
          const desktop = deviceList.find(d => d.type === 'desktop');
          setDesktopDevice(desktop || null);
          setDesktopOnline(desktop?.is_online || false);
        } catch (deviceError) {
          console.warn('Failed to load devices (not authenticated yet):', deviceError);
          // Keep existing device state
        }
      }
      
      // Set standalone tabs (those not in albums)
      const albumTabIds = new Set(albums.flatMap(a => a.tabs.map(t => t.id)));
      setStandaloneTabs(desktopDeviceTabs.filter(t => !albumTabIds.has(t.id)));
      
      setLoading(false);
      setRefreshing(false);
    } catch (error) {
      console.error('Failed to load desktop data:', error);
      setLoading(false);
      setRefreshing(false);
    }
  }, [albums]);

  useEffect(() => {
    loadDesktopData();

    const unsubTabs = syncService.on('tabs:updated', (updatedTabs: Tab[]) => {
      const desktopDeviceTabs = updatedTabs.filter(t => t.device_id?.includes('desktop'));
      setDesktopTabs(desktopDeviceTabs);
      const albumTabIds = new Set(albums.flatMap(a => a.tabs.map(t => t.id)));
      setStandaloneTabs(desktopDeviceTabs.filter(t => !albumTabIds.has(t.id)));
    });

    const unsubConnect = syncService.on('connected', () => {
      setIsConnected(true);
      loadDesktopData();
    });

    const unsubDisconnect = syncService.on('disconnected', () => {
      setIsConnected(false);
    });

    // Handle tabs purged event
    const unsubPurged = syncService.on('tabs:purged', () => {
      console.log('[TabsScreen] Tabs purged, clearing state');
      setDesktopTabs([]);
      setStandaloneTabs([]);
      setAlbums([]);
      setSelectedTabs(new Set());
    });

    return () => {
      unsubTabs();
      unsubConnect();
      unsubDisconnect();
      unsubPurged();
    };
  }, [loadDesktopData, albums]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    loadDesktopData();
  }, [loadDesktopData]);

  // Manual sync with desktop
  const syncWithDesktop = async () => {
    if (!desktopDevice) {
      Alert.alert('No Desktop', 'No desktop browser connected.');
      return;
    }
    
    setSyncing(true);
    try {
      // Force refresh from server
      await syncService.connect();
      await loadDesktopData();
      
      Alert.alert('Synced', `Desktop tabs refreshed. ${desktopTabs.length} tabs found.`);
    } catch (error: any) {
      Alert.alert('Sync Failed', error.message || 'Failed to sync with desktop');
    } finally {
      setSyncing(false);
    }
  };

  // Toggle tab selection
  const toggleTabSelection = (tabId: string) => {
    setSelectedTabs(prev => {
      const newSet = new Set(prev);
      if (newSet.has(tabId)) {
        newSet.delete(tabId);
      } else {
        newSet.add(tabId);
      }
      return newSet;
    });
  };

  // Select all tabs
  const selectAllTabs = () => {
    const allIds = [...standaloneTabs, ...albums.flatMap(a => a.tabs)].map(t => t.id);
    setSelectedTabs(new Set(allIds));
  };

  // Clear selection
  const clearSelection = () => {
    setSelectedTabs(new Set());
    setSelectionMode(false);
  };

  // Sync selected tabs to desktop (using unified command system)
  const syncSelectedToDesktop = async () => {
    if (selectedTabs.size === 0) {
      Alert.alert('No Selection', 'Please select tabs to sync.');
      return;
    }
    
    if (!desktopDevice) {
      Alert.alert('No Desktop', 'No desktop browser connected.');
      return;
    }
    
    setSyncing(true);
    try {
      // Get selected tabs
      const allTabs = [...standaloneTabs, ...albums.flatMap(a => a.tabs)];
      const tabsToSync = allTabs.filter(t => selectedTabs.has(t.id));
      
      // Convert to the format expected by openTabsOnDevice
      const tabData = tabsToSync.map(t => ({
        url: t.url,
        title: t.title,
      }));
      
      const result = await syncService.openTabsOnDevice(desktopDevice.id, tabData);
      
      if (result.delivered) {
        Alert.alert('Success', `Opened ${tabsToSync.length} tab(s) on desktop`);
        clearSelection();
      } else if (result.queued) {
        Alert.alert('Queued', 'Desktop is offline. Tabs will open when it comes online.');
        clearSelection();
      }
    } catch (error: any) {
      Alert.alert('Sync Failed', error.message || 'Failed to sync tabs');
    } finally {
      setSyncing(false);
    }
  };

  // Create album and sync to desktop
  const createAndSyncAlbum = async () => {
    if (!newAlbumName.trim()) return;
    if (!desktopDevice) {
      Alert.alert('No Desktop', 'No desktop browser connected.');
      return;
    }
    
    setSyncing(true);
    try {
      // Create album locally
      const newAlbum: Album = {
        id: `album-${Date.now()}`,
        name: newAlbumName.trim(),
        color: selectedColor,
        tabs: [],
        isExpanded: true,
      };
      
      setAlbums(prev => [...prev, newAlbum]);
      
      // Sync album to desktop
      await syncService.createAlbumOnDevice(desktopDevice.id, newAlbum.name, newAlbum.color, []);
      
      setNewAlbumName('');
      setShowNewAlbum(false);
      Alert.alert('Created', `Album "${newAlbum.name}" created and synced to desktop.`);
    } catch (error: any) {
      Alert.alert('Error', error.message || 'Failed to create album');
    } finally {
      setSyncing(false);
    }
  };

  // Toggle album expansion
  const toggleAlbum = (albumId: string) => {
    setAlbums(prev => prev.map(a => 
      a.id === albumId ? { ...a, isExpanded: !a.isExpanded } : a
    ));
  };

  // Move tab to album (and sync to desktop)
  const moveTabToAlbum = async (tab: Tab, albumId: string | null) => {
    // Remove from current album
    setAlbums(prev => prev.map(a => ({
      ...a,
      tabs: a.tabs.filter(t => t.id !== tab.id)
    })));
    
    if (albumId) {
      // Add to new album
      setAlbums(prev => prev.map(a => 
        a.id === albumId ? { ...a, tabs: [...a.tabs, tab] } : a
      ));
      setStandaloneTabs(prev => prev.filter(t => t.id !== tab.id));
    } else {
      // Move to standalone
      setStandaloneTabs(prev => {
        if (prev.some(t => t.id === tab.id)) return prev;
        return [...prev, tab];
      });
    }
    
    // Sync to desktop
    if (desktopDevice) {
      try {
        await syncService.moveTabToAlbumOnDevice(desktopDevice.id, tab.id, albumId);
      } catch (error) {
        console.error('Failed to sync tab move:', error);
      }
    }
    
    setShowMoveModal(false);
    setTabToMove(null);
  };

  // Delete album (and sync to desktop)
  const deleteAlbum = (albumId: string) => {
    Alert.alert(
      'Delete Album',
      'Delete this album? Tabs will be moved to standalone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const album = albums.find(a => a.id === albumId);
            if (album) {
              setStandaloneTabs(prev => [...prev, ...album.tabs]);
            }
            setAlbums(prev => prev.filter(a => a.id !== albumId));
            
            // Sync deletion to desktop
            if (desktopDevice) {
              try {
                await syncService.deleteAlbumOnDevice(desktopDevice.id, albumId);
              } catch (error) {
                console.error('Failed to sync album deletion:', error);
              }
            }
          },
        },
      ]
    );
  };

  // Close tab on desktop
  const closeTabOnDesktop = async (tab: Tab) => {
    if (!desktopDevice) {
      Alert.alert('No Desktop', 'No desktop browser connected.');
      return;
    }
    
    if (!tab.id && !tab.url) {
      console.error('Tab has no id or url:', tab);
      return;
    }
    
    // Prevent duplicate close requests
    const tabKey = tab.id || tab.url;
    if (closingTabs.has(tabKey)) {
      console.log('[TabsScreen] Tab already being closed:', tabKey);
      return;
    }
    
    // Mark as closing
    setClosingTabs(prev => new Set(prev).add(tabKey));
    
    // Immediately remove from local state for responsive UI
    setStandaloneTabs(prev => prev.filter(t => t.id !== tab.id && t.url !== tab.url));
    setAlbums(prev => prev.map(a => ({
      ...a,
      tabs: a.tabs.filter(t => t.id !== tab.id && t.url !== tab.url)
    })));
    
    try {
      // Send both ID and URL for reliable matching - filter out null/undefined
      const tabIds = tab.id ? [tab.id] : [];
      const urls = tab.url ? [tab.url] : [];
      
      console.log('[TabsScreen] Closing tab:', { id: tab.id, url: tab.url });
      await syncService.closeTabsOnDevice(desktopDevice.id, tabIds, urls);
    } catch (error) {
      console.error('Failed to close tab:', error);
      // Tab already removed from UI, just log the error
    } finally {
      // Remove from closing set
      setClosingTabs(prev => {
        const newSet = new Set(prev);
        newSet.delete(tabKey);
        return newSet;
      });
      }
  };

  // Clear all albums and tabs on desktop
  const clearAllOnDesktop = async () => {
    Alert.alert(
      'Clear All Tabs',
      'This will close all tabs synced from your desktop. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All',
          style: 'destructive',
          onPress: async () => {
            try {
              // Purge stale tabs from server
              await syncService.purgeServerTabs();
              
              // Clear desktop albums and tabs if connected
              if (desktopDevice) {
                await syncService.clearAllOnDevice(desktopDevice.id, true);
              }
              
              // Clear local state
              setAlbums([]);
              setStandaloneTabs([]);
              setDesktopTabs([]);
              
              Alert.alert('Cleared', 'All synced tabs have been removed.');
              loadDesktopData();
            } catch (error: any) {
              Alert.alert('Error', error.message || 'Failed to clear tabs');
            }
          },
        },
      ]
    );
  };

  // Open tab in browser
  const openTab = (tab: Tab) => {
    router.push({
      pathname: '/(tabs)/browser',
      params: { url: tab.url, title: tab.title, tabId: tab.id },
    });
  };

  // Render a tab card
  const renderTabCard = (tab: Tab, inAlbum = false) => {
    const domain = getDomain(tab.url);
    const cardColor = getDomainColor(tab.url);
    const isSelected = selectedTabs.has(tab.id);

    return (
      <TouchableOpacity
        key={tab.id}
        style={[
          styles.tabCard, 
          inAlbum && styles.tabCardSmall,
          isSelected && styles.tabCardSelected,
        ]}
        onPress={() => selectionMode ? toggleTabSelection(tab.id) : openTab(tab)}
        onLongPress={() => {
          if (!selectionMode) {
            setSelectionMode(true);
          toggleTabSelection(tab.id);
          } else {
            setTabToMove(tab);
            setShowMoveModal(true);
          }
        }}
        activeOpacity={0.8}
      >
        <View style={[styles.tabCardPreview, { backgroundColor: cardColor }]}>
          {tab.favicon ? (
            <Image source={{ uri: tab.favicon }} style={styles.tabFavicon} />
          ) : (
            <Ionicons name="globe" size={inAlbum ? 24 : 32} color="rgba(255,255,255,0.8)" />
          )}
          
          {/* Selection checkbox */}
          {selectionMode && (
            <View style={styles.selectionCheckbox}>
              <Ionicons 
                name={isSelected ? 'checkbox' : 'square-outline'} 
                size={20} 
                color={isSelected ? '#6366f1' : '#fff'} 
              />
        </View>
          )}
          
          {/* Close button */}
          {!selectionMode && (
            <TouchableOpacity 
              style={styles.closeTabBtn}
              onPress={() => closeTabOnDesktop(tab)}
            >
              <Ionicons name="close" size={16} color="#fff" />
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.tabCardInfo}>
          <Text style={styles.tabCardTitle} numberOfLines={1}>{tab.title || 'Untitled'}</Text>
          <Text style={styles.tabCardDomain} numberOfLines={1}>{domain}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  // Render an album section
  const renderAlbum = (album: Album) => (
    <View key={album.id} style={[styles.albumContainer, { borderLeftColor: album.color }]}>
      <TouchableOpacity 
        style={styles.albumHeader}
        onPress={() => toggleAlbum(album.id)}
        onLongPress={() => deleteAlbum(album.id)}
      >
        <View style={[styles.albumDot, { backgroundColor: album.color }]} />
        <Text style={styles.albumTitle}>{album.name}</Text>
        <Text style={styles.albumCount}>{album.tabs.length}</Text>
        <Ionicons 
          name={album.isExpanded ? 'chevron-up' : 'chevron-down'} 
          size={20} 
          color={COLORS.textMuted} 
        />
      </TouchableOpacity>
      
      {album.isExpanded && (
        <ScrollView 
          horizontal 
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.albumTabs}
        >
          {album.tabs.map(tab => renderTabCard(tab, true))}
          {album.tabs.length === 0 && (
            <Text style={styles.albumEmpty}>No tabs in album</Text>
          )}
        </ScrollView>
      )}
    </View>
  );

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={styles.loadingText}>Loading desktop tabs...</Text>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Ionicons name="laptop-outline" size={20} color={COLORS.primary} />
          <Text style={styles.headerTitle}>Desktop Tabs</Text>
          <View style={[styles.statusDot, desktopOnline && styles.statusDotOnline]} />
        </View>
        <View style={styles.headerRight}>
          {/* Sync Button */}
              <TouchableOpacity 
            style={[styles.syncButton, syncing && styles.syncButtonActive]} 
            onPress={syncWithDesktop}
            disabled={syncing}
          >
            <Ionicons 
              name={syncing ? 'sync' : 'sync-outline'} 
              size={18} 
              color={syncing ? COLORS.primary : COLORS.text} 
            />
            <Text style={[styles.syncButtonText, syncing && { color: COLORS.primary }]}>
              {syncing ? 'Syncing...' : 'Sync'}
            </Text>
              </TouchableOpacity>
          
          {/* Clear All Button */}
            <TouchableOpacity 
            style={styles.headerBtn} 
            onPress={clearAllOnDesktop}
            >
            <Ionicons name="trash-outline" size={18} color="#ef4444" />
            </TouchableOpacity>
          
          {/* New Album Button */}
          <TouchableOpacity 
            style={styles.headerBtn} 
            onPress={() => setShowNewAlbum(true)}
          >
            <Ionicons name="folder-open-outline" size={18} color={COLORS.text} />
          </TouchableOpacity>
        </View>
          </View>

      {/* Selection bar */}
      {selectionMode && (
        <View style={styles.selectionBar}>
          <Text style={styles.selectionText}>{selectedTabs.size} selected</Text>
          <View style={styles.selectionActions}>
            <TouchableOpacity onPress={selectAllTabs} style={styles.selectionBtn}>
              <Ionicons name="checkbox-outline" size={16} color={COLORS.primary} />
              <Text style={styles.selectionBtnText}>All</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={clearSelection} style={styles.selectionBtn}>
              <Ionicons name="close-circle-outline" size={16} color={COLORS.textMuted} />
              <Text style={[styles.selectionBtnText, { color: COLORS.textMuted }]}>Clear</Text>
            </TouchableOpacity>
            {selectedTabs.size > 0 && (
          <TouchableOpacity 
                onPress={syncSelectedToDesktop} 
                style={styles.syncSelectedBtn}
                disabled={syncing}
          >
                <Ionicons name="desktop-outline" size={16} color="#fff" />
                <Text style={styles.syncSelectedBtnText}>
                  Open on Desktop
                </Text>
          </TouchableOpacity>
            )}
        </View>
        </View>
      )}

      {/* Desktop connection status */}
      {!desktopOnline && (
        <View style={styles.offlineBanner}>
          <Ionicons name="cloud-offline-outline" size={16} color="#f59e0b" />
          <Text style={styles.offlineText}>Desktop is offline. Showing last synced tabs.</Text>
        </View>
      )}

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}
          refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={COLORS.primary} />
          }
      >
        {/* Albums */}
        {albums.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Albums</Text>
            {albums.map(renderAlbum)}
          </View>
      )}

        {/* Standalone Tabs */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              {albums.length > 0 ? 'Other Tabs' : 'All Tabs'} ({standaloneTabs.length})
            </Text>
            {standaloneTabs.length > 0 && !selectionMode && (
            <TouchableOpacity 
                onPress={() => setSelectionMode(true)}
                style={styles.selectModeBtn}
            >
                <Ionicons name="checkbox-outline" size={16} color={COLORS.primary} />
                <Text style={styles.selectModeText}>Select</Text>
            </TouchableOpacity>
            )}
            </View>
          
          {standaloneTabs.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="browsers-outline" size={48} color={COLORS.textMuted} />
              <Text style={styles.emptyTitle}>No Desktop Tabs</Text>
              <Text style={styles.emptyText}>
                Open tabs on your desktop browser to see them here
              </Text>
              <TouchableOpacity onPress={syncWithDesktop} style={styles.refreshBtn}>
                <Ionicons name="sync-outline" size={18} color="#fff" />
                <Text style={styles.refreshBtnText}>Sync Now</Text>
            </TouchableOpacity>
          </View>
          ) : (
            <View style={styles.tabsGrid}>
              {standaloneTabs.map(tab => renderTabCard(tab))}
            </View>
          )}
        </View>
      </ScrollView>

      {/* New Album Modal */}
      <Modal visible={showNewAlbum} transparent animationType="fade">
        <TouchableOpacity 
          style={styles.modalOverlay} 
          activeOpacity={1} 
          onPress={() => setShowNewAlbum(false)}
      >
          <View style={styles.modalContent} onStartShouldSetResponder={() => true}>
            <Text style={styles.modalTitle}>New Album</Text>
            <Text style={styles.modalSubtitle}>Create on mobile & sync to desktop</Text>
            
            <TextInput
              style={styles.modalInput}
              value={newAlbumName}
              onChangeText={setNewAlbumName}
              placeholder="Album name..."
              placeholderTextColor={COLORS.textMuted}
              autoFocus
            />
            
            <Text style={styles.modalLabel}>Color</Text>
            <View style={styles.colorPicker}>
              {ALBUM_COLORS.map(color => (
              <TouchableOpacity
                  key={color}
                  style={[
                    styles.colorOption,
                    { backgroundColor: color },
                    selectedColor === color && styles.colorOptionSelected,
                  ]}
                  onPress={() => setSelectedColor(color)}
                />
              ))}
            </View>
            
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setShowNewAlbum(false)}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalCreateBtn, syncing && { opacity: 0.5 }]} 
                onPress={createAndSyncAlbum}
                disabled={syncing}
              >
                <Ionicons name="desktop-outline" size={16} color="#fff" />
                <Text style={styles.modalCreateText}>Create & Sync</Text>
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Move Tab Modal */}
      <Modal visible={showMoveModal} transparent animationType="fade">
        <TouchableOpacity 
          style={styles.modalOverlay} 
          activeOpacity={1} 
          onPress={() => setShowMoveModal(false)}
        >
          <View style={styles.modalContent} onStartShouldSetResponder={() => true}>
            <Text style={styles.modalTitle}>Move Tab</Text>
            <Text style={styles.modalSubtitle} numberOfLines={1}>{tabToMove?.title}</Text>
            
            <ScrollView style={styles.albumList}>
              <TouchableOpacity 
                style={styles.albumOption}
                onPress={() => moveTabToAlbum(tabToMove!, null)}
              >
                <Ionicons name="layers-outline" size={20} color={COLORS.text} />
                <Text style={styles.albumOptionText}>Standalone (No Album)</Text>
              </TouchableOpacity>
              
              {albums.map(album => (
                <TouchableOpacity 
                  key={album.id}
                  style={styles.albumOption}
                  onPress={() => moveTabToAlbum(tabToMove!, album.id)}
                >
                  <View style={[styles.albumDotSmall, { backgroundColor: album.color }]} />
                  <Text style={styles.albumOptionText}>{album.name}</Text>
                  <Text style={styles.albumOptionCount}>{album.tabs.length}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
        </View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: SPACING.md,
    color: COLORS.textMuted,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  headerTitle: {
    fontSize: FONT_SIZES.lg,
    fontWeight: '700',
    color: COLORS.text,
  },
  headerBtn: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  syncButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  syncButtonActive: {
    borderColor: COLORS.primary,
    backgroundColor: 'rgba(99, 102, 241, 0.1)',
  },
  syncButtonText: {
    color: COLORS.text,
    fontSize: FONT_SIZES.sm,
    fontWeight: '500',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.textMuted,
  },
  statusDotOnline: {
    backgroundColor: '#22c55e',
  },
  // Selection bar
  selectionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    backgroundColor: 'rgba(99, 102, 241, 0.1)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(99, 102, 241, 0.2)',
  },
  selectionText: {
    color: COLORS.primary,
    fontWeight: '600',
  },
  selectionActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  selectionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
  },
  selectionBtnText: {
    fontSize: FONT_SIZES.sm,
    color: COLORS.primary,
  },
  syncSelectedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
  },
  syncSelectedBtnText: {
    color: '#fff',
    fontSize: FONT_SIZES.sm,
    fontWeight: '600',
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    backgroundColor: 'rgba(245, 158, 11, 0.1)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(245, 158, 11, 0.2)',
  },
  offlineText: {
    color: '#f59e0b',
    fontSize: FONT_SIZES.sm,
  },
  scrollView: {
    flex: 1,
  },
  content: {
    padding: SPACING.md,
  },
  section: {
    marginBottom: SPACING.lg,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  sectionTitle: {
    fontSize: FONT_SIZES.md,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  selectModeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  selectModeText: {
    fontSize: FONT_SIZES.sm,
    color: COLORS.primary,
    fontWeight: '500',
  },
  // Albums
  albumContainer: {
    marginBottom: SPACING.md,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderLeftWidth: 4,
  },
  albumHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  albumDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  albumTitle: {
    flex: 1,
    fontSize: FONT_SIZES.md,
    fontWeight: '600',
    color: COLORS.text,
  },
  albumCount: {
    fontSize: FONT_SIZES.sm,
    color: COLORS.textMuted,
    backgroundColor: COLORS.background,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  albumTabs: {
    paddingHorizontal: SPACING.sm,
    paddingBottom: SPACING.md,
    gap: SPACING.sm,
  },
  albumEmpty: {
    color: COLORS.textMuted,
    fontStyle: 'italic',
    padding: SPACING.md,
  },
  // Tab cards
  tabsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: CARD_MARGIN,
  },
  tabCard: {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  tabCardSmall: {
    width: 120,
    height: 100,
  },
  tabCardSelected: {
    borderColor: COLORS.primary,
    borderWidth: 2,
  },
  tabCardPreview: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  tabFavicon: {
    width: 32,
    height: 32,
    borderRadius: 8,
  },
  selectionCheckbox: {
    position: 'absolute',
    top: 8,
    left: 8,
    width: 24,
    height: 24,
    borderRadius: 4,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeTabBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabCardInfo: {
    padding: SPACING.xs,
    backgroundColor: COLORS.surface,
  },
  tabCardTitle: {
    fontSize: FONT_SIZES.xs,
    fontWeight: '500',
    color: COLORS.text,
  },
  tabCardDomain: {
    fontSize: 10,
    color: COLORS.textMuted,
  },
  // Empty state
  emptyState: {
    alignItems: 'center',
    padding: SPACING.xl,
  },
  emptyTitle: {
    fontSize: FONT_SIZES.lg,
    fontWeight: '600',
    color: COLORS.text,
    marginTop: SPACING.md,
  },
  emptyText: {
    fontSize: FONT_SIZES.sm,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: SPACING.xs,
  },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginTop: SPACING.lg,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
  },
  refreshBtnText: {
    color: '#fff',
    fontWeight: '600',
  },
  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalContent: {
    width: SCREEN_WIDTH * 0.85,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
  },
  modalTitle: {
    fontSize: FONT_SIZES.xl,
    fontWeight: '700',
    color: COLORS.text,
    marginBottom: 4,
  },
  modalSubtitle: {
    fontSize: FONT_SIZES.sm,
    color: COLORS.textMuted,
    marginBottom: SPACING.md,
  },
  modalLabel: {
    fontSize: FONT_SIZES.sm,
    color: COLORS.textMuted,
    marginTop: SPACING.md,
    marginBottom: SPACING.xs,
  },
  modalInput: {
    backgroundColor: COLORS.background,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    color: COLORS.text,
    fontSize: FONT_SIZES.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  colorPicker: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  colorOption: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  colorOptionSelected: {
    borderWidth: 3,
    borderColor: '#fff',
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
    marginTop: SPACING.lg,
  },
  modalCancelBtn: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
  },
  modalCancelText: {
    color: COLORS.textMuted,
    fontSize: FONT_SIZES.md,
  },
  modalCreateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.md,
  },
  modalCreateText: {
    color: '#fff',
    fontSize: FONT_SIZES.md,
    fontWeight: '600',
  },
  albumList: {
    maxHeight: 300,
  },
  albumOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md,
    gap: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  albumDotSmall: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  albumOptionText: {
    flex: 1,
    color: COLORS.text,
    fontSize: FONT_SIZES.md,
  },
  albumOptionCount: {
    color: COLORS.textMuted,
    fontSize: FONT_SIZES.sm,
  },
});
