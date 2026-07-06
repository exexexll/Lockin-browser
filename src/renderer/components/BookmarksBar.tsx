import React, { useState, useEffect, memo, useCallback, useRef } from 'react';
import { Star, Folder, ChevronDown, ChevronRight, Globe } from 'lucide-react';

interface Bookmark {
  id: string;
  url: string;
  title: string;
  favicon?: string;
  folder_id?: string;
}

interface BookmarkFolder {
  id: string;
  name: string;
}

interface BookmarksBarProps {
  onNavigate: (url: string) => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

const BookmarksBar: React.FC<BookmarksBarProps> = ({ onNavigate, isCollapsed = false, onToggleCollapse }) => {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [folders, setFolders] = useState<BookmarkFolder[]>([]);
  const [openFolder, setOpenFolder] = useState<string | null>(null);
  const folderRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadBookmarks();
  }, []);

  // Close folder dropdown when clicking outside
  useEffect(() => {
    if (!openFolder) return;
    
    const handleClickOutside = (e: MouseEvent) => {
      if (folderRef.current && !folderRef.current.contains(e.target as Node)) {
        setOpenFolder(null);
      }
    };
    
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [openFolder]);

  const loadBookmarks = async () => {
    try {
      const [bookmarksData, foldersData] = await Promise.all([
        window.lockin?.getBookmarks?.() ?? [],
        window.lockin?.getBookmarkFolders?.() ?? [],
      ]);
      setBookmarks(Array.isArray(bookmarksData) ? bookmarksData : []);
      setFolders(Array.isArray(foldersData) ? foldersData : []);
    } catch (error) {
      console.error('[BookmarksBar] Failed to load bookmarks:', error);
      setBookmarks([]);
      setFolders([]);
    }
  };

  const rootBookmarks = bookmarks.filter(b => !b.folder_id);

  const getDomain = useCallback((url: string): string => {
    try {
      return new URL(url).hostname.replace('www.', '');
    } catch {
      return url;
    }
  }, []);

  // Collapsed state - show thin expandable bar
  if (isCollapsed) {
    return (
      <div className="h-6 flex items-center bg-black/10 border-b border-white/5 group hover:bg-black/20 transition-colors">
        <button
          onClick={onToggleCollapse}
          className="w-full h-full px-3 flex items-center gap-2 text-white/30 hover:text-white/50 transition-colors"
          title="Show bookmarks"
        >
          <ChevronRight className="w-3 h-3 transform -rotate-90 group-hover:scale-110 transition-transform" />
          <span className="text-[10px] uppercase tracking-wider opacity-0 group-hover:opacity-100 transition-opacity">
            Bookmarks
          </span>
        </button>
      </div>
    );
  }

  return (
    <div className="h-8 flex items-center bg-black/20 border-b border-white/5">
      {/* Collapse toggle button */}
      <button
        onClick={onToggleCollapse}
        className="h-8 px-2 flex items-center justify-center hover:bg-white/5 transition-colors flex-shrink-0"
        title="Hide bookmarks"
      >
        <ChevronRight className="w-3 h-3 text-white/40 rotate-90" />
      </button>
      
      {/* Scrollable bookmarks area */}
      <div className="flex-1 flex items-center gap-1 px-1 overflow-x-auto scrollbar-hide">
      {rootBookmarks.length === 0 ? (
        <div className="flex items-center gap-2 text-white/30 text-xs">
          <Star className="w-3 h-3" />
          <span>Bookmarks will appear here</span>
        </div>
      ) : (
        <>
          {rootBookmarks.map((bookmark) => (
            <button
              key={bookmark.id}
              onClick={() => onNavigate(bookmark.url)}
              className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-white/5 hover:scale-[1.02] active:scale-[0.98] transition-all max-w-[180px] flex-shrink-0"
            >
              {bookmark.favicon ? (
                <img 
                  src={bookmark.favicon} 
                  alt="" 
                  className="w-4 h-4 rounded"
                  onError={(e) => {
                    (e.target as HTMLImageElement).style.display = 'none';
                  }}
                />
              ) : (
                <Globe className="w-3 h-3 text-white/40" />
              )}
              <span className="text-xs text-white/70 truncate">
                {bookmark.title || getDomain(bookmark.url)}
              </span>
            </button>
          ))}

          {folders.slice(0, 5).map((folder) => {
            const folderBookmarks = bookmarks.filter(b => b.folder_id === folder.id);
            if (folderBookmarks.length === 0) return null;

            return (
              <div key={folder.id} className="relative flex-shrink-0" ref={openFolder === folder.id ? folderRef : undefined}>
                <button
                  onClick={() => setOpenFolder(openFolder === folder.id ? null : folder.id)}
                  className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-white/5 transition-colors"
                >
                  <Folder className="w-3 h-3 text-white/40" />
                  <span className="text-xs text-white/70">{folder.name}</span>
                  <ChevronDown className={`w-3 h-3 text-white/40 transition-transform ${
                    openFolder === folder.id ? 'rotate-180' : ''
                  }`} />
                </button>

                {openFolder === folder.id && (
                  <div
                    className="absolute top-full left-0 mt-1 min-w-[200px] glass rounded-lg py-1 z-50"
                    style={{ animation: 'modalEnter 150ms ease-out' }}
                  >
                    {folderBookmarks.map((bookmark) => (
                      <button
                        key={bookmark.id}
                        onClick={() => {
                          onNavigate(bookmark.url);
                          setOpenFolder(null);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 hover:bg-white/5 transition-colors"
                      >
                        {bookmark.favicon ? (
                          <img src={bookmark.favicon} alt="" className="w-4 h-4 rounded" />
                        ) : (
                          <Globe className="w-4 h-4 text-white/40" />
                        )}
                        <span className="text-sm text-white/80 truncate">
                          {bookmark.title || getDomain(bookmark.url)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </>
      )}
      </div>
    </div>
  );
};

export default memo(BookmarksBar);
