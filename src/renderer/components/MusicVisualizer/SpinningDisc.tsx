/**
 * SpinningDisc Component
 * Vinyl-style spinning disc with album artwork for the default page
 */

import React, { useEffect, useState, useRef } from 'react';
import './SpinningDisc.css';

interface ColorPalette {
  vibrant: string;
  darkVibrant: string;
  lightVibrant: string;
  muted: string;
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
}

interface SpinningDiscProps {
  artworkUrl?: string;
  colors?: ColorPalette;
  isPlaying?: boolean;
  track?: TrackInfo;
  playback?: PlaybackState;
  size?: number;
  showControls?: boolean;
  onPlayPause?: () => void;
  onNext?: () => void;
  onPrevious?: () => void;
}

export const SpinningDisc: React.FC<SpinningDiscProps> = ({
  artworkUrl,
  colors,
  isPlaying = false,
  track,
  playback,
  size = 200,
  showControls = true,
  onPlayPause,
  onNext,
  onPrevious
}) => {
  const [rotation, setRotation] = useState(0);
  const animationRef = useRef<number>();
  const lastTimeRef = useRef<number>(0);

  // RPM animation (33.33 RPM = 6 seconds per rotation)
  const rpm = 33.33;
  const degreesPerMs = (rpm * 360) / 60000;

  useEffect(() => {
    const playing = playback?.isPlaying ?? isPlaying;
    
    if (playing) {
      const animate = (timestamp: number) => {
        if (lastTimeRef.current) {
          const delta = timestamp - lastTimeRef.current;
          setRotation(prev => (prev + delta * degreesPerMs) % 360);
        }
        lastTimeRef.current = timestamp;
        animationRef.current = requestAnimationFrame(animate);
      };
      
      lastTimeRef.current = 0;
      animationRef.current = requestAnimationFrame(animate);
    }

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [isPlaying, playback?.isPlaying, degreesPerMs]);

  const playing = playback?.isPlaying ?? isPlaying;

  return (
    <div 
      className={`spinning-disc-container ${playing ? 'playing' : 'paused'}`}
      style={{
        '--disc-size': `${size}px`,
        '--vibrant': colors?.vibrant || '#6366f1',
        '--dark-vibrant': colors?.darkVibrant || '#4338ca',
        '--light-vibrant': colors?.lightVibrant || '#a5b4fc',
        '--muted': colors?.muted || '#64748b',
      } as React.CSSProperties}
    >
      {/* Glow effect */}
      <div className="disc-glow" />
      
      {/* Main disc */}
      <div 
        className="disc"
        style={{ transform: `rotate(${rotation}deg)` }}
      >
        {/* Vinyl grooves */}
        <div className="disc-vinyl">
          <div className="groove groove-1" />
          <div className="groove groove-2" />
          <div className="groove groove-3" />
          <div className="groove groove-4" />
          <div className="groove groove-5" />
        </div>

        {/* Album art in center */}
        <div className="disc-label">
          {artworkUrl ? (
            <img src={artworkUrl} alt={track?.album || 'Album'} />
          ) : (
            <div className="disc-label-default">
              <svg viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/>
              </svg>
            </div>
          )}
        </div>

        {/* Center hole */}
        <div className="disc-hole" />

        {/* Shine effect */}
        <div className="disc-shine" />
      </div>

      {/* Reflection */}
      <div className="disc-reflection" style={{ transform: `rotate(${rotation}deg)` }}>
        {artworkUrl && (
          <div className="disc-label">
            <img src={artworkUrl} alt="" />
          </div>
        )}
      </div>

      {/* Track info */}
      {track && (
        <div className="disc-track-info">
          <div className="disc-track-title">{track.title || 'No track playing'}</div>
          <div className="disc-track-artist">{track.artist || 'Unknown artist'}</div>
        </div>
      )}

      {/* Controls */}
      {showControls && (
        <div className="disc-controls">
          <button className="disc-control prev" onClick={onPrevious} title="Previous">
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/>
            </svg>
          </button>
          
          <button className="disc-control play-pause" onClick={onPlayPause} title={playing ? 'Pause' : 'Play'}>
            {playing ? (
              <svg viewBox="0 0 24 24" fill="currentColor">
                <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5v14l11-7z"/>
              </svg>
            )}
          </button>
          
          <button className="disc-control next" onClick={onNext} title="Next">
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/>
            </svg>
          </button>
        </div>
      )}

      {/* Status text */}
      <div className="disc-status">
        {playing ? 'Now Playing' : 'Paused'}
      </div>
    </div>
  );
};

export default SpinningDisc;

