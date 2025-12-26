import React, { useRef, useState, useCallback, useEffect, memo } from 'react';
import { createPortal } from 'react-dom';
import { X, Plus, Globe, Loader2, ExternalLink, FolderPlus, ChevronRight, ChevronDown, MoreHorizontal, Eye, EyeOff, Trash2, Palette, Sparkles, MoreVertical, XCircle, Copy, Focus, Shrink } from 'lucide-react';

const TOP_BAR_HEIGHT = 90;

interface Tab {
  id: string;
  title: string;
  url: string;
  favicon: string;
  isLoading: boolean;
  isActive: boolean;
}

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

interface TabBarProps {
  tabs: Tab[];
  activeTabId: string | null;
  onTabClick: (tabId: string) => void;
  onTabClose: (tabId: string) => void;
  onNewTab: () => void;
  onDetachTab?: (tabId: string, url: string, title: string) => void;
  onReorderTabs?: (tabIds: string[]) => void;
  focusMode?: boolean;
  onToggleFocusMode?: () => void;
}

const ALBUM_COLORS = [
  '#ef4444', '#f97316', '#f59e0b', '#84cc16', '#22c55e', '#14b8a6',
  '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#ec4899',
];

// Memoized tab component for better performance
const TabItem = memo(({ 
  tab, 
  isActive, 
  isDragged,
  isDragOver,
  showTitle,
  inAlbum,
  albumColor,
  width,
  onDragStart,
  onDragOver,
  onDrop,
  onDragLeave,
  onClick,
  onClose,
  onContextMenu,
}: {
  tab: Tab;
  isActive: boolean;
  isDragged: boolean;
  isDragOver: boolean;
  showTitle: boolean;
  inAlbum: boolean;
  albumColor?: string;
  width: number;
  onDragStart: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onDragLeave: () => void;
  onClick: () => void;
  onClose: (e: React.MouseEvent) => void;
  onContextMenu: (e: React.MouseEvent) => void;
}) => {
  return (
    <div
      className="flex-shrink-0 relative cursor-grab active:cursor-grabbing"
      style={{ 
        width, 
        minWidth: inAlbum ? 120 : 48, 
        userSelect: 'none',
        opacity: isDragged ? 0.5 : 1,
        transition: 'opacity 150ms ease, width 200ms ease',
      }}
      draggable="true"
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragLeave={onDragLeave}
      onContextMenu={onContextMenu}
    >
      <div
        onClick={onClick}
        className={`group relative h-9 w-full flex items-center gap-2 px-3 ${
          isActive 
            ? 'bg-[#1a1a24] rounded-t-lg' 
            : 'hover:bg-white/[0.06]'
        }`}
        style={{
          ...(inAlbum && albumColor ? { borderLeft: `3px solid ${albumColor}` } : {}),
          transition: 'background-color 150ms ease',
        }}
      >
        {/* Active tab indicator */}
        {isActive && (
          <div className="absolute inset-0 bg-[#1a1a24] rounded-t-lg" style={{ zIndex: -1 }} />
        )}
        
        {/* Favicon */}
        <div className="w-4 h-4 flex-shrink-0 pointer-events-none">
          {tab.isLoading ? (
            <Loader2 className="w-4 h-4 text-indigo-400 loading-spinner" />
          ) : tab.url?.startsWith('lockin://research') ? (
            <Sparkles className="w-4 h-4 text-purple-400" />
          ) : tab.favicon && !tab.favicon.startsWith('✨') ? (
            <img 
              src={tab.favicon} 
              alt="" 
              className="w-4 h-4 rounded"
              loading="lazy"
              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
            />
          ) : (
            <Globe className="w-4 h-4 text-white/40" />
          )}
        </div>

        {/* Title */}
        {showTitle && (
          <span 
            className={`flex-1 text-xs truncate pointer-events-none ${isActive ? 'text-white' : 'text-white/60'}`}
            style={{ transition: 'color 150ms ease' }}
          >
            {tab.title || 'New Tab'}
          </span>
        )}

        {/* Close button */}
        <button
          onClick={onClose}
          onMouseDown={(e) => e.stopPropagation()}
          className={`w-5 h-5 flex items-center justify-center rounded flex-shrink-0 ${
            !showTitle 
              ? 'opacity-0 group-hover:opacity-100 hover:bg-white/15'
              : isActive
                ? 'opacity-60 hover:opacity-100 hover:bg-white/15'
                : 'opacity-0 group-hover:opacity-60 hover:!opacity-100 hover:bg-white/15'
          }`}
          style={{ transition: 'opacity 150ms ease, background-color 100ms ease, transform 100ms ease' }}
        >
          <X className="w-3 h-3" />
        </button>

        {/* Separator */}
        {!isActive && !inAlbum && (
          <div className="absolute right-0 top-2 bottom-2 w-px bg-white/10 pointer-events-none" />
        )}
      </div>
      
      {/* Drop indicator */}
      {isDragOver && (
        <div className="absolute left-0 top-1 bottom-1 w-0.5 bg-indigo-500 rounded-full animate-fade-in" />
      )}
    </div>
  );
});

