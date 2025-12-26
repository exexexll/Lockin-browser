import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  RefreshControl,
  Alert,
  Image,
  Modal,
  SafeAreaView,
  Animated,
} from 'react-native';
import { WebView, WebViewNavigation } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, RADIUS, FONT_SIZES } from '../constants/theme';
import { syncService, HistoryEntry } from '../services/sync';

interface GroupedHistory {
  date: string;
  dateLabel: string;
  items: HistoryEntry[];
}

export default function HistoryScreen() {
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [groupedHistory, setGroupedHistory] = useState<GroupedHistory[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const [isSelectMode, setIsSelectMode] = useState(false);
  
  // Browser modal
  const [browserVisible, setBrowserVisible] = useState(false);
  const [browserUrl, setBrowserUrl] = useState('');
  const [browserTitle, setBrowserTitle] = useState('');
  const webViewRef = useRef<WebView>(null);

  // Scroll animation
  const scrollY = useRef(new Animated.Value(0)).current;

  const loadHistory = useCallback(async () => {
    try {
      const historyData = await syncService.getHistory(200);
      setHistory(historyData);
      groupHistoryByDate(historyData);
    } catch (error) {
      console.error('Failed to load history:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const groupHistoryByDate = (items: HistoryEntry[]) => {
    const groups: { [key: string]: HistoryEntry[] } = {};
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    items.forEach(item => {
      const date = new Date(item.visited_at);
      date.setHours(0, 0, 0, 0);
      const dateKey = date.toISOString().split('T')[0];

      if (!groups[dateKey]) {
        groups[dateKey] = [];
      }
      groups[dateKey].push(item);
    });

    const groupedArray: GroupedHistory[] = Object.entries(groups)
      .map(([date, items]) => {
        const d = new Date(date);
        let dateLabel = d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
        
        if (d.getTime() === today.getTime()) {
          dateLabel = 'Today';
        } else if (d.getTime() === yesterday.getTime()) {
          dateLabel = 'Yesterday';
        }

        return { date, dateLabel, items };
      })
      .sort((a, b) => b.date.localeCompare(a.date));

    setGroupedHistory(groupedArray);
  };

  useEffect(() => {
    loadHistory();

    // Subscribe to real-time history updates
    const unsubHistory = syncService.on('history:updated', (updatedHistory: HistoryEntry[]) => {
      setHistory(updatedHistory);
      groupHistoryByDate(updatedHistory);
    });

    return () => {
      unsubHistory();
    };
  }, [loadHistory]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    loadHistory();
  }, [loadHistory]);

  const handleOpenUrl = (item: HistoryEntry) => {
    if (isSelectMode) {
      handleSelectItem(item.id);
      return;
    }
    setBrowserUrl(item.url);
    setBrowserTitle(item.title);
    setBrowserVisible(true);
  };

  const handleSelectItem = (id: string) => {
    setSelectedItems(prev => {
      const newSet = new Set(prev);
      if (newSet.has(id)) {
        newSet.delete(id);
      } else {
        newSet.add(id);
      }
      if (newSet.size === 0) {
        setIsSelectMode(false);
      }
      return newSet;
    });
  };

  const handleDeleteSelected = () => {
    Alert.alert(
      'Delete History',
      `Delete ${selectedItems.size} item(s) from history?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            setHistory(prev => prev.filter(item => !selectedItems.has(item.id)));
            groupHistoryByDate(history.filter(item => !selectedItems.has(item.id)));
            setSelectedItems(new Set());
            setIsSelectMode(false);
          },
        },
      ]
    );
  };

  const handleClearAll = () => {
    Alert.alert(
      'Clear All History',
      'This will delete all your browsing history. This action cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All',
          style: 'destructive',
          onPress: () => {
            setHistory([]);
            setGroupedHistory([]);
          },
        },
      ]
    );
  };

  const filteredGroups = searchQuery
    ? groupedHistory.map(group => ({
        ...group,
        items: group.items.filter(
          item =>
            item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
            item.url.toLowerCase().includes(searchQuery.toLowerCase())
        ),
      })).filter(group => group.items.length > 0)
    : groupedHistory;

  const getDomain = (url: string): string => {
    try {
      return new URL(url).hostname.replace('www.', '');
    } catch {
      return url;
    }
  };

  const renderHistoryItem = (item: HistoryEntry) => (
    <TouchableOpacity
      key={item.id}
      style={[styles.historyItem, selectedItems.has(item.id) && styles.historyItemSelected]}
      onPress={() => handleOpenUrl(item)}
      onLongPress={() => {
        setIsSelectMode(true);
        handleSelectItem(item.id);
      }}
    >
      {isSelectMode && (
        <View style={[styles.checkbox, selectedItems.has(item.id) && styles.checkboxSelected]}>
          {selectedItems.has(item.id) && (
            <Ionicons name="checkmark" size={14} color={COLORS.text} />
          )}
        </View>
      )}
      <View style={styles.favicon}>
        {item.favicon ? (
          <Image source={{ uri: item.favicon }} style={styles.faviconImage} />
        ) : (
          <Ionicons name="globe-outline" size={18} color={COLORS.textMuted} />
        )}
      </View>
      <View style={styles.historyContent}>
        <Text style={styles.historyTitle} numberOfLines={1}>
          {item.title || 'Untitled'}
        </Text>
        <Text style={styles.historyUrl} numberOfLines={1}>
          {getDomain(item.url)}
        </Text>
        <Text style={styles.historyTime}>
          {new Date(item.visited_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
        </Text>
      </View>
    </TouchableOpacity>
  );

  const renderGroup = ({ item: group }: { item: GroupedHistory }) => (
    <View style={styles.group}>
      <Text style={styles.groupDate}>{group.dateLabel}</Text>
      {group.items.map(historyItem => renderHistoryItem(historyItem))}
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.searchContainer}>
          <Ionicons name="search" size={18} color={COLORS.textMuted} />
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search history..."
            placeholderTextColor={COLORS.textMuted}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          )}
        </View>
        {!isSelectMode ? (
          <TouchableOpacity style={styles.headerButton} onPress={handleClearAll}>
            <Ionicons name="trash-outline" size={20} color={COLORS.error} />
          </TouchableOpacity>
        ) : (
          <View style={styles.selectActions}>
            <TouchableOpacity style={styles.headerButton} onPress={handleDeleteSelected}>
              <Ionicons name="trash" size={20} color={COLORS.error} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.headerButton}
              onPress={() => {
                setIsSelectMode(false);
                setSelectedItems(new Set());
              }}
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* History List */}
      <FlatList
        data={filteredGroups}
        keyExtractor={(item) => item.date}
        renderItem={renderGroup}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={COLORS.primary}
          />
        }
        contentContainerStyle={styles.listContent}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: false }
        )}
        scrollEventThrottle={16}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Ionicons name="time-outline" size={48} color={COLORS.textMuted} />
            <Text style={styles.emptyTitle}>No History</Text>
            <Text style={styles.emptyText}>
              {searchQuery ? 'No results found for your search' : 'Your browsing history will appear here'}
            </Text>
          </View>
        }
      />

      {/* Browser Modal */}
      <Modal
        visible={browserVisible}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setBrowserVisible(false)}
      >
        <SafeAreaView style={styles.browserContainer}>
          <View style={styles.browserHeader}>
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
            <TouchableOpacity 
              style={styles.browserNavButton}
              onPress={() => webViewRef.current?.reload()}
            >
              <Ionicons name="refresh" size={20} color={COLORS.text} />
            </TouchableOpacity>
          </View>
          <WebView
            ref={webViewRef as React.RefObject<WebView>}
            source={{ uri: browserUrl }}
            style={styles.webView}
            onNavigationStateChange={(nav: WebViewNavigation) => {
              setBrowserTitle(nav.title || '');
            }}
          />
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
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
  headerButton: {
    padding: SPACING.sm,
  },
  selectActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cancelText: {
    color: COLORS.primary,
    fontSize: FONT_SIZES.md,
    fontWeight: '600',
  },
  listContent: {
    paddingBottom: SPACING.xl,
  },
  group: {
    marginTop: SPACING.md,
  },
  groupDate: {
    fontSize: FONT_SIZES.sm,
    fontWeight: '600',
    color: COLORS.textSecondary,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.xs,
  },
  historyItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    gap: SPACING.sm,
  },
  historyItemSelected: {
    backgroundColor: COLORS.primaryBg,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: RADIUS.sm,
    borderWidth: 2,
    borderColor: COLORS.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxSelected: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  favicon: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  faviconImage: {
    width: 20,
    height: 20,
    borderRadius: 4,
  },
  historyContent: {
    flex: 1,
  },
  historyTitle: {
    fontSize: FONT_SIZES.md,
    fontWeight: '500',
    color: COLORS.text,
  },
  historyUrl: {
    fontSize: FONT_SIZES.sm,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  historyTime: {
    fontSize: FONT_SIZES.xs,
    color: COLORS.textSecondary,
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
  browserContainer: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  browserHeader: {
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
