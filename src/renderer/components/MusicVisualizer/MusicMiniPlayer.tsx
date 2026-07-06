/**
 * MusicMiniPlayer Component
 * A floating mini player that appears when music is playing
 * Shows current track, controls, and can expand to show visualizer
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Play, Pause, SkipBack, SkipForward, ChevronUp, ChevronDown, Sparkles, X } from 'lucide-react';
import './MusicMiniPlayer.css';

interface AudioData {
  bands: {
    subBass: number;
    bass: number;
    lowMid: number;
    mid: number;
    highMid: number;
    treble: number;
    air: number;
  };
  volume: number;
  isPeak: boolean;
}

interface TrackInfo {
  title: string;
  artist: string;
  album: string;
  duration: number;
  currentTime: number;
}

interface PlaybackState {
  isPlaying: boolean;
  isPaused: boolean;
  volume: number;
}

interface ColorPalette {
  vibrant: string;
  darkVibrant: string;
  lightVibrant: string;
  muted: string;
  darkMuted: string;
  lightMuted: string;
  gradient: string;
  radialGradient: string;
  vibrantRgb: [number, number, number];
  darkVibrantRgb: [number, number, number];
  dominant: string;
  textColor: string;
}

interface MusicTabState {
  tabId: string;
  platform: string;
  playback: PlaybackState;
  track: TrackInfo;
  artwork: {
    url: string;
    colors: ColorPalette;
  };
  audioData: AudioData;
  isVibrancyActive: boolean;
  visualizationType: string;
}

interface MusicMiniPlayerProps {
  musicTab: MusicTabState | null;
  audioData: AudioData | null;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onVibrancyToggle: () => void;
  vibrancyActive: boolean;
}

// Format time as MM:SS
const formatTime = (seconds: number): string => {
  if (!seconds || !isFinite(seconds)) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

const MusicMiniPlayer: React.FC<MusicMiniPlayerProps> = ({
  musicTab,
  audioData,
  isPlaying,
  onTogglePlay,
  onNext,
  onPrevious,
  onVibrancyToggle,
  vibrancyActive
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number>();

  // Extract colors from music tab
  const colors = musicTab?.artwork?.colors;
  const primaryColor = colors?.vibrant || '#6366f1';
  const secondaryColor = colors?.darkVibrant || '#4338ca';

  // Draw visualizer
  const drawVisualizer = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !audioData) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);

    // Draw bars based on frequency bands
    const bands = Object.values(audioData.bands);
    const barWidth = width / bands.length - 2;
    
    bands.forEach((value, i) => {
      const barHeight = (value / 255) * height * 0.8;
      const x = i * (barWidth + 2);
      const y = height - barHeight;

      // Gradient from primary to secondary color
      const gradient = ctx.createLinearGradient(x, y, x, height);
      gradient.addColorStop(0, primaryColor);
      gradient.addColorStop(1, secondaryColor);

      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.roundRect(x, y, barWidth, barHeight, 2);
      ctx.fill();
    });

    animationRef.current = requestAnimationFrame(drawVisualizer);
  }, [audioData, primaryColor, secondaryColor]);

  // Start/stop animation based on expanded state
  useEffect(() => {
    if (isExpanded && audioData) {
      drawVisualizer();
    } else if (animationRef.current) {
      cancelAnimationFrame(animationRef.current);
    }

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [isExpanded, audioData, drawVisualizer]);

  if (!musicTab || isMinimized) {
    // Show only a small pill when minimized
    return isMinimized ? (
      <button
        onClick={() => setIsMinimized(false)}
        className="music-mini-player-pill"
        style={{ 
          background: `linear-gradient(135deg, ${primaryColor}20, ${secondaryColor}40)`,
          borderColor: `${primaryColor}50`
        }}
      >
        <div className="music-mini-player-pill-icon">
          {isPlaying ? (
            <div className="music-mini-player-eq">
              <span style={{ background: primaryColor }} />
              <span style={{ background: primaryColor }} />
              <span style={{ background: primaryColor }} />
            </div>
          ) : (
            <Play size={14} fill={primaryColor} color={primaryColor} />
          )}
        </div>
      </button>
    ) : null;
  }

  const track = musicTab.track;
  const progress = track.duration > 0 ? (track.currentTime / track.duration) * 100 : 0;

  return (
    <div 
      className={`music-mini-player ${isExpanded ? 'expanded' : ''}`}
      style={{
        background: `linear-gradient(135deg, ${secondaryColor}95, ${primaryColor}80)`,
        borderColor: `${primaryColor}60`,
        '--primary-color': primaryColor,
        '--secondary-color': secondaryColor,
      } as React.CSSProperties}
    >
      {/* Close / Minimize Button */}
      <button 
        className="music-mini-player-close"
        onClick={() => setIsMinimized(true)}
        title="Minimize"
      >
        <X size={14} />
      </button>

      {/* Album Art */}
      <div className="music-mini-player-art">
        {musicTab.artwork?.url ? (
          <img 
            src={musicTab.artwork.url} 
            alt={track.album || 'Album Art'} 
            className={isPlaying ? 'spinning' : ''}
          />
        ) : (
          <div className="music-mini-player-art-placeholder">
            <Sparkles size={20} color={primaryColor} />
          </div>
        )}
      </div>

      {/* Track Info */}
      <div className="music-mini-player-info">
        <div className="music-mini-player-title" title={track.title}>
          {track.title || 'Unknown Track'}
        </div>
        <div className="music-mini-player-artist" title={track.artist}>
          {track.artist || 'Unknown Artist'}
        </div>
      </div>

      {/* Controls */}
      <div className="music-mini-player-controls">
        <button onClick={onPrevious} className="music-control-btn" title="Previous">
          <SkipBack size={16} />
        </button>
        <button onClick={onTogglePlay} className="music-control-btn play" title={isPlaying ? 'Pause' : 'Play'}>
          {isPlaying ? <Pause size={18} /> : <Play size={18} fill="currentColor" />}
        </button>
        <button onClick={onNext} className="music-control-btn" title="Next">
          <SkipForward size={16} />
        </button>
      </div>

      {/* Progress Bar */}
      <div className="music-mini-player-progress">
        <div 
          className="music-mini-player-progress-fill"
          style={{ 
            width: `${progress}%`,
            background: `linear-gradient(90deg, ${primaryColor}, ${colors?.lightVibrant || '#a5b4fc'})`
          }}
        />
      </div>

      {/* Time */}
      <div className="music-mini-player-time">
        {formatTime(track.currentTime)} / {formatTime(track.duration)}
      </div>

      {/* Vibrancy Toggle */}
      <button 
        onClick={onVibrancyToggle}
        className={`music-vibrancy-btn ${vibrancyActive ? 'active' : ''}`}
        title={vibrancyActive ? 'Disable Vibrancy' : 'Enable Vibrancy (Double-click for full effect)'}
        style={{
          background: vibrancyActive ? `${primaryColor}40` : 'transparent',
          borderColor: primaryColor
        }}
      >
        <Sparkles size={14} color={vibrancyActive ? primaryColor : '#ffffff80'} />
      </button>

      {/* Expand/Collapse Toggle */}
      <button 
        onClick={() => setIsExpanded(!isExpanded)}
        className="music-expand-btn"
        title={isExpanded ? 'Collapse' : 'Show Visualizer'}
      >
        {isExpanded ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
      </button>

      {/* Expanded Visualizer */}
      {isExpanded && (
        <div className="music-mini-player-visualizer">
          <canvas 
            ref={canvasRef}
            width={200}
            height={60}
            className="music-visualizer-canvas"
          />
        </div>
      )}
    </div>
  );
};

export default MusicMiniPlayer;

