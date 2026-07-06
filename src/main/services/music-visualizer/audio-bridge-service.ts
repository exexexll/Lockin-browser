/**
 * AudioBridgeService
 * Bridges audio data from web pages to the main process
 * Uses Web Audio API where possible, simulates for EME platforms
 */

import { BrowserView } from 'electron';
import {
  AudioData,
  FrequencyBands,
  MusicPlatform,
  PlaybackState,
  TrackInfo,
  createDefaultAudioData,
  DEFAULT_TRACK_INFO,
  DEFAULT_PLAYBACK_STATE
} from '../../types/music';
import { getPlatformConfig } from './platform-configs';

interface AudioBridgeTab {
  tabId: string;
  view: BrowserView;
  platform: MusicPlatform;
  isConnected: boolean;
  pollInterval?: NodeJS.Timeout;
  lastAudioData: AudioData;
  lastTrackInfo: TrackInfo;
  lastPlaybackState: PlaybackState;
  artworkUrl: string;
}

type AudioDataCallback = (tabId: string, data: AudioData) => void;
type TrackInfoCallback = (tabId: string, info: TrackInfo) => void;
type PlaybackCallback = (tabId: string, state: PlaybackState) => void;
type ArtworkCallback = (tabId: string, url: string) => void;

export class AudioBridgeService {
  private tabs: Map<string, AudioBridgeTab> = new Map();
  private audioCallbacks: AudioDataCallback[] = [];
  private trackCallbacks: TrackInfoCallback[] = [];
  private playbackCallbacks: PlaybackCallback[] = [];
  private artworkCallbacks: ArtworkCallback[] = [];

  constructor() {
    console.log('[AudioBridge] Service initialized');
  }

  /**
   * Register callbacks
   */
  onAudioData(callback: AudioDataCallback): void {
    this.audioCallbacks.push(callback);
  }

  onTrackInfo(callback: TrackInfoCallback): void {
    this.trackCallbacks.push(callback);
  }

  onPlaybackState(callback: PlaybackCallback): void {
    this.playbackCallbacks.push(callback);
  }

  onArtworkChange(callback: ArtworkCallback): void {
    this.artworkCallbacks.push(callback);
  }

  /**
   * Connect to a tab and start extracting audio/media info
   */
  async connectTab(tabId: string, view: BrowserView, platform: MusicPlatform): Promise<boolean> {
    try {
      console.log(`[AudioBridge] Connecting to tab ${tabId} (${platform})`);

      // Clean up existing connection
      if (this.tabs.has(tabId)) {
        this.disconnectTab(tabId);
      }

      const config = getPlatformConfig(platform);
      const tab: AudioBridgeTab = {
        tabId,
        view,
        platform,
        isConnected: false,
        lastAudioData: createDefaultAudioData(),
        lastTrackInfo: { ...DEFAULT_TRACK_INFO },
        lastPlaybackState: { ...DEFAULT_PLAYBACK_STATE },
        artworkUrl: ''
      };

      this.tabs.set(tabId, tab);

      // Inject the audio extraction script
      await this.injectExtractionScript(tab, config.supportsAudioAccess);

      // Set up reload/navigation handler to re-inject script after page refresh
      const webContents = view.webContents;
      
      // Handler for page reload/navigation - re-inject the script and restart fast polling
      const handleDomReady = async () => {
        if (webContents.isDestroyed()) return;
        const currentTab = this.tabs.get(tabId);
        if (!currentTab) return;
        
        // Wait a brief moment to ensure the page context is fully established
        await new Promise(resolve => setTimeout(resolve, 150));
        
        if (webContents.isDestroyed()) return;
        
        console.log(`[AudioBridge] Page reloaded/navigated for tab ${tabId}, checking bridge...`);
        
        try {
          // Check if our bridge is already present
          const bridgeExists = await webContents.executeJavaScript('!!window.__lockinAudioBridge').catch(() => false);
          
          if (bridgeExists) {
            console.log(`[AudioBridge] Bridge exists for tab ${tabId}, keeping artwork`);
            // DON'T clear artwork if bridge exists - SPA navigation should preserve it
          } else {
            console.log(`[AudioBridge] Re-injecting bridge for tab ${tabId}`);
            // Re-inject the script
            await this.injectExtractionScript(currentTab, config.supportsAudioAccess);
            // DON'T clear artwork here - let it persist until new artwork is found
            // The track change detection will handle clearing stale artwork
            console.log(`[AudioBridge] Bridge re-injected, preserving artwork: ${currentTab.artworkUrl?.slice(0,50) || 'none'}`);
          }
          
          // OPTIMIZED: Fast polling for reload - less aggressive
          if (currentTab.pollInterval) {
            clearInterval(currentTab.pollInterval);
          }
          let reloadPollCount = 0;
          const reloadFastPoll = setInterval(() => {
            this.pollTabData(currentTab);
            reloadPollCount++;
            if (reloadPollCount >= 10) { // 10 * 200ms = 2 seconds of fast polling
              clearInterval(reloadFastPoll);
              // Switch to slow polling (500ms)
              currentTab.pollInterval = setInterval(() => {
                this.pollTabData(currentTab);
              }, 500);
            }
          }, 200);
          currentTab.pollInterval = reloadFastPoll;
        } catch (err) {
          console.log(`[AudioBridge] Re-injection failed for tab ${tabId}:`, err);
        }
      };
      
      // Store the handler reference for cleanup
      (tab as any).domReadyHandler = handleDomReady;
      webContents.on('dom-ready', handleDomReady);
      
      // Also listen for did-finish-load as a more reliable backup for page reloads
      const handleFinishLoad = async () => {
        if (webContents.isDestroyed()) return;
        const currentTab = this.tabs.get(tabId);
        if (!currentTab) return;
        
        // Wait a moment for page scripts to initialize
        await new Promise(resolve => setTimeout(resolve, 300));
        
        if (webContents.isDestroyed()) return;
        
        // Check if our bridge is present
        const bridgeExists = await webContents.executeJavaScript('!!window.__lockinAudioBridge').catch(() => false);
        if (!bridgeExists) {
          console.log(`[AudioBridge] Bridge missing after finish-load for tab ${tabId}, re-injecting`);
          try {
            await this.injectExtractionScript(currentTab, config.supportsAudioAccess);
            
            // DON'T clear artwork - let it persist until track changes
            // This prevents artwork flash when navigating within the music app
            console.log(`[AudioBridge] Bridge re-injected on finish-load, preserving artwork`);
            
            // OPTIMIZED: Fast polling on load - less aggressive
            if (currentTab.pollInterval) {
              clearInterval(currentTab.pollInterval);
            }
            let loadPollCount = 0;
            const loadFastPoll = setInterval(() => {
              this.pollTabData(currentTab);
              loadPollCount++;
              if (loadPollCount >= 10) { // 10 * 200ms = 2 seconds fast polling
                clearInterval(loadFastPoll);
                currentTab.pollInterval = setInterval(() => {
                  this.pollTabData(currentTab);
                }, 500);
              }
            }, 200);
            currentTab.pollInterval = loadFastPoll;
          } catch (err) {
            console.log(`[AudioBridge] Re-injection on finish-load failed for tab ${tabId}:`, err);
          }
        }
      };
      
      (tab as any).finishLoadHandler = handleFinishLoad;
      webContents.on('did-finish-load', handleFinishLoad);

      // Fast initial polling (100ms) for 2 seconds, then slow down to 250ms
      let pollCount = 0;
      const fastPoll = setInterval(() => {
        this.pollTabData(tab);
        pollCount++;
        if (pollCount >= 20) { // 20 * 100ms = 2 seconds
          clearInterval(fastPoll);
          // Switch to slow polling
          tab.pollInterval = setInterval(() => {
            this.pollTabData(tab);
          }, 250);
        }
      }, 100);
      tab.pollInterval = fastPoll;

      tab.isConnected = true;
      console.log(`[AudioBridge] Connected to tab ${tabId}`);

      return true;
    } catch (error) {
      console.error(`[AudioBridge] Failed to connect to tab ${tabId}:`, error);
      return false;
    }
  }