const TabBar: React.FC<TabBarProps> = ({
  tabs,
  activeTabId,
  onTabClick,
  onTabClose,
  onNewTab,
  onDetachTab,
  onReorderTabs,
  focusMode = false,
  onToggleFocusMode,
}) => {
  const [draggedTabId, setDraggedTabId] = useState<string | null>(null);
  const [dragOverTabId, setDragOverTabId] = useState<string | null>(null);
  const [isDraggingOut, setIsDraggingOut] = useState(false);
  const [containerWidth, setContainerWidth] = useState(0);
  const [overflowCount, setOverflowCount] = useState(0);
  const [showOverflowIndicator, setShowOverflowIndicator] = useState(false);
  
  const [albums, setAlbums] = useState<TabAlbum[]>([]);
  const [showContextMenu, setShowContextMenu] = useState(false);
  const [contextMenuPos, setContextMenuPos] = useState({ x: 0, y: 0 });
  const [contextMenuTarget, setContextMenuTarget] = useState<{ type: 'tab' | 'album' | 'empty'; id?: string } | null>(null);
  const [contextMenuItems, setContextMenuItems] = useState<Array<{ label: string; action: string; icon?: string }>>([]);
  const [useReactMenu, setUseReactMenu] = useState(false);
  const [showCreateAlbum, setShowCreateAlbum] = useState(false);
  const [newAlbumName, setNewAlbumName] = useState('');
  const [selectedColor, setSelectedColor] = useState(ALBUM_COLORS[8]);
  const [showAlbumMenu, setShowAlbumMenu] = useState<string | null>(null);
  const [dragOverAlbumId, setDragOverAlbumId] = useState<string | null>(null);
  const [showTabManageMenu, setShowTabManageMenu] = useState(false);
  
  const tabBarRef = useRef<HTMLDivElement>(null);
  const tabContainerRef = useRef<HTMLDivElement>(null);
  const albumNameInputRef = useRef<HTMLInputElement>(null);
  
  const dragRef = useRef<{
    tabId: string | null;
    isOut: boolean;
    handled: boolean;
    detachExecuted: boolean;
  }>({ tabId: null, isOut: false, handled: false, detachExecuted: false });

  // Load albums
  useEffect(() => {
    loadAlbums();
    const unsubscribe = window.lockin?.onTabAlbumsChanged?.((albums: TabAlbum[]) => {
      if (albums && Array.isArray(albums)) {
        setAlbums(albums);
      } else {
        loadAlbums();
      }
    });
    return () => unsubscribe?.();
  }, []);

  // Album creation from overlay
  useEffect(() => {
    const unsubscribe = window.lockin?.onAlbumCreatedFromOverlay?.(async (data: { name: string; color: string }) => {
      try {
        const album = await window.lockin?.createTabAlbum?.({
          name: data.name,
          color: data.color,
          createdBy: 'user',
        });
        if (album && contextMenuTarget?.type === 'tab' && contextMenuTarget.id) {
            await window.lockin?.addTabToAlbum?.(album.id, contextMenuTarget.id);
          }
          await loadAlbums();
      } catch (e) {}
      setContextMenuTarget(null);
    });
    return () => unsubscribe?.();
  }, [contextMenuTarget]);

  const openCreateAlbumModal = useCallback(() => {
    const activeTab = tabs.find(t => t.isActive);
    const hasRealPage = activeTab?.url && !activeTab.url.startsWith('lockin://') && !activeTab.url.startsWith('data:');
    if (hasRealPage && window.lockin?.injectCreateAlbumModal) {
      window.lockin.injectCreateAlbumModal(ALBUM_COLORS);
    } else {
      setShowCreateAlbum(true);
    }
  }, [tabs]);

  const loadAlbums = async () => {
    try {
      const loadedAlbums = await window.lockin?.getTabAlbums?.() || [];
      setAlbums(loadedAlbums);
    } catch (e) {}
  };

  // Update container width
  useEffect(() => {
    const updateWidth = () => {
      if (tabContainerRef.current) {
        setContainerWidth(tabContainerRef.current.offsetWidth - 56);
      }
    };
    updateWidth();
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  // Track overflow
  useEffect(() => {
    const container = tabContainerRef.current;
    if (!container) return;

    const checkOverflow = () => {
      const scrollWidth = container.scrollWidth;
      const clientWidth = container.clientWidth;
      const scrollLeft = container.scrollLeft;
      const hasOverflow = scrollWidth > clientWidth;
      const hiddenRight = scrollWidth - clientWidth - scrollLeft;
      
      setShowOverflowIndicator(hasOverflow && hiddenRight > 10);
      
      if (hasOverflow && hiddenRight > 10) {
        const avgTabWidth = 100;
        setOverflowCount(Math.max(1, Math.ceil(hiddenRight / avgTabWidth)));
      } else {
        setOverflowCount(0);
      }
    };

    checkOverflow();
    container.addEventListener('scroll', checkOverflow);
    window.addEventListener('resize', checkOverflow);

    return () => {
      container.removeEventListener('scroll', checkOverflow);
      window.removeEventListener('resize', checkOverflow);
    };
  }, [tabs.length]);

  // Close all menus helper
  const closeAllMenus = useCallback(() => {
        setShowContextMenu(false);
        setShowAlbumMenu(null);
        setShowTabManageMenu(false);
        window.lockin?.closeInjectedContextMenu?.();
  }, []);

  // Close menus on click outside or Escape key
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      // Don't close if clicking inside a menu
      const target = e.target as HTMLElement;
      if (target.closest('[data-menu]')) return;
      closeAllMenus();
    };
    
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeAllMenus();
      }
    };
    
    document.addEventListener('click', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('click', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [closeAllMenus]);

  useEffect(() => {
    if (showCreateAlbum && albumNameInputRef.current) {
      albumNameInputRef.current.focus();
    }
  }, [showCreateAlbum]);

  useEffect(() => {
    if (showCreateAlbum) {
      window.lockin?.hideWebContent?.();
    } else {
      window.lockin?.showWebContent?.();
    }
  }, [showCreateAlbum]);

  const getAlbumTabs = useCallback((albumId: string) => {
    const album = albums.find(a => a.id === albumId);
    if (!album) return [];
    return album.tabIds.map(id => tabs.find(t => t.id === id)).filter(Boolean) as Tab[];
  }, [tabs, albums]);

  const getUnalbumizedTabs = useCallback(() => {
    const albumizedTabIds = new Set(albums.flatMap(a => a.tabIds));
    return tabs.filter(t => !albumizedTabIds.has(t.id));
  }, [tabs, albums]);

  const visibleAlbums = albums.filter(a => a.isVisible);
  const expandedAlbum = visibleAlbums.find(a => a.isExpanded);

  const getTabWidth = useCallback((isInExpandedAlbum: boolean = false) => {
    const maxWidth = 200;
    const minWidth = 48;
    const albumHeaderWidth = 120;
    
    if (tabs.length === 0) return maxWidth;
    
    const albumHeadersWidth = visibleAlbums.length * albumHeaderWidth;
    const availableWidth = containerWidth - albumHeadersWidth - 40;
    
    if (expandedAlbum && isInExpandedAlbum) {
      const expandedTabs = getAlbumTabs(expandedAlbum.id);
      return Math.min(maxWidth, Math.max(120, availableWidth / (expandedTabs.length || 1)));
    }
    
    const albumizedTabIds = new Set(albums.flatMap(a => a.tabIds));
    const unalbumizedCount = tabs.filter(t => !albumizedTabIds.has(t.id)).length;
    
    if (unalbumizedCount === 0) return maxWidth;
    
    if (expandedAlbum) {
      const expandedTabs = getAlbumTabs(expandedAlbum.id);
      const expandedWidth = expandedTabs.length * 120;
      const remainingWidth = Math.max(200, availableWidth - expandedWidth);
      return Math.max(minWidth, Math.min(100, remainingWidth / unalbumizedCount));
    }
    
    return Math.max(minWidth, Math.min(maxWidth, availableWidth / unalbumizedCount));
  }, [tabs.length, containerWidth, albums, visibleAlbums, expandedAlbum, getAlbumTabs]);

  const tabWidth = getTabWidth(false);
  const expandedTabWidth = getTabWidth(true);
  const showTitles = tabWidth > 80;

  const resetDrag = useCallback(() => {
    dragRef.current = { tabId: null, isOut: false, handled: false, detachExecuted: false };
    setDraggedTabId(null);
    setDragOverTabId(null);
    setDragOverAlbumId(null);
    setIsDraggingOut(false);
  }, []);

  const executeDetach = useCallback((tabId: string) => {
    if (dragRef.current.detachExecuted) return;
    const tab = tabs.find(t => t.id === tabId);
    if (tab && onDetachTab && tabs.length > 1) {
      dragRef.current.detachExecuted = true;
      onDetachTab(tabId, tab.url, tab.title);
    }
  }, [tabs, onDetachTab]);

  // Context menu handler
  const handleContextMenu = useCallback((e: React.MouseEvent, type: 'tab' | 'album' | 'empty', id?: string) => {
    e.preventDefault();
    e.stopPropagation();
    
    // Close any open album menu first
    setShowAlbumMenu(null);
    setShowTabManageMenu(false);
    
    setContextMenuTarget({ type, id });
    // Position context menu below the tab bar, ensuring it stays in viewport
    const menuX = Math.min(e.clientX, window.innerWidth - 200);
    const menuY = TOP_BAR_HEIGHT + 4;
    setContextMenuPos({ x: menuX, y: menuY });
    
    const items: Array<{ label: string; action: string; icon?: string }> = [];
    
    if (type === 'album' && id) {
      const album = albums.find(a => a.id === id);
      if (album) {
        const albumTabs = getAlbumTabs(album.id);
        items.push({ label: album.isVisible ? 'Hide from tab bar' : 'Show in tab bar', action: `toggle-album:${id}`, icon: '👁' });
        items.push({ label: '---', action: '' });
        if (albumTabs.length > 0) {
          items.push({ label: 'Close all tabs in album', action: `close-album-tabs:${id}`, icon: '✕' });
          items.push({ label: '---', action: '' });
        }
        items.push({ label: 'Close albums to the left', action: `close-albums-left:${id}`, icon: '◀' });
        items.push({ label: 'Close albums to the right', action: `close-albums-right:${id}`, icon: '▶' });
        items.push({ label: '---', action: '' });
        items.push({ label: 'Delete album', action: `delete-album:${id}`, icon: '🗑' });
      }
    } else if (type === 'tab' && id) {
      items.push({ label: 'Close tab', action: `close-tab:${id}`, icon: '✕' });
      items.push({ label: 'Duplicate tab', action: `duplicate:${id}`, icon: '📋' });
      items.push({ label: '---', action: '' });
      items.push({ label: 'Close tabs to the left', action: `close-left:${id}`, icon: '◀' });
      items.push({ label: 'Close tabs to the right', action: `close-right:${id}`, icon: '▶' });
      items.push({ label: 'Close other tabs', action: 'close-others', icon: '✕' });
      items.push({ label: '---', action: '' });
      
      if (albums.length > 0) {
        albums.forEach(album => {
          items.push({ label: `Add to ${album.name}`, action: `add-to-album:${album.id}`, icon: '📁' });
        });
        items.push({ label: '---', action: '' });
      }
      items.push({ label: 'Create new album', action: 'create-album', icon: '✚' });
    } else {
      items.push({ label: 'Close all tabs', action: 'close-all', icon: '✕' });
      items.push({ label: '---', action: '' });
      items.push({ label: 'Create new album', action: 'create-album', icon: '✚' });
    }
    
    setContextMenuItems(items);
    
    // Check if we're on a real webpage (BrowserView is visible)
    const activeTab = tabs.find(t => t.isActive);
    const hasRealPage = activeTab?.url && !activeTab.url.startsWith('lockin://') && !activeTab.url.startsWith('data:');
    
    if (hasRealPage && window.lockin?.injectContextMenu) {
      // Inject into BrowserView because it renders on top of React UI
      window.lockin.injectContextMenu({ x: e.clientX, y: e.clientY, items });
      setUseReactMenu(false);
    } else {
      // Use React menu with max z-index for default page (no BrowserView covering)
      setUseReactMenu(true);
    }
    setShowContextMenu(true);
  }, [albums, tabs, getAlbumTabs]);

  // Tab actions
  const handleCloseAllTabs = useCallback(() => {
    tabs.forEach(tab => onTabClose(tab.id));
    setShowTabManageMenu(false);
  }, [tabs, onTabClose]);

  const handleCloseOtherTabs = useCallback(() => {
    tabs.forEach(tab => {
      if (tab.id !== activeTabId) onTabClose(tab.id);
    });
    setShowTabManageMenu(false);
  }, [tabs, activeTabId, onTabClose]);

  const handleCloseTabsToRight = useCallback((tabId: string) => {
    const tabIndex = tabs.findIndex(t => t.id === tabId);
    if (tabIndex !== -1) {
      tabs.slice(tabIndex + 1).forEach(tab => onTabClose(tab.id));
    }
    setShowContextMenu(false);
  }, [tabs, onTabClose]);

  const handleCloseTabsToLeft = useCallback((tabId: string) => {
    const tabIndex = tabs.findIndex(t => t.id === tabId);
    if (tabIndex !== -1) {
      tabs.slice(0, tabIndex).forEach(tab => onTabClose(tab.id));
    }
    setShowContextMenu(false);
  }, [tabs, onTabClose]);

  const handleDuplicateTab = useCallback((tabId: string) => {
    const tab = tabs.find(t => t.id === tabId);
    // If tab has a real URL, duplicate it; otherwise create a new empty tab
    if (tab) {
      const urlToDuplicate = tab.url && !tab.url.startsWith('lockin://') ? tab.url : undefined;
      window.lockin?.createTab?.(urlToDuplicate, undefined, tabId);
    }
    setShowContextMenu(false);
  }, [tabs]);

  const handleCreateAlbum = async () => {
    if (!newAlbumName.trim()) return;
    
    try {
      const album = await window.lockin?.createTabAlbum?.({
        name: newAlbumName.trim(),
        color: selectedColor,
        createdBy: 'user',
      });
      
      if (album && contextMenuTarget?.type === 'tab' && contextMenuTarget.id) {
          await window.lockin?.addTabToAlbum?.(album.id, contextMenuTarget.id);
        }
        await loadAlbums();
    } catch (e) {}
    
    setShowCreateAlbum(false);
    setNewAlbumName('');
    setSelectedColor(ALBUM_COLORS[8]);
    setContextMenuTarget(null);
  };

  const handleAddToAlbum = async (albumId: string, tabId: string) => {
    try {
      await window.lockin?.addTabToAlbum?.(albumId, tabId);
      await loadAlbums();
    } catch (e) {}
    setShowContextMenu(false);
  };

  const handleToggleAlbum = async (albumId: string) => {
    try {
      await window.lockin?.toggleTabAlbumExpansion?.(albumId);
      await loadAlbums();
    } catch (e) {}
  };

  const handleToggleAlbumVisibility = async (albumId: string) => {
    const album = albums.find(a => a.id === albumId);
    if (!album) return;
    
    try {
      await window.lockin?.updateTabAlbum?.(albumId, { isVisible: !album.isVisible });
      await loadAlbums();
    } catch (e) {}
    setShowAlbumMenu(null);
  };

  const handleDeleteAlbum = async (albumId: string) => {
    if (!confirm('Delete this album? Tabs will be ungrouped but not closed.')) return;
    
    try {
      await window.lockin?.deleteTabAlbum?.(albumId);
      await loadAlbums();
    } catch (e) {}
    setShowAlbumMenu(null);
  };

  const handleCloseTab = useCallback((tabId: string) => {
    onTabClose(tabId);
    setShowContextMenu(false);
  }, [onTabClose]);

  const handleCloseAlbumTabs = useCallback((albumId: string) => {
    const album = albums.find(a => a.id === albumId);
    if (album) {
      album.tabIds.forEach(tabId => {
        const tab = tabs.find(t => t.id === tabId);
        if (tab) onTabClose(tabId);
      });
    }
    setShowContextMenu(false);
  }, [albums, tabs, onTabClose]);

  const handleCloseAlbumsToLeft = useCallback(async (albumId: string) => {
    const albumIndex = albums.findIndex(a => a.id === albumId);
    if (albumIndex > 0) {
      const albumsToClose = albums.slice(0, albumIndex);
      for (const album of albumsToClose) {
        for (const tabId of album.tabIds) {
          const tab = tabs.find(t => t.id === tabId);
          if (tab) onTabClose(tabId);
        }
        await window.lockin?.deleteTabAlbum?.(album.id);
      }
      await loadAlbums();
    }
    setShowContextMenu(false);
  }, [albums, tabs, onTabClose]);

  const handleCloseAlbumsToRight = useCallback(async (albumId: string) => {
    const albumIndex = albums.findIndex(a => a.id === albumId);
    if (albumIndex !== -1 && albumIndex < albums.length - 1) {
      const albumsToClose = albums.slice(albumIndex + 1);
      for (const album of albumsToClose) {
        for (const tabId of album.tabIds) {
          const tab = tabs.find(t => t.id === tabId);
          if (tab) onTabClose(tabId);
        }
        await window.lockin?.deleteTabAlbum?.(album.id);
      }
      await loadAlbums();
    }
    setShowContextMenu(false);
  }, [albums, tabs, onTabClose]);

  // Context menu action listener
  useEffect(() => {
    const unsubscribe = window.lockin?.onContextMenuAction?.(async (action: string) => {
      if (action.startsWith('close-tab:')) {
        handleCloseTab(action.replace('close-tab:', ''));
      } else if (action.startsWith('duplicate:')) {
        handleDuplicateTab(action.replace('duplicate:', ''));
      } else if (action.startsWith('close-left:')) {
        handleCloseTabsToLeft(action.replace('close-left:', ''));
      } else if (action.startsWith('close-right:')) {
        handleCloseTabsToRight(action.replace('close-right:', ''));
      } else if (action === 'close-others') {
        handleCloseOtherTabs();
      } else if (action === 'close-all') {
        handleCloseAllTabs();
      } else if (action === 'create-album') {
        openCreateAlbumModal();
      } else if (action.startsWith('toggle-album:')) {
        handleToggleAlbumVisibility(action.replace('toggle-album:', ''));
      } else if (action.startsWith('delete-album:')) {
        handleDeleteAlbum(action.replace('delete-album:', ''));
      } else if (action.startsWith('close-album-tabs:')) {
        handleCloseAlbumTabs(action.replace('close-album-tabs:', ''));
      } else if (action.startsWith('close-albums-left:')) {
        handleCloseAlbumsToLeft(action.replace('close-albums-left:', ''));
      } else if (action.startsWith('close-albums-right:')) {
        handleCloseAlbumsToRight(action.replace('close-albums-right:', ''));
      } else if (action.startsWith('add-to-album:') && contextMenuTarget?.id) {
        await window.lockin?.addTabToAlbum?.(action.replace('add-to-album:', ''), contextMenuTarget.id);
          loadAlbums();
      }
      
      setShowContextMenu(false);
      setContextMenuTarget(null);
      window.lockin?.closeInjectedContextMenu?.();
    });
    
    return () => unsubscribe?.();
  }, [contextMenuTarget, handleCloseTab, handleDuplicateTab, handleCloseTabsToLeft, handleCloseTabsToRight, handleCloseOtherTabs, handleCloseAllTabs, handleToggleAlbumVisibility, handleDeleteAlbum, handleCloseAlbumTabs, handleCloseAlbumsToLeft, handleCloseAlbumsToRight, openCreateAlbumModal]);

  // Drag handlers
  const onDragStart = useCallback((e: React.DragEvent, tabId: string) => {
    dragRef.current = { tabId, isOut: false, handled: false, detachExecuted: false };
    setDraggedTabId(tabId);
    setIsDraggingOut(false);
    
    const target = e.currentTarget as HTMLElement;
    e.dataTransfer.setDragImage(target, target.offsetWidth / 2, target.offsetHeight / 2);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', tabId);
  }, []);

  const onDragOverTab = useCallback((e: React.DragEvent, tabId: string) => {
    e.preventDefault();
    e.stopPropagation();
    
    if (dragRef.current.tabId && tabId !== dragRef.current.tabId) {
      setDragOverTabId(tabId);
      setDragOverAlbumId(null);
    }
    
    if (tabBarRef.current) {
      const rect = tabBarRef.current.getBoundingClientRect();
      const isOut = e.clientY > rect.bottom + 80;
      dragRef.current.isOut = isOut;
      setIsDraggingOut(isOut);
    }
  }, []);

  const onDragOverAlbum = useCallback((e: React.DragEvent, albumId: string) => {
    e.preventDefault();
    e.stopPropagation();
    
    if (dragRef.current.tabId) {
      setDragOverAlbumId(albumId);
      setDragOverTabId(null);
    }
  }, []);

  const onDropOnAlbum = useCallback(async (e: React.DragEvent, albumId: string) => {
    e.preventDefault();
    e.stopPropagation();
    
    const tabId = dragRef.current.tabId;
    if (tabId) {
      dragRef.current.handled = true;
      await handleAddToAlbum(albumId, tabId);
    }
    resetDrag();
  }, [handleAddToAlbum, resetDrag]);

  const onDropOnTab = useCallback((e: React.DragEvent, targetTabId: string) => {
    e.preventDefault();
    e.stopPropagation();
    
    const { tabId: draggedId, isOut } = dragRef.current;
    dragRef.current.handled = true;
    
    if (!draggedId || draggedId === targetTabId || isOut) {
      resetDrag();
      return;
    }

    const currentIndex = tabs.findIndex(t => t.id === draggedId);
    const targetIndex = tabs.findIndex(t => t.id === targetTabId);
    
    if (currentIndex !== -1 && targetIndex !== -1 && onReorderTabs) {
      const newTabIds = tabs.map(t => t.id);
      newTabIds.splice(currentIndex, 1);
      newTabIds.splice(targetIndex, 0, draggedId);
      onReorderTabs(newTabIds);
    }
    
    resetDrag();
  }, [tabs, onReorderTabs, resetDrag]);

  // Document drag handlers
  useEffect(() => {
    const handleDocDragOver = (e: DragEvent) => {
      if (!dragRef.current.tabId) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'move';
      
      if (tabBarRef.current) {
        const rect = tabBarRef.current.getBoundingClientRect();
        const isOut = e.clientY > rect.bottom + 50 || e.clientY < rect.top - 50;
        dragRef.current.isOut = isOut;
        setIsDraggingOut(isOut);
      }
    };
    
    const handleDocDrop = (e: DragEvent) => {
      const { tabId, isOut, handled, detachExecuted } = dragRef.current;
      if (handled || detachExecuted || !tabId) {
        resetDrag();
        return;
      }
      if (isOut) {
        e.preventDefault();
        e.stopPropagation();
        executeDetach(tabId);
        resetDrag();
      }
    };
    
    const handleDocDragEnd = () => {
      const { tabId, isOut, handled, detachExecuted } = dragRef.current;
      if (handled || detachExecuted || !tabId) {
        resetDrag();
        return;
      }
      if (isOut) {
        executeDetach(tabId);
      }
      resetDrag();
    };
    
    document.addEventListener('dragover', handleDocDragOver, true);
    document.addEventListener('drop', handleDocDrop, true);
    document.addEventListener('dragend', handleDocDragEnd, true);
    
    return () => {
      document.removeEventListener('dragover', handleDocDragOver, true);
      document.removeEventListener('drop', handleDocDrop, true);
      document.removeEventListener('dragend', handleDocDragEnd, true);
    };
  }, [executeDetach, resetDrag]);

  const unalbumizedTabs = getUnalbumizedTabs();

  // Focus mode: minimal tab bar
  if (focusMode) {
    return (
      <div 
        className="h-7 flex items-center bg-black/60 border-b border-white/5 px-2 gap-1"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        <button
          onClick={onToggleFocusMode}
          className="flex items-center gap-1 px-2 py-1 rounded text-xs text-white/60 hover:text-white hover:bg-white/10 transition-colors duration-100"
          title="Exit Focus Mode (ESC or F11)"
        >
          <Shrink className="w-3 h-3" />
        </button>
        
        <div className="w-px h-4 bg-white/10 mx-1" />
        
        <div className="flex-1 flex items-center gap-1 overflow-x-auto scrollbar-hide">
          {tabs.map(tab => (
            <div
              key={tab.id}
              onClick={() => onTabClick(tab.id)}
              className={`group flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors duration-100 flex-shrink-0 cursor-pointer ${
                tab.id === activeTabId 
                  ? 'bg-white/15 text-white' 
                  : 'text-white/50 hover:text-white hover:bg-white/5'
              }`}
              title={tab.title}
            >
              {tab.favicon ? (
                <img src={tab.favicon} className="w-3 h-3" alt="" loading="lazy" />
              ) : tab.isLoading ? (
                <Loader2 className="w-3 h-3 loading-spinner" />
              ) : (
                <Globe className="w-3 h-3" />
              )}
              <span className="max-w-20 truncate">{tab.title || 'New Tab'}</span>
              <button
                onClick={(e) => { e.stopPropagation(); onTabClose(tab.id); }}
                className="p-0.5 rounded hover:bg-white/20 text-white/40 hover:text-white transition-all ml-1"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </div>
          ))}
          
          <button
            onClick={onNewTab}
            className="p-1 rounded hover:bg-white/10 text-white/40 hover:text-white transition-colors duration-100 flex-shrink-0"
            title="New Tab"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div 
      ref={tabBarRef}
      className="h-10 flex items-end bg-black/40 border-b border-white/5 relative tab-bar-container"
      style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      onContextMenu={(e) => handleContextMenu(e, 'empty')}
      onDragOver={(e) => {
        e.preventDefault();
        if (tabBarRef.current && dragRef.current.tabId) {
          const rect = tabBarRef.current.getBoundingClientRect();
          const isOut = e.clientY > rect.bottom + 80;
          dragRef.current.isOut = isOut;
          setIsDraggingOut(isOut);
        }
      }}
    >
      {/* Detach indicator */}
        {isDraggingOut && draggedTabId && (
        <div
          className="fixed top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center gap-3 px-6 py-4 rounded-2xl text-white text-base font-medium shadow-2xl animate-fade-in-scale"
            style={{ 
              zIndex: 99999,
              background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.95) 0%, rgba(139, 92, 246, 0.95) 100%)',
              border: '1px solid rgba(255,255,255,0.2)',
            }}
          >
            <ExternalLink className="w-5 h-5" />
            Release to open in new window
        </div>
        )}

      {/* Tabs container */}
      <div 
        ref={tabContainerRef}
        className="flex-1 flex items-end no-drag min-w-0 overflow-x-auto scrollbar-hide"
        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
        >
        {/* Albums */}
          {visibleAlbums.map((album, albumIndex) => {
            const albumTabs = getAlbumTabs(album.id);
            const isLastAlbum = albumIndex === visibleAlbums.length - 1;
            
            return (
              <div 
                key={album.id} 
                className="flex items-end flex-shrink-0"
              style={{ marginRight: !isLastAlbum ? '8px' : 0 }}
              >
              {/* Album header */}
              <div
                className={`flex-shrink-0 relative group ${dragOverAlbumId === album.id ? 'ring-2 ring-white/30 rounded' : ''}`}
                onDragOver={(e) => onDragOverAlbum(e, album.id)}
                onDragLeave={() => setDragOverAlbumId(null)}
                onDrop={(e) => onDropOnAlbum(e, album.id)}
                onContextMenu={(e) => handleContextMenu(e, 'album', album.id)}
              >
                <button
                  onClick={() => handleToggleAlbum(album.id)}
                  className="h-9 px-3 flex items-center gap-2 hover:bg-white/5 rounded transition-colors duration-100"
                  style={{ borderLeft: `3px solid ${album.color}` }}
                >
                  <span className="w-3 h-3 flex items-center justify-center text-white/50 transition-transform duration-100">
                    {album.isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                  </span>
                  <span className="text-xs text-white/70 font-medium truncate max-w-[100px]">{album.name}</span>
                  <span className="text-[10px] text-white/40">({albumTabs.length})</span>
                  
                  <button
                    onClick={(e) => { e.stopPropagation(); setShowAlbumMenu(showAlbumMenu === album.id ? null : album.id); }}
                    className="ml-1 p-1 rounded hover:bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity duration-100"
                  >
                    <MoreHorizontal className="w-3 h-3 text-white/40" />
                  </button>
                </button>
                
              </div>
              
              {/* Album menu - rendered via portal */}
              {showAlbumMenu === album.id && createPortal(
                <div 
                  data-menu="album"
                  className="fixed w-48 bg-[#1a1a24] border border-white/10 rounded-xl shadow-2xl py-1.5"
                    style={{
                    top: TOP_BAR_HEIGHT + 4, 
                    left: 100,
                    zIndex: 2147483647,
                    backdropFilter: 'blur(12px)',
                    WebkitBackdropFilter: 'blur(12px)',
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    onClick={() => handleToggleAlbumVisibility(album.id)}
                    className="w-full px-3 py-2 text-left text-xs text-white/70 hover:bg-white/10 flex items-center gap-2 transition-colors"
                  >
                    {album.isVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    {album.isVisible ? 'Hide from tab bar' : 'Show in tab bar'}
                  </button>
                  <div className="h-px bg-white/10 my-1" />
                  <button
                    onClick={() => handleDeleteAlbum(album.id)}
                    className="w-full px-3 py-2 text-left text-xs text-red-400 hover:bg-red-500/10 flex items-center gap-2 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete album
                  </button>
                </div>,
                document.body
              )}
              
              {/* Album tabs */}
              {album.isExpanded && albumTabs.length > 0 && (
                <div className="flex items-end" style={{ gap: '4px', marginLeft: '4px' }}>
                  {albumTabs.map(tab => (
                    <TabItem
                      key={tab.id}
                      tab={tab}
                      isActive={tab.id === activeTabId}
                      isDragged={draggedTabId === tab.id}
                      isDragOver={dragOverTabId === tab.id && draggedTabId !== null && draggedTabId !== tab.id}
                      showTitle={true}
                      inAlbum={true}
                      albumColor={album.color}
                      width={Math.max(120, expandedTabWidth)}
                      onDragStart={(e) => onDragStart(e, tab.id)}
                      onDragOver={(e) => onDragOverTab(e, tab.id)}
                      onDrop={(e) => onDropOnTab(e, tab.id)}
                      onDragLeave={() => setDragOverTabId(null)}
                      onClick={() => onTabClick(tab.id)}
                      onClose={(e) => { e.stopPropagation(); onTabClose(tab.id); }}
                      onContextMenu={(e) => handleContextMenu(e, 'tab', tab.id)}
                    />
                  ))}
                  </div>
                )}
              </div>
            );
          })}

        {/* Separator */}
          {visibleAlbums.length > 0 && unalbumizedTabs.length > 0 && (
            <div className="w-px h-6 bg-white/10 mx-1 self-center flex-shrink-0" />
          )}

        {/* Unalbumized tabs */}
        {unalbumizedTabs.map(tab => (
          <TabItem
            key={tab.id}
            tab={tab}
            isActive={tab.id === activeTabId}
            isDragged={draggedTabId === tab.id}
            isDragOver={dragOverTabId === tab.id && draggedTabId !== null && draggedTabId !== tab.id}
            showTitle={showTitles}
            inAlbum={false}
            width={tabWidth}
            onDragStart={(e) => onDragStart(e, tab.id)}
            onDragOver={(e) => onDragOverTab(e, tab.id)}
            onDrop={(e) => onDropOnTab(e, tab.id)}
            onDragLeave={() => setDragOverTabId(null)}
            onClick={() => onTabClick(tab.id)}
            onClose={(e) => { e.stopPropagation(); onTabClose(tab.id); }}
            onContextMenu={(e) => handleContextMenu(e, 'tab', tab.id)}
          />
        ))}

        {/* New tab button */}
        <button
          onClick={onNewTab}
          className="flex-shrink-0 w-8 h-8 flex items-center justify-center rounded-lg hover:bg-white/10 transition-colors duration-100 ml-1 active:scale-95"
          title="New Tab (Ctrl+T)"
        >
          <Plus className="w-4 h-4 text-white/50" />
        </button>
      </div>

      {/* Overflow indicator */}
        {showOverflowIndicator && overflowCount > 0 && (
        <div
          className="flex-shrink-0 flex items-center gap-1 px-2 py-1 ml-1 bg-white/5 hover:bg-white/10 rounded-lg cursor-pointer transition-colors duration-100"
            onClick={() => {
              tabContainerRef.current?.scrollTo({
                left: tabContainerRef.current.scrollWidth,
                behavior: 'smooth'
              });
            }}
            title={`${overflowCount} more tab${overflowCount > 1 ? 's' : ''}`}
          >
            <span className="text-xs font-medium text-white/60">+{overflowCount}</span>
            <ChevronRight className="w-3 h-3 text-white/40" />
        </div>
        )}

      {/* Focus mode button */}
      {onToggleFocusMode && (
        <button
          onClick={(e) => { e.stopPropagation(); onToggleFocusMode(); }}
          className="flex-shrink-0 w-7 h-7 flex items-center justify-center rounded hover:bg-white/10 transition-colors duration-100 ml-1"
          title="Focus Mode (F11)"
        >
          <Focus className="w-4 h-4 text-white/40" />
        </button>
      )}

      {/* Tab management button */}
      <button
        onClick={(e) => { e.stopPropagation(); setShowTabManageMenu(!showTabManageMenu); }}
        className="flex-shrink-0 w-7 h-7 flex items-center justify-center rounded hover:bg-white/10 transition-colors duration-100"
        title="Manage tabs"
      >
        <MoreVertical className="w-4 h-4 text-white/40" />
      </button>

      {/* Context Menu - Portal to document.body to escape stacking context */}
      {showContextMenu && useReactMenu && createPortal(
        <div
          data-menu="context"
          className="fixed bg-[#1a1a24] border border-white/10 rounded-xl shadow-2xl py-1.5 min-w-[200px]"
          style={{ 
            left: contextMenuPos.x, 
            top: contextMenuPos.y, 
            zIndex: 2147483647,
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
          }}
            onClick={(e) => e.stopPropagation()}
          >
            {contextMenuItems.map((item, idx) => {
              if (item.label === '---') {
              return <div key={idx} className="h-px bg-white/10 my-1.5 mx-2" />;
              }
              
            const isDelete = item.action.includes('delete') || item.action.includes('close-all');
              
              return (
                  <button
                  key={idx}
                    onClick={() => {
                    const action = item.action;
                  if (action.startsWith('close-tab:')) handleCloseTab(action.replace('close-tab:', ''));
                  else if (action.startsWith('duplicate:')) handleDuplicateTab(action.replace('duplicate:', ''));
                  else if (action.startsWith('close-left:')) handleCloseTabsToLeft(action.replace('close-left:', ''));
                  else if (action.startsWith('close-right:')) handleCloseTabsToRight(action.replace('close-right:', ''));
                  else if (action === 'close-others') handleCloseOtherTabs();
                  else if (action === 'close-all') handleCloseAllTabs();
                  else if (action === 'create-album') setShowCreateAlbum(true);
                  else if (action.startsWith('toggle-album:')) handleToggleAlbumVisibility(action.replace('toggle-album:', ''));
                  else if (action.startsWith('delete-album:')) handleDeleteAlbum(action.replace('delete-album:', ''));
                  else if (action.startsWith('close-album-tabs:')) handleCloseAlbumTabs(action.replace('close-album-tabs:', ''));
                  else if (action.startsWith('close-albums-left:')) handleCloseAlbumsToLeft(action.replace('close-albums-left:', ''));
                  else if (action.startsWith('close-albums-right:')) handleCloseAlbumsToRight(action.replace('close-albums-right:', ''));
                  else if (action.startsWith('add-to-album:') && contextMenuTarget?.id) handleAddToAlbum(action.replace('add-to-album:', ''), contextMenuTarget.id);
                      setShowContextMenu(false);
                    }}
                className={`w-full px-3 py-2 text-left text-xs flex items-center gap-2.5 transition-colors ${
                  isDelete 
                    ? 'text-red-400 hover:bg-red-500/10' 
                    : 'text-white/80 hover:bg-white/10'
                  }`}
                  >
                {item.icon && <span className="w-4 text-center opacity-70">{item.icon}</span>}
                  {item.label}
                  </button>
              );
            })}
        </div>,
        document.body
      )}

      {/* Tab Management Menu - Portal to document.body */}
      {showTabManageMenu && createPortal(
        <div
          data-menu="manage"
          className="fixed bg-[#1a1a24] border border-white/10 rounded-xl shadow-2xl py-1.5 min-w-[180px]"
            style={{ 
            right: 12, 
            top: TOP_BAR_HEIGHT + 4, 
            zIndex: 2147483647,
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
                <button
              onClick={handleCloseOtherTabs}
              disabled={tabs.length <= 1}
            className="w-full px-3 py-2 text-left text-xs text-white/80 hover:bg-white/10 flex items-center gap-2.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
            <XCircle className="w-3.5 h-3.5 opacity-70" />
              Close other tabs
                </button>
                      <button
              onClick={handleCloseAllTabs}
              disabled={tabs.length === 0}
            className="w-full px-3 py-2 text-left text-xs text-red-400 hover:bg-red-500/10 flex items-center gap-2.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      >
            <Trash2 className="w-3.5 h-3.5" />
              Close all tabs
                      </button>
          <div className="h-px bg-white/10 my-1.5 mx-2" />
                      <button
              onClick={() => { openCreateAlbumModal(); setShowTabManageMenu(false); }}
            className="w-full px-3 py-2 text-left text-xs text-white/80 hover:bg-white/10 flex items-center gap-2.5 transition-colors"
                      >
            <FolderPlus className="w-3.5 h-3.5 opacity-70" />
              Create new album
                      </button>
        </div>,
        document.body
        )}

      {/* Create Album Modal */}
        {showCreateAlbum && (
        <div
          className="fixed inset-0 flex items-center justify-center z-[99999] modal-backdrop"
            onClick={() => setShowCreateAlbum(false)}
          >
          <div
            data-menu="modal"
            className="bg-[#1e1e2a]/98 rounded-2xl p-7 w-[360px] border border-white/[0.08] shadow-2xl modal-content"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-xl font-semibold text-white mb-5">Create Album</h3>
              
              <input
                ref={albumNameInputRef}
                type="text"
                value={newAlbumName}
                onChange={(e) => setNewAlbumName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreateAlbum();
                  if (e.key === 'Escape') setShowCreateAlbum(false);
                }}
                placeholder="Album name..."
              className="w-full px-4 py-3.5 bg-white/5 border border-white/10 rounded-xl text-white placeholder-white/30 focus:outline-none focus:border-indigo-500/50 focus:ring-2 focus:ring-indigo-500/20 mb-5 transition-colors duration-100"
              />

              <div className="mb-6">
                <div className="text-xs text-white/50 mb-3 flex items-center gap-2">
                  <Palette className="w-3.5 h-3.5" />
                  Choose color
                </div>
                <div className="flex flex-wrap gap-2.5">
                  {ALBUM_COLORS.map(color => (
                  <button
                      key={color}
                      onClick={() => setSelectedColor(color)}
                    className={`w-7 h-7 rounded-full transition-all duration-100 active:scale-90 ${
                        selectedColor === color 
                          ? 'ring-2 ring-white ring-offset-2 ring-offset-[#1a1a24]' 
                          : 'hover:ring-1 hover:ring-white/30'
                      }`}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => setShowCreateAlbum(false)}
                className="flex-1 py-3 px-4 text-sm text-white/60 hover:text-white hover:bg-white/5 rounded-xl transition-colors duration-100"
                >
                  Cancel
                </button>
                <button
                  onClick={handleCreateAlbum}
                  disabled={!newAlbumName.trim()}
                className="flex-1 py-3 px-4 text-sm font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl transition-colors duration-100 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Create
                </button>
              </div>
          </div>
        </div>
        )}
    </div>
  );
};

export default memo(TabBar);
