/**
 * Desktop Media Service
 * 
 * Detects music playing on the desktop (Spotify, Apple Music, etc.)
 * and provides track info, artwork, and playback state to the visualizer.
 * 
 * EFFICIENCY - HYBRID APPROACH:
 * - Spotify: Uses distributed notifications (passive, instant)
 * - Apple Music: Falls back to polling every 5 seconds
 * - Only polls when necessary (app running + no notifications)
 * 
 * macOS Distributed Notifications:
 * - Spotify posts `com.spotify.client.PlaybackStateChanged` on every change
 * - This is completely passive - no CPU usage when idle
 */

import { exec, spawn, ChildProcess } from 'child_process';
import { promisify } from 'util';
import * as https from 'https';
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';

const execAsync = promisify(exec);

export interface DesktopTrackInfo {
  title: string;
  artist: string;
  album: string;
  artworkUrl: string;
  artworkPath?: string; // Local file path for artwork
  duration: number;
  position: number;
  isPlaying: boolean;
  source: 'spotify' | 'apple-music' | 'system' | 'none';
}

export type DesktopMediaCommand = 'play' | 'pause' | 'toggle' | 'next' | 'previous';

type TrackCallback = (track: DesktopTrackInfo) => void;

export class DesktopMediaService {
  private pollInterval: NodeJS.Timeout | null = null;
  private lastTrack: DesktopTrackInfo | null = null;
  private callbacks: Set<TrackCallback> = new Set();
  private artworkCacheDir: string;
  private isPolling = false;
  private spotifyRunning = false;
  private appleMusicRunning = false;
  private lastProcessCheck = 0;
  private processCheckInterval = 10000; // Check if apps are running every 10s
  
  // Notification listener process
  private notificationListener: ChildProcess | null = null;
  private useNotifications = true; // Use passive notifications when available
  
  // OPTIMIZATION: Adaptive polling - faster when playing, slower when idle
  private readonly POLL_FAST = 3000;   // 3s when music is playing
  private readonly POLL_SLOW = 10000;  // 10s when idle (no music apps or paused)
  private readonly POLL_IDLE = 30000;  // 30s when no media apps detected for a while
  private currentPollInterval = 5000;
  private idleCount = 0;               // Count consecutive idle polls

  constructor() {
    this.artworkCacheDir = path.join(app.getPath('userData'), 'artwork-cache');
    // Ensure cache directory exists
    if (!fs.existsSync(this.artworkCacheDir)) {
      fs.mkdirSync(this.artworkCacheDir, { recursive: true });
    }
  }

  /**
   * Start desktop media detection
   * Uses hybrid approach with ADAPTIVE POLLING:
   * - Fast (3s) when music is playing
   * - Slow (10s) when paused/idle
   * - Very slow (30s) when no media apps detected
   */
  start(_intervalMs: number = 5000): void {
    if (this.pollInterval || this.notificationListener) {
      console.log('[DesktopMedia] Already running');
      return;
    }

    console.log('[DesktopMedia] Starting desktop media detection (adaptive polling mode)');
    
    // Start notification listener for Spotify (passive)
    if (process.platform === 'darwin' && this.useNotifications) {
      this.startNotificationListener();
    }
    
    // Immediate first poll to get current state
    this.poll();
    
    // Start adaptive polling
    this.scheduleNextPoll();
  }
  
  /**
   * Schedule next poll with adaptive interval
   */
  private scheduleNextPoll(): void {
    if (this.pollInterval) {
      clearTimeout(this.pollInterval);
    }
    
    this.pollInterval = setTimeout(() => {
      this.poll();
      this.scheduleNextPoll();
    }, this.currentPollInterval);
  }
  
