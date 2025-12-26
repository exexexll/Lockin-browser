import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  RefreshControl,
  Alert,
  Modal,
  ScrollView,
  Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import { COLORS, SPACING, RADIUS, FONT_SIZES } from '../constants/theme';
import { syncService, TabGroup, Tab } from '../services/sync';

type AlbumType = 'vocab' | 'questions' | 'notes' | 'checklist' | 'calendar' | 'tab' | 'custom';

interface Album {
  id: string;
  name: string;
  type: AlbumType;
  color: string;
  itemCount: number;
  createdAt: string;
  description?: string;
  isPinned?: boolean;
  isTabAlbum?: boolean;
  tabs?: Tab[];  // For tab groups
}

interface AlbumItem {
  id: string;
  content: string;
  url?: string;
  favicon?: string;
  metadata?: Record<string, any>;
  createdAt: string;
}

const ALBUM_TYPES: { type: AlbumType; icon: keyof typeof Ionicons.glyphMap; label: string; description: string }[] = [
  { type: 'vocab', icon: 'book-outline', label: 'Vocabulary', description: 'Words and definitions' },
  { type: 'questions', icon: 'help-circle-outline', label: 'Questions', description: 'Practice questions' },
  { type: 'notes', icon: 'document-text-outline', label: 'Notes', description: 'Quick notes' },
  { type: 'checklist', icon: 'checkbox-outline', label: 'Checklist', description: 'Tasks and goals' },
  { type: 'calendar', icon: 'calendar-outline', label: 'Calendar', description: 'Events and schedule' },
  { type: 'tab', icon: 'browsers-outline', label: 'Tab Group', description: 'Grouped browser tabs' },
];

const ALBUM_COLORS = [
  '#ef4444', '#f97316', '#f59e0b', '#84cc16', '#22c55e', '#14b8a6',
  '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#ec4899',
];

