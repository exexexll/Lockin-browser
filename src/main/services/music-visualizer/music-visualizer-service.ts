/**
 * MusicVisualizerService
 * Main coordinator for music detection, visualization, and browser theming
 */

import { BrowserWindow, BrowserView, ipcMain } from 'electron';
import {
  MusicPlatform,
  MusicTabState,
  AudioData,
  TrackInfo,
  PlaybackState,
  ColorPalette,
  VibrancyState,
  MusicControlCommand,
  VisualizationType,
  DEFAULT_COLOR_PALETTE,
  createDefaultAudioData,
  DEFAULT_TRACK_INFO,
  DEFAULT_PLAYBACK_STATE
} from '../../types/music';
import { detectPlatform, isMusicPlatform } from './platform-configs';
import { getColorExtractionService, ColorExtractionService } from './color-extraction-service';
import { getAudioBridgeService, AudioBridgeService } from './audio-bridge-service';
import { getDesktopMediaService, DesktopMediaService, DesktopTrackInfo } from './desktop-media-service';

// Special tab ID prefix for desktop media sources
const DESKTOP_TAB_PREFIX = 'desktop-';
const SPOTIFY_DESKTOP_TAB_ID = 'desktop-spotify';
const APPLE_MUSIC_DESKTOP_TAB_ID = 'desktop-apple-music';

interface MusicTab {
  tabId: string;
  view: BrowserView;
  platform: MusicPlatform;
  state: MusicTabState;
  isActive: boolean;
}

type StateChangeCallback = (state: MusicTabState) => void;
type VibrancyChangeCallback = (state: VibrancyState) => void;

export class MusicVisualizerService {
  private musicTabs: Map<string, MusicTab> = new Map();
  private activeTabId: string | null = null;
  private mainWindow: BrowserWindow | null = null;
  
  private colorService: ColorExtractionService;
  private audioBridge: AudioBridgeService;
  private desktopMedia: DesktopMediaService;
  
  private vibrancyState: VibrancyState = {
    isActive: false,
    sourceTabId: null,
    colors: null,
    transitionDuration: 300,
    mode: 'gradient'
  };
  
  private stateCallbacks: StateChangeCallback[] = [];
  
  // Optimization: Prevent redundant color extraction calls
  private pendingColorExtractionUrls: Set<string> = new Set();
  private lastColorExtractionTime: number = 0;
  
  // Track hidden desktop tabs (user dismissed them)
  private hiddenDesktopTabs: Set<string> = new Set();
  private vibrancyCallbacks: VibrancyChangeCallback[] = [];
  
  private audioDataBuffer: Map<string, AudioData[]> = new Map();
  private bufferSize = 5; // Smooth over 5 frames
  
  private isInitialized = false;
  private ipcHandlersRegistered = false;
  
  // Track which source started playing first (for priority)
  private firstPlayingSource: 'browser' | 'desktop' | null = null;

  constructor() {
    this.colorService = getColorExtractionService();
    this.audioBridge = getAudioBridgeService();
    this.desktopMedia = getDesktopMediaService();
    this.setupAudioBridgeCallbacks();
    this.setupDesktopMediaCallbacks();
    console.log('[MusicVisualizer] Service created');
  }

  /**
   * Initialize the service with the main window
   */
  init(mainWindow: BrowserWindow): void {
    if (this.isInitialized) return;
    
    this.mainWindow = mainWindow;
    this.setupIPCHandlers();
    this.isInitialized = true;
    
    // Start desktop media detection (polls every 2 seconds for efficiency)
    this.desktopMedia.start(2000);
    
    console.log('[MusicVisualizer] Service initialized with desktop media detection');
  }
  