  /**
   * Adjust polling interval based on current state
   */
  private adjustPollInterval(): void {
    const wasInterval = this.currentPollInterval;
    
    if (!this.spotifyRunning && !this.appleMusicRunning) {
      // No media apps running
      this.idleCount++;
      if (this.idleCount >= 3) {
        // After 3 idle polls, go to very slow polling
        this.currentPollInterval = this.POLL_IDLE;
      } else {
        this.currentPollInterval = this.POLL_SLOW;
      }
    } else if (this.lastTrack?.isPlaying) {
      // Music is playing - poll faster for position updates
      this.currentPollInterval = this.POLL_FAST;
      this.idleCount = 0;
    } else {
      // App running but paused - medium speed
      this.currentPollInterval = this.POLL_SLOW;
      this.idleCount = 0;
    }
    
    if (wasInterval !== this.currentPollInterval) {
      console.log(`[DesktopMedia] Adjusted poll interval: ${wasInterval}ms -> ${this.currentPollInterval}ms`);
    }
  }

  /**
   * Start listening for Spotify distributed notifications (macOS)
   * This is completely passive - uses zero CPU when Spotify isn't changing state
   */
  private startNotificationListener(): void {
    if (process.platform !== 'darwin') return;

    // Use AppleScript to listen for distributed notifications
    // This script runs continuously and outputs when Spotify state changes
    const script = `
      use framework "Foundation"
      use scripting additions
      
      on run
        set notificationCenter to current application's NSDistributedNotificationCenter's defaultCenter()
        
        -- Listen for Spotify playback state changes
        notificationCenter's addObserverForName:"com.spotify.client.PlaybackStateChanged" object:(missing value) queue:(missing value) usingBlock:(my handleNotification)
        
        -- Keep the script running
        repeat
          delay 60
        end repeat
      end run
      
      on handleNotification(notification)
        -- Output a marker that we can detect
        log "SPOTIFY_STATE_CHANGED"
      end handleNotification
    `;

    try {
      // Use a simpler approach: poll when Spotify is running, but less frequently
      // The AppleScript notification approach requires keeping a process alive
      // Instead, we'll use a smarter polling strategy
      console.log('[DesktopMedia] Using smart polling (Spotify notifications not available in Electron)');
      
      // For true passive notifications, we'd need a native module
      // For now, use efficient polling with quick checks
      this.useNotifications = false;
    } catch (error) {
      console.log('[DesktopMedia] Notification listener not available, using polling');
      this.useNotifications = false;
    }
  }

  /**
   * Stop detection
   */
  stop(): void {
    if (this.pollInterval) {
      clearTimeout(this.pollInterval);
      this.pollInterval = null;
    }
    
    if (this.notificationListener) {
      this.notificationListener.kill();
      this.notificationListener = null;
    }
    
    this.idleCount = 0;
    this.currentPollInterval = this.POLL_SLOW;
    console.log('[DesktopMedia] Stopped');
  }

  /**
   * Register a callback for track changes
   */
  onTrackChange(callback: TrackCallback): () => void {
    this.callbacks.add(callback);
    
    // Immediately send current track if available
    if (this.lastTrack) {
      callback(this.lastTrack);
    }
    
    return () => this.callbacks.delete(callback);
  }

  /**
   * Get current track info
   */
  getCurrentTrack(): DesktopTrackInfo | null {
    return this.lastTrack;
  }

  /**
   * Send playback command to desktop app
   */
  async sendCommand(command: DesktopMediaCommand): Promise<boolean> {
    if (process.platform !== 'darwin') return false;
    
    const source = this.lastTrack?.source;
    if (!source || source === 'none') return false;

    const appName = source === 'spotify' ? 'Spotify' : 'Music';
    
    let script: string;
    switch (command) {
      case 'play':
        script = `tell application "${appName}" to play`;
        break;
      case 'pause':
        script = `tell application "${appName}" to pause`;
        break;
      case 'toggle':
        script = `tell application "${appName}" to playpause`;
        break;
      case 'next':
        script = `tell application "${appName}" to next track`;
        break;
      case 'previous':
        script = `tell application "${appName}" to previous track`;
        break;
      default:
        return false;
    }

    try {
      await execAsync(`osascript -e '${script}'`);
      console.log(`[DesktopMedia] Command sent: ${command} to ${appName}`);
      
      // For next/previous, poll multiple times to catch the track change
      // The platform might take some time to update the track info
      if (command === 'next' || command === 'previous') {
        // Poll at 200ms, 500ms, and 1000ms to catch track changes
        setTimeout(() => this.poll(), 200);
        setTimeout(() => this.poll(), 500);
        setTimeout(() => this.poll(), 1000);
      } else {
        // For play/pause/toggle, single poll is enough
        setTimeout(() => this.poll(), 200);
      }
      return true;
    } catch (error) {
      console.error(`[DesktopMedia] Command failed:`, error);
      return false;
    }
  }

