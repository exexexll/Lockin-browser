/**
 * useMusicVisualizer Hook
 * Manages music visualization state and provides control functions
 */

import { useState, useEffect, useCallback, useRef } from 'react';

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

interface VibrancyState {
  isActive: boolean;
  sourceTabId: string | null;
  colors: ColorPalette | null;
  transitionDuration: number;
  mode: 'gradient' | 'solid' | 'animated';
}

type VisualizationType = 'waveform' | 'bars' | 'circular' | 'particles' | 'spectrum' | 'minimal';

interface UseMusicVisualizerReturn {
  // State
  musicTabs: MusicTabState[];
  activeTab: MusicTabState | null;
  vibrancy: VibrancyState;
  
  // Audio data (for the active tab)
  audioData: AudioData | null;
  
  // Controls
  play: (tabId?: string) => void;
  pause: (tabId?: string) => void;
  toggle: (tabId?: string) => void;
  next: (tabId?: string) => void;
  previous: (tabId?: string) => void;
  seek: (time: number, tabId?: string) => void;
  setVolume: (level: number, tabId?: string) => void;
  
  // Visualization
  setVisualization: (type: VisualizationType, tabId?: string) => void;
  toggleVibrancy: (tabId?: string) => void;
  
  // Utilities
  getTabById: (tabId: string) => MusicTabState | undefined;
  isPlaying: boolean;
  hasMusic: boolean;
}

