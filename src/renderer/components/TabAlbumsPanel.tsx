import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  X, Folder, Plus, Eye, EyeOff, Trash2, Palette, ChevronRight, ChevronDown, 
  Globe, Edit2, Check, Sparkles, Search, ExternalLink, BookOpen, CheckSquare, 
  HelpCircle, FileText, Calendar, Pin, PinOff, FolderOpen
} from 'lucide-react';
import { useTheme } from '../hooks/useTheme';

// Tab album types
interface TabAlbum {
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
}

// Content album types (vocab, checklist, etc.)
interface ContentAlbum {
  id: string;
  name: string;
  description: string;
  type: 'vocab' | 'checklist' | 'questions' | 'notes' | 'custom' | 'calendar';
  icon: string;
  color: string;
  itemCount: number;
  createdAt: string;
  isPinned?: boolean;
}

// Unified album type for display
type UnifiedAlbum = 
  | { kind: 'content'; data: ContentAlbum }
  | { kind: 'tab'; data: TabAlbum };

interface TabInfo {
  id: string;
  title: string;
  url: string;
  favicon: string;
}

interface TabAlbumsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate?: (url: string) => void;
  onOpenContentAlbum?: (albumId: string) => void;
  tabs?: TabInfo[];
}

const ALBUM_COLORS = [
  '#ef4444', '#f97316', '#f59e0b', '#84cc16', '#22c55e', '#14b8a6',
  '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#ec4899',
];

const CONTENT_ALBUM_ICONS: Record<string, React.ReactNode> = {
  vocab: <BookOpen className="w-4 h-4" />,
  checklist: <CheckSquare className="w-4 h-4" />,
  questions: <HelpCircle className="w-4 h-4" />,
  notes: <FileText className="w-4 h-4" />,
  calendar: <Calendar className="w-4 h-4" />,
  custom: <FolderOpen className="w-4 h-4" />,
};

const CONTENT_ALBUM_LABELS: Record<string, string> = {
  vocab: 'Vocabulary',
  checklist: 'Checklist',
  questions: 'Questions',
  notes: 'Notes',
  calendar: 'Calendar',
  custom: 'Custom',
};