  /**
   * Set up callbacks for desktop media (Spotify, Apple Music desktop apps)
   */
  private setupDesktopMediaCallbacks(): void {
    this.desktopMedia.onTrackChange(async (track: DesktopTrackInfo) => {
      console.log(`[MusicVisualizer] Desktop track update: ${track.artist} - ${track.title} (playing: ${track.isPlaying}, source: ${track.source})`);
      
      // Determine the tab ID based on source
      const tabId = track.source === 'spotify' ? SPOTIFY_DESKTOP_TAB_ID : 
                    track.source === 'apple-music' ? APPLE_MUSIC_DESKTOP_TAB_ID : null;
      
      if (!tabId || track.source === 'none') {
        // Desktop media stopped, remove desktop tabs
        this.removeDesktopTabs();
        return;
      }

      // Track priority: first to play wins
      if (track.isPlaying && !this.firstPlayingSource) {
        this.firstPlayingSource = 'desktop';
        console.log('[MusicVisualizer] First playing source: desktop');
      }

      // Get or create the desktop music tab
      let desktopTab = this.musicTabs.get(tabId);
      
      if (!desktopTab) {
        // Check if tab was hidden by user - unhide when music starts playing
        if (this.hiddenDesktopTabs.has(tabId) && track.isPlaying) {
          console.log(`[MusicVisualizer] Unhiding desktop tab due to playback: ${tabId}`);
          this.hiddenDesktopTabs.delete(tabId);
        } else if (this.hiddenDesktopTabs.has(tabId)) {
          // Tab was hidden and not playing - don't recreate it
          return;
        }
        
        // Create new desktop music tab (no BrowserView - it's a virtual tab)
        const platform: MusicPlatform = track.source === 'spotify' ? 'spotify' : 'apple-music';
        
        const tabState: MusicTabState = {
          tabId,
          platform,
          playback: {
            isPlaying: track.isPlaying,
            isPaused: !track.isPlaying,
            position: track.position,
            duration: track.duration,
            volume: 1,
            isMuted: false,
            repeatMode: 'off',
            shuffleEnabled: false
          },
          track: {
            title: track.title,
            artist: track.artist,
            album: track.album,
            duration: track.duration,
            currentTime: track.position,
            isLive: false
          },
          artwork: {
            url: track.artworkUrl || '',
            colors: { ...DEFAULT_COLOR_PALETTE }
          },
          audioData: createDefaultAudioData(),
          audioAccessLevel: 'simulated',
          lastUpdated: Date.now(),
          startedAt: track.isPlaying ? Date.now() : 0,
          isVisualizerExpanded: false,
          isVibrancyActive: false,
          visualizationType: 'waveform',
          isDesktopSource: true // Mark as desktop source
        };

        desktopTab = {
          tabId,
          view: null as any, // No BrowserView for desktop sources
          platform,
          state: tabState,
          isActive: false
        };

        this.musicTabs.set(tabId, desktopTab);
        console.log(`[MusicVisualizer] Created desktop music tab: ${tabId}`);
        
        // Notify renderer of new tab
        this.sendToRenderer('music:state-update', tabState);
      }

      // Update existing tab
      const state = desktopTab.state;
      state.track.title = track.title;
      state.track.artist = track.artist;
      state.track.album = track.album;
      state.track.duration = track.duration;
      state.track.currentTime = track.position;
      state.playback.isPlaying = track.isPlaying;
      state.playback.isPaused = !track.isPlaying;
      state.playback.position = track.position;
      state.playback.duration = track.duration;
      state.lastUpdated = Date.now();

      // Update startedAt when playback starts
      if (track.isPlaying && !state.startedAt) {
        state.startedAt = Date.now();
      } else if (!track.isPlaying) {
        state.startedAt = 0;
      }

      // Handle artwork change
      if (track.artworkUrl && track.artworkUrl !== state.artwork.url) {
        state.artwork.url = track.artworkUrl;
        
        // Extract colors from artwork
        console.log(`[MusicVisualizer] Extracting colors for desktop artwork: ${track.artworkUrl.slice(0, 60)}`);
        const colors = await this.colorService.extractColors(track.artworkUrl, track.title);
        state.artwork.colors = colors;
        
        // Send artwork update
        this.sendToRenderer('music:artwork-changed', {
          tabId,
          artwork: state.artwork
        });

        // Update vibrancy if this is the source
        if (this.vibrancyState.isActive && this.vibrancyState.sourceTabId === tabId) {
          this.updateVibrancy(colors);
        }
      }

      // Send track update to renderer
      this.sendToRenderer('music:track-changed', {
        tabId,
        track: state.track
      });

      // Send playback update
      this.sendToRenderer('music:playback-changed', {
        tabId,
        playback: state.playback
      });

      // Notify state change
      this.notifyStateChange(desktopTab);
    });
    
    console.log('[MusicVisualizer] Desktop media callbacks registered');
  }

  /**
   * Remove all desktop media tabs
   */
  private removeDesktopTabs(): void {
    const desktopTabIds = [SPOTIFY_DESKTOP_TAB_ID, APPLE_MUSIC_DESKTOP_TAB_ID];
    
    for (const tabId of desktopTabIds) {
      this.hideDesktopTab(tabId);
    }
    
    // Clear first playing source if it was desktop
    if (this.firstPlayingSource === 'desktop') {
      this.firstPlayingSource = null;
    }
  }