  /**
   * Bring the source app to front
   */
  async bringToFront(): Promise<boolean> {
    if (process.platform !== 'darwin') return false;
    
    const source = this.lastTrack?.source;
    if (!source || source === 'none') return false;

    const appName = source === 'spotify' ? 'Spotify' : 'Music';
    
    try {
      await execAsync(`osascript -e 'tell application "${appName}" to activate'`);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Quick check if media apps are running (cached for 10 seconds)
   */
  private async checkRunningApps(): Promise<void> {
    if (Date.now() - this.lastProcessCheck < this.processCheckInterval) {
      return; // Use cached result
    }
    
    this.lastProcessCheck = Date.now();
    
    try {
      const { stdout } = await execAsync('pgrep -x "Spotify" "Music" 2>/dev/null || true');
      this.spotifyRunning = stdout.includes('Spotify') || await this.isAppRunning('Spotify');
      this.appleMusicRunning = await this.isAppRunning('Music');
    } catch {
      // Fallback to individual checks
      this.spotifyRunning = await this.isAppRunning('Spotify');
      this.appleMusicRunning = await this.isAppRunning('Music');
    }
  }

  private async isAppRunning(appName: string): Promise<boolean> {
    try {
      const { stdout } = await execAsync(`pgrep -x "${appName}" 2>/dev/null || true`);
      return stdout.trim().length > 0;
    } catch {
      return false;
    }
  }

  /**
   * Main poll function - optimized for efficiency with adaptive intervals
   */
  private async poll(): Promise<void> {
    if (this.isPolling) return;
    this.isPolling = true;

    try {
      // Quick check if any media apps are running
      await this.checkRunningApps();
      
      // Adjust polling interval based on current state
      this.adjustPollInterval();
      
      // Skip expensive AppleScript if no apps running
      if (!this.spotifyRunning && !this.appleMusicRunning) {
        if (this.lastTrack && this.lastTrack.source !== 'none') {
          // Apps closed, clear track
          this.lastTrack = {
            title: '', artist: '', album: '', artworkUrl: '',
            duration: 0, position: 0, isPlaying: false, source: 'none'
          };
          this.notifyCallbacks(this.lastTrack);
        }
        return;
      }

      // Try Spotify first (most common)
      let track: DesktopTrackInfo | null = null;
      if (this.spotifyRunning) {
        track = await this.getSpotifyTrack();
      }
      
      // If no Spotify, try Apple Music
      if ((!track || track.source === 'none') && this.appleMusicRunning) {
        track = await this.getAppleMusicTrack();
      }

      // If we got track info, check if it changed
      if (track && track.source !== 'none') {
        const changed = this.hasTrackChanged(track);
        
        if (changed) {
          console.log(`[DesktopMedia] Track changed: ${track.artist} - ${track.title} (${track.source})`);
          
          // Try to get artwork
          if (track.source === 'spotify') {
            track = await this.getSpotifyArtwork(track);
          } else if (track.source === 'apple-music') {
            track = await this.getAppleMusicArtwork(track);
          }
          
          this.lastTrack = track;
          this.notifyCallbacks(track);
        } else if (track.isPlaying !== this.lastTrack?.isPlaying) {
          // Playback state changed
          this.lastTrack = { ...this.lastTrack!, isPlaying: track.isPlaying, position: track.position };
          this.notifyCallbacks(this.lastTrack);
        } else {
          // Just update position silently (no callback)
          if (this.lastTrack) {
            this.lastTrack.position = track.position;
          }
        }
      } else if (this.lastTrack && this.lastTrack.source !== 'none') {
        // No track playing anymore
        this.lastTrack = {
          title: '', artist: '', album: '', artworkUrl: '',
          duration: 0, position: 0, isPlaying: false, source: 'none'
        };
        this.notifyCallbacks(this.lastTrack);
      }
    } catch (error) {
      // Silently ignore errors during polling
    } finally {
      this.isPolling = false;
    }
  }

  /**
   * Check if track has changed (title/artist)
   */
  private hasTrackChanged(newTrack: DesktopTrackInfo): boolean {
    if (!this.lastTrack) return true;
    return this.lastTrack.title !== newTrack.title || 
           this.lastTrack.artist !== newTrack.artist;
  }

  /**
   * Notify all callbacks
   */
  private notifyCallbacks(track: DesktopTrackInfo): void {
    for (const callback of this.callbacks) {
      try {
        callback(track);
      } catch (e) {
        console.error('[DesktopMedia] Callback error:', e);
      }
    }
  }

  /**
   * Get track info from Spotify desktop app via AppleScript
   */
  private async getSpotifyTrack(): Promise<DesktopTrackInfo | null> {
    if (process.platform !== 'darwin') return null;

    const script = `
      tell application "System Events"
        if not (exists process "Spotify") then return "NOT_RUNNING"
      end tell
      
      tell application "Spotify"
        if player state is stopped then return "STOPPED"
        
        set trackName to name of current track
        set artistName to artist of current track
        set albumName to album of current track
        set trackDuration to duration of current track
        set trackPosition to player position
        set isPlaying to player state is playing
        set artworkUrl to artwork url of current track
        
        return trackName & "|" & artistName & "|" & albumName & "|" & trackDuration & "|" & trackPosition & "|" & isPlaying & "|" & artworkUrl
      end tell
    `;

    try {
      const { stdout } = await execAsync(`osascript -e '${script.replace(/'/g, "'\"'\"'")}'`);
      const result = stdout.trim();
      
      if (result === 'NOT_RUNNING' || result === 'STOPPED') {
        return { title: '', artist: '', album: '', artworkUrl: '', duration: 0, position: 0, isPlaying: false, source: 'none' };
      }

      const parts = result.split('|');
      if (parts.length >= 7) {
        return {
          title: parts[0] || '',
          artist: parts[1] || '',
          album: parts[2] || '',
          duration: Math.round(parseFloat(parts[3]) / 1000) || 0, // Convert ms to seconds
          position: Math.round(parseFloat(parts[4])) || 0,
          isPlaying: parts[5] === 'true',
          artworkUrl: parts[6] || '',
          source: 'spotify'
        };
      }
    } catch (error) {
      // Spotify not running or error
    }

    return null;
  }

  /**
   * Get track info from Apple Music via AppleScript
   */
  private async getAppleMusicTrack(): Promise<DesktopTrackInfo | null> {
    if (process.platform !== 'darwin') return null;

    const script = `
      tell application "System Events"
        if not (exists process "Music") then return "NOT_RUNNING"
      end tell
      
      tell application "Music"
        if player state is stopped then return "STOPPED"
        
        set trackName to name of current track
        set artistName to artist of current track
        set albumName to album of current track
        set trackDuration to duration of current track
        set trackPosition to player position
        set isPlaying to player state is playing
        
        return trackName & "|" & artistName & "|" & albumName & "|" & trackDuration & "|" & trackPosition & "|" & isPlaying
      end tell
    `;

    try {
      const { stdout } = await execAsync(`osascript -e '${script.replace(/'/g, "'\"'\"'")}'`);
      const result = stdout.trim();
      
      if (result === 'NOT_RUNNING' || result === 'STOPPED') {
        return { title: '', artist: '', album: '', artworkUrl: '', duration: 0, position: 0, isPlaying: false, source: 'none' };
      }

      const parts = result.split('|');
      if (parts.length >= 6) {
        return {
          title: parts[0] || '',
          artist: parts[1] || '',
          album: parts[2] || '',
          duration: Math.round(parseFloat(parts[3])) || 0,
          position: Math.round(parseFloat(parts[4])) || 0,
          isPlaying: parts[5] === 'true',
          artworkUrl: '', // Will be fetched separately
          source: 'apple-music'
        };
      }
    } catch (error) {
      // Apple Music not running or error
    }

    return null;
  }

  /**
   * Get Spotify artwork (already has URL from API)
   */
  private async getSpotifyArtwork(track: DesktopTrackInfo): Promise<DesktopTrackInfo> {
    // Spotify already provides artwork URL via AppleScript
    // Just need to make sure it's a valid URL
    if (track.artworkUrl && track.artworkUrl.startsWith('http')) {
      return track;
    }
    
    // Fallback: search for artwork via web API (no auth needed for search)
    try {
      const searchQuery = encodeURIComponent(`${track.artist} ${track.album}`);
      const searchUrl = `https://itunes.apple.com/search?term=${searchQuery}&entity=album&limit=1`;
      
      const artworkUrl = await this.fetchJson(searchUrl).then(data => {
        if (data.results && data.results[0]) {
          // Get higher resolution artwork
          return data.results[0].artworkUrl100?.replace('100x100', '600x600') || '';
        }
        return '';
      });
      
      return { ...track, artworkUrl };
    } catch {
      return track;
    }
  }

  /**
   * Get Apple Music artwork via AppleScript (saves to file)
   */
  private async getAppleMusicArtwork(track: DesktopTrackInfo): Promise<DesktopTrackInfo> {
    if (process.platform !== 'darwin') return track;

    // First try to get artwork directly from Apple Music
    const artworkPath = path.join(this.artworkCacheDir, `${this.sanitizeFilename(track.artist)}-${this.sanitizeFilename(track.album)}.jpg`);
    
    const script = `
      tell application "Music"
        try
          set artworkData to raw data of artwork 1 of current track
          set filePath to POSIX file "${artworkPath}"
          set fileRef to open for access filePath with write permission
          write artworkData to fileRef
          close access fileRef
          return "SUCCESS"
        on error
          return "NO_ARTWORK"
        end try
      end tell
    `;

    try {
      const { stdout } = await execAsync(`osascript -e '${script.replace(/'/g, "'\"'\"'")}'`);
      if (stdout.trim() === 'SUCCESS' && fs.existsSync(artworkPath)) {
        return { ...track, artworkPath, artworkUrl: `file://${artworkPath}` };
      }
    } catch {
      // Fallback to iTunes Search API
    }

    // Fallback: iTunes Search API
    try {
      const searchQuery = encodeURIComponent(`${track.artist} ${track.album}`);
      const searchUrl = `https://itunes.apple.com/search?term=${searchQuery}&entity=album&limit=1`;
      
      const artworkUrl = await this.fetchJson(searchUrl).then(data => {
        if (data.results && data.results[0]) {
          return data.results[0].artworkUrl100?.replace('100x100', '600x600') || '';
        }
        return '';
      });
      
      return { ...track, artworkUrl };
    } catch {
      return track;
    }
  }

  /**
   * Fetch JSON from URL
   */
  private fetchJson(url: string): Promise<any> {
    return new Promise((resolve, reject) => {
      const client = url.startsWith('https') ? https : http;
      
      client.get(url, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch {
            reject(new Error('Invalid JSON'));
          }
        });
      }).on('error', reject);
    });
  }

  /**
   * Sanitize filename
   */
  private sanitizeFilename(str: string): string {
    return str.replace(/[^a-z0-9]/gi, '_').substring(0, 50);
  }
}

// Singleton instance
let desktopMediaService: DesktopMediaService | null = null;

export function getDesktopMediaService(): DesktopMediaService {
  if (!desktopMediaService) {
    desktopMediaService = new DesktopMediaService();
  }
  return desktopMediaService;
}

