import React, { useState, useEffect, useRef, useCallback } from 'react';
import { X, ChevronUp, ChevronDown } from 'lucide-react';

interface FindBarProps {
  onClose: () => void;
}

export const FindBar: React.FC<FindBarProps> = ({ onClose }) => {
  const [searchText, setSearchText] = useState('');
  const [matchInfo, setMatchInfo] = useState<{ current: number; total: number } | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Focus input on mount
  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.focus();
    }
  }, []);

  // Listen for find results from main process
  useEffect(() => {
    const handleFindResult = (_event: any, result: { matches: number; activeMatchOrdinal: number }) => {
      setIsSearching(false);
      if (result.matches > 0) {
        setMatchInfo({ current: result.activeMatchOrdinal, total: result.matches });
      } else {
        setMatchInfo(searchText ? { current: 0, total: 0 } : null);
      }
    };

    let cleanup: (() => void) | undefined;
    if (window.lockin?.onFindResult) {
      cleanup = window.lockin.onFindResult(handleFindResult);
    }

    return () => {
      cleanup?.();
    };
  }, [searchText]);

  // Debounced search
  const performSearch = useCallback((text: string, forward: boolean = true) => {
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }

    if (!text.trim()) {
      // Stop find and clear highlights
      window.lockin?.stopFind?.('clearSelection');
      setMatchInfo(null);
      return;
    }

    setIsSearching(true);
    searchTimeoutRef.current = setTimeout(() => {
      window.lockin?.findInPage?.(text, { forward, findNext: false });
    }, 100);
  }, []);

  // Handle input change
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const text = e.target.value;
    setSearchText(text);
    performSearch(text);
  };

  // Find next match
  const findNext = useCallback(() => {
    if (searchText.trim()) {
      window.lockin?.findInPage?.(searchText, { forward: true, findNext: true });
    }
  }, [searchText]);

  // Find previous match
  const findPrevious = useCallback(() => {
    if (searchText.trim()) {
      window.lockin?.findInPage?.(searchText, { forward: false, findNext: true });
    }
  }, [searchText]);

  // Handle keyboard shortcuts
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      handleClose();
    } else if (e.key === 'Enter') {
      if (e.shiftKey) {
        findPrevious();
      } else {
        findNext();
      }
    } else if (e.key === 'F3') {
      e.preventDefault();
      if (e.shiftKey) {
        findPrevious();
      } else {
        findNext();
      }
    }
  };

  // Close and cleanup
  const handleClose = () => {
    window.lockin?.stopFind?.('clearSelection');
    setSearchText('');
    setMatchInfo(null);
    onClose();
  };

  return (
    <div
      className="absolute top-0 right-4 z-[9999] flex items-center gap-2 px-3 py-2 rounded-b-xl shadow-2xl border border-white/10"
      style={{
        background: 'rgba(30, 30, 35, 0.95)',
        backdropFilter: 'blur(20px)',
      }}
    >
          {/* Search Input */}
          <div className="relative">
            <input
              ref={inputRef}
              type="text"
              value={searchText}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              placeholder="Find in page..."
              className="w-56 px-3 py-1.5 text-sm bg-white/5 border border-white/10 rounded-lg text-white placeholder-white/40 focus:outline-none focus:border-white/30 focus:ring-1 focus:ring-white/20"
              autoComplete="off"
              spellCheck={false}
            />
            {isSearching && (
              <div className="absolute right-2 top-1/2 -translate-y-1/2">
                <div className="w-3 h-3 border-2 border-white/30 border-t-white/80 rounded-full animate-spin" />
              </div>
            )}
          </div>

          {/* Match Count */}
          {matchInfo !== null && (
            <span className={`text-xs min-w-[60px] text-center ${matchInfo.total === 0 ? 'text-red-400' : 'text-white/60'}`}>
              {matchInfo.total === 0 ? 'No matches' : `${matchInfo.current} of ${matchInfo.total}`}
            </span>
          )}

          {/* Navigation Buttons */}
          <div className="flex items-center gap-0.5">
            <button
              onClick={findPrevious}
              disabled={!searchText.trim() || matchInfo?.total === 0}
              className="p-1.5 rounded-md hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              title="Previous match (Shift+Enter)"
            >
              <ChevronUp className="w-4 h-4 text-white/70" />
            </button>
            <button
              onClick={findNext}
              disabled={!searchText.trim() || matchInfo?.total === 0}
              className="p-1.5 rounded-md hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              title="Next match (Enter)"
            >
              <ChevronDown className="w-4 h-4 text-white/70" />
            </button>
          </div>

          {/* Close Button */}
          <button
            onClick={handleClose}
            className="p-1.5 rounded-md hover:bg-white/10 transition-colors ml-1"
            title="Close (Escape)"
          >
            <X className="w-4 h-4 text-white/70" />
          </button>
    </div>
  );
};

export default FindBar;