  /**
   * Disconnect from a tab
   */
  disconnectTab(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (tab) {
      if (tab.pollInterval) {
        clearInterval(tab.pollInterval);
      }
      
      // Clear rapid poll timer if active
      if ((tab as any).rapidPollTimer) {
        clearInterval((tab as any).rapidPollTimer);
      }
      
      // Remove dom-ready and did-finish-load listeners to prevent memory leaks
      const domReadyHandler = (tab as any).domReadyHandler;
      const finishLoadHandler = (tab as any).finishLoadHandler;
      if (!tab.view.webContents.isDestroyed()) {
        try {
          if (domReadyHandler) {
            tab.view.webContents.removeListener('dom-ready', domReadyHandler);
          }
          if (finishLoadHandler) {
            tab.view.webContents.removeListener('did-finish-load', finishLoadHandler);
          }
        } catch {
          // Ignore if already removed
        }
      }
      
      // Clean up injected audio nodes
      if (!tab.view.webContents.isDestroyed()) {
        tab.view.webContents.executeJavaScript(`
          if (window.__lockinAudioCleanup) {
            window.__lockinAudioCleanup();
          }
        `).catch(() => {});
      }

      this.tabs.delete(tabId);
      console.log(`[AudioBridge] Disconnected from tab ${tabId}`);
    }
  }

  /**
   * Check if tab is connected
   */
  isConnected(tabId: string): boolean {
    return this.tabs.get(tabId)?.isConnected ?? false;
  }

