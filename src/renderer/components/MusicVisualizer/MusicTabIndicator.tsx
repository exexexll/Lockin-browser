/**
 * MusicTabIndicator Component
 * Compact music indicator that fits inside a tab in the tab bar
 * Shows: soundwave visualizer, skip buttons, play/pause
 * Optimized for efficiency with CSS animations
 */

import React, { useCallback, memo } from 'react';
import { SkipBack, Play, Pause, SkipForward } from 'lucide-react';
import './MusicTabIndicator.css';

interface MusicTabIndicatorProps {
  tabId: string;
  artworkUrl?: string;
  isPlaying: boolean;
  primaryColor?: string;
  onPrevious: () => void;
  onNext: () => void;
  onToggle: () => void;
  compact?: boolean;
}

// Pure CSS animated soundwave - no canvas, no audio data needed
// Uses inline backgroundColor for smooth color transitions when songs switch
const SoundwaveVisualizer: React.FC<{ isPlaying: boolean; color: string }> = memo(({ isPlaying, color }) => {
  return (
    <div 
      className={`music-soundwave ${isPlaying ? 'playing' : ''}`}
    >
      {[0, 1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className="music-soundwave-bar"
          style={{ 
            animationDelay: `${i * 0.1}s`,
            // Direct backgroundColor enables CSS transitions (CSS vars don't animate)
            backgroundColor: color,
            transition: 'background-color 0.6s ease-out'
          }}
        />
      ))}
    </div>
  );
});

SoundwaveVisualizer.displayName = 'SoundwaveVisualizer';

export const MusicTabIndicator: React.FC<MusicTabIndicatorProps> = memo(({
  tabId,
  isPlaying,
  primaryColor = '#6366f1',
  onPrevious,
  onNext,
  onToggle,
  compact = false
}) => {
  // Handle button clicks with proper event stopping
  const handlePrevious = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    console.log('[MusicTabIndicator] Previous clicked for tab:', tabId);
    onPrevious();
  }, [tabId, onPrevious]);

  const handleNext = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    console.log('[MusicTabIndicator] Next clicked for tab:', tabId);
    onNext();
  }, [tabId, onNext]);

  const handleToggle = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    console.log('[MusicTabIndicator] Toggle clicked for tab:', tabId);
    onToggle();
  }, [tabId, onToggle]);

  if (compact) {
    // Ultra compact mode - just animated bars
    return (
      <div className="music-tab-indicator-compact" onClick={handleToggle}>
        <SoundwaveVisualizer isPlaying={isPlaying} color={primaryColor} />
      </div>
    );
  }

  return (
    <div 
      className="music-tab-indicator"
      onClick={(e) => e.stopPropagation()}
      style={{ '--music-color': primaryColor } as React.CSSProperties}
    >
      {/* Soundwave Visualizer */}
      <SoundwaveVisualizer isPlaying={isPlaying} color={primaryColor} />

      {/* Skip Previous */}
      <button 
        className="music-tab-btn"
        onClick={handlePrevious}
        title="Previous"
        type="button"
      >
        <SkipBack size={8} />
      </button>

      {/* Play/Pause */}
      <button 
        className="music-tab-btn music-tab-btn-play"
        onClick={handleToggle}
        title={isPlaying ? 'Pause' : 'Play'}
        type="button"
      >
        {isPlaying ? <Pause size={8} /> : <Play size={8} fill="currentColor" />}
      </button>

      {/* Skip Next */}
      <button 
        className="music-tab-btn"
        onClick={handleNext}
        title="Next"
        type="button"
      >
        <SkipForward size={8} />
      </button>
    </div>
  );
});

MusicTabIndicator.displayName = 'MusicTabIndicator';

export default MusicTabIndicator;