export function useMusicVisualizer(): UseMusicVisualizerReturn {
  const [musicTabs, setMusicTabs] = useState<MusicTabState[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [audioData, setAudioData] = useState<AudioData | null>(null);
  const [vibrancy, setVibrancy] = useState<VibrancyState>({
    isActive: false,
    sourceTabId: null,
    colors: null,
    transitionDuration: 300,
    mode: 'gradient'
  });

  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;

  // Subscribe to events
  useEffect(() => {
    // State updates - BULLETPROOF artwork preservation
    // RULE: Once valid artwork is set, it can ONLY be replaced by another valid artwork URL
    const unsubStateUpdate = window.lockin?.onMusicStateUpdate?.((state: MusicTabState) => {
      setMusicTabs(prev => {
        const index = prev.findIndex(t => t.tabId === state.tabId);
        if (index >= 0) {
          const newTabs = [...prev];
          const existing = newTabs[index];
          
          // CRITICAL: NEVER clear existing valid artwork
          const newArtworkUrl = state.artwork?.url;
          const existingArtworkUrl = existing.artwork?.url;
          const hasValidNewArtwork = newArtworkUrl && newArtworkUrl.length > 10 && !newArtworkUrl.includes('data:');
          const hasValidExistingArtwork = existingArtworkUrl && existingArtworkUrl.length > 10;
          
          // ABSOLUTE RULE: Keep existing valid artwork unless new artwork is ALSO valid
          let finalArtwork = existing.artwork;
          if (hasValidNewArtwork) {
            // Only update if new artwork is valid
            finalArtwork = state.artwork;
          } else if (!hasValidExistingArtwork && state.artwork) {
            // Only use new artwork if we have NOTHING
            finalArtwork = state.artwork;
          }
          // Otherwise: KEEP EXISTING (even if new is empty)
          
          // TRUST the incoming playback state from main process
          // The main process has debounce logic to avoid false pause notifications
          // We should NOT ignore pause updates just because we think it's playing
          const finalPlayback = state.playback;
          
          newTabs[index] = { ...state, artwork: finalArtwork, playback: finalPlayback };
          return newTabs;
        }
        // New tab - add it
        return [...prev, state];
      });

      // Auto-set active tab if playing, or if no active tab exists
      if (state.playback.isPlaying || !activeTabIdRef.current) {
        setActiveTabId(state.tabId);
      }
    });

    // Audio data - DISABLED for CPU optimization
    // The main process no longer sends audio data events
    // Visualizer now uses CSS animations instead
    const unsubAudioData: (() => void) | undefined = undefined;

    // Track changes - preserve existing artwork when track changes
    const unsubTrack = window.lockin?.onMusicTrackChanged?.((data: { tabId: string; track: TrackInfo }) => {
      setMusicTabs(prev => prev.map(t => {
        if (t.tabId !== data.tabId) return t;
        // IMPORTANT: Keep existing artwork - new artwork will come via onMusicArtworkChanged
        return { ...t, track: data.track };
      }));
    });

    // Playback changes
    const unsubPlayback = window.lockin?.onMusicPlaybackChanged?.((data: { tabId: string; playback: PlaybackState }) => {
      setMusicTabs(prev => prev.map(t => 
        t.tabId === data.tabId ? { ...t, playback: data.playback } : t
      ));

      // Update active tab when playback starts
      if (data.playback.isPlaying) {
        setActiveTabId(data.tabId);
      }
    });

    // Artwork changes - always update when we receive new artwork
    // This is the CRITICAL path for artwork - must never fail
    const unsubArtwork = window.lockin?.onMusicArtworkChanged?.((data: { tabId: string; artwork: any }) => {
      const artworkUrl = data.artwork?.url;
      
      console.log('[useMusicVisualizer] onMusicArtworkChanged:', {
        tabId: data.tabId?.slice(0, 8),
        artworkUrl: artworkUrl?.slice(0, 60),
        hasColors: !!data.artwork?.colors?.vibrant
      });
      
      // STRICT validation - only accept valid artwork URLs
      if (!artworkUrl || artworkUrl.length < 10) {
        console.log('[useMusicVisualizer] Ignoring empty artwork');
        return; // Silently ignore empty artwork
      }
      
      setMusicTabs(prev => {
        const newTabs = prev.map(t => {
          if (t.tabId !== data.tabId) return t;
          // MERGE colors: use new colors if available, else keep existing
          const mergedColors = (data.artwork?.colors?.vibrant && data.artwork.colors.vibrant !== '#6366f1')
            ? data.artwork.colors
            : t.artwork?.colors;
          return { 
            ...t, 
            artwork: { 
              url: artworkUrl, 
              colors: mergedColors || data.artwork?.colors 
            } 
          };
        });
        console.log('[useMusicVisualizer] Updated musicTabs with artwork');
        return newTabs;
      });
    });

    // Tab removed
    const unsubRemoved = window.lockin?.onMusicTabRemoved?.((data: { tabId: string }) => {
      setMusicTabs(prev => {
        const remaining = prev.filter(t => t.tabId !== data.tabId);
        
        // If the removed tab was active, auto-select another tab
        if (activeTabIdRef.current === data.tabId) {
          // Find a playing tab, or use first remaining tab
          const nextActive = remaining.find(t => t.playback.isPlaying) || remaining[0];
          setActiveTabId(nextActive?.tabId || null);
          if (!nextActive) {
            setAudioData(null);
          }
        }
        
        return remaining;
      });
    });

    // Vibrancy changes
    const unsubVibrancy = window.lockin?.onMusicVibrancyChanged?.((state: VibrancyState) => {
      setVibrancy(state);
    });

    // Fetch initial state - ALWAYS preserve existing artwork, but TRUST playback from main process
    window.lockin?.getAllMusicTabs?.().then((tabs: MusicTabState[]) => {
      if (tabs && tabs.length > 0) {
        setMusicTabs(prev => {
          // Create a map of existing tabs for quick lookup
          const existingMap = new Map(prev.map(t => [t.tabId, t]));
          
          // Merge: for each incoming tab, preserve existing artwork but TRUST playback state
          const merged = tabs.map(newTab => {
            const existing = existingMap.get(newTab.tabId);
            if (existing) {
              const hasValidNewArtwork = newTab.artwork?.url && newTab.artwork.url.length > 10;
              const hasValidExistingArtwork = existing.artwork?.url && existing.artwork.url.length > 10;
              
              // ALWAYS prefer existing valid artwork
              const finalArtwork = hasValidExistingArtwork 
                ? existing.artwork 
                : (hasValidNewArtwork ? newTab.artwork : existing.artwork);
              
              // TRUST the playback state from main process - it's the source of truth
              // The main process has debounce logic to handle transient states
              const finalPlayback = newTab.playback;
              
              return { ...newTab, artwork: finalArtwork, playback: finalPlayback };
            }
            return newTab;
          });
          
          // Also keep any tabs that exist in prev but not in tabs (shouldn't happen, but defensive)
          const newTabIds = new Set(tabs.map(t => t.tabId));
          const orphanedTabs = prev.filter(t => !newTabIds.has(t.tabId));
          
          return [...merged, ...orphanedTabs];
        });
        
        // Set active tab to the first playing tab, or first tab if none playing
        const playing = tabs.find(t => t.playback.isPlaying);
        if (playing) {
          setActiveTabId(playing.tabId);
        } else if (tabs.length > 0 && !activeTabIdRef.current) {
          setActiveTabId(tabs[0].tabId);
        }
      }
    });

    window.lockin?.getMusicVibrancy?.().then((state: VibrancyState) => {
      if (state) setVibrancy(state);
    });

    return () => {
      unsubStateUpdate?.();
      // unsubAudioData is disabled for CPU optimization
      unsubTrack?.();
      unsubPlayback?.();
      unsubArtwork?.();
      unsubRemoved?.();
      unsubVibrancy?.();
    };
  }, []);

  // Get active tab
  const activeTab = activeTabId 
    ? musicTabs.find(t => t.tabId === activeTabId) || null 
    : null;

  // Helper to optimistically update playback state locally for instant UI feedback
  const optimisticPlaybackUpdate = useCallback((tabId: string, isPlaying: boolean) => {
    setMusicTabs(prev => prev.map(t => {
      if (t.tabId !== tabId) return t;
      return {
        ...t,
        playback: {
          ...t.playback,
          isPlaying,
          isPaused: !isPlaying
        }
      };
    }));
  }, []);

  // Control functions - update UI immediately, then send command
  const play = useCallback((tabId?: string) => {
    const id = tabId ?? activeTabId;
    if (id) {
      optimisticPlaybackUpdate(id, true); // Instant UI update
      window.lockin?.musicPlay?.(id);
    }
  }, [activeTabId, optimisticPlaybackUpdate]);

  const pause = useCallback((tabId?: string) => {
    const id = tabId ?? activeTabId;
    if (id) {
      optimisticPlaybackUpdate(id, false); // Instant UI update
      window.lockin?.musicPause?.(id);
    }
  }, [activeTabId, optimisticPlaybackUpdate]);

  const toggle = useCallback((tabId?: string) => {
    const id = tabId ?? activeTabId;
    if (id) {
      // Find current state and flip it
      const tab = musicTabs.find(t => t.tabId === id);
      const newIsPlaying = !(tab?.playback?.isPlaying ?? false);
      optimisticPlaybackUpdate(id, newIsPlaying); // Instant UI update
      window.lockin?.musicToggle?.(id);
    }
  }, [activeTabId, musicTabs, optimisticPlaybackUpdate]);

  const next = useCallback((tabId?: string) => {
    const id = tabId ?? activeTabId;
    if (id) window.lockin?.musicNext?.(id);
  }, [activeTabId]);

  const previous = useCallback((tabId?: string) => {
    const id = tabId ?? activeTabId;
    if (id) window.lockin?.musicPrevious?.(id);
  }, [activeTabId]);

  const seek = useCallback((time: number, tabId?: string) => {
    const id = tabId ?? activeTabId;
    if (id) window.lockin?.musicSeek?.(id, time);
  }, [activeTabId]);

  const setVolume = useCallback((level: number, tabId?: string) => {
    const id = tabId ?? activeTabId;
    if (id) window.lockin?.musicVolume?.(id, level);
  }, [activeTabId]);

  const setVisualization = useCallback((type: VisualizationType, tabId?: string) => {
    const id = tabId ?? activeTabId;
    if (id) window.lockin?.setMusicVisualization?.(id, type);
  }, [activeTabId]);

  const toggleVibrancy = useCallback((tabId?: string) => {
    const id = tabId ?? activeTabId;
    if (id) window.lockin?.toggleMusicVibrancy?.(id);
  }, [activeTabId]);

  const getTabById = useCallback((tabId: string) => {
    return musicTabs.find(t => t.tabId === tabId);
  }, [musicTabs]);

  return {
    musicTabs,
    activeTab,
    vibrancy,
    audioData,
    play,
    pause,
    toggle,
    next,
    previous,
    seek,
    setVolume,
    setVisualization,
    toggleVibrancy,
    getTabById,
    isPlaying: activeTab?.playback?.isPlaying ?? false,
    hasMusic: musicTabs.length > 0
  };
}

export default useMusicVisualizer;