  /**
   * Inject the audio extraction script into the page
   */
  private async injectExtractionScript(tab: AudioBridgeTab, supportsAudioAccess: boolean): Promise<void> {
    const config = getPlatformConfig(tab.platform);
    
    const script = `
(function() {
  // Prevent double injection
  if (window.__lockinAudioBridge) return;
  window.__lockinAudioBridge = true;

  const config = ${JSON.stringify(config.selectors)};
  const supportsAudioAccess = ${supportsAudioAccess};
  
  // Audio analysis state
  let audioContext = null;
  let analyser = null;
  let source = null;
  let mediaElement = null;
  let frequencyData = new Uint8Array(1024);
  let timeDomainData = new Uint8Array(1024);
  
  // Simulation state for EME platforms
  let simulationPhase = 0;
  let simulationBpm = 120;
  
  // State storage
  window.__lockinAudioState = {
    frequencyData: new Array(1024).fill(0),
    timeDomainData: new Array(1024).fill(128),
    bands: { subBass: 0, bass: 0, lowMid: 0, mid: 0, highMid: 0, treble: 0, air: 0 },
    volume: 0,
    isPeak: false,
    isPlaying: false,
    track: { title: '', artist: '', album: '', duration: 0, currentTime: 0, isLive: false },
    artworkUrl: ''
  };

  // Cleanup function
  window.__lockinAudioCleanup = function() {
    console.log('[LockinAudio] Cleaning up audio resources');
    if (source) {
      try { source.disconnect(); } catch(e) {}
      source = null;
    }
    if (analyser) {
      try { analyser.disconnect(); } catch(e) {}
      analyser = null;
    }
    if (audioContext && audioContext.state !== 'closed') {
      try { audioContext.close(); } catch(e) {}
      audioContext = null;
    }
    // Clear media element reference
    if (mediaElement && mediaElement.__lockinSource) {
      mediaElement.__lockinSource = null;
    }
    mediaElement = null;
    window.__lockinAudioBridge = false;
    window.__lockinAudioState = null;
  };
  
  // CRITICAL: Clean up audio context on page unload to prevent stream leaks
  window.addEventListener('beforeunload', function() {
    if (window.__lockinAudioCleanup) {
      window.__lockinAudioCleanup();
    }
  });
  
  // NOTE: Do NOT suspend/resume AudioContext on visibility change!
  // The media element is routed through createMediaElementSource -> analyser -> destination
  // Suspending the AudioContext would STOP audio playback, not just visualization
  // Audio should keep playing when user switches tabs

  // Set up Web Audio API if supported
  function setupAudioAnalysis() {
    if (!supportsAudioAccess) return false;
    
    try {
      // Find media element
      const selector = config.mediaElement;
      if (!selector) return false;
      
      mediaElement = document.querySelector(selector);
      if (!mediaElement) {
        console.log('[LockinAudio] No media element found');
        return false;
      }

      // Create audio context
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      audioContext = new AudioContextClass();
      
      // Create analyser
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.8;
      analyser.minDecibels = -90;
      analyser.maxDecibels = -10;
      
      // Connect media element to analyser
      // Check if we already have a source for this element
      if (!mediaElement.__lockinSource) {
        source = audioContext.createMediaElementSource(mediaElement);
        mediaElement.__lockinSource = source;
      } else {
        source = mediaElement.__lockinSource;
      }
      
      source.connect(analyser);
      analyser.connect(audioContext.destination);
      
      frequencyData = new Uint8Array(analyser.frequencyBinCount);
      timeDomainData = new Uint8Array(analyser.frequencyBinCount);
      
      console.log('[LockinAudio] Audio analysis connected');
      return true;
    } catch (error) {
      console.error('[LockinAudio] Failed to set up audio analysis:', error);
      return false;
    }
  }

  // Analyze frequency data into bands
  function analyzeBands(data) {
    const binCount = data.length;
    const nyquist = 22050; // Assuming 44100 sample rate
    
    // Frequency bin ranges
    const subBassEnd = Math.floor(60 / nyquist * binCount);
    const bassEnd = Math.floor(250 / nyquist * binCount);
    const lowMidEnd = Math.floor(500 / nyquist * binCount);
    const midEnd = Math.floor(2000 / nyquist * binCount);
    const highMidEnd = Math.floor(4000 / nyquist * binCount);
    const trebleEnd = Math.floor(8000 / nyquist * binCount);
    
    const average = (start, end) => {
      let sum = 0;
      for (let i = start; i < end && i < binCount; i++) {
        sum += data[i];
      }
      return sum / (end - start) / 255;
    };
    
    return {
      subBass: average(0, subBassEnd),
      bass: average(subBassEnd, bassEnd),
      lowMid: average(bassEnd, lowMidEnd),
      mid: average(lowMidEnd, midEnd),
      highMid: average(midEnd, highMidEnd),
      treble: average(highMidEnd, trebleEnd),
      air: average(trebleEnd, binCount)
    };
  }

  // Calculate overall volume
  function calculateVolume(bands) {
    return (bands.subBass * 1.5 + bands.bass * 1.3 + bands.lowMid + 
            bands.mid * 0.9 + bands.highMid * 0.7 + bands.treble * 0.5 + bands.air * 0.3) / 6;
  }

  // Simulate audio data for EME platforms
  function simulateAudioData() {
    const state = window.__lockinAudioState;
    if (!state.isPlaying) {
      // Decay when not playing
      state.bands = {
        subBass: state.bands.subBass * 0.9,
        bass: state.bands.bass * 0.9,
        lowMid: state.bands.lowMid * 0.9,
        mid: state.bands.mid * 0.9,
        highMid: state.bands.highMid * 0.9,
        treble: state.bands.treble * 0.9,
        air: state.bands.air * 0.9
      };
      state.volume = state.volume * 0.9;
      state.isPeak = false;
      return;
    }
    
    // BPM-synced simulation
    const bpm = simulationBpm;
    const beatsPerSecond = bpm / 60;
    const msPerBeat = 1000 / beatsPerSecond;
    
    // Advance phase
    simulationPhase += 50 / msPerBeat; // 50ms poll interval
    if (simulationPhase >= 1) simulationPhase -= 1;
    
    // Generate rhythm-based values
    const beatPosition = simulationPhase;
    const kickEnvelope = Math.exp(-beatPosition * 8); // Kick on beat
    const snareEnvelope = Math.exp(-(Math.abs(beatPosition - 0.5) * 2) * 6); // Snare on off-beat
    const hihatEnvelope = Math.sin(beatPosition * Math.PI * 4) * 0.5 + 0.5; // Hi-hat pattern
    
    // Add some randomness
    const rand = () => Math.random() * 0.2;
    
    state.bands = {
      subBass: kickEnvelope * 0.8 + rand(),
      bass: kickEnvelope * 0.7 + snareEnvelope * 0.3 + rand(),
      lowMid: kickEnvelope * 0.3 + snareEnvelope * 0.5 + rand(),
      mid: snareEnvelope * 0.4 + hihatEnvelope * 0.3 + rand(),
      highMid: snareEnvelope * 0.5 + hihatEnvelope * 0.4 + rand(),
      treble: hihatEnvelope * 0.6 + rand(),
      air: hihatEnvelope * 0.4 + Math.random() * 0.3
    };
    
    state.volume = calculateVolume(state.bands);
    state.isPeak = beatPosition < 0.1 || Math.abs(beatPosition - 0.5) < 0.1;
  }

  // Update audio analysis
  function updateAudioAnalysis() {
    const state = window.__lockinAudioState;
    
    if (analyser) {
      // Real audio data
      analyser.getByteFrequencyData(frequencyData);
      analyser.getByteTimeDomainData(timeDomainData);
      
      state.frequencyData = Array.from(frequencyData);
      state.timeDomainData = Array.from(timeDomainData);
      state.bands = analyzeBands(frequencyData);
      state.volume = calculateVolume(state.bands);
      state.isPeak = state.bands.bass > 0.7 || state.bands.subBass > 0.8;
    } else {
      // Simulated data
      simulateAudioData();
    }
  }

  // Extract track info from DOM
  function extractTrackInfo() {
    const state = window.__lockinAudioState;
    
    try {
      // ====== TITLE & ARTIST: Use MediaSession API first (most reliable) ======
      let title = '';
      let artist = '';
      
      // Method 1: MediaSession API (works great on YouTube Music, Spotify, etc.)
      try {
        if (navigator.mediaSession && navigator.mediaSession.metadata) {
          const meta = navigator.mediaSession.metadata;
          if (meta.title && meta.title.length > 0) {
            title = meta.title;
          }
          if (meta.artist && meta.artist.length > 0) {
            artist = meta.artist;
          }
        }
      } catch (e) {}
      
      // Method 2: DOM selectors (fallback)
      if (!title || title === 'Unknown') {
        const titleEl = document.querySelector(config.title);
        if (titleEl) {
          const text = titleEl.textContent?.trim() || '';
          // Filter out invalid titles (button labels, etc.)
          if (text && text.length > 0 && text.length < 200 && 
              !['Next', 'Previous', 'Play', 'Pause', 'Skip', 'Back'].includes(text)) {
            title = text;
          }
        }
      }
      
      if (!artist) {
        const artistEl = document.querySelector(config.artist);
        if (artistEl) {
          artist = artistEl.textContent?.trim() || '';
        }
      }
      
      // Only update if we have a valid title
      if (title && title.length > 0) {
        state.track.title = title;
      }
      if (artist && artist.length > 0) {
        state.track.artist = artist;
      }
      
      // Album
      if (config.album) {
        const albumEl = document.querySelector(config.album);
        if (albumEl) {
          state.track.album = albumEl.textContent?.trim() || '';
        }
      }
      
      // Duration & Current Time
      if (mediaElement) {
        state.track.duration = mediaElement.duration || 0;
        state.track.currentTime = mediaElement.currentTime || 0;
        state.track.isLive = !isFinite(mediaElement.duration);
      } else {
        // Try to get from DOM
        if (config.duration) {
          const durationEl = document.querySelector(config.duration);
          if (durationEl) {
            state.track.duration = parseTimeString(durationEl.textContent || '');
          }
        }
        if (config.currentTime) {
          const timeEl = document.querySelector(config.currentTime);
          if (timeEl) {
            state.track.currentTime = parseTimeString(timeEl.textContent || '');
          }
        }
      }
      
      // Artwork - Multi-layer extraction for 99% success rate
      let artworkUrl = '';
      
      // Helper function to extract background image from an element
      const extractBackgroundImage = (el) => {
        if (!el) return '';
        // Try inline style first
        const inlineStyle = el.getAttribute('style') || '';
        const inlineMatch = inlineStyle.match(/background(-image)?\\s*:\\s*url\\([\"']?([^\"')]+)[\"']?\\)/i);
        if (inlineMatch) return inlineMatch[2];
        // Try computed style
        try {
          const computed = window.getComputedStyle(el);
          const bgImage = computed.backgroundImage;
          if (bgImage && bgImage !== 'none') {
            const match = bgImage.match(/url\\([\"']?([^\"')]+)[\"']?\\)/);
            if (match) return match[1];
          }
        } catch {}
        return '';
      };
      
      // ====== LAYER 1: MediaSession API (most reliable, browser standard) ======
      // MediaSession API is SET by the page's JavaScript. YouTube Music, Spotify, etc.
      // all populate navigator.mediaSession.metadata when a song plays.
      // This is the CANONICAL source for now-playing info - it's what the browser uses
      // for media controls, lock screen, etc.
      try {
        if (navigator.mediaSession && navigator.mediaSession.metadata) {
          const meta = navigator.mediaSession.metadata;
          const artworks = meta.artwork;
          
          // Log MediaSession state for debugging
          if (!window.__lockinLastMediaSessionLog || Date.now() - window.__lockinLastMediaSessionLog > 5000) {
            console.log('[LockinAudio] MediaSession state:', {
              hasMetadata: !!meta,
              title: meta?.title?.slice(0, 30),
              artist: meta?.artist?.slice(0, 30),
              artworkCount: artworks?.length || 0,
              firstArtworkSrc: artworks?.[0]?.src?.slice(0, 50)
            });
            window.__lockinLastMediaSessionLog = Date.now();
          }
          
          if (artworks && artworks.length > 0) {
            // Get highest resolution artwork (sort by size descending)
            const sorted = [...artworks].sort((a, b) => {
              const sizeA = parseInt(a.sizes?.split('x')[0] || '0');
              const sizeB = parseInt(b.sizes?.split('x')[0] || '0');
              return sizeB - sizeA;
            });
            // Make sure we have a valid URL
            const bestArtwork = sorted[0].src;
            if (bestArtwork && bestArtwork.length > 10 && !bestArtwork.includes('data:')) {
              artworkUrl = bestArtwork;
              // Only log when we actually get artwork (not on every poll)
              if (!state.artworkUrl || state.artworkUrl !== artworkUrl) {
                console.log('[LockinAudio] Got artwork from MediaSession API:', artworkUrl?.slice(0, 80));
              }
            }
          }
        }
      } catch (e) {
        console.log('[LockinAudio] MediaSession error:', e);
      }
      
      // ====== LAYER 2: Platform-specific extraction ======
      if (!artworkUrl) {
        // YouTube: Extract video ID and construct thumbnail URL
        if (config.albumArt === '__YOUTUBE_THUMBNAIL__') {
          const urlParams = new URLSearchParams(window.location.search);
          const videoId = urlParams.get('v');
          if (videoId) {
            // Try maxresdefault first, fallback to hqdefault
            artworkUrl = 'https://i.ytimg.com/vi/' + videoId + '/maxresdefault.jpg';
          }
        }
        // YouTube Music: Multiple extraction methods with comprehensive selectors
        else if (config.albumArt === '__YOUTUBE_MUSIC_THUMBNAIL__') {
          // Method 1: Player bar image - comprehensive selector list
          const playerSelectors = [
            // Main player bar images (highest priority)
            'ytmusic-player-bar .thumbnail img',
            'ytmusic-player-bar img.image',
            'ytmusic-player-bar img.yt-img-shadow',
            'ytmusic-player-bar .content-image-wrapper img',
            '.thumbnail-image-wrapper img',
            '.middle-controls .thumbnail img',
            // Now Playing widget
            'ytmusic-player img.yt-img-shadow',
            'ytmusic-player .thumbnail img',
            '.song-image img',
            // Queue panel
            'ytmusic-player-queue-item img.yt-img-shadow',
            // Mini player
            'ytmusic-mini-player img',
            // Any player bar img
            'img.ytmusic-player-bar',
            '.image-container img',
            // Fallback - any square-ish image in player area
            '.player-controls-wrapper img[src*="ytimg"]',
            '.player-bar-controls img',
            'img[src*="i.ytimg.com"]'
          ];
          for (const sel of playerSelectors) {
            try {
              const img = document.querySelector(sel);
              if (img && img.src && !img.src.includes('data:') && img.src.includes('ytimg')) {
                artworkUrl = img.src;
                console.log('[LockinAudio] Found YT Music artwork via: ' + sel);
                break;
              }
            } catch (e) {}
          }
          // Method 2: Extract video ID from URL
          if (!artworkUrl) {
            const urlParams = new URLSearchParams(window.location.search);
            const videoId = urlParams.get('v');
            if (videoId) {
              artworkUrl = 'https://i.ytimg.com/vi/' + videoId + '/maxresdefault.jpg';
              console.log('[LockinAudio] Using video ID fallback: ' + videoId);
            }
          }
          // Method 3: Search ALL images for ytimg URLs
          if (!artworkUrl) {
            const allImgs = document.querySelectorAll('img[src*="ytimg.com"]');
            for (const img of allImgs) {
              // Find images that look like album art (square-ish, reasonable size)
              const src = img.src || img.currentSrc;
              if (src && !src.includes('default_avatar') && !src.includes('channel') && !src.includes('banner')) {
                const rect = img.getBoundingClientRect();
                if (rect.width >= 40 && Math.abs(rect.width - rect.height) < rect.width * 0.3) {
                  artworkUrl = src;
                  console.log('[LockinAudio] Found YT img via scan');
                  break;
                }
              }
            }
          }
        }
        // Spotify: Special handling due to complex UI
        else if (location.hostname.includes('spotify.com')) {
          // Spotify uses i.scdn.co for album art
          const spotifySelectors = [
            'img[src*="i.scdn.co"][src*="/image/"]',
            '[data-testid="CoverSlotCollapsed__container"] img',
            '[data-testid="now-playing-widget"] img',
            '.cover-art img',
            '.PlayerControls img',
            '[class*="coverArt"] img',
            '[class*="CoverSlot"] img',
            '.now-playing-bar img'
          ];
          for (const sel of spotifySelectors) {
            try {
              const img = document.querySelector(sel);
              if (img && img.src && img.src.includes('i.scdn.co')) {
                artworkUrl = img.src;
                console.log('[LockinAudio] Found Spotify artwork via: ' + sel);
                break;
              }
            } catch (e) {}
          }
          // Fallback: scan all images for Spotify CDN
          if (!artworkUrl) {
            const allSpotifyImgs = document.querySelectorAll('img[src*="i.scdn.co"]');
            for (const img of allSpotifyImgs) {
              const rect = img.getBoundingClientRect();
              // Look for square-ish images (album art)
              if (rect.width >= 40 && rect.height >= 40 && Math.abs(rect.width - rect.height) < rect.width * 0.4) {
                artworkUrl = img.src;
                console.log('[LockinAudio] Found Spotify CDN img via scan');
                break;
              }
            }
          }
        }
        // SoundCloud: Uses sndcdn.com for artwork, often in background-image styles
        else if (location.hostname.includes('soundcloud.com')) {
          // SoundCloud specific selectors - prioritize player bar
          const scSelectors = [
            // Player bar (bottom of page) - highest priority
            '.playbackSoundBadge__avatar span.sc-artwork',
            '.playbackSoundBadge span.sc-artwork',
            '.playbackSoundBadge__avatar span',
            // Main page artwork
            '.image__full',
            '.sc-artwork img',
            '.sound__coverArt span',
            '.listenArtworkWrapper span',
            '.fullHero__artwork span',
            '.visualFullHero span[style*="background"]',
            // Any image from SoundCloud CDN
            'img[src*="sndcdn.com"]'
          ];
          
          for (const sel of scSelectors) {
            try {
              const el = document.querySelector(sel);
              if (el) {
                // Check for background-image style (SoundCloud's main pattern)
                let bgUrl = extractBackgroundImage(el);
                if (bgUrl && bgUrl.includes('sndcdn.com')) {
                  // SoundCloud URLs: Replace size parameter to get larger image
                  // Format: https://i1.sndcdn.com/artworks-xxx-t500x500.jpg
                  artworkUrl = bgUrl.replace(/-t\d+x\d+/, '-t500x500');
                  console.log('[LockinAudio] Found SoundCloud bg artwork via: ' + sel);
                  break;
                }
                // Check if it's an img element
                if (el.tagName === 'IMG' && el.src && el.src.includes('sndcdn.com')) {
                  artworkUrl = el.src.replace(/-t\d+x\d+/, '-t500x500');
                  console.log('[LockinAudio] Found SoundCloud img artwork via: ' + sel);
                  break;
                }
              }
            } catch (e) {}
          }
          
          // Fallback: scan for any sndcdn.com background images
          if (!artworkUrl) {
            const bgElements = document.querySelectorAll('[style*="sndcdn.com"]');
            for (const el of bgElements) {
              const bgUrl = extractBackgroundImage(el);
              if (bgUrl && bgUrl.includes('sndcdn.com') && bgUrl.includes('artworks')) {
                artworkUrl = bgUrl.replace(/-t\d+x\d+/, '-t500x500');
                console.log('[LockinAudio] Found SoundCloud background via scan');
                break;
              }
            }
          }
          
          // Fallback: find any img with sndcdn.com
          if (!artworkUrl) {
            const scImgs = document.querySelectorAll('img[src*="sndcdn.com"]');
            for (const img of scImgs) {
              if (img.src.includes('artworks')) {
                const rect = img.getBoundingClientRect();
                if (rect.width >= 40 && rect.height >= 40) {
                  artworkUrl = img.src.replace(/-t\d+x\d+/, '-t500x500');
                  console.log('[LockinAudio] Found SoundCloud img via scan');
                  break;
                }
              }
            }
          }
        }
        // All other platforms
        else if (config.albumArt) {
          const selectors = config.albumArt.split(',').map(s => s.trim());
          for (const selector of selectors) {
            try {
              const artworkEl = document.querySelector(selector);
              if (artworkEl) {
                // Method 1: Direct img src
                if (artworkEl.tagName === 'IMG') {
                  artworkUrl = artworkEl.src || artworkEl.getAttribute('data-src') || artworkEl.currentSrc || '';
                }
                // Method 2: Source element
                else if (artworkEl.tagName === 'SOURCE') {
                  artworkUrl = artworkEl.srcset?.split(' ')[0] || '';
                }
                // Method 3: Background image (common for SoundCloud, Spotify)
                else {
                  artworkUrl = extractBackgroundImage(artworkEl);
                  // Nested img
                  if (!artworkUrl) {
                    const nestedImg = artworkEl.querySelector('img');
                    if (nestedImg) {
                      artworkUrl = nestedImg.src || nestedImg.getAttribute('data-src') || nestedImg.currentSrc || '';
                    }
                  }
                  // Nested source
                  if (!artworkUrl) {
                    const nestedSource = artworkEl.querySelector('source');
                    if (nestedSource && nestedSource.srcset) {
                      artworkUrl = nestedSource.srcset.split(' ')[0] || '';
                    }
                  }
                  // Check child spans with background (common for SoundCloud)
                  if (!artworkUrl) {
                    const childSpan = artworkEl.querySelector('span[style*="background"]');
                    if (childSpan) {
                      artworkUrl = extractBackgroundImage(childSpan);
                    }
                  }
                }
                if (artworkUrl && artworkUrl.length > 10 && !artworkUrl.includes('data:')) {
                  console.log('[LockinAudio] Found artwork via selector: ' + selector);
                  break;
                } else {
                  artworkUrl = ''; // Reset if invalid
                }
              }
            } catch (e) {
              // Selector might be invalid, continue to next
            }
          }
        }
      }
      
      // ====== LAYER 3: Fallback - scan all visible images and backgrounds ======
      if (!artworkUrl) {
        // Look for any reasonably-sized album art image
        const allImages = document.querySelectorAll('img');
        let bestImage = null;
        let bestScore = 0;
        
        for (const img of allImages) {
          const src = img.src || img.currentSrc || img.getAttribute('data-src');
          if (!src || src.includes('data:') || src.includes('.svg') || src.length < 20) continue;
          
          // Check URL patterns for known music CDNs (high priority)
          const isMusicCdn = src.includes('scdn.co') || src.includes('ytimg.com') || 
                           src.includes('mzstatic.com') || src.includes('sndcdn.com') ||
                           src.includes('dzcdn.net') || src.includes('tidal') ||
                           src.includes('m.media-amazon') || src.includes('googleusercontent');
          
          const isLikelyAlbumArt = src.includes('artwork') || src.includes('cover') || 
                                   src.includes('album') || src.includes('image') ||
                                   src.includes('thumb') || src.includes('picture');
          
          // Check if it looks like album art (square-ish, reasonable size)
          const rect = img.getBoundingClientRect();
          const isVisible = rect.width > 40 && rect.height > 40;
          const isSquarish = Math.abs(rect.width - rect.height) < rect.width * 0.4;
          const isLargeEnough = rect.width >= 60;
          
          // Score the image
          let score = 0;
          if (isMusicCdn) score += 100;
          if (isLikelyAlbumArt) score += 50;
          if (isSquarish) score += 30;
          if (isLargeEnough) score += 20;
          if (isVisible) score += 10;
          
          if (score > bestScore && isVisible) {
            bestScore = score;
            bestImage = src;
          }
        }
        
        if (bestImage) {
          artworkUrl = bestImage;
          console.log('[LockinAudio] Found artwork via image scan (score: ' + bestScore + ')');
        }
        
        // Also scan for elements with background images (SoundCloud uses this heavily)
        if (!artworkUrl) {
          const bgElements = document.querySelectorAll('[style*="background"]');
          for (const el of bgElements) {
            const bgUrl = extractBackgroundImage(el);
            if (bgUrl && bgUrl.length > 20 && !bgUrl.includes('data:') && 
                (bgUrl.includes('sndcdn.com') || bgUrl.includes('scdn.co') || 
                 bgUrl.includes('ytimg.com') || bgUrl.includes('artwork') ||
                 bgUrl.includes('cover') || bgUrl.match(/\\.(jpg|jpeg|png|webp)/i))) {
              artworkUrl = bgUrl;
              console.log('[LockinAudio] Found artwork via background scan');
              break;
            }
          }
        }
      }
      
      // Helper to check if URL looks like an actual image (not a page URL)
      const looksLikeImageUrl = (url) => {
        if (!url || url.length < 15) return false;
        // Obvious page URLs to reject
        if (url === window.location.href) return false;
        if (url.match(/^https?:\\/\\/[^\\/]+\\/?$/)) return false; // Just domain
        // Check for image indicators
        return url.match(/\\.(jpg|jpeg|png|gif|webp)/i) ||
               url.includes('/image') || url.includes('/artwork') ||
               url.includes('/cover') || url.includes('/thumb') ||
               url.includes('scdn.co') || url.includes('sndcdn.com') ||
               url.includes('ytimg.com') || url.includes('googleusercontent') ||
               url.includes('mzstatic.com') || url.includes('dzcdn.net');
      };
      
      // ====== LAYER 4: og:image meta tag ======
      if (!artworkUrl) {
        const ogImage = document.querySelector('meta[property="og:image"]');
        if (ogImage && ogImage.content && looksLikeImageUrl(ogImage.content)) {
          artworkUrl = ogImage.content;
          console.log('[LockinAudio] Got artwork from og:image');
        }
      }
      
      // ====== LAYER 5: Twitter card image ======
      if (!artworkUrl) {
        const twitterImage = document.querySelector('meta[name="twitter:image"]');
        if (twitterImage && twitterImage.content && looksLikeImageUrl(twitterImage.content)) {
          artworkUrl = twitterImage.content;
          console.log('[LockinAudio] Got artwork from twitter:image');
        }
      }
      
      // Get highest resolution version for each platform
      if (artworkUrl) {
        // YouTube/YouTube Music - get higher res
        if (artworkUrl.includes('googleusercontent.com') || artworkUrl.includes('ytimg.com')) {
          artworkUrl = artworkUrl
            .replace(/=w\\d+-h\\d+.*/, '=w500-h500')
            .replace(/=s\\d+.*/, '=s500')
            .replace(/\\/w\\d+/, '/w500')
            .replace(/\\/h\\d+/, '/h500');
        }
        // Spotify - get 640x640
        else if (artworkUrl.includes('i.scdn.co')) {
          artworkUrl = artworkUrl.replace(/\\/image\\/ab67616d[^/]*\\//, '/image/ab67616d0000b273/');
        }
        // SoundCloud - get 500x500
        else if (artworkUrl.includes('sndcdn.com')) {
          artworkUrl = artworkUrl.replace(/-t\\d+x\\d+/, '-t500x500').replace(/-large/, '-t500x500');
        }
        // Apple Music - get higher res
        else if (artworkUrl.includes('mzstatic.com')) {
          artworkUrl = artworkUrl.replace(/\\d+x\\d+[a-z]*\\./, '500x500bb.');
        }
        // Amazon Music
        else if (artworkUrl.includes('m.media-amazon.com')) {
          artworkUrl = artworkUrl.replace(/\\._[A-Z]+\\d+_\\./, '._SL500_.');
        }
        // Deezer
        else if (artworkUrl.includes('dzcdn.net')) {
          artworkUrl = artworkUrl.replace(/\\/\\d+x\\d+[^/]*\\//, '/500x500/');
        }
        // Tidal
        else if (artworkUrl.includes('tidal.com') || artworkUrl.includes('tidalhifi.com')) {
          artworkUrl = artworkUrl.replace(/\\/\\d+x\\d+\\./, '/640x640.');
        }
        
        state.artworkUrl = artworkUrl;
        console.log('[LockinAudio] Final artwork URL:', artworkUrl?.slice(0, 80) || 'NONE');
      } else {
        console.log('[LockinAudio] No artwork found after all extraction layers');
      }
      
      // Playing state - Multiple detection methods for reliability during transitions
      let isPlaying = false;
      
      // Method 1: Check media element (primary)
      if (mediaElement) {
        // Consider "playing" if not paused - even if ended (transition between songs)
        // YouTube autoplay: ended=true briefly, then new video loads
        const isPaused = mediaElement.paused;
        const isEnded = mediaElement.ended;
        const isBuffering = mediaElement.readyState < 3; // HAVE_FUTURE_DATA
        
        // During song transitions, readyState changes but !paused means intent to play
        if (!isPaused) {
          isPlaying = true;
        }
        // If paused but buffering and has video queued, still consider playing
        else if (isBuffering && mediaElement.currentTime > 0) {
          isPlaying = true;
        }
      }
      
      // Method 2: Check play button aria-label (fallback for EME platforms)
      if (!isPlaying) {
        const playBtn = document.querySelector(config.playButton);
        if (playBtn) {
          const ariaLabel = playBtn.getAttribute('aria-label')?.toLowerCase() || '';
          const classList = playBtn.className.toLowerCase();
          const dataState = playBtn.dataset?.state?.toLowerCase() || '';
          
          // If button says "Pause", that means music IS playing
          isPlaying = ariaLabel.includes('pause') || 
                     classList.includes('pause') || 
                     classList.includes('playing') ||
                     dataState === 'playing' ||
                     dataState === 'pause';
        }
      }
      
      // Method 3: YouTube-specific: Check for playing class on player
      if (!isPlaying && (location.hostname.includes('youtube.com') || location.hostname.includes('music.youtube.com'))) {
        const player = document.querySelector('.html5-video-player');
        if (player) {
          const playerClass = player.className;
          isPlaying = playerClass.includes('playing-mode') || 
                     (playerClass.includes('ytp-autohide') && !playerClass.includes('paused-mode'));
        }
      }
      
      // Method 4: SoundCloud-specific: Check playControl button state
      if (!isPlaying && location.hostname.includes('soundcloud.com')) {
        // Check playControl button for 'playing' class
        const playControl = document.querySelector('.playControl');
        if (playControl) {
          const classList = playControl.className.toLowerCase();
          if (classList.includes('playing')) {
            isPlaying = true;
            console.log('[LockinAudio] SoundCloud playing detected via playControl');
          }
        }
        // Check for m-playing class on playControls wrapper
        if (!isPlaying) {
          const playControls = document.querySelector('.playControls');
          if (playControls && playControls.className.includes('m-playing')) {
            isPlaying = true;
            console.log('[LockinAudio] SoundCloud playing detected via m-playing class');
          }
        }
        // Check button aria-label
        if (!isPlaying) {
          const pauseBtn = document.querySelector('button[aria-label="Pause current"]');
          if (pauseBtn) {
            isPlaying = true;
            console.log('[LockinAudio] SoundCloud playing detected via Pause button');
          }
        }
      }
      
      // Method 5: Spotify-specific: Multiple detection methods
      if (!isPlaying && location.hostname.includes('spotify.com')) {
        // Check button data-testid and aria-label
        const playPauseBtn = document.querySelector('[data-testid="control-button-playpause"]');
        if (playPauseBtn) {
          const label = playPauseBtn.getAttribute('aria-label')?.toLowerCase() || '';
          if (label.includes('pause')) {
            isPlaying = true;
            console.log('[LockinAudio] Spotify playing detected via playpause button');
          }
        }
        // Check for progress bar movement indicator
        if (!isPlaying) {
          const progressBar = document.querySelector('[data-testid="playback-progressbar"]');
          if (progressBar) {
            const progressTrack = progressBar.querySelector('[data-testid="progress-bar"]');
            if (progressTrack) {
              const style = progressTrack.getAttribute('style') || '';
              // If there's a transform with non-zero value, music is playing
              if (style.includes('transform') && !style.includes('0%') && !style.includes('translateX(0)')) {
                isPlaying = true;
                console.log('[LockinAudio] Spotify playing detected via progress transform');
              }
            }
          }
        }
      }
      
      state.isPlaying = isPlaying;
    } catch (error) {
      console.error('[LockinAudio] Error extracting track info:', error);
    }
  }

  // Parse time string (e.g., "3:45" or "1:23:45") to seconds
  function parseTimeString(timeStr) {
    if (!timeStr) return 0;
    const parts = timeStr.trim().split(':').map(Number);
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    } else if (parts.length === 2) {
      return parts[0] * 60 + parts[1];
    }
    return parseInt(timeStr) || 0;
  }

  // Try to set up audio analysis, with retry
  let setupAttempts = 0;
  const maxSetupAttempts = 10;
  
  function trySetup() {
    if (setupAttempts >= maxSetupAttempts) {
      console.log('[LockinAudio] Max setup attempts reached, using simulation');
      return;
    }
    
    setupAttempts++;
    
    if (!supportsAudioAccess) {
      console.log('[LockinAudio] Platform does not support audio access, using simulation');
      return;
    }
    
    if (setupAudioAnalysis()) {
      console.log('[LockinAudio] Audio analysis set up successfully');
    } else {
      // Retry after delay
      setTimeout(trySetup, 1000);
    }
  }
  
  // Start setup immediately
  setTimeout(trySetup, 100);

  // Extract track info immediately on load
  extractTrackInfo();
  
  // OPTIMIZED: Fast initial polling for 2 seconds (100ms = 10fps), then slow down significantly
  let pollCount = 0;
  const fastPollInterval = setInterval(() => {
    extractTrackInfo();
    pollCount++;
    if (pollCount >= 20) { // 20 * 100ms = 2 seconds of fast polling
      clearInterval(fastPollInterval);
    }
  }, 100);

  // OPTIMIZED: Slow update loop - 500ms (2fps) for CPU efficiency
  // Music metadata doesn't change frequently, so this is more than sufficient
  setTimeout(() => {
    setInterval(() => {
      // Only poll when document is visible to save CPU
      // BUT also poll if forced (after next/previous commands)
      if (document.visibilityState === 'visible' || window.__lockinForceTrackPoll) {
        extractTrackInfo();
      }
    }, 500);
  }, 2000);
  
  // ====== MEDIASESSION METADATA CHANGE DETECTION ======
  // The critical insight: MediaSession.metadata is populated ASYNCHRONOUSLY by the music platform
  // We need to detect when it changes and re-extract artwork
  let lastMediaSessionTitle = '';
  let artworkRetryCount = 0;
  const maxArtworkRetries = 20; // 20 * 250ms = 5 seconds of retries
  
  function checkMediaSessionForArtwork() {
    const state = window.__lockinAudioState; // CRITICAL: Get reference to state
    if (!state) {
      console.log('[LockinAudio] checkMediaSession: No state available');
      return;
    }
    
    try {
      if (navigator.mediaSession && navigator.mediaSession.metadata) {
        const meta = navigator.mediaSession.metadata;
        const currentTitle = meta.title || '';
        
        // Detect song change via MediaSession
        if (currentTitle && currentTitle !== lastMediaSessionTitle) {
          console.log('[LockinAudio] MediaSession title changed:', lastMediaSessionTitle, '->', currentTitle);
          lastMediaSessionTitle = currentTitle;
          artworkRetryCount = 0; // Reset retry counter for new song
          
          // Update title/artist from MediaSession (authoritative source)
          if (meta.title) state.track.title = meta.title;
          if (meta.artist) state.track.artist = meta.artist;
          if (meta.album) state.track.album = meta.album;
          
          // Immediately try to get artwork
          const artworks = meta.artwork;
          if (artworks && artworks.length > 0) {
            // Sort by size (largest first)
            const sorted = [...artworks].sort((a, b) => {
              const sizeA = parseInt(a.sizes?.split('x')[0] || '0');
              const sizeB = parseInt(b.sizes?.split('x')[0] || '0');
              return sizeB - sizeA;
            });
            const bestArtwork = sorted[0].src;
            if (bestArtwork && bestArtwork.length > 10 && !bestArtwork.includes('data:')) {
              state.artworkUrl = bestArtwork;
              console.log('[LockinAudio] Got artwork from MediaSession on song change:', bestArtwork.slice(0, 60));
              artworkRetryCount = maxArtworkRetries; // Stop retrying
            }
          }
        }
        
        // Check if we're missing artwork but have a valid title
        const hasValidTitle = currentTitle && currentTitle.length > 0;
        const missingArtwork = !state.artworkUrl || state.artworkUrl.length < 10;
        
        if (hasValidTitle && missingArtwork && artworkRetryCount < maxArtworkRetries) {
          artworkRetryCount++;
          
          // Try to get artwork from MediaSession
          const artworks = meta.artwork;
          if (artworks && artworks.length > 0) {
            // Sort by size (largest first)
            const sorted = [...artworks].sort((a, b) => {
              const sizeA = parseInt(a.sizes?.split('x')[0] || '0');
              const sizeB = parseInt(b.sizes?.split('x')[0] || '0');
              return sizeB - sizeA;
            });
            
            const bestArtwork = sorted[0].src;
            if (bestArtwork && bestArtwork.length > 10 && !bestArtwork.includes('data:')) {
              state.artworkUrl = bestArtwork;
              console.log('[LockinAudio] Got artwork on retry ' + artworkRetryCount + ' from MediaSession:', bestArtwork.slice(0, 60));
              artworkRetryCount = maxArtworkRetries; // Stop retrying
            }
          }
          
          // If still missing, log retry attempt (but not every time to avoid spam)
          if ((!state.artworkUrl || state.artworkUrl.length < 10) && artworkRetryCount % 4 === 0) {
            console.log('[LockinAudio] Artwork retry ' + artworkRetryCount + '/' + maxArtworkRetries + ' - MediaSession artwork:', meta.artwork?.length || 0, 'entries');
          }
        }
      }
    } catch (e) {
      console.log('[LockinAudio] MediaSession check error:', e);
    }
  }
  
  // OPTIMIZED: Check MediaSession less frequently (500ms interval)
  // Artwork changes are rare and don't need instant detection
  // BUT also check if forced (after next/previous commands)
  setInterval(() => {
    if (document.visibilityState === 'visible' || window.__lockinForceTrackPoll) {
      checkMediaSessionForArtwork();
    }
  }, 500);
  // Also check immediately
  setTimeout(checkMediaSessionForArtwork, 100);
  
  // Handle navigation - use URL polling instead of MutationObserver for CPU efficiency
  let lastUrl = location.href;
  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      setupAttempts = 0;
      analyser = null;
      source = null;
      mediaElement = null;
      // Fast polling on navigation too
      pollCount = 0;
      setTimeout(trySetup, 100);
    }
  }, 1000); // Check URL every second
  
  console.log('[LockinAudio] Audio bridge injected');
  console.log('[LockinAudio] Platform config:', JSON.stringify(config));
  console.log('[LockinAudio] MediaSession available:', !!navigator.mediaSession);
  console.log('[LockinAudio] MediaSession metadata:', navigator.mediaSession?.metadata ? {
    title: navigator.mediaSession.metadata.title,
    artist: navigator.mediaSession.metadata.artist,
    artworkCount: navigator.mediaSession.metadata.artwork?.length
  } : 'none');
})();
    `;

    await tab.view.webContents.executeJavaScript(script);
  }

