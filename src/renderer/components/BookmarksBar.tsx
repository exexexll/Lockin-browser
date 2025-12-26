import React, { useState, useEffect, memo, useCallback } from 'react';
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

  useEffect(() => {
    loadBookmarks();
  }, []);

  const loadBookmarks = async () => {
    const [bookmarksData, foldersData] = await Promise.all([
      window.lockin.getBookmarks(),
      window.lockin.getBookmarkFolders(),
    ]);
    setBookmarks(bookmarksData);
    setFolders(foldersData);
  };

  const rootBookmarks = bookmarks.filter(b => !b.folder_id);

  const getDomain = useCallback((url: string): string => {
    try {
      return new URL(url).hostname.replace('www.', '');
    } catch {
      return url;
    }
  }, []);

  // When collapsed, show only a thin toggle strip
  if (isCollapsed) {
    return (
      <div className="h-4 flex items-center bg-black/10 border-b border-white/5">
        <button
          onClick={onToggleCollapse}
          className="h-4 px-2 flex items-center gap-1 hover:bg-white/5 transition-colors text-white/30 text-[10px]"
          title="Show bookmarks"
        >
          <Star className="w-2.5 h-2.5" />
          <ChevronDown className="w-2.5 h-2.5" />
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
              <div key={folder.id} className="relative flex-shrink-0">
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
