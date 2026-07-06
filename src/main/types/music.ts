/**
 * Music Visualizer Shared Types
 * Cross-platform music detection, visualization, and browser theming
 */

// ============================================================================
// Platform Types
// ============================================================================

export type MusicPlatform =
  | 'youtube-music'
  | 'spotify'
  | 'soundcloud'
  | 'apple-music'
  | 'amazon-music'
  | 'tidal'
  | 'deezer'
  | 'pandora'
  | 'youtube'
  | 'bandcamp'
  | 'mixcloud'
  | 'unknown';

export interface PlatformConfig {
  name: string;
  urlPattern: RegExp;
  supportsAudioAccess: boolean;
  supportsMediaSession: boolean;
  selectors: PlatformSelectors;
}

export interface PlatformSelectors {
  mediaElement: string | null;
  playButton: string;
  nextButton: string;
  prevButton: string;
  albumArt: string;
  title: string;
  artist: string;
  album?: string;
  progressBar?: string;
  volumeSlider?: string;
  duration?: string;
  currentTime?: string;
}

// ============================================================================
// Track & Playback Types
// ============================================================================

export interface TrackInfo {
  title: string;
  artist: string;
  album: string;
  duration: number;        // seconds
  currentTime: number;     // seconds
  isLive: boolean;
}

export interface PlaybackState {
  isPlaying: boolean;
  isPaused: boolean;
  isBuffering?: boolean;
  isMuted: boolean;
  volume: number;          // 0-1
  playbackRate?: number;   // 1 = normal
  shuffle?: boolean;
  repeat?: 'none' | 'one' | 'all';
  // Track position (seconds)
  position?: number;
  duration?: number;
  // Legacy aliases
  repeatMode?: 'off' | 'one' | 'all';
  shuffleEnabled?: boolean;
}

// ============================================================================
// Audio Analysis Types
// ============================================================================

export interface AudioData {
  // Raw frequency data (0-255 for each of 1024 bins)
  frequencyData: Uint8Array;
  // Time domain waveform data
  timeDomainData: Uint8Array;
  // Processed band levels (0-1)
  bands: FrequencyBands;
  // Overall volume (0-1)
  volume: number;
  // Peak detection
  isPeak: boolean;
  // BPM estimation (if available)
  bpm?: number;
}

export interface FrequencyBands {
  subBass: number;     // 20-60 Hz - rumble, sub kicks
  bass: number;        // 60-250 Hz - bass, kick drums
  lowMid: number;      // 250-500 Hz - low vocals, warmth
  mid: number;         // 500-2000 Hz - vocals, guitars
  highMid: number;     // 2000-4000 Hz - clarity, presence
  treble: number;      // 4000-8000 Hz - brilliance
  air: number;         // 8000-20000 Hz - sparkle, air
}

export interface AudioAnalyzerConfig {
  fftSize: 256 | 512 | 1024 | 2048 | 4096 | 8192;
  smoothingTimeConstant: number;  // 0-1, higher = smoother
  minDecibels: number;            // typically -90
  maxDecibels: number;            // typically -10
}

// ============================================================================
// Color Types
// ============================================================================

export interface ColorPalette {
  // Primary colors
  vibrant: string;
  darkVibrant: string;
  lightVibrant: string;
  // Muted colors
  muted: string;
  darkMuted: string;
  lightMuted: string;
  // Computed gradients
  gradient: string;
  radialGradient: string;
  // RGB values for animations
  vibrantRgb: [number, number, number];
  darkVibrantRgb: [number, number, number];
  // Dominant color
  dominant: string;
  // Contrast text color
  textColor: string;
}

export interface ArtworkInfo {
  url: string;
  base64?: string;        // For CORS handling
  width?: number;
  height?: number;
  colors: ColorPalette;
}

// ============================================================================
// Music State Types
// ============================================================================

export interface MusicState {
  // Identification
  tabId: string;
  platform: MusicPlatform;
  