  /**
   * Poll tab for current audio data
   */
  private async pollTabData(tab: AudioBridgeTab): Promise<void> {
    if (!tab.view || tab.view.webContents.isDestroyed()) {
      this.disconnectTab(tab.tabId);
      return;
    }

    try {
      const state = await tab.view.webContents.executeJavaScript(`
        window.__lockinAudioState ? JSON.parse(JSON.stringify({
          frequencyData: window.__lockinAudioState.frequencyData.slice(0, 512), // Reduce data size
          timeDomainData: window.__lockinAudioState.timeDomainData.slice(0, 512),
          bands: window.__lockinAudioState.bands,
          volume: window.__lockinAudioState.volume,
          isPeak: window.__lockinAudioState.isPeak,
          isPlaying: window.__lockinAudioState.isPlaying,
          track: window.__lockinAudioState.track,
          artworkUrl: window.__lockinAudioState.artworkUrl
        })) : null
      `);

      if (!state) return;

      // Convert arrays back to Uint8Array
      const audioData: AudioData = {
        frequencyData: new Uint8Array(state.frequencyData),
        timeDomainData: new Uint8Array(state.timeDomainData),
        bands: state.bands as FrequencyBands,
        volume: state.volume,
        isPeak: state.isPeak
      };

      const trackInfo: TrackInfo = {
        title: state.track.title || 'Unknown',
        artist: state.track.artist || 'Unknown',
        album: state.track.album || '',
        duration: state.track.duration || 0,
        currentTime: state.track.currentTime || 0,
        isLive: state.track.isLive || false
      };

      const playbackState: PlaybackState = {
        isPlaying: state.isPlaying,
        isPaused: !state.isPlaying,
        isBuffering: false,
        isMuted: false,
        volume: 1,
        playbackRate: 1,
        shuffle: false,
        repeat: 'none'
      };

      // Notify callbacks
      this.audioCallbacks.forEach(cb => cb(tab.tabId, audioData));

      // Track info changed? Only notify if title actually changed meaningfully
      const titleChanged = trackInfo.title !== tab.lastTrackInfo?.title && 
                          trackInfo.title !== 'Unknown' && 
                          trackInfo.title.length > 0;
      
      if (titleChanged) {
        console.log(`[AudioBridge] Track changed to: ${trackInfo.title}`);
        tab.lastTrackInfo = trackInfo;
        
        // When track changes, assume playing (autoplay during playlist transitions)
        if (playbackState.isPaused && tab.lastPlaybackState.isPlaying) {
          console.log('[AudioBridge] Track changed during playback - assuming still playing');
          playbackState.isPlaying = true;
          playbackState.isPaused = false;
        }
        this.trackCallbacks.forEach(cb => cb(tab.tabId, trackInfo));
        
        // ALSO send artwork immediately with track change (don't wait for separate callback)
        // This ensures disc updates at same time as title
        if (state.artworkUrl && state.artworkUrl.length > 10) {
          tab.artworkUrl = state.artworkUrl;
          this.artworkCallbacks.forEach(cb => cb(tab.tabId, state.artworkUrl));
        }
      }

      // Playback state handling with debounce for pauses
      // ALWAYS cancel pause debounce when we detect playing - regardless of state change
      // This fixes the bug where stale pause notifications fire after music resumes
      if (playbackState.isPlaying && (tab as any).pauseDebounceTimer) {
        console.log(`[AudioBridge] Cancelling pause debounce - music is playing`);
        clearTimeout((tab as any).pauseDebounceTimer);
        (tab as any).pauseDebounceTimer = null;
      }
      
      // Playback state changed?
      if (playbackState.isPlaying !== tab.lastPlaybackState.isPlaying) {
        // Check if we're in cooldown period (user just clicked play/pause)
        // During cooldown, skip polling updates to avoid reverting the optimistic UI update
        const cooldownUntil = (tab as any).playbackCooldownUntil || 0;
        if (Date.now() < cooldownUntil) {
          console.log(`[AudioBridge] Skipping playback update during cooldown`);
          // Still update local state but don't emit to avoid UI flicker
          tab.lastPlaybackState = playbackState;
          return;
        }
        
        // Clear any existing pause debounce (also handled above, but be defensive)
        if ((tab as any).pauseDebounceTimer) {
          clearTimeout((tab as any).pauseDebounceTimer);
          (tab as any).pauseDebounceTimer = null;
        }
        
        if (playbackState.isPlaying) {
          // Playing → notify immediately
          console.log(`[AudioBridge] Playback state: PLAYING`);
          tab.lastPlaybackState = playbackState;
          this.playbackCallbacks.forEach(cb => cb(tab.tabId, playbackState));
          
          // OPTIMIZED: Rapid polling to catch new track info (song switch scenario)
          // Poll every 100ms for 1 second (was 50ms - halved CPU usage)
          if ((tab as any).rapidPollTimer) {
            clearInterval((tab as any).rapidPollTimer);
          }
          let rapidCount = 0;
          (tab as any).rapidPollTimer = setInterval(() => {
            this.pollTabData(tab);
            rapidCount++;
            if (rapidCount >= 10) { // 10 * 100ms = 1 second of rapid polling
              clearInterval((tab as any).rapidPollTimer);
              (tab as any).rapidPollTimer = null;
            }
          }, 100);
        } else {
          // Pausing → debounce to handle song transitions (wait 500ms)
          // Store the paused state for verification in the timeout
          const pausedState = { ...playbackState };
          console.log(`[AudioBridge] Playback state: PAUSED (debouncing 500ms)`);
          (tab as any).pauseDebounceTimer = setTimeout(() => {
            // Only notify if still paused after debounce AND we haven't already notified
            // Check the current polled state, not just lastPlaybackState
            if (!tab.lastPlaybackState.isPlaying) {
              console.log(`[AudioBridge] Skipping pause notification - already notified`);
              return;
            }
            console.log(`[AudioBridge] Confirmed pause after debounce`);
            tab.lastPlaybackState = pausedState;
            this.playbackCallbacks.forEach(cb => cb(tab.tabId, pausedState));
          }, 500);
        }
      }

      // Artwork changed?
      const artworkChanged = state.artworkUrl && state.artworkUrl !== tab.artworkUrl;
      const hasArtwork = state.artworkUrl && state.artworkUrl.length > 10;
      
      if (artworkChanged && hasArtwork) {
        console.log(`[AudioBridge] Artwork changed for ${tab.tabId}: ${state.artworkUrl?.slice(0, 60)}`);
        tab.artworkUrl = state.artworkUrl;
        this.artworkCallbacks.forEach(cb => cb(tab.tabId, state.artworkUrl));
        // Clear any retry timer since we found artwork
        if ((tab as any).artworkRetryTimer) {
          clearTimeout((tab as any).artworkRetryTimer);
          (tab as any).artworkRetryTimer = null;
        }
      } else if (!hasArtwork && tab.lastTrackInfo?.title && !tab.artworkUrl && playbackState.isPlaying) {
        // No artwork found yet for playing track - schedule rapid retry
        // Don't spam logs, only log once per track
        if (!(tab as any).loggedMissingArtwork || (tab as any).loggedMissingArtwork !== tab.lastTrackInfo.title) {
          console.log(`[AudioBridge] Searching for artwork: ${tab.lastTrackInfo.title}`);
          (tab as any).loggedMissingArtwork = tab.lastTrackInfo.title;
          
          // Schedule rapid retry for artwork extraction (every 500ms for 5 seconds)
          if ((tab as any).artworkRetryTimer) {
            clearTimeout((tab as any).artworkRetryTimer);
          }
          let retryCount = 0;
          const retryForArtwork = () => {
            if (retryCount >= 10 || tab.artworkUrl) {
              (tab as any).artworkRetryTimer = null;
              return;
            }
            retryCount++;
            console.log(`[AudioBridge] Artwork retry ${retryCount}/10 for: ${tab.lastTrackInfo.title}`);
            this.pollTabData(tab);
            (tab as any).artworkRetryTimer = setTimeout(retryForArtwork, 500);
          };
          (tab as any).artworkRetryTimer = setTimeout(retryForArtwork, 500);
        }
      }

      tab.lastAudioData = audioData;
    } catch (error) {
      // Log polling errors for debugging
      console.log(`[AudioBridge] Poll error for ${tab.tabId}:`, (error as Error).message);
    }
  }