  /**
   * Hide/dismiss a specific desktop media tab from the UI
   * Also pauses the audio - tab reappears when audio plays again
   */
  hideDesktopTab(tabId: string): boolean {
    if (!this.musicTabs.has(tabId)) {
      return false;
    }
    
    console.log(`[MusicVisualizer] Hiding desktop tab and pausing audio: ${tabId}`);
    
    // Pause the desktop app audio
    if (this.isDesktopTab(tabId)) {
      this.desktopMedia.sendCommand('pause').catch((err: Error) => {
        console.log('[MusicVisualizer] Failed to pause desktop audio:', err.message);
      });
    }
    
    // Track that this tab was dismissed by user
    this.hiddenDesktopTabs.add(tabId);
    
    // If this was the vibrancy source, disable vibrancy
    if (this.vibrancyState.sourceTabId === tabId) {
      this.disableVibrancy();
    }
    
    // If this was the active tab, clear it
    if (this.activeTabId === tabId) {
      this.activeTabId = null;
    }
    
    this.musicTabs.delete(tabId);
    this.sendToRenderer('music:tab-removed', { tabId });
    
    return true;
  }

  /**
   * Check if a tab ID is a desktop media source
   */
  private isDesktopTab(tabId: string): boolean {
    return tabId.startsWith(DESKTOP_TAB_PREFIX);
  }

  /**
   * Set up IPC handlers for renderer communication
   */
  private setupIPCHandlers(): void {
    // Prevent duplicate registration
    if (this.ipcHandlersRegistered) return;
    
    // Safety: remove any existing handlers first (hot reload fix)
    try {
      ipcMain.removeHandler('music:control');
      ipcMain.removeHandler('music:toggle-vibrancy');
      ipcMain.removeHandler('music:set-visualization');
      ipcMain.removeHandler('music:get-state');
      ipcMain.removeHandler('music:get-all-tabs');
      ipcMain.removeHandler('music:get-vibrancy');
      ipcMain.removeHandler('music:activate-desktop-app');
      ipcMain.removeHandler('music:hide-desktop-tab');
    } catch (e) {
      // Handlers may not exist
    }
    
    this.ipcHandlersRegistered = true;

    // Music control commands
    ipcMain.handle('music:control', async (_event, command: MusicControlCommand) => {
      return this.executeControl(command);
    });

    // Toggle vibrancy
    ipcMain.handle('music:toggle-vibrancy', async (_event, { tabId }: { tabId: string }) => {
      return await this.toggleVibrancy(tabId);
    });

    // Set visualization type
    ipcMain.handle('music:set-visualization', async (_event, { tabId, type }: { tabId: string; type: VisualizationType }) => {
      return this.setVisualizationType(tabId, type);
    });

    // Get current state
    ipcMain.handle('music:get-state', async (_event, tabId: string) => {
      return this.getTabState(tabId);
    });

    // Get all music tabs - also trigger color extraction for tabs missing colors
    ipcMain.handle('music:get-all-tabs', async () => {
      // Background trigger: extract colors for tabs that have artwork but default colors
      this.triggerPendingColorExtraction();
      return this.getAllMusicTabStates();
    });

    // Get vibrancy state
    ipcMain.handle('music:get-vibrancy', async () => {
      return this.vibrancyState;
    });

    // Activate desktop app (when user clicks on desktop music tab)
    ipcMain.handle('music:activate-desktop-app', async () => {
      return this.activateDesktopApp();
    });

    // Hide/dismiss a desktop music tab from the UI (user can close it)
    ipcMain.handle('music:hide-desktop-tab', async (_event, tabId: string) => {
      return this.hideDesktopTab(tabId);
    });

    console.log('[MusicVisualizer] IPC handlers registered');
  }

  /**
   * Remove IPC handlers
   */
  private removeIPCHandlers(): void {
    if (!this.ipcHandlersRegistered) return;
    
    try {
      ipcMain.removeHandler('music:control');
      ipcMain.removeHandler('music:toggle-vibrancy');
      ipcMain.removeHandler('music:set-visualization');
      ipcMain.removeHandler('music:get-state');
      ipcMain.removeHandler('music:get-all-tabs');
      ipcMain.removeHandler('music:get-vibrancy');
      ipcMain.removeHandler('music:activate-desktop-app');
      ipcMain.removeHandler('music:hide-desktop-tab');
    } catch (e) {
      // Handlers may not exist
    }
    
    this.ipcHandlersRegistered = false;
  }