  // Playback
  playback: PlaybackState;
  track: TrackInfo;
  
  // Visual
  artwork: ArtworkInfo;
  
  // Audio analysis (may be simulated for EME platforms)
  audioData: AudioData;
  audioAccessLevel: 'full' | 'simulated' | 'none';
  
  // Timestamps
  lastUpdated: number;
  startedAt: number;
}

export interface MusicTabState extends MusicState {
  // Tab-specific UI state
  isVisualizerExpanded: boolean;
  isVibrancyActive: boolean;
  visualizationType: VisualizationType;
  // Desktop media source flag (Spotify/Apple Music desktop apps)
  isDesktopSource?: boolean;
}

// ============================================================================
// Visualization Types
// ============================================================================

export type VisualizationType = 
  | 'waveform'
  | 'bars'
  | 'circular'
  | 'particles'
  | 'spectrum'
  | 'minimal';

export interface VisualizerConfig {
  type: VisualizationType;
  // Rendering
  fps: 30 | 60;
  quality: 'low' | 'medium' | 'high';
  // Colors
  useAlbumColors: boolean;
  fallbackColor: string;
  // Animation
  smoothing: number;       // 0-1
  reactivity: number;      // 0-1, how much it reacts to audio
  // Size
  height: number;          // pixels
  responsive: boolean;
}

// ============================================================================
// Vibrancy Types
// ============================================================================

export interface VibrancyState {
  isActive: boolean;
  sourceTabId: string | null;
  colors: ColorPalette | null;
  transitionDuration: number;  // ms
  mode: 'gradient' | 'solid' | 'animated';
}

export interface VibrancyConfig {
  enabled: boolean;
  doubleClickToActivate: boolean;
  transitionDuration: number;
  applyToTitleBar: boolean;
  applyToSidebar: boolean;
  applyToToolbar: boolean;
  intensity: number;         // 0-1
}

// ============================================================================
// Spinning Disc Types
// ============================================================================

export interface SpinningDiscState {
  isSpinning: boolean;
  rotationAngle: number;
  rpm: number;               // Rotations per minute
  artwork: ArtworkInfo | null;
}

export interface SpinningDiscConfig {
  enabled: boolean;
  size: number;              // pixels
  showGrooves: boolean;
  showReflection: boolean;
  baseRpm: number;
  reactToAudio: boolean;
}

// ============================================================================
// IPC Message Types
// ============================================================================

export interface MusicIPCMessages {
  // From content script to main
  'music:state-changed': MusicState;
  'music:audio-data': AudioData;
  'music:artwork-changed': ArtworkInfo;
  'music:track-changed': TrackInfo;
  'music:playback-changed': PlaybackState;
  
  // From main to renderer
  'music:state-update': MusicState;
  'music:colors-extracted': ColorPalette;
  'music:vibrancy-changed': VibrancyState;
  
  // Commands (renderer to main)
  'music:control': MusicControlCommand;
  'music:toggle-vibrancy': { tabId: string };
  'music:set-visualization': { tabId: string; type: VisualizationType };
}

export type MusicControlCommand = 
  | { action: 'play'; tabId: string }
  | { action: 'pause'; tabId: string }
  | { action: 'toggle'; tabId: string }
  | { action: 'next'; tabId: string }
  | { action: 'previous'; tabId: string }
  | { action: 'seek'; tabId: string; time: number }
  | { action: 'volume'; tabId: string; level: number };

// ============================================================================
// Settings Types
// ============================================================================

export interface MusicVisualizerSettings {
  enabled: boolean;
  
  // Visualization
  visualizer: VisualizerConfig;
  
  // Vibrancy
  vibrancy: VibrancyConfig;
  
  // Spinning disc
  disc: SpinningDiscConfig;
  
  // Platform toggles
  platforms: {
    [K in MusicPlatform]: boolean;
  };
  
  // Performance
  performanceMode: 'high' | 'balanced' | 'low';
  reduceMotion: boolean;
  