export default function AlbumsScreen() {
  const [albums, setAlbums] = useState<Album[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);
  const [albumItems, setAlbumItems] = useState<AlbumItem[]>([]);
  
  // Create album form
  const [newAlbumName, setNewAlbumName] = useState('');
  const [newAlbumType, setNewAlbumType] = useState<AlbumType>('notes');
  const [newAlbumColor, setNewAlbumColor] = useState(ALBUM_COLORS[8]);

  // Browser modal for viewing tabs
  const [browserVisible, setBrowserVisible] = useState(false);
  const [browserUrl, setBrowserUrl] = useState('');
  const [browserTitle, setBrowserTitle] = useState('');

  const loadAlbums = useCallback(async () => {
    try {
      // Fetch tab groups from sync service (these are the real albums from desktop/cloud)
      const groups = await syncService.getGroups();
      
      // Convert TabGroups to Album format
      const tabAlbums: Album[] = groups.map(group => ({
        id: group.id,
        name: group.name,
        type: 'tab' as AlbumType,
        color: group.color,
        itemCount: group.tabs?.length || group.tab_ids?.length || 0,
        createdAt: group.created_at,
          isTabAlbum: true,
        tabs: group.tabs,
      }));

      setAlbums(tabAlbums);
    } catch (error) {
      console.error('Failed to load albums:', error);
      // Show error toast or fallback to cached data
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadAlbums();
    
    // Subscribe to real-time group updates
    const unsubGroups = syncService.on('groups:updated', (groups: TabGroup[]) => {
      const tabAlbums: Album[] = groups.map(group => ({
        id: group.id,
        name: group.name,
        type: 'tab' as AlbumType,
        color: group.color,
        itemCount: group.tabs?.length || group.tab_ids?.length || 0,
        createdAt: group.created_at,
        isTabAlbum: true,
        tabs: group.tabs,
      }));
      setAlbums(tabAlbums);
    });

    return () => {
      unsubGroups();
    };
  }, [loadAlbums]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    loadAlbums();
  }, [loadAlbums]);

  const handleCreateAlbum = async () => {
    if (!newAlbumName.trim()) return;

    try {
      // Create album via sync service (syncs to cloud)
      const newGroup = await syncService.createGroup(newAlbumName.trim(), newAlbumColor);

    const newAlbum: Album = {
        id: newGroup.id,
        name: newGroup.name,
        type: 'tab',
        color: newGroup.color,
      itemCount: 0,
        createdAt: newGroup.created_at,
        isTabAlbum: true,
    };

    setAlbums(prev => [newAlbum, ...prev]);
    setShowCreateModal(false);
    setNewAlbumName('');
    setNewAlbumType('notes');
    setNewAlbumColor(ALBUM_COLORS[8]);
    } catch (error) {
      console.error('Failed to create album:', error);
      Alert.alert('Error', 'Failed to create album. Please try again.');
    }
  };

  const handleDeleteAlbum = (album: Album) => {
    Alert.alert(
      'Delete Album',
      `Delete "${album.name}" and all its contents? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await syncService.deleteGroup(album.id);
            setAlbums(prev => prev.filter(a => a.id !== album.id));
            } catch (error) {
              console.error('Failed to delete album:', error);
              Alert.alert('Error', 'Failed to delete album. Please try again.');
            }
          },
        },
      ]
    );
  };

  const handleOpenAlbum = async (album: Album) => {
    setSelectedAlbum(album);
    
    if (album.isTabAlbum && album.tabs) {
      // Convert tabs to album items
      const items: AlbumItem[] = album.tabs.map(tab => ({
        id: tab.id,
        content: tab.title || tab.url,
        url: tab.url,
        favicon: tab.favicon,
        createdAt: tab.created_at,
      }));
      setAlbumItems(items);
    } else {
      // For non-tab albums, load from API or local storage
      setAlbumItems([]);
    }
  };

  const handleOpenTabItem = (item: AlbumItem) => {
    if (item.url) {
      setBrowserUrl(item.url);
      setBrowserTitle(item.content);
      setBrowserVisible(true);
    }
  };

  const getAlbumIcon = (type: AlbumType): keyof typeof Ionicons.glyphMap => {
    const found = ALBUM_TYPES.find(t => t.type === type);
    return found?.icon || 'folder-outline';
  };

  const filteredAlbums = searchQuery
    ? albums.filter(album =>
        album.name.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : albums;

  const renderAlbumCard = ({ item: album }: { item: Album }) => (
    <TouchableOpacity
      style={styles.albumCard}
      onPress={() => handleOpenAlbum(album)}
      onLongPress={() => handleDeleteAlbum(album)}
    >
      <View style={[styles.albumIcon, { backgroundColor: `${album.color}20` }]}>
        <Ionicons name={getAlbumIcon(album.type)} size={24} color={album.color} />
      </View>
      <View style={styles.albumInfo}>
        <Text style={styles.albumName}>{album.name}</Text>
        <Text style={styles.albumMeta}>
          {album.description || `${album.itemCount} items`}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.searchContainer}>
          <Ionicons name="search" size={18} color={COLORS.textMuted} />
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search albums..."
            placeholderTextColor={COLORS.textMuted}
          />
        </View>
        <TouchableOpacity
          style={styles.createButton}
          onPress={() => setShowCreateModal(true)}
        >
          <Ionicons name="add" size={24} color={COLORS.text} />
        </TouchableOpacity>
      </View>

      {/* Albums List */}
      <FlatList
        data={filteredAlbums}
        keyExtractor={(item) => item.id}
        renderItem={renderAlbumCard}
        numColumns={2}
        columnWrapperStyle={styles.row}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={COLORS.primary}
          />
        }
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Ionicons name="folder-open-outline" size={48} color={COLORS.textMuted} />
            <Text style={styles.emptyTitle}>No Albums</Text>
            <Text style={styles.emptyText}>Create your first album to organize content</Text>
            <TouchableOpacity
              style={styles.emptyButton}
              onPress={() => setShowCreateModal(true)}
            >
              <Ionicons name="add" size={20} color={COLORS.text} />
              <Text style={styles.emptyButtonText}>Create Album</Text>
            </TouchableOpacity>
          </View>
        }
      />

      {/* Create Album Modal */}
      <Modal
        visible={showCreateModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowCreateModal(false)}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setShowCreateModal(false)}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <Text style={styles.modalTitle}>New Album</Text>
            <TouchableOpacity
              onPress={handleCreateAlbum}
              disabled={!newAlbumName.trim()}
            >
              <Text style={[styles.createText, !newAlbumName.trim() && styles.createTextDisabled]}>
                Create
              </Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalContent}>
            {/* Album Name */}
            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>Album Name</Text>
              <TextInput
                style={styles.formInput}
                value={newAlbumName}
                onChangeText={setNewAlbumName}
                placeholder="Enter album name..."
                placeholderTextColor={COLORS.textMuted}
                autoFocus
              />
            </View>

            {/* Album Type */}
            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>Type</Text>
              <View style={styles.typeGrid}>
                {ALBUM_TYPES.map(type => (
                  <TouchableOpacity
                    key={type.type}
                    style={[
                      styles.typeOption,
                      newAlbumType === type.type && styles.typeOptionSelected,
                    ]}
                    onPress={() => setNewAlbumType(type.type)}
                  >
                    <Ionicons
                      name={type.icon}
                      size={24}
                      color={newAlbumType === type.type ? COLORS.primary : COLORS.textMuted}
                    />
                    <Text style={[
                      styles.typeLabel,
                      newAlbumType === type.type && styles.typeLabelSelected,
                    ]}>
                      {type.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* Album Color */}
            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>Color</Text>
              <View style={styles.colorGrid}>
                {ALBUM_COLORS.map(color => (
                  <TouchableOpacity
                    key={color}
                    style={[
                      styles.colorOption,
                      { backgroundColor: color },
                      newAlbumColor === color && styles.colorOptionSelected,
                    ]}
                    onPress={() => setNewAlbumColor(color)}
                  >
                    {newAlbumColor === color && (
                      <Ionicons name="checkmark" size={18} color="#fff" />
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Album Detail Modal */}
      <Modal
        visible={selectedAlbum !== null}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setSelectedAlbum(null)}
      >
        {selectedAlbum && (
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <TouchableOpacity onPress={() => setSelectedAlbum(null)}>
                <Ionicons name="chevron-back" size={24} color={COLORS.text} />
              </TouchableOpacity>
              <Text style={styles.modalTitle}>{selectedAlbum.name}</Text>
              <TouchableOpacity>
                <Ionicons name="ellipsis-horizontal" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <FlatList
              data={albumItems}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => (
                <TouchableOpacity 
                  style={styles.albumItem}
                  onPress={() => handleOpenTabItem(item)}
                >
                  <View style={styles.tabItemRow}>
                    {item.favicon ? (
                      <Image source={{ uri: item.favicon }} style={styles.tabFavicon} />
                    ) : (
                      <View style={styles.tabFaviconPlaceholder}>
                        <Ionicons name="globe-outline" size={16} color={COLORS.textMuted} />
                      </View>
                    )}
                    <View style={styles.tabItemContent}>
                      <Text style={styles.albumItemText} numberOfLines={1}>{item.content}</Text>
                      {item.url && (
                        <Text style={styles.tabItemUrl} numberOfLines={1}>
                          {new URL(item.url).hostname.replace('www.', '')}
                        </Text>
                      )}
                    </View>
                    <Ionicons name="open-outline" size={18} color={COLORS.primary} />
                </View>
                </TouchableOpacity>
              )}
              contentContainerStyle={styles.albumItemsContent}
              ListEmptyComponent={
                <View style={styles.emptyState}>
                  <Ionicons name="browsers-outline" size={48} color={COLORS.textMuted} />
                  <Text style={styles.emptyText}>No tabs in this album yet</Text>
                </View>
              }
            />
          </View>
        )}
      </Modal>

      {/* Browser Modal */}
      <Modal
        visible={browserVisible}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setBrowserVisible(false)}
      >
        <View style={styles.browserModalContainer}>
          <View style={styles.browserModalHeader}>
            <TouchableOpacity 
              style={styles.browserNavButton}
              onPress={() => setBrowserVisible(false)}
            >
              <Ionicons name="close" size={24} color={COLORS.text} />
            </TouchableOpacity>
            <View style={styles.browserUrlBar}>
              <Text style={styles.browserUrlText} numberOfLines={1}>
                {browserTitle || browserUrl}
              </Text>
            </View>
          </View>
          <WebView
            source={{ uri: browserUrl }}
            style={styles.webView}
            onNavigationStateChange={(nav) => {
              setBrowserTitle(nav.title || '');
            }}
          />
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: SPACING.sm,
  },
  searchContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.sm,
    height: 40,
    gap: SPACING.xs,
  },
  searchInput: {
    flex: 1,
    color: COLORS.text,
    fontSize: FONT_SIZES.md,
  },
  createButton: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    padding: SPACING.md,
  },
  row: {
    justifyContent: 'space-between',
    marginBottom: SPACING.md,
  },
  albumCard: {
    width: '48%',
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  albumIcon: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.sm,
  },
  albumInfo: {
    flex: 1,
  },
  albumName: {
    fontSize: FONT_SIZES.md,
    fontWeight: '600',
    color: COLORS.text,
  },
  albumMeta: {
    fontSize: FONT_SIZES.xs,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.xl * 3,
    paddingHorizontal: SPACING.xl,
  },
  emptyTitle: {
    fontSize: FONT_SIZES.lg,
    fontWeight: '600',
    color: COLORS.text,
    marginTop: SPACING.md,
  },
  emptyText: {
    fontSize: FONT_SIZES.md,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: SPACING.xs,
  },
  emptyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.md,
    marginTop: SPACING.lg,
    gap: SPACING.xs,
  },
  emptyButtonText: {
    color: COLORS.text,
    fontSize: FONT_SIZES.md,
    fontWeight: '600',
  },
  modalContainer: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  modalTitle: {
    fontSize: FONT_SIZES.lg,
    fontWeight: '600',
    color: COLORS.text,
  },
  cancelText: {
    color: COLORS.primary,
    fontSize: FONT_SIZES.md,
  },
  createText: {
    color: COLORS.primary,
    fontSize: FONT_SIZES.md,
    fontWeight: '600',
  },
  createTextDisabled: {
    opacity: 0.5,
  },
  modalContent: {
    flex: 1,
    padding: SPACING.md,
  },
  formGroup: {
    marginBottom: SPACING.lg,
  },
  formLabel: {
    fontSize: FONT_SIZES.sm,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginBottom: SPACING.sm,
  },
  formInput: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    color: COLORS.text,
    fontSize: FONT_SIZES.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  typeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  typeOption: {
    width: '30%',
    alignItems: 'center',
    padding: SPACING.md,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  typeOptionSelected: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryBg,
  },
  typeLabel: {
    fontSize: FONT_SIZES.xs,
    color: COLORS.textMuted,
    marginTop: SPACING.xs,
  },
  typeLabelSelected: {
    color: COLORS.primary,
  },
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  colorOption: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorOptionSelected: {
    borderWidth: 3,
    borderColor: '#fff',
  },
  albumItemsContent: {
    padding: SPACING.md,
  },
  albumItem: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  albumItemText: {
    fontSize: FONT_SIZES.md,
    color: COLORS.text,
  },
  tabItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  tabFavicon: {
    width: 24,
    height: 24,
    borderRadius: 4,
  },
  tabFaviconPlaceholder: {
    width: 24,
    height: 24,
    borderRadius: 4,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabItemContent: {
    flex: 1,
  },
  tabItemUrl: {
    fontSize: FONT_SIZES.xs,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  browserModalContainer: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  browserModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: SPACING.sm,
  },
  browserNavButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.md,
  },
  browserUrlBar: {
    flex: 1,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
  },
  browserUrlText: {
    color: COLORS.text,
    fontSize: FONT_SIZES.sm,
  },
  webView: {
    flex: 1,
  },
});