  /**
   * Set up callbacks from AudioBridgeService
   */
  private setupAudioBridgeCallbacks(): void {
    // Audio data updates - DISABLED for CPU optimization
    // The renderer now uses CSS animations instead of real audio data
    // This was causing high CPU usage (20fps audio data streaming)
    this.audioBridge.onAudioData((tabId, audioData) => {
      // Only store locally, don't send to renderer (saves CPU)
      const tab = this.musicTabs.get(tabId);
      if (!tab) return;
      tab.state.audioData = audioData;
      // Note: We intentionally don't call sendToRenderer here to save CPU
      // The visualizer uses CSS animations that don't need real audio data
    });

    // Track info updates
    this.audioBridge.onTrackInfo(async (tabId, trackInfo) => {
      const tab = this.musicTabs.get(tabId);
      if (!tab) return;

      tab.state.track = trackInfo;
      tab.state.lastUpdated = Date.now();

      this.sendToRenderer('music:track-changed', {
        tabId,
        track: trackInfo
      });

      // Notify state change
      this.notifyStateChange(tab);
    });

    // Playback state updates
    this.audioBridge.onPlaybackState(async (tabId, playbackState) => {
      const tab = this.musicTabs.get(tabId);
      if (!tab) return;

      const wasPlaying = tab.state.playback.isPlaying;
      tab.state.playback = playbackState;
      tab.state.lastUpdated = Date.now();

      // Track started playing
      if (!wasPlaying && playbackState.isPlaying) {
        tab.state.startedAt = Date.now();
        
        // When music starts playing, trigger immediate color extraction if colors are still default
        // This ensures vibrancy colors are available ASAP
        const isDefaultColors = tab.state.artwork.colors.vibrant === '#6366f1';
        const hasArtwork = tab.state.artwork.url && tab.state.artwork.url.length > 10;
        
        if (isDefaultColors && hasArtwork) {
          console.log(`[MusicVisualizer] Playback started with default colors, extracting...`);
          const trackTitle = tab.state.track?.title || 'Unknown';
          const colors = await this.colorService.extractColors(tab.state.artwork.url, trackTitle);
          
          if (colors.vibrant !== '#6366f1') {
            tab.state.artwork.colors = colors;
            this.sendToRenderer('music:artwork-changed', { tabId, artwork: tab.state.artwork });
            this.sendToRenderer('music:colors-extracted', { tabId, colors });
            
            // Update vibrancy if active
            if (this.vibrancyState.isActive && this.vibrancyState.sourceTabId === tabId) {
              this.updateVibrancy(colors);
            }
          }
        }
      }
      
      // Music stopped playing - auto-disable vibrancy if this tab was the source
      if (wasPlaying && !playbackState.isPlaying) {
        if (this.vibrancyState.isActive && this.vibrancyState.sourceTabId === tabId) {
          console.log(`[MusicVisualizer] Music paused on vibrancy source tab - disabling vibrancy`);
          this.disableVibrancy();
        }
      }

      this.sendToRenderer('music:playback-changed', {
        tabId,
        playback: playbackState
      });

      // Notify state change
      this.notifyStateChange(tab);
    });

    // Artwork updates
    this.audioBridge.onArtworkChange(async (tabId, artworkUrl) => {
      const tab = this.musicTabs.get(tabId);
      if (!tab) return;

      console.log(`[MusicVisualizer] onArtworkChange: tabId=${tabId.slice(0,8)}, url=${artworkUrl?.slice(0,60)}`);

      // CRITICAL: Set artwork URL IMMEDIATELY before async color extraction
      // This ensures getAllMusicTabs returns the URL even while colors are being extracted
      tab.state.artwork.url = artworkUrl;
      
      console.log(`[MusicVisualizer] Sending music:artwork-changed to renderer with url=${tab.state.artwork.url?.slice(0,60)}`);
      
      // Send immediate artwork update with existing colors (renderer can show image right away)
      this.sendToRenderer('music:artwork-changed', {
        tabId,
        artwork: tab.state.artwork
      });

      // Extract colors from new artwork (pass track title for procedural fallback)
      const trackTitle = tab.state.track?.title || 'Unknown';
      console.log(`[MusicVisualizer] Extracting colors for: ${trackTitle}`);
      
      let colors = await this.colorService.extractColors(artworkUrl, trackTitle);
      
      // If we got default colors and have artwork URL, retry once with slight delay
      // This handles cases where the image hasn't fully loaded yet
      if (colors.vibrant === '#6366f1' && artworkUrl && artworkUrl.length > 10) {
        console.log(`[MusicVisualizer] First extraction got defaults, retrying in 500ms...`);
        await new Promise(r => setTimeout(r, 500));
        colors = await this.colorService.extractColors(artworkUrl, trackTitle);
      }

      // Update colors after extraction completes
      tab.state.artwork.colors = colors;

      // Send updated artwork with new colors
      this.sendToRenderer('music:artwork-changed', {
        tabId,
        artwork: tab.state.artwork
      });

      this.sendToRenderer('music:colors-extracted', {
        tabId,
        colors
      });

      // Update vibrancy if this tab is the source
      if (this.vibrancyState.isActive && this.vibrancyState.sourceTabId === tabId) {
        this.updateVibrancy(colors);
      }

      // Notify state change
      this.notifyStateChange(tab);
    });

    console.log('[MusicVisualizer] Audio bridge callbacks registered');
  }

