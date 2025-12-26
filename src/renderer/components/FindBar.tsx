import React, { useState, useRef, useEffect, memo } from 'react';
import { X, ChevronUp, ChevronDown, Search } from 'lucide-react';

interface FindBarProps {
  onClose: () => void;
}

const FindBar: React.FC<FindBarProps> = ({ onClose }) => {
  const [searchText, setSearchText] = useState('');
  const [matchCount, setMatchCount] = useState<number | null>(null);
  const [currentMatch, setCurrentMatch] = useState(0);
  const [isVisible, setIsVisible] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    requestAnimationFrame(() => setIsVisible(true));
  }, []);

  useEffect(() => {
    if (searchText.length > 0) {
      window.lockin.findInPage(searchText);
    } else {
      window.lockin.stopFind();
      setMatchCount(null);
    }
  }, [searchText]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      if (e.shiftKey) {
        window.lockin.findPrevious();
      } else {
        window.lockin.findNext();
      }
    } else if (e.key === 'Escape') {
      handleClose();
    }
  };

  const handleClose = () => {
    setIsVisible(false);
    setTimeout(() => {
    window.lockin.stopFind();
    onClose();
    }, 150);
  };

  return (
    <div
      className="absolute top-0 right-4 z-50 transition-all duration-150"
      style={{
        opacity: isVisible ? 1 : 0,
        transform: isVisible ? 'translateY(0)' : 'translateY(-20px)',
      }}
    >
      <div className="flex items-center gap-2 p-2 glass rounded-b-xl shadow-xl">
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/5">
          <Search className="w-4 h-4 text-white/40" />
          <input
            ref={inputRef}
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Find in page..."
            className="w-48 bg-transparent text-sm text-white placeholder-white/30 outline-none"
          />
          {matchCount !== null && (
            <span className="text-xs text-white/40">
              {matchCount > 0 ? `${currentMatch}/${matchCount}` : 'No matches'}
            </span>
          )}
        </div>

        <div className="flex items-center">
          <button
            onClick={() => window.lockin.findPrevious()}
            className="p-1.5 rounded hover:bg-white/10 transition-colors"
            title="Previous match (Shift+Enter)"
          >
            <ChevronUp className="w-4 h-4 text-white/60" />
          </button>
          <button
            onClick={() => window.lockin.findNext()}
            className="p-1.5 rounded hover:bg-white/10 transition-colors"
            title="Next match (Enter)"
          >
            <ChevronDown className="w-4 h-4 text-white/60" />
          </button>
        </div>

        <button
          onClick={handleClose}
          className="p-1.5 rounded hover:bg-white/10 transition-colors"
        >
          <X className="w-4 h-4 text-white/60" />
        </button>
      </div>
    </div>
  );
};

export default memo(FindBar);
