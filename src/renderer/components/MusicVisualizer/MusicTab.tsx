/**
 * MusicTab Component
 * Displays music visualizer in a tab with waveform animation
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import './MusicTab.css';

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
}

interface ColorPalette {
  vibrant: string;
  darkVibrant: string;
  lightVibrant: string;
  gradient: string;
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

interface MusicTabProps {
  tabId: string;
  initialState?: MusicTabState;
  isActive?: boolean;
  onVibrancyToggle?: (tabId: string) => void;
  compact?: boolean;
}

// Format time as MM:SS
const formatTime = (seconds: number): string => {
  if (!seconds || !isFinite(seconds)) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

export const MusicTab: React.FC<MusicTabProps> = ({
  tabId,
  initialState,
  isActive = false,
  onVibrancyToggle,
  compact = false
}) => {
  const [state, setState] = useState<MusicTabState | null>(initialState || null);
  const [audioData, setAudioData] = useState<AudioData | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number>();

  // Subscribe to state updates
  useEffect(() => {
    const unsubStateUpdate = window.lockin?.onMusicStateUpdate?.((newState: MusicTabState) => {
      if (newState.tabId === tabId) {
        setState(newState);
      }
    });

    const unsubAudioData = window.lockin?.onMusicAudioData?.((data: { tabId: string; audioData: AudioData }) => {
      if (data.tabId === tabId) {
        setAudioData(data.audioData);
      }
    });

    const unsubTrack = window.lockin?.onMusicTrackChanged?.((data: { tabId: string; track: TrackInfo }) => {
      if (data.tabId === tabId) {
        setState(prev => prev ? { ...prev, track: data.track } : null);
      }
    });

    const unsubPlayback = window.lockin?.onMusicPlaybackChanged?.((data: { tabId: string; playback: PlaybackState }) => {
      if (data.tabId === tabId) {
        setState(prev => prev ? { ...prev, playback: data.playback } : null);
      }
    });

    const unsubArtwork = window.lockin?.onMusicArtworkChanged?.((data: { tabId: string; artwork: any }) => {
      if (data.tabId === tabId) {
        setState(prev => prev ? { ...prev, artwork: data.artwork } : null);
      }
    });

    // Fetch initial state
    window.lockin?.getMusicState?.(tabId).then((s: MusicTabState) => {
      if (s) setState(s);
    });

    return () => {
      unsubStateUpdate?.();
      unsubAudioData?.();
      unsubTrack?.();
      unsubPlayback?.();
      unsubArtwork?.();
    };
  }, [tabId]);

  // Draw waveform visualization
  const drawVisualization = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !audioData) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = canvas;
    const colors = state?.artwork?.colors;

    // Clear canvas
    ctx.clearRect(0, 0, width, height);

    // Draw based on visualization type
    const bands = [
      audioData.bands.subBass,
      audioData.bands.bass,
      audioData.bands.lowMid,
      audioData.bands.mid,
      audioData.bands.highMid,
      audioData.bands.treble,
      audioData.bands.air
    ];

    const type = state?.visualizationType || 'waveform';

    if (type === 'waveform') {
      // Draw waveform bars
      const barWidth = width / bands.length - 4;
      const maxHeight = height * 0.8;

      bands.forEach((value, i) => {
        const barHeight = value * maxHeight;
        const x = i * (barWidth + 4) + 2;
        const y = (height - barHeight) / 2;

        // Gradient based on album colors
        const gradient = ctx.createLinearGradient(x, y, x, y + barHeight);
        gradient.addColorStop(0, colors?.lightVibrant || '#a5b4fc');
        gradient.addColorStop(0.5, colors?.vibrant || '#6366f1');
        gradient.addColorStop(1, colors?.darkVibrant || '#4338ca');

        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, 4);
        ctx.fill();

        // Reflection
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = colors?.darkVibrant || '#4338ca';
        ctx.beginPath();
        ctx.roundRect(x, y + barHeight + 2, barWidth, barHeight * 0.3, 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      });
    } else if (type === 'bars') {
      // Vertical bars with more segments
      const segments = 20;
      const barWidth = width / segments - 2;
      const maxHeight = height * 0.9;

      for (let i = 0; i < segments; i++) {
        const bandIndex = Math.floor(i / (segments / bands.length));
        const value = bands[Math.min(bandIndex, bands.length - 1)] || 0;
        const barHeight = value * maxHeight;
        const x = i * (barWidth + 2) + 1;
        const y = height - barHeight;

        const gradient = ctx.createLinearGradient(x, y, x, height);
        gradient.addColorStop(0, colors?.vibrant || '#6366f1');
        gradient.addColorStop(1, colors?.darkVibrant || '#4338ca');

        ctx.fillStyle = gradient;
        ctx.fillRect(x, y, barWidth, barHeight);
      }
    } else if (type === 'circular') {
      // Circular visualization
      const centerX = width / 2;
      const centerY = height / 2;
      const radius = Math.min(width, height) * 0.35;
      const segments = bands.length * 4;

      ctx.beginPath();
      for (let i = 0; i < segments; i++) {
        const bandIndex = Math.floor(i / 4) % bands.length;
        const value = bands[bandIndex] || 0;
        const angle = (i / segments) * Math.PI * 2 - Math.PI / 2;
        const r = radius + value * radius * 0.6;
        const x = centerX + Math.cos(angle) * r;
        const y = centerY + Math.sin(angle) * r;

        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();

      const gradient = ctx.createRadialGradient(centerX, centerY, radius * 0.5, centerX, centerY, radius * 1.5);
      gradient.addColorStop(0, colors?.lightVibrant || '#a5b4fc');
      gradient.addColorStop(0.5, colors?.vibrant || '#6366f1');
      gradient.addColorStop(1, colors?.darkVibrant || '#4338ca');

      ctx.fillStyle = gradient;
      ctx.fill();

      // Inner circle
      ctx.beginPath();
      ctx.arc(centerX, centerY, radius * 0.4, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fill();
    }
  }, [audioData, state]);

  // Animation loop
  useEffect(() => {
    const animate = () => {
      drawVisualization();
      animationRef.current = requestAnimationFrame(animate);
    };

    if (state?.playback?.isPlaying) {
      animate();
    }

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [state?.playback?.isPlaying, drawVisualization]);

  // Playback controls
  const handlePlayPause = () => {
    window.lockin?.musicToggle?.(tabId);
  };

  const handleNext = () => {
    window.lockin?.musicNext?.(tabId);
  };

  const handlePrevious = () => {
    window.lockin?.musicPrevious?.(tabId);
  };

  const handleDoubleClick = () => {
    onVibrancyToggle?.(tabId);
  };

  if (!state) {
    return null;
  }

  const { track, playback, artwork, platform } = state;
  const colors = artwork?.colors;

  return (
    <div 
      className={`music-tab ${compact ? 'compact' : ''} ${isActive ? 'active' : ''} ${playback?.isPlaying ? 'playing' : ''}`}
      style={{
        '--vibrant': colors?.vibrant || '#6366f1',
        '--dark-vibrant': colors?.darkVibrant || '#4338ca',
        '--light-vibrant': colors?.lightVibrant || '#a5b4fc',
      } as React.CSSProperties}
      onDoubleClick={handleDoubleClick}
    >
      {/* Background gradient */}
      <div 
        className="music-tab-bg"
        style={{ background: colors?.gradient || 'linear-gradient(135deg, #4338ca, #6366f1)' }}
      />

      {/* Album artwork */}
      {artwork?.url && (
        <div className="music-tab-artwork">
          <img src={artwork.url} alt={track?.album || 'Album art'} />
        </div>
      )}

      {/* Visualization canvas */}
      <canvas
        ref={canvasRef}
        className="music-tab-canvas"
        width={compact ? 100 : 200}
        height={compact ? 30 : 60}
      />

      {/* Track info */}
      {!compact && (
        <div className="music-tab-info">
          <div className="music-tab-title">{track?.title || 'Unknown Track'}</div>
          <div className="music-tab-artist">{track?.artist || 'Unknown Artist'}</div>
        </div>
      )}

      {/* Controls */}
      <div className="music-tab-controls">
        <button className="music-control prev" onClick={handlePrevious} title="Previous">
          <svg viewBox="0 0 24 24" fill="currentColor">
            <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/>
          </svg>
        </button>
        
        <button className="music-control play-pause" onClick={handlePlayPause} title={playback?.isPlaying ? 'Pause' : 'Play'}>
          {playback?.isPlaying ? (
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5v14l11-7z"/>
            </svg>
          )}
        </button>
        
        <button className="music-control next" onClick={handleNext} title="Next">
          <svg viewBox="0 0 24 24" fill="currentColor">
            <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/>
          </svg>
        </button>
      </div>

      {/* Progress */}
      {!compact && track && (
        <div className="music-tab-progress">
          <span className="time current">{formatTime(track.currentTime)}</span>
          <div className="progress-bar">
            <div 
              className="progress-fill"
              style={{ 
                width: track.duration > 0 
                  ? `${(track.currentTime / track.duration) * 100}%` 
                  : '0%'
              }}
            />
          </div>
          <span className="time duration">{formatTime(track.duration)}</span>
        </div>
      )}

      {/* Platform badge */}
      <div className="music-tab-platform">{platform?.replace('-', ' ')}</div>

      {/* Vibrancy indicator */}
      {state.isVibrancyActive && (
        <div className="vibrancy-indicator">
          <svg viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 3v18M3 12h18M5.64 5.64l12.73 12.73M18.36 5.64L5.64 18.36"/>
          </svg>
        </div>
      )}
    </div>
  );
};

export default MusicTab;