  /**
   * Register a tab as a potential music source
   */
  async registerTab(tabId: string, view: BrowserView, url: string): Promise<boolean> {
    const platform = detectPlatform(url);
    
    if (platform === 'unknown' && !(await this.hasMediaElement(view))) {
      return false;
    }

    console.log(`[MusicVisualizer] Registering tab ${tabId} as ${platform}`);

    // Create tab state
    const tabState: MusicTabState = {
      tabId,
      platform,
      playback: { ...DEFAULT_PLAYBACK_STATE },
      track: { ...DEFAULT_TRACK_INFO },
      artwork: {
        url: '',
        colors: { ...DEFAULT_COLOR_PALETTE }
      },
      audioData: createDefaultAudioData(),
      audioAccessLevel: 'none',
      lastUpdated: Date.now(),
      startedAt: 0,
      isVisualizerExpanded: false,
      isVibrancyActive: false,
      visualizationType: 'waveform'
    };

    const musicTab: MusicTab = {
      tabId,
      view,
      platform,
      state: tabState,
      isActive: false
    };

    this.musicTabs.set(tabId, musicTab);

    // Connect audio bridge
    const connected = await this.audioBridge.connectTab(tabId, view, platform);
    if (connected) {
      tabState.audioAccessLevel = platform !== 'spotify' && platform !== 'apple-music' ? 'full' : 'simulated';
    }

    // Send initial state to renderer
    this.sendToRenderer('music:state-update', tabState);

    return true;
  }

  /**
   * Unregister a tab
   */
  unregisterTab(tabId: string): void {
    const tab = this.musicTabs.get(tabId);
    if (!tab) return;

    console.log(`[MusicVisualizer] Unregistering tab ${tabId}`);

    // Disconnect audio bridge
    this.audioBridge.disconnectTab(tabId);

    // Clear audio buffer
    this.audioDataBuffer.delete(tabId);

    // If this was the vibrancy source, disable vibrancy
    if (this.vibrancyState.sourceTabId === tabId) {
      this.disableVibrancy();
    }

    // If this was the active tab, find another
    if (this.activeTabId === tabId) {
      this.activeTabId = null;
      // Find another playing tab
      for (const [id, t] of this.musicTabs) {
        if (id !== tabId && t.state.playback.isPlaying) {
          this.activeTabId = id;
          break;
        }
      }
    }

    this.musicTabs.delete(tabId);

    // Notify renderer
    this.sendToRenderer('music:tab-removed', { tabId });
  }

  /**
   * Check if tab URL changed to a non-music site
   */
  handleUrlChange(tabId: string, newUrl: string): void {
    const tab = this.musicTabs.get(tabId);
    if (!tab) return;

    const newPlatform = detectPlatform(newUrl);
    
    // If navigated away from music site, unregister
    if (newPlatform === 'unknown' && !isMusicPlatform(newUrl)) {
      this.unregisterTab(tabId);
    } else if (newPlatform !== tab.platform) {
      // Platform changed, re-register
      tab.platform = newPlatform;
      tab.state.platform = newPlatform;
      
      // Reconnect audio bridge
      this.audioBridge.disconnectTab(tabId);
      this.audioBridge.connectTab(tabId, tab.view, newPlatform);
    }
  }

  /**
   * Force refresh a tab's music state (useful after page reload)
   * Clears stale artwork and triggers fresh extraction
   */
  forceRefresh(tabId: string): void {
    const tab = this.musicTabs.get(tabId);
    if (!tab) return;

    console.log(`[MusicVisualizer] Force refreshing tab ${tabId}`);
    
    // Keep track info but clear artwork to force re-extraction
    // Don't clear completely as it causes UI flicker
    // The audio bridge will send new artwork when available
    
    // Notify renderer that we're refreshing (they should keep existing data until new arrives)
    this.sendToRenderer('music:refreshing', { tabId });
  }