  /**
   * Execute a playback control command
   */
  async executeControl(tabId: string, action: 'play' | 'pause' | 'toggle' | 'next' | 'previous'): Promise<boolean> {
    const tab = this.tabs.get(tabId);
    if (!tab) {
      console.log(`[AudioBridge] executeControl: Tab ${tabId} not found in connected tabs`);
      console.log(`[AudioBridge] Connected tabs:`, Array.from(this.tabs.keys()));
      return false;
    }
    
    if (tab.view.webContents.isDestroyed()) {
      console.log(`[AudioBridge] executeControl: Tab ${tabId} webContents is destroyed`);
      return false;
    }

    const config = getPlatformConfig(tab.platform);
    console.log(`[AudioBridge] executeControl: ${action} on ${tab.platform} (tab ${tabId})`);
    
    try {
      let script = '';
      
      switch (action) {
        case 'play':
        case 'pause':
        case 'toggle':
          if (config.selectors.mediaElement) {
            script = `
              (function() {
                // Try media element first (most reliable for SoundCloud, YouTube, etc.)
                const media = document.querySelector('${config.selectors.mediaElement}');
                if (media) {
                  console.log('[LockinMusic] Found media element, current paused state:', media.paused);
                  try {
                    ${action === 'toggle' ? `
                    if (media.paused) {
                      media.play().catch(e => console.log('[LockinMusic] play() failed:', e));
                    } else {
                      media.pause();
                    }
                    ` : action === 'play' ? 'media.play().catch(e => console.log("[LockinMusic] play() failed:", e));' : 'media.pause();'}
                    return { success: true, method: 'media', wasPaused: media.paused };
                  } catch (e) {
                    console.log('[LockinMusic] Media control failed:', e);
                  }
                }
                
                // Fallback to button click (use specific selectors to avoid clicking wrong button)
                const selectors = '${config.selectors.playButton}'.split(', ');
                for (const sel of selectors) {
                  try {
                    const btn = document.querySelector(sel.trim());
                    if (btn) {
                      console.log('[LockinMusic] Clicking play button:', sel);
                      btn.click();
                      return { success: true, method: 'button', selector: sel };
                    }
                  } catch (e) {}
                }
                return { success: false, reason: 'No media or button found' };
              })()
            `;
          } else {
            script = `
              (function() {
                const selectors = '${config.selectors.playButton}'.split(', ');
                for (const sel of selectors) {
                  try {
                    const btn = document.querySelector(sel.trim());
                    if (btn) {
                      console.log('[LockinMusic] Clicking play button:', sel);
                      btn.click();
                      return { success: true, method: 'button', selector: sel };
                    }
                  } catch (e) {}
                }
                return { success: false, reason: 'No play button found' };
              })()
            `;
          }
          break;
        
        case 'next':
          script = `
            (function() {
              const selectors = '${config.selectors.nextButton}'.split(', ');
              for (const sel of selectors) {
                const btn = document.querySelector(sel.trim());
                if (btn) {
                  console.log('[LockinMusic] Clicking next button:', sel);
                  btn.click();
                  return { success: true, selector: sel };
                }
              }
              console.log('[LockinMusic] No next button found for selectors:', selectors);
              return { success: false, reason: 'No next button found' };
            })()
          `;
          break;
        
        case 'previous':
          script = `
            (function() {
              const selectors = '${config.selectors.prevButton}'.split(', ');
              for (const sel of selectors) {
                const btn = document.querySelector(sel.trim());
                if (btn) {
                  console.log('[LockinMusic] Clicking previous button:', sel);
                  btn.click();
                  return { success: true, selector: sel };
                }
              }
              console.log('[LockinMusic] No previous button found for selectors:', selectors);
              return { success: false, reason: 'No previous button found' };
            })()
          `;
          break;
      }

      const result = await tab.view.webContents.executeJavaScript(script);
      console.log(`[AudioBridge] executeControl result:`, result);
      
      // Set cooldown flag to prevent polling from reverting the optimistic UI update
      // The renderer already did an optimistic update, so we just need to prevent polling
      // from reading stale state and reverting it
      if (result?.success && (action === 'play' || action === 'pause' || action === 'toggle')) {
        (tab as any).playbackCooldownUntil = Date.now() + 400; // 400ms cooldown
        console.log(`[AudioBridge] Set playback cooldown for tab ${tabId}`);
      }
      
      // CRITICAL: After next/previous, trigger rapid polling to detect track change
      // This is needed because the tab might not be visible, so normal polling is paused
      if (result?.success && (action === 'next' || action === 'previous')) {
        console.log(`[AudioBridge] Triggering rapid poll after ${action} for track change detection`);
        this.triggerRapidPollForTrackChange(tab);
      }
      
      return result?.success ?? false;
    } catch (error) {
      console.error(`[AudioBridge] Control action ${action} failed:`, error);
      return false;
    }
  }