  // Behavior
  showControlsInTab: boolean;
  autoDetect: boolean;
  priorityTab: 'newest' | 'loudest' | 'manual';
}

// ============================================================================
// Event Types
// ============================================================================

export type MusicEvent =
  | { type: 'play'; tabId: string }
  | { type: 'pause'; tabId: string }
  | { type: 'stop'; tabId: string }
  | { type: 'next'; tabId: string }
  | { type: 'previous'; tabId: string }
  | { type: 'seek'; tabId: string; time: number }
  | { type: 'volume'; tabId: string; level: number }
  | { type: 'track-change'; tabId: string; track: TrackInfo }
  | { type: 'artwork-change'; tabId: string; artwork: ArtworkInfo }
  | { type: 'error'; tabId: string; error: string };

// ============================================================================
// Default Values
// ============================================================================

export const DEFAULT_COLOR_PALETTE: ColorPalette = {
  vibrant: '#6366f1',
  darkVibrant: '#4338ca',
  lightVibrant: '#a5b4fc',
  muted: '#64748b',
  darkMuted: '#334155',
  lightMuted: '#94a3b8',
  gradient: 'linear-gradient(135deg, #4338ca 0%, #6366f1 50%, #334155 100%)',
  radialGradient: 'radial-gradient(circle, #6366f1 0%, #4338ca 50%, #334155 100%)',
  vibrantRgb: [99, 102, 241],
  darkVibrantRgb: [67, 56, 202],
  dominant: '#6366f1',
  textColor: '#ffffff'
};

// Factory function to create fresh AudioData with new Uint8Array instances
export function createDefaultAudioData(): AudioData {
  return {
    frequencyData: new Uint8Array(1024),
    timeDomainData: new Uint8Array(1024).fill(128),
    bands: {
      subBass: 0,
      bass: 0,
      lowMid: 0,
      mid: 0,
      highMid: 0,
      treble: 0,
      air: 0
    },
    volume: 0,
    isPeak: false
  };
}

// Backwards compatibility - use factory for new instances
export const DEFAULT_AUDIO_DATA: AudioData = createDefaultAudioData();

export const DEFAULT_TRACK_INFO: TrackInfo = {
  title: 'Unknown Track',
  artist: 'Unknown Artist',
  album: 'Unknown Album',
  duration: 0,
  currentTime: 0,
  isLive: false
};

export const DEFAULT_PLAYBACK_STATE: PlaybackState = {
  isPlaying: false,
  isPaused: true,
  isBuffering: false,
  isMuted: false,
  volume: 1,
  playbackRate: 1,
  shuffle: false,
  repeat: 'none'
};

export const DEFAULT_VISUALIZER_SETTINGS: MusicVisualizerSettings = {
  enabled: true,
  visualizer: {
    type: 'waveform',
    fps: 60,
    quality: 'high',
    useAlbumColors: true,
    fallbackColor: '#6366f1',
    smoothing: 0.8,
    reactivity: 0.7,
    height: 40,
    responsive: true
  },
  vibrancy: {
    enabled: true,
    doubleClickToActivate: true,
    transitionDuration: 300,
    applyToTitleBar: true,
    applyToSidebar: true,
    applyToToolbar: true,
    intensity: 0.8
  },
  disc: {
    enabled: true,
    size: 120,
    showGrooves: true,
    showReflection: true,
    baseRpm: 33.33,
    reactToAudio: true
  },
  platforms: {
    'youtube-music': true,
    'spotify': true,
    'soundcloud': true,
    'apple-music': true,
    'amazon-music': true,
    'tidal': true,
    'deezer': true,
    'pandora': true,
    'youtube': true,
    'bandcamp': true,
    'mixcloud': true,
    'unknown': false
  },
  performanceMode: 'balanced',
  reduceMotion: false,
  showControlsInTab: true,
  autoDetect: true,
  priorityTab: 'newest'
};