  /**
   * Check if a tab is registered as a music tab
   */
  isTabRegistered(tabId: string): boolean {
    return this.musicTabs.has(tabId);
  }

  /**
   * Check if a BrowserView has a media element
   */
  private async hasMediaElement(view: BrowserView): Promise<boolean> {
    try {
      const result = await view.webContents.executeJavaScript(`
        !!document.querySelector('audio, video')
      `);
      return result;
    } catch {
      return false;
    }
  }

  /**
   * Smooth audio data over multiple frames
   */
  private smoothAudioData(tabId: string, newData: AudioData): AudioData {
    let buffer = this.audioDataBuffer.get(tabId);
    if (!buffer) {
      buffer = [];
      this.audioDataBuffer.set(tabId, buffer);
    }

    buffer.push(newData);
    if (buffer.length > this.bufferSize) {
      buffer.shift();
    }

    if (buffer.length < 2) return newData;

    // Average bands
    const avgBands = {
      subBass: 0,
      bass: 0,
      lowMid: 0,
      mid: 0,
      highMid: 0,
      treble: 0,
      air: 0
    };

    for (const data of buffer) {
      avgBands.subBass += data.bands.subBass;
      avgBands.bass += data.bands.bass;
      avgBands.lowMid += data.bands.lowMid;
      avgBands.mid += data.bands.mid;
      avgBands.highMid += data.bands.highMid;
      avgBands.treble += data.bands.treble;
      avgBands.air += data.bands.air;
    }

    const len = buffer.length;
    return {
      frequencyData: newData.frequencyData,
      timeDomainData: newData.timeDomainData,
      bands: {
        subBass: avgBands.subBass / len,
        bass: avgBands.bass / len,
        lowMid: avgBands.lowMid / len,
        mid: avgBands.mid / len,
        highMid: avgBands.highMid / len,
        treble: avgBands.treble / len,
        air: avgBands.air / len
      },
      volume: buffer.reduce((sum, d) => sum + d.volume, 0) / len,
      isPeak: newData.isPeak
    };
  }

  /**
   * Execute a playback control command
   */
  async executeControl(command: MusicControlCommand): Promise<boolean> {
    const tabId = command.tabId;
    const tab = this.musicTabs.get(tabId);
    
    console.log(`[MusicVisualizer] executeControl: ${command.action} for tab ${tabId}`);
    console.log(`[MusicVisualizer] Registered music tabs:`, Array.from(this.musicTabs.keys()));
    
    if (!tab) {
      console.log(`[MusicVisualizer] executeControl: Tab ${tabId} not registered as music tab`);
      return false;
    }

    // Handle desktop media controls via AppleScript
    if (this.isDesktopTab(tabId)) {
      console.log(`[MusicVisualizer] Routing control to desktop media: ${command.action}`);

    switch (command.action) {
      case 'play':
          return this.desktopMedia.sendCommand('play');
      case 'pause':
          return this.desktopMedia.sendCommand('pause');
      case 'toggle':
          return this.desktopMedia.sendCommand('toggle');
        case 'next':
          return this.desktopMedia.sendCommand('next');
        case 'previous':
          return this.desktopMedia.sendCommand('previous');
        default:
          // Seek/volume not supported for desktop media
          return false;
      }
    }

    // Handle browser tab controls via audio bridge
    switch (command.action) {
      case 'play':
      case 'pause':
      case 'toggle':
      case 'next':
      case 'previous':
        return this.audioBridge.executeControl(tabId, command.action);
      
      case 'seek':
        return this.audioBridge.seek(tabId, command.time ?? 0);
      
      case 'volume':
        return this.audioBridge.setVolume(tabId, command.level ?? 1);
      
      default:
        return false;
    }
  }

  /**
   * Bring desktop media app to front (called when user clicks on desktop tab)
   */
  async activateDesktopApp(): Promise<boolean> {
    return this.desktopMedia.bringToFront();
  }

  /**
   * Toggle vibrancy mode for the browser
   */
  async toggleVibrancy(tabId: string): Promise<boolean> {
    const tab = this.musicTabs.get(tabId);
    if (!tab) return false;

    if (this.vibrancyState.isActive && this.vibrancyState.sourceTabId === tabId) {
      // Disable vibrancy
      return this.disableVibrancy();
    } else {
      // Enable vibrancy with this tab as source
      return await this.enableVibrancy(tabId);
    }
  }