  /**
   * Seek to a specific time
   */
  async seek(tabId: string, time: number): Promise<boolean> {
    const tab = this.tabs.get(tabId);
    if (!tab || tab.view.webContents.isDestroyed()) return false;

    const config = getPlatformConfig(tab.platform);
    
    if (!config.selectors.mediaElement) return false;

    try {
      await tab.view.webContents.executeJavaScript(`
        const media = document.querySelector('${config.selectors.mediaElement}');
        if (media) media.currentTime = ${time};
      `);
      return true;
    } catch (error) {
      console.error(`[AudioBridge] Seek failed:`, error);
      return false;
    }
  }

  /**
   * Set volume
   */
  async setVolume(tabId: string, level: number): Promise<boolean> {
    const tab = this.tabs.get(tabId);
    if (!tab || tab.view.webContents.isDestroyed()) return false;

    const config = getPlatformConfig(tab.platform);
    
    if (!config.selectors.mediaElement) return false;

    try {
      await tab.view.webContents.executeJavaScript(`
        const media = document.querySelector('${config.selectors.mediaElement}');
        if (media) media.volume = ${Math.max(0, Math.min(1, level))};
      `);
      return true;
    } catch (error) {
      console.error(`[AudioBridge] Set volume failed:`, error);
      return false;
    }
  }

