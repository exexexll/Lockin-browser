/**
 * Link Card Grid Component
 * 
 * Displays search results as a grid of link cards with drag-to-viewport support.
 * Handles drag detection over viewport area and opens links in new tabs.
 */

import React, { useState, useCallback, useRef, useEffect } from 'react';
import { LinkCard, LinkCardData } from './LinkCard';

// Re-export for consumers
export type { LinkCardData };
import { Loader2, AlertCircle, Grid, List } from 'lucide-react';

export interface LinkCardGridProps {
  cards: LinkCardData[];
  onOpenCard?: (url: string) => void;
  onOpenCards?: (urls: string[]) => void; // For batch opening
  isLoading?: boolean;
  error?: string | null;
  emptyMessage?: string;
  className?: string;
  viewMode?: 'grid' | 'list';
  onViewModeChange?: (mode: 'grid' | 'list') => void;
  compact?: boolean;
}

export const LinkCardGrid: React.FC<LinkCardGridProps> = ({
  cards,
  onOpenCard,
  onOpenCards,
  isLoading = false,
  error = null,
  emptyMessage = 'No results found',
  className = '',
  viewMode = 'grid',
  onViewModeChange,
  compact = false,
}) => {
  const [selectedCards, setSelectedCards] = useState<Set<string>>(new Set());
  const [dragOverViewport, setDragOverViewport] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Handle viewport drag detection
  useEffect(() => {
    const handleDragOver = (e: DragEvent) => {
      // Check if dragging over main viewport area (not sidebar)
      const target = e.target as HTMLElement;
      if (target.closest('.sidebar') || target.closest('[data-sid-agent-view]')) {
        return; // Ignore drag over sidebar/agent view
      }

      e.preventDefault();
      e.dataTransfer!.dropEffect = 'link';
      setDragOverViewport(true);
    };

    const handleDragLeave = (e: DragEvent) => {
      // Only set to false if leaving the window or entering sidebar
      const target = e.relatedTarget as HTMLElement;
      if (!target || (!target.closest('.sidebar') && document.contains(target))) {
        return; // Still over viewport
      }
      setDragOverViewport(false);
    };

    const handleDrop = async (e: DragEvent) => {
      e.preventDefault();
      setDragOverViewport(false);

      try {
        const dataStr = e.dataTransfer?.getData('application/json');
        if (dataStr) {
          const data = JSON.parse(dataStr);
          if (data.type === 'link-card' && data.url) {
            // Open in new tab
            if (onOpenCard) {
              onOpenCard(data.url);
            } else {
              window.lockin?.createTab?.(data.url);
            }
          }
        } else {
          // Fallback to text/plain
          const url = e.dataTransfer?.getData('text/plain');
          if (url) {
            if (onOpenCard) {
              onOpenCard(url);
            } else {
              window.lockin?.createTab?.(url);
            }
          }
        }
      } catch (err) {
        console.error('[LinkCardGrid] Error handling drop:', err);
      }
    };

    // Add global event listeners for viewport drag
    document.addEventListener('dragover', handleDragOver);
    document.addEventListener('dragleave', handleDragLeave);
    document.addEventListener('drop', handleDrop);

    return () => {
      document.removeEventListener('dragover', handleDragOver);
      document.removeEventListener('dragleave', handleDragLeave);
      document.removeEventListener('drop', handleDrop);
    };
  }, [onOpenCard]);

  const handleCardDragStart = useCallback((e: React.DragEvent, data: LinkCardData) => {
    // Card drag started - viewport handlers will catch it
  }, []);

  const handleCardDragEnd = useCallback((e: React.DragEvent) => {
    // Reset drag state
    setDragOverViewport(false);
  }, []);

  const handleCardOpen = useCallback((url: string) => {
    if (onOpenCard) {
      onOpenCard(url);
    } else {
      window.lockin?.createTab?.(url);
    }
  }, [onOpenCard]);

  const handleSelectCard = useCallback((cardId: string, selected: boolean) => {
    setSelectedCards(prev => {
      const next = new Set(prev);
      if (selected) {
        next.add(cardId);
      } else {
        next.delete(cardId);
      }
      return next;
    });
  }, []);

  const handleOpenSelected = useCallback(() => {
    const selectedUrls = cards
      .filter(card => selectedCards.has(card.id))
      .map(card => card.url);
    
    if (selectedUrls.length > 0) {
      if (onOpenCards) {
        onOpenCards(selectedUrls);
      } else {
        // Open all selected URLs in new tabs
        selectedUrls.forEach(url => {
          window.lockin?.createTab?.(url);
        });
      }
      setSelectedCards(new Set());
    }
  }, [cards, selectedCards, onOpenCards]);

  if (error) {
    return (
      <div className={`flex flex-col items-center justify-center p-8 text-center ${className}`}>
        <AlertCircle className="w-8 h-8 text-red-400 mb-3" />
        <p className="text-sm text-white/60">{error}</p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className={`flex flex-col items-center justify-center p-8 ${className}`}>
        <Loader2 className="w-8 h-8 text-purple-400 animate-spin mb-3" />
        <p className="text-sm text-white/60">Loading results...</p>
      </div>
    );
  }

  if (cards.length === 0) {
    return (
      <div className={`flex flex-col items-center justify-center p-8 text-center ${className}`}>
        <p className="text-sm text-white/60">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div ref={containerRef} className={`flex flex-col ${className}`} data-sid-agent-view>
      {/* Header: View mode toggle and actions */}
      <div className="flex items-center justify-between mb-4 px-1">
        <div className="flex items-center gap-2">
          <span className="text-xs text-white/40">
            {cards.length} {cards.length === 1 ? 'result' : 'results'}
          </span>
          {selectedCards.size > 0 && (
            <>
              <span className="text-xs text-white/40">•</span>
              <span className="text-xs text-purple-400">
                {selectedCards.size} selected
              </span>
              <button
                onClick={handleOpenSelected}
                className="text-xs text-purple-400 hover:text-purple-300 underline"
              >
                Open selected
              </button>
            </>
          )}
        </div>
        {onViewModeChange && (
          <div className="flex items-center gap-1 bg-white/5 rounded-lg p-1">
            <button
              onClick={() => onViewModeChange('grid')}
              className={`p-1.5 rounded transition-colors ${
                viewMode === 'grid'
                  ? 'bg-white/10 text-white'
                  : 'text-white/40 hover:text-white/60'
              }`}
              title="Grid view"
            >
              <Grid className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => onViewModeChange('list')}
              className={`p-1.5 rounded transition-colors ${
                viewMode === 'list'
                  ? 'bg-white/10 text-white'
                  : 'text-white/40 hover:text-white/60'
              }`}
              title="List view"
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Cards Grid/List */}
      <div
        className={
          viewMode === 'grid'
            ? `grid grid-cols-1 ${compact ? 'gap-2' : 'gap-4'} ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'}`
            : `flex flex-col ${compact ? 'gap-2' : 'gap-3'}`
        }
      >
        {cards.map((card) => (
          <LinkCard
            key={card.id}
            data={card}
            onOpen={handleCardOpen}
            onDragStart={handleCardDragStart}
            onDragEnd={handleCardDragEnd}
            compact={compact || viewMode === 'list'}
            className={selectedCards.has(card.id) ? 'ring-2 ring-purple-500/50' : ''}
          />
        ))}
      </div>

      {/* Drag overlay indicator (when dragging over viewport) */}
      {dragOverViewport && (
        <div className="fixed inset-0 pointer-events-none z-50 border-4 border-dashed border-purple-500/50 bg-purple-500/5 flex items-center justify-center">
          <div className="bg-purple-500/20 backdrop-blur-sm px-6 py-3 rounded-xl border border-purple-500/50">
            <p className="text-sm font-medium text-white">
              Drop to open in new tab
            </p>
          </div>
        </div>
      )}
    </div>
  );
};