  /**
   * Enable vibrancy mode
   */
  private async enableVibrancy(tabId: string): Promise<boolean> {
    const tab = this.musicTabs.get(tabId);
    if (!tab) return false;

    let colors = tab.state.artwork.colors;
    const artworkUrl = tab.state.artwork.url;
    const isDefaultColors = colors.vibrant === '#6366f1';
    
    // If colors are still default but we have an artwork URL, extract colors immediately
    if (isDefaultColors && artworkUrl && artworkUrl.length > 10) {
      console.log(`[MusicVisualizer] Vibrancy enabled with default colors, extracting now...`);
      const trackTitle = tab.state.track?.title || 'Unknown';
      const extractedColors = await this.colorService.extractColors(artworkUrl, trackTitle);
      
      // Update tab state if we got real colors
      if (extractedColors.vibrant !== '#6366f1') {
        colors = extractedColors;
        tab.state.artwork = { url: artworkUrl, colors };
        
        // Notify renderer of artwork update
        this.sendToRenderer('music:artwork-changed', { tabId, artwork: tab.state.artwork });
        this.sendToRenderer('music:colors-extracted', { tabId, colors });
      }
    }

    this.vibrancyState = {
      isActive: true,
      sourceTabId: tabId,
      colors: colors,
      transitionDuration: 300,
      mode: 'gradient'
    };

    tab.state.isVibrancyActive = true;

    // Notify renderer
    this.sendToRenderer('music:vibrancy-changed', this.vibrancyState);
    this.notifyVibrancyChange();

    // If we still have default colors, schedule a re-check after artwork extraction might complete
    if (colors.vibrant === '#6366f1') {
      console.log(`[MusicVisualizer] Scheduling color re-extraction for vibrancy...`);
      setTimeout(async () => {
        if (!this.vibrancyState.isActive || this.vibrancyState.sourceTabId !== tabId) return;
        
        const currentTab = this.musicTabs.get(tabId);
        if (!currentTab) return;
        
        // Re-check if we have better colors now
        const currentColors = currentTab.state.artwork.colors;
        if (currentColors.vibrant !== '#6366f1' && this.vibrancyState.colors?.vibrant === '#6366f1') {
          this.updateVibrancy(currentColors);
          console.log(`[MusicVisualizer] Updated vibrancy with extracted colors`);
        }
      }, 1000);
    }

    console.log(`[MusicVisualizer] Vibrancy enabled from tab ${tabId}`);
    return true;
  }

  /**
   * Disable vibrancy mode
   */
  private disableVibrancy(): boolean {
    if (this.vibrancyState.sourceTabId) {
      const tab = this.musicTabs.get(this.vibrancyState.sourceTabId);
      if (tab) {
        tab.state.isVibrancyActive = false;
      }
    }

    this.vibrancyState = {
      isActive: false,
      sourceTabId: null,
      colors: null,
      transitionDuration: 300,
      mode: 'gradient'
    };

    // Notify renderer
    this.sendToRenderer('music:vibrancy-changed', this.vibrancyState);
    this.notifyVibrancyChange();

    console.log('[MusicVisualizer] Vibrancy disabled');
    return true;
  }

  /**
   * Update vibrancy colors
   */
  private updateVibrancy(colors: ColorPalette): void {
    if (!this.vibrancyState.isActive) return;

    this.vibrancyState.colors = colors;
    this.sendToRenderer('music:vibrancy-changed', this.vibrancyState);
    this.notifyVibrancyChange();
  }

  /**
   * Set visualization type for a tab
   */
  setVisualizationType(tabId: string, type: VisualizationType): boolean {
    const tab = this.musicTabs.get(tabId);
    if (!tab) return false;

    tab.state.visualizationType = type;
    this.sendToRenderer('music:state-update', tab.state);
    this.notifyStateChange(tab);

    return true;
  }

  /**
   * Get tab state
   */
  getTabState(tabId: string): MusicTabState | null {
    return this.musicTabs.get(tabId)?.state || null;
  }

  /**
   * Get all music tab states
   */
  getAllMusicTabStates(): MusicTabState[] {
    return Array.from(this.musicTabs.values()).map(t => t.state);
  }