  /**
   * Get all connected tabs
   */
  getConnectedTabs(): string[] {
    return Array.from(this.tabs.keys()).filter(id => this.tabs.get(id)?.isConnected);
  }

  /**
   * Trigger rapid polling after next/previous to detect track change
   * This is needed because normal polling is paused when tab is not visible
   */
  private triggerRapidPollForTrackChange(tab: AudioBridgeTab): void {
    // Clear existing rapid poll timer if any
    if ((tab as any).rapidPollTimer) {
      clearInterval((tab as any).rapidPollTimer);
    }

    // Also tell the injected script to poll aggressively even if hidden
    // by setting a flag that bypasses the visibility check
    tab.view.webContents.executeJavaScript(`
      window.__lockinForceTrackPoll = true;
      // Extract track info immediately
      if (typeof extractTrackInfo === 'function') extractTrackInfo();
      // Keep forcing for 3 seconds
      setTimeout(() => { window.__lockinForceTrackPoll = false; }, 3000);
    `).catch(() => {});

    let rapidPollCount = 0;
    const maxRapidPolls = 15; // 15 * 200ms = 3 seconds of rapid polling
    
    (tab as any).rapidPollTimer = setInterval(async () => {
      rapidPollCount++;
      
      // Poll from main process too
      await this.pollTabData(tab);
      
      if (rapidPollCount >= maxRapidPolls) {
        clearInterval((tab as any).rapidPollTimer);
        (tab as any).rapidPollTimer = null;
        console.log(`[AudioBridge] Rapid poll for track change completed`);
      }
    }, 200);
  }

  /**
   * Clean up all connections
   */
  destroy(): void {
    for (const tabId of this.tabs.keys()) {
      this.disconnectTab(tabId);
    }
    this.audioCallbacks = [];
    this.trackCallbacks = [];
    this.playbackCallbacks = [];
    this.artworkCallbacks = [];
    console.log('[AudioBridge] Service destroyed');
  }
}

// Singleton
let audioBridgeService: AudioBridgeService | null = null;

export function getAudioBridgeService(): AudioBridgeService {
  if (!audioBridgeService) {
    audioBridgeService = new AudioBridgeService();
  }
  return audioBridgeService;
}