const TabAlbumsPanel: React.FC<TabAlbumsPanelProps> = ({
  isOpen,
  onClose,
  onNavigate,
  onOpenContentAlbum,
  tabs = [],
}) => {
  const { accentColor } = useTheme();
  const [tabAlbums, setTabAlbums] = useState<TabAlbum[]>([]);
  const [contentAlbums, setContentAlbums] = useState<ContentAlbum[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateAlbumModal, setShowCreateAlbumModal] = useState(false);
  const [createAlbumType, setCreateAlbumType] = useState<'tab' | 'content'>('tab');
  const [newAlbumName, setNewAlbumName] = useState('');
  const [selectedColor, setSelectedColor] = useState(ALBUM_COLORS[8]);
  const [newContentAlbumType, setNewContentAlbumType] = useState<ContentAlbum['type']>('vocab');
  const [expandedTabAlbum, setExpandedTabAlbum] = useState<string | null>(null);
  const [editingAlbum, setEditingAlbum] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [showColorPicker, setShowColorPicker] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [tabsInfo, setTabsInfo] = useState<Map<string, TabInfo>>(new Map());
  
  const editInputRef = useRef<HTMLInputElement>(null);
  const createInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      loadAllAlbums();
      loadTabsInfo();
    }
  }, [isOpen]);

  useEffect(() => {
    const map = new Map<string, TabInfo>();
    tabs.forEach(tab => map.set(tab.id, tab));
    setTabsInfo(map);
  }, [tabs]);

  useEffect(() => {
    if (editingAlbum && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingAlbum]);

  useEffect(() => {
    if (showCreateAlbumModal && createInputRef.current) {
      createInputRef.current.focus();
    }
  }, [showCreateAlbumModal]);

  const loadAllAlbums = async () => {
    setLoading(true);
    try {
      const [tabAlbumsData, contentAlbumsData] = await Promise.all([
        window.lockin?.getTabAlbums?.() || [],
        window.lockin?.getAlbums?.() || [],
      ]);
      setTabAlbums(tabAlbumsData);
      setContentAlbums(contentAlbumsData);
    } catch (e) {
      console.error('Failed to load albums:', e);
    } finally {
      setLoading(false);
    }
  };

  const loadTabsInfo = async () => {
    try {
      const tabData = await window.lockin?.getTabs?.() || [];
      const map = new Map<string, TabInfo>();
      tabData.forEach((tab: any) => map.set(tab.id, {
        id: tab.id,
        title: tab.title,
        url: tab.url,
        favicon: tab.favicon,
      }));
      setTabsInfo(map);
    } catch (e) {
      console.error('Failed to load tabs info:', e);
    }
  };

  // Album creation actions
  const handleCreateAlbum = async () => {
    if (!newAlbumName.trim()) return;
    try {
      if (createAlbumType === 'tab') {
        await window.lockin?.createTabAlbum?.({
          name: newAlbumName.trim(),
          color: selectedColor,
          createdBy: 'user',
        });
        const data = await window.lockin?.getTabAlbums?.() || [];
        setTabAlbums(data);
      } else {
        // Create content album
        await window.lockin?.createAlbum?.({
          name: newAlbumName.trim(),
          type: newContentAlbumType,
          color: selectedColor,
        });
        const data = await window.lockin?.getAlbums?.() || [];
        setContentAlbums(data);
      }
      setNewAlbumName('');
      setSelectedColor(ALBUM_COLORS[8]);
      setNewContentAlbumType('vocab');
      setShowCreateAlbumModal(false);
    } catch (e) {
      console.error('Failed to create album:', e);
    }
  };

  const handleDeleteTabAlbum = async (albumId: string) => {
    if (!confirm('Delete this tab album? Tabs will be kept.')) return;
    try {
      await window.lockin?.deleteTabAlbum?.(albumId);
      setTabAlbums(prev => prev.filter(a => a.id !== albumId));
    } catch (e) {
      console.error('Failed to delete album:', e);
    }
  };

  const handleToggleTabAlbumVisibility = async (albumId: string, currentVisible: boolean) => {
    try {
      await window.lockin?.updateTabAlbum?.(albumId, { isVisible: !currentVisible });
      setTabAlbums(prev => prev.map(a => 
        a.id === albumId ? { ...a, isVisible: !currentVisible } : a
      ));
    } catch (e) {
      console.error('Failed to toggle visibility:', e);
    }
  };

  const handleUpdateTabAlbumName = async (albumId: string) => {
    if (!editName.trim()) {
      setEditingAlbum(null);
      return;
    }
    try {
      await window.lockin?.updateTabAlbum?.(albumId, { name: editName.trim() });
      setTabAlbums(prev => prev.map(a => 
        a.id === albumId ? { ...a, name: editName.trim() } : a
      ));
      setEditingAlbum(null);
    } catch (e) {
      console.error('Failed to update name:', e);
    }
  };

  const handleUpdateTabAlbumColor = async (albumId: string, color: string) => {
    try {
      await window.lockin?.updateTabAlbum?.(albumId, { color });
      setTabAlbums(prev => prev.map(a => 
        a.id === albumId ? { ...a, color } : a
      ));
      setShowColorPicker(null);
    } catch (e) {
      console.error('Failed to update color:', e);
    }
  };

  const handleRemoveTabFromAlbum = async (tabId: string) => {
    try {
      await window.lockin?.removeTabFromAlbum?.(tabId);
      const data = await window.lockin?.getTabAlbums?.() || [];
      setTabAlbums(data);
    } catch (e) {
      console.error('Failed to remove tab:', e);
    }
  };

  // Content album actions
  const handleDeleteContentAlbum = async (albumId: string) => {
    if (!confirm('Delete this album and all contents? This cannot be undone.')) return;
    try {
      await window.lockin?.deleteAlbum?.(albumId);
      setContentAlbums(prev => prev.filter(a => a.id !== albumId));
    } catch (e) {
      console.error('Failed to delete album:', e);
    }
  };

  const handleTogglePinContentAlbum = async (albumId: string, currentPinned: boolean) => {
    try {
      await window.lockin?.togglePinContentAlbum?.(albumId, !currentPinned);
      setContentAlbums(prev => prev.map(a => 
        a.id === albumId ? { ...a, isPinned: !currentPinned } : a
      ));
    } catch (e) {
      console.error('Failed to toggle pin:', e);
    }
  };

  // Create unified album list sorted by date
  const unifiedAlbums: UnifiedAlbum[] = [
    ...contentAlbums.map(a => ({ kind: 'content' as const, data: a })),
    ...tabAlbums.map(a => ({ kind: 'tab' as const, data: a })),
  ].sort((a, b) => {
    const dateA = new Date(a.data.createdAt).getTime();
    const dateB = new Date(b.data.createdAt).getTime();
    return dateB - dateA; // Newest first
  });

  const filteredAlbums = unifiedAlbums.filter(album => {
    const name = album.data.name.toLowerCase();
    return name.includes(searchQuery.toLowerCase());
  });

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
        onClick={(e) => e.target === e.currentTarget && onClose()}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          transition={{ duration: 0.15 }}
          className="w-full max-w-2xl h-[75vh] bg-[#0d0d12] border border-white/10 rounded-2xl overflow-hidden flex flex-col"
        >
          {/* Header */}
          <div className="flex items-center justify-between p-5 border-b border-white/5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/20 flex items-center justify-center">
                <Folder className="w-5 h-5 text-indigo-400" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-white">Albums</h2>
                <p className="text-xs text-white/40">
                  {contentAlbums.length + tabAlbums.length} total albums
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowCreateAlbumModal(true)}
                className="px-3 py-1.5 text-white text-sm rounded-lg transition-colors flex items-center gap-1.5 hover:opacity-90"
                style={{ backgroundColor: accentColor }}
              >
                <Plus className="w-4 h-4" />
                New Album
              </button>
              <button
                onClick={onClose}
                className="p-2 rounded-lg hover:bg-white/5 text-white/40 hover:text-white/60 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Search */}
          <div className="p-4 border-b border-white/5">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search all albums..."
                className="w-full py-2.5 pl-11 pr-4 bg-white/5 border border-white/10 rounded-xl text-white text-sm placeholder-white/30 focus:outline-none focus:border-indigo-500/50 transition-colors"
              />
            </div>
          </div>

          {/* Content - Unified Album List */}
          <div className="flex-1 overflow-y-auto p-4">
            {loading ? (
              <div className="flex items-center justify-center h-full">
                <div className="w-6 h-6 border-2 border-indigo-500/30 border-t-indigo-500 rounded-full animate-spin" />
              </div>
            ) : filteredAlbums.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full p-8">
                <div className="w-16 h-16 rounded-2xl bg-white/5 flex items-center justify-center mb-4">
                  <Folder className="w-8 h-8 text-white/20" />
                </div>
                <h3 className="text-white/60 font-medium mb-1">
                  {searchQuery ? 'No albums found' : 'No albums yet'}
                </h3>
                <p className="text-sm text-white/30 text-center mb-4">
                  {searchQuery 
                    ? 'Try a different search' 
                    : 'Create content albums from the right-click menu, or create tab albums to organize your tabs'}
                </p>
                {!searchQuery && (
                  <button
                    onClick={() => setShowCreateAlbumModal(true)}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm rounded-lg transition-colors flex items-center gap-2"
                  >
                    <Plus className="w-4 h-4" />
                    Create Album
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {filteredAlbums.map((album) => {
                  if (album.kind === 'content') {
                    // Content Album (vocab, checklist, etc.)
                    const contentAlbum = album.data;
                    return (
                      <div
                        key={`content-${contentAlbum.id}`}
                        onClick={() => {
                          onOpenContentAlbum?.(contentAlbum.id);
                          onClose();
                        }}
                        className="bg-white/[0.02] border border-white/5 rounded-xl p-4 hover:bg-white/[0.04] cursor-pointer transition-colors group"
                      >
                        <div className="flex items-center gap-3">
                          <div 
                            className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                            style={{ backgroundColor: `${contentAlbum.color}20` }}
                          >
                            <span style={{ color: contentAlbum.color }}>
                              {CONTENT_ALBUM_ICONS[contentAlbum.type] || <FolderOpen className="w-4 h-4" />}
                            </span>
                          </div>
                          
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-medium text-white/90 truncate">{contentAlbum.name}</p>
                              <span className="px-1.5 py-0.5 text-[10px] bg-white/5 text-white/40 rounded">
                                {CONTENT_ALBUM_LABELS[contentAlbum.type] || 'Custom'}
                              </span>
                            </div>
                            <p className="text-xs text-white/40">
                              {contentAlbum.itemCount} items • {formatDate(contentAlbum.createdAt)}
                            </p>
                          </div>

                          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity" onClick={(e) => e.stopPropagation()}>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleTogglePinContentAlbum(contentAlbum.id, contentAlbum.isPinned || false);
                              }}
                              className={`p-1.5 rounded hover:bg-white/10 transition-colors ${
                                contentAlbum.isPinned ? 'text-indigo-400' : 'text-white/40'
                              }`}
                              title={contentAlbum.isPinned ? 'Unpin from tabs' : 'Pin to tabs'}
                            >
                              {contentAlbum.isPinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteContentAlbum(contentAlbum.id);
                              }}
                              className="p-1.5 rounded hover:bg-white/10 text-white/40 hover:text-red-400 transition-colors"
                              title="Delete"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                            <ChevronRight className="w-4 h-4 text-white/30" />
                          </div>
                        </div>
                      </div>
                    );
                  } else {
                    // Tab Album
                    const tabAlbum = album.data;
                    const isExpanded = expandedTabAlbum === tabAlbum.id;
                    
                    return (
                      <div
                        key={`tab-${tabAlbum.id}`}
                        className="bg-white/[0.02] border border-white/5 rounded-xl overflow-hidden"
                      >
                        {/* Tab Album header */}
                        <div 
                          className="p-4 flex items-center gap-3 cursor-pointer hover:bg-white/[0.02] transition-colors"
                          onClick={() => setExpandedTabAlbum(isExpanded ? null : tabAlbum.id)}
                        >
                          <div 
                            className="w-3 h-3 rounded-full flex-shrink-0"
                            style={{ backgroundColor: tabAlbum.color }}
                          />
                          
                          {editingAlbum === tabAlbum.id ? (
                            <input
                              ref={editInputRef}
                              type="text"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleUpdateTabAlbumName(tabAlbum.id);
                                if (e.key === 'Escape') setEditingAlbum(null);
                              }}
                              onBlur={() => handleUpdateTabAlbumName(tabAlbum.id)}
                              className="flex-1 bg-white/10 border border-white/20 rounded px-2 py-1 text-sm text-white focus:outline-none focus:border-indigo-500"
                              onClick={(e) => e.stopPropagation()}
                            />
                          ) : (
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-medium text-white/90 truncate">{tabAlbum.name}</span>
                                <span className="px-1.5 py-0.5 text-[10px] bg-indigo-500/10 text-indigo-400 rounded">
                                  Tab Album
                                </span>
                                {tabAlbum.createdBy === 'ai' && (
                                  <span className="px-1.5 py-0.5 text-[10px] bg-purple-500/20 text-purple-400 rounded flex items-center gap-1">
                                    <Sparkles className="w-3 h-3" />
                                    AI
                                  </span>
                                )}
                                {!tabAlbum.isVisible && <EyeOff className="w-3 h-3 text-white/30" />}
                              </div>
                              <span className="text-xs text-white/40">
                                {tabAlbum.tabIds.length} tabs • {formatDate(tabAlbum.updatedAt)}
                              </span>
                            </div>
                          )}

                          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            {/* Color picker */}
                            <div className="relative">
                              <button
                                onClick={() => setShowColorPicker(showColorPicker === tabAlbum.id ? null : tabAlbum.id)}
                                className="p-1.5 rounded hover:bg-white/10 text-white/40 hover:text-white/60 transition-colors"
                              >
                                <Palette className="w-4 h-4" />
                              </button>
                              {showColorPicker === tabAlbum.id && (
                                <div className="absolute right-0 top-full mt-1 p-2 bg-[#1a1a24] border border-white/10 rounded-lg shadow-xl z-10 grid grid-cols-6 gap-1">
                                  {ALBUM_COLORS.map((color) => (
                                    <button
                                      key={color}
                                      onClick={() => handleUpdateTabAlbumColor(tabAlbum.id, color)}
                                      className={`w-6 h-6 rounded-full hover:scale-110 transition-transform ${
                                        tabAlbum.color === color ? 'ring-2 ring-white ring-offset-2 ring-offset-[#1a1a24]' : ''
                                      }`}
                                      style={{ backgroundColor: color }}
                                    />
                                  ))}
                                </div>
                              )}
                            </div>

                            <button
                              onClick={() => { setEditingAlbum(tabAlbum.id); setEditName(tabAlbum.name); }}
                              className="p-1.5 rounded hover:bg-white/10 text-white/40 hover:text-white/60 transition-colors"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>

                            <button
                              onClick={() => handleToggleTabAlbumVisibility(tabAlbum.id, tabAlbum.isVisible)}
                              className="p-1.5 rounded hover:bg-white/10 text-white/40 hover:text-white/60 transition-colors"
                            >
                              {tabAlbum.isVisible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                            </button>

                            <button
                              onClick={() => handleDeleteTabAlbum(tabAlbum.id)}
                              className="p-1.5 rounded hover:bg-white/10 text-white/40 hover:text-red-400 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>

                            <div className="ml-1">
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4 text-white/40" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-white/40" />
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Expanded tabs */}
                        <AnimatePresence>
                          {isExpanded && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.15 }}
                              className="border-t border-white/5 overflow-hidden"
                            >
                              <div className="p-3 space-y-1 max-h-60 overflow-y-auto">
                                {tabAlbum.tabIds.length === 0 ? (
                                  <div className="py-4 text-center text-sm text-white/30">
                                    No tabs in this album. Drag tabs here to add them.
                                  </div>
                                ) : (
                                  tabAlbum.tabIds.map((tabId) => {
                                    const tab = tabsInfo.get(tabId);
                                    return (
                                      <div
                                        key={tabId}
                                        className="flex items-center gap-2 p-2 rounded-lg bg-white/[0.02] hover:bg-white/[0.04] transition-colors group"
                                      >
                                        {tab?.favicon ? (
                                          <img src={tab.favicon} className="w-4 h-4" alt="" />
                                        ) : (
                                          <Globe className="w-4 h-4 text-white/40" />
                                        )}
                                        <span className="text-sm text-white/70 truncate flex-1">
                                          {tab?.title || 'Unknown tab'}
                                        </span>
                                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                          {tab && onNavigate && (
                                            <button
                                              onClick={() => onNavigate(tab.url)}
                                              className="p-1 rounded hover:bg-white/10 text-white/40"
                                            >
                                              <ExternalLink className="w-3 h-3" />
                                            </button>
                                          )}
                                          <button
                                            onClick={() => handleRemoveTabFromAlbum(tabId)}
                                            className="p-1 rounded hover:bg-white/10 text-white/40 hover:text-red-400"
                                          >
                                            <X className="w-3 h-3" />
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  }
                })}
              </div>
            )}
          </div>
        </motion.div>

        {/* Create Album Modal */}
        <AnimatePresence>
          {showCreateAlbumModal && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40"
              onClick={(e) => e.target === e.currentTarget && setShowCreateAlbumModal(false)}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="w-full max-w-md bg-[#1a1a24] border border-white/10 rounded-xl p-5"
              >
                <h3 className="text-lg font-semibold text-white mb-4">Create Album</h3>
                
                <div className="space-y-4">
                  {/* Album Type Selection */}
                  <div>
                    <label className="text-sm text-white/60 mb-2 block">Album Type</label>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setCreateAlbumType('tab')}
                        className={`flex-1 p-3 rounded-lg border transition-colors ${
                          createAlbumType === 'tab' 
                            ? 'bg-indigo-600/20 border-indigo-500/50 text-indigo-400' 
                            : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10'
                        }`}
                      >
                        <Folder className="w-5 h-5 mx-auto mb-1" />
                        <span className="text-xs">Tab Album</span>
                      </button>
                      <button
                        onClick={() => setCreateAlbumType('content')}
                        className={`flex-1 p-3 rounded-lg border transition-colors ${
                          createAlbumType === 'content' 
                            ? 'bg-indigo-600/20 border-indigo-500/50 text-indigo-400' 
                            : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10'
                        }`}
                      >
                        <FolderOpen className="w-5 h-5 mx-auto mb-1" />
                        <span className="text-xs">Content Album</span>
                      </button>
                    </div>
                    <p className="text-xs text-white/40 mt-2">
                      {createAlbumType === 'tab' 
                        ? 'Group browser tabs together'
                        : 'Store vocabulary, questions, notes, or calendar events'}
                    </p>
                  </div>

                  {/* Content Album Type (only shown for content albums) */}
                  {createAlbumType === 'content' && (
                    <div>
                      <label className="text-sm text-white/60 mb-2 block">Content Type</label>
                      <div className="grid grid-cols-3 gap-2">
                        {(['vocab', 'questions', 'notes', 'checklist', 'calendar', 'custom'] as const).map((type) => (
                          <button
                            key={type}
                            onClick={() => setNewContentAlbumType(type)}
                            className={`p-2 rounded-lg border transition-colors flex flex-col items-center gap-1 ${
                              newContentAlbumType === type
                                ? 'bg-indigo-600/20 border-indigo-500/50 text-indigo-400'
                                : 'bg-white/5 border-white/10 text-white/50 hover:bg-white/10'
                            }`}
                          >
                            {CONTENT_ALBUM_ICONS[type]}
                            <span className="text-[10px]">{CONTENT_ALBUM_LABELS[type]}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="text-sm text-white/60 mb-1.5 block">Album Name</label>
                    <input
                      ref={createInputRef}
                      type="text"
                      value={newAlbumName}
                      onChange={(e) => setNewAlbumName(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleCreateAlbum()}
                      placeholder={createAlbumType === 'tab' ? 'e.g., Research, Work' : 'e.g., General vocab, Final exam'}
                      className="w-full py-2.5 px-3 bg-white/5 border border-white/10 rounded-lg text-white text-sm placeholder-white/30 focus:outline-none focus:border-indigo-500/50"
                    />
                  </div>
                  
                  <div>
                    <label className="text-sm text-white/60 mb-1.5 block">Color</label>
                    <div className="flex flex-wrap gap-2">
                      {ALBUM_COLORS.map((color) => (
                        <button
                          key={color}
                          onClick={() => setSelectedColor(color)}
                          className={`w-7 h-7 rounded-full hover:scale-110 transition-transform ${
                            selectedColor === color ? 'ring-2 ring-white ring-offset-2 ring-offset-[#1a1a24]' : ''
                          }`}
                          style={{ backgroundColor: color }}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-3 mt-6">
                  <button
                    onClick={() => setShowCreateAlbumModal(false)}
                    className="px-4 py-2 text-sm text-white/60 hover:text-white hover:bg-white/5 rounded-lg transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleCreateAlbum}
                    disabled={!newAlbumName.trim()}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm rounded-lg transition-colors flex items-center gap-2"
                  >
                    <Check className="w-4 h-4" />
                    Create
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </AnimatePresence>
  );
};

export default TabAlbumsPanel;