  /**
   * Trigger color extraction for tabs that have artwork but still have default colors
   * This ensures colors are available when vibrancy is toggled
   * Optimized: Throttled to prevent spam and deduped by URL
   */
  private triggerPendingColorExtraction(): void {
    // Throttle: Only allow once per 500ms
    const now = Date.now();
    if (now - this.lastColorExtractionTime < 500) {
      return;
    }
    this.lastColorExtractionTime = now;
    
    for (const tab of this.musicTabs.values()) {
      const hasArtwork = tab.state.artwork.url && tab.state.artwork.url.length > 10;
      const hasDefaultColors = tab.state.artwork.colors.vibrant === '#6366f1';
      const artworkUrl = tab.state.artwork.url;
      
      // Skip if no artwork, already has colors, or already extracting this URL
      if (!hasArtwork || !hasDefaultColors || this.pendingColorExtractionUrls.has(artworkUrl)) {
        continue;
      }
      
        console.log(`[MusicVisualizer] Triggering pending color extraction for ${tab.tabId}`);
        const trackTitle = tab.state.track?.title || 'Unknown';
      
      // Mark as pending to prevent duplicate calls
      this.pendingColorExtractionUrls.add(artworkUrl);
        
        // Fire async extraction - don't await, just let it run in background
      this.colorService.extractColors(artworkUrl, trackTitle).then(colors => {
        this.pendingColorExtractionUrls.delete(artworkUrl);
        
          if (colors.vibrant !== '#6366f1') {
            tab.state.artwork.colors = colors;
            this.sendToRenderer('music:artwork-changed', { tabId: tab.tabId, artwork: tab.state.artwork });
            this.sendToRenderer('music:colors-extracted', { tabId: tab.tabId, colors });
            
            // Update vibrancy if this tab is the source
            if (this.vibrancyState.isActive && this.vibrancyState.sourceTabId === tab.tabId) {
              this.updateVibrancy(colors);
            }
          }
        }).catch(err => {
        this.pendingColorExtractionUrls.delete(artworkUrl);
          console.log(`[MusicVisualizer] Background extraction failed:`, err.message);
        });
    }
  }

  /**
   * Get the currently active (playing) music tab
   */
  getActiveTab(): MusicTabState | null {
    if (this.activeTabId) {
      return this.musicTabs.get(this.activeTabId)?.state || null;
    }

    // Find any playing tab
    for (const tab of this.musicTabs.values()) {
      if (tab.state.playback.isPlaying) {
        this.activeTabId = tab.tabId;
        return tab.state;
      }
    }

    return null;
  }

  /**
   * Get vibrancy state
   */
  getVibrancyState(): VibrancyState {
    return this.vibrancyState;
  }

  /**
   * Register callbacks
   */
  onStateChange(callback: StateChangeCallback): void {
    this.stateCallbacks.push(callback);
  }

  onVibrancyChange(callback: VibrancyChangeCallback): void {
    this.vibrancyCallbacks.push(callback);
  }

  /**
   * Send message to ALL renderer windows (for multi-window support)
   * This ensures breakout windows also receive music state updates
   */
  private sendToRenderer(channel: string, data: unknown): void {
    // Broadcast to all windows, not just main window
    const allWindows = BrowserWindow.getAllWindows();
    for (const win of allWindows) {
      if (!win.isDestroyed()) {
        try {
          win.webContents.send(channel, data);
        } catch {
          // Silently ignore destroyed webContents
        }
      }
    }
  }

  /**
   * Notify state change callbacks
   */
  private notifyStateChange(tab: MusicTab): void {
    for (const callback of this.stateCallbacks) {
      callback(tab.state);
    }
  }

  /**
   * Notify vibrancy change callbacks
   */
  private notifyVibrancyChange(): void {
    for (const callback of this.vibrancyCallbacks) {
      callback(this.vibrancyState);
    }
  }

  /**
   * Check if a URL is a music platform
   */
  static isMusicUrl(url: string): boolean {
    return detectPlatform(url) !== 'unknown';
  }

  /**
   * Clean up service
   */
  destroy(): void {
    // Unregister all tabs
    for (const tabId of this.musicTabs.keys()) {
      this.unregisterTab(tabId);
    }

    // Remove IPC handlers
    this.removeIPCHandlers();

    // Clear callbacks
    this.stateCallbacks = [];
    this.vibrancyCallbacks = [];

    // Clear state
    this.mainWindow = null;
    this.isInitialized = false;

    console.log('[MusicVisualizer] Service destroyed');
  }
}

// Singleton
let musicVisualizerService: MusicVisualizerService | null = null;

export function getMusicVisualizerService(): MusicVisualizerService {
  if (!musicVisualizerService) {
    musicVisualizerService = new MusicVisualizerService();
  }
  return musicVisualizerService;
}

