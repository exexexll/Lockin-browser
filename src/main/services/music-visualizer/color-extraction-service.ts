/**
 * ColorExtractionService
 * Extracts dominant colors from album artwork using node-vibrant
 * Handles CORS by proxying images through main process
 */

import { net } from 'electron';
import { ColorPalette, DEFAULT_COLOR_PALETTE } from '../../types/music';

// node-vibrant requires named imports - use /node for Node.js environment
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { Vibrant } = require('node-vibrant/node');

interface ColorCache {
  [url: string]: {
    palette: ColorPalette;
    timestamp: number;
  };
}

export class ColorExtractionService {
  private cache: ColorCache = {};
  private cacheTimeout = 30 * 60 * 1000; // 30 minutes
  private processingQueue: Map<string, Promise<ColorPalette>> = new Map();
  // DISABLED: failedUrls was blocking legitimate retries - each request should try fresh
  // private failedUrls: Set<string> = new Set();
  private extractionAttempts: Map<string, number> = new Map(); // Track attempts per URL (max 3)

  constructor() {
    // Clean cache periodically
    setInterval(() => this.cleanCache(), 5 * 60 * 1000);
    // Clear attempt counters every 30 seconds to allow retries
    setInterval(() => this.extractionAttempts.clear(), 30 * 1000);
  }

  /**
   * Extract color palette from an image URL
   * Handles CORS by fetching through Electron's net module
   * Returns procedural fallback immediately if URL recently failed
   */
  async extractColors(imageUrl: string, trackTitle?: string): Promise<ColorPalette> {
    console.log(`[ColorExtraction] extractColors called with URL: ${imageUrl?.slice(0, 60) || 'EMPTY'}`);
    
    if (!imageUrl || imageUrl.length < 10) {
      console.log('[ColorExtraction] No valid URL, using procedural');
      if (trackTitle) {
        return this.generateProceduralPalette(trackTitle);
      }
      return DEFAULT_COLOR_PALETTE;
    }

    // Check cache first - fastest path
    const cached = this.cache[imageUrl];
    if (cached && Date.now() - cached.timestamp < this.cacheTimeout) {
      console.log('[ColorExtraction] Returning cached palette');
      return cached.palette;
    }

    // Limit attempts per URL (max 3 within 30 second window)
    const attempts = this.extractionAttempts.get(imageUrl) || 0;
    if (attempts >= 3) {
      console.log('[ColorExtraction] Max attempts reached, using procedural');
      return trackTitle ? this.generateProceduralPalette(trackTitle) : DEFAULT_COLOR_PALETTE;
    }
    this.extractionAttempts.set(imageUrl, attempts + 1);

    // Check if already processing - wait for existing request
    const existing = this.processingQueue.get(imageUrl);
    if (existing) {
      console.log('[ColorExtraction] Waiting for existing request');
      return existing;
    }

    // Start processing - NO early fallback, always try to extract
    const processPromise = this.processImageFast(imageUrl, trackTitle);
    this.processingQueue.set(imageUrl, processPromise);

    try {
      const palette = await processPromise;
      // Only cache if we got real colors (not procedural)
      const isRealColors = palette.vibrant !== '#6366f1';
      if (isRealColors) {
        console.log('[ColorExtraction] Got real colors, caching:', palette.vibrant);
        this.cache[imageUrl] = { palette, timestamp: Date.now() };
      }
      return palette;
    } finally {
      this.processingQueue.delete(imageUrl);
    }
  }

  /**
   * Fast extraction with retry logic for 99% success rate
   * Uses progressive timeouts and URL fallbacks
   */
  private async processImageFast(imageUrl: string, trackTitle?: string): Promise<ColorPalette> {
    const fallback = trackTitle ? this.generateProceduralPalette(trackTitle) : DEFAULT_COLOR_PALETTE;
    
    // Generate alternative URLs to try
    const urlsToTry = this.generateAlternativeUrls(imageUrl);
    console.log(`[ColorExtraction] Trying ${urlsToTry.length} URLs...`);
    
    for (let i = 0; i < urlsToTry.length; i++) {
      const url = urlsToTry[i];
      try {
        console.log(`[ColorExtraction] Attempt ${i + 1}/${urlsToTry.length}: ${url.slice(0, 60)}`);
        
        // Try with 2 second timeout (generous for reliability)
        const result = await Promise.race([
          this.processImage(url),
          new Promise<ColorPalette>((_, reject) => 
            setTimeout(() => reject(new Error('Timeout')), 2000)
          )
        ]);
        
        // Verify we got real colors (not defaults)
        if (result.vibrant !== '#6366f1') {
          console.log(`[ColorExtraction] SUCCESS on attempt ${i + 1}: ${result.vibrant}`);
          return result;
        } else {
          console.log(`[ColorExtraction] Got default colors on attempt ${i + 1}, trying next`);
        }
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : 'Unknown error';
        console.log(`[ColorExtraction] Failed attempt ${i + 1}: ${errMsg}`);
        continue; // Try next URL
      }
    }
    
    // All URLs failed - DO NOT cache failure, return procedural for now
    console.log('[ColorExtraction] All URLs exhausted, using procedural fallback');
    return fallback;
  }

  /**
   * Generate alternative URLs to try (different resolutions, CDN variants)
   */
  private generateAlternativeUrls(imageUrl: string): string[] {
    const urls: string[] = [];
    
    // Add original URL first
    urls.push(imageUrl);
    
    // YouTube variants (try different resolutions)
    if (imageUrl.includes('ytimg.com') || imageUrl.includes('i.ytimg.com')) {
      const videoIdMatch = imageUrl.match(/\/vi\/([a-zA-Z0-9_-]+)\//);
      if (videoIdMatch) {
        const videoId = videoIdMatch[1];
        // Try in order: maxres > sd > hq > mq
        urls.push(`https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`);
        urls.push(`https://i.ytimg.com/vi/${videoId}/sddefault.jpg`);
        urls.push(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`);
        urls.push(`https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`);
      }
    }
    
    // Spotify variants
    if (imageUrl.includes('i.scdn.co')) {
      // Try different sizes
      const base = imageUrl.replace(/\/image\/ab67616d[^/]*\//, '/image/ab67616d0000b273/');
      urls.push(base);
      const medium = imageUrl.replace(/\/image\/ab67616d[^/]*\//, '/image/ab67616d00001e02/');
      urls.push(medium);
    }
    
    // SoundCloud variants  
    if (imageUrl.includes('sndcdn.com')) {
      urls.push(imageUrl.replace(/-t\d+x\d+/, '-t500x500'));
      urls.push(imageUrl.replace(/-large/, '-t500x500'));
      urls.push(imageUrl.replace(/-t\d+x\d+/, '-large'));
    }
    
    // Apple Music variants
    if (imageUrl.includes('mzstatic.com')) {
      urls.push(imageUrl.replace(/\d+x\d+[a-z]*\./, '500x500bb.'));
      urls.push(imageUrl.replace(/\d+x\d+[a-z]*\./, '300x300bb.'));
    }
    
    // Remove duplicates
    return [...new Set(urls)];
  }

  /**
   * Build ColorPalette from Vibrant palette result
   */
  private buildPaletteFromVibrant(palette: any): ColorPalette {
    // Build color palette with fallbacks
    const vibrant = palette.Vibrant?.hex ?? '#6366f1';
    const darkVibrant = palette.DarkVibrant?.hex ?? '#4338ca';
    const lightVibrant = palette.LightVibrant?.hex ?? '#a5b4fc';
    const muted = palette.Muted?.hex ?? '#64748b';
    const darkMuted = palette.DarkMuted?.hex ?? '#334155';
    const lightMuted = palette.LightMuted?.hex ?? '#94a3b8';

    // Extract RGB values for animations
    const vibrantRgb = this.hexToRgb(vibrant);
    const darkVibrantRgb = this.hexToRgb(darkVibrant);

    // Determine dominant color (most saturated)
    const dominant = this.getMostSaturated([vibrant, darkVibrant, lightVibrant, muted]);

    // Calculate appropriate text color
    const textColor = this.getContrastColor(dominant);

    // Build gradients
    const gradient = `linear-gradient(135deg, ${darkVibrant} 0%, ${vibrant} 50%, ${darkMuted} 100%)`;
    const radialGradient = `radial-gradient(ellipse at center, ${vibrant} 0%, ${darkVibrant} 50%, ${darkMuted} 100%)`;

    const result: ColorPalette = {
      vibrant,
      darkVibrant,
      lightVibrant,
      muted,
      darkMuted,
      lightMuted,
      gradient,
      radialGradient,
      vibrantRgb,
      darkVibrantRgb,
      dominant,
      textColor
    };

    console.log('[ColorExtraction] Extracted colors:', { vibrant, darkVibrant, dominant });
    return result;
  }

  /**
   * Get a smaller/optimized version of the image URL for faster loading
   * Color extraction doesn't need high-res images
   */
  private getOptimizedThumbnailUrl(url: string): string {
    // YouTube - use small default thumbnail (120x90) instead of max res
    if (url.includes('ytimg.com')) {
      return url
        .replace(/maxresdefault/, 'default')
        .replace(/sddefault/, 'default')
        .replace(/hqdefault/, 'default')
        .replace(/mqdefault/, 'default');
    }
    // Spotify - use smaller image (64x64 is enough for color extraction)
    if (url.includes('i.scdn.co')) {
      return url.replace(/ab67616d0000b273/, 'ab67616d00001e02'); // 64x64 instead of 300x300
    }
    // Google user content - request smaller size
    if (url.includes('googleusercontent.com')) {
      return url.replace(/=w\d+-h\d+/, '=w64-h64').replace(/=s\d+/, '=s64');
    }
    // SoundCloud - use smaller artworks
    if (url.includes('sndcdn.com')) {
      return url.replace(/t500x500/, 't120x120').replace(/large/, 't120x120');
    }
    return url;
  }

  /**
   * Process image and extract colors
   */
  private async processImage(imageUrl: string): Promise<ColorPalette> {
    try {
      // Use optimized (smaller) thumbnail URL for faster loading
      const optimizedUrl = this.getOptimizedThumbnailUrl(imageUrl);
      console.log('[ColorExtraction] Processing:', optimizedUrl.slice(0, 60));
      
      // Fetch image as buffer to bypass CORS
      const imageBuffer = await this.fetchImageBuffer(optimizedUrl);
      
      if (!imageBuffer || imageBuffer.length === 0) {
        console.log('[ColorExtraction] Empty buffer, using defaults');
        return DEFAULT_COLOR_PALETTE;
      }

      // Extract palette using Vibrant (node-vibrant/node named export)
      const vibrantPalette = await Vibrant.from(imageBuffer).getPalette();
      const result = this.buildPaletteFromVibrant(vibrantPalette);

      return result;
    } catch (error) {
      console.error('[ColorExtraction] Error:', (error as Error).message);
      return DEFAULT_COLOR_PALETTE;
    }
  }

  /**
   * Fetch image as buffer using Electron's net module (bypasses CORS)
   */
  private async fetchImageBuffer(url: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      try {
        // Handle data URLs directly
        if (url.startsWith('data:')) {
          const base64Data = url.split(',')[1];
          if (base64Data) {
            resolve(Buffer.from(base64Data, 'base64'));
            return;
          }
          reject(new Error('Invalid data URL'));
          return;
        }

        const request = net.request({
          method: 'GET',
          url: url,
          redirect: 'follow'
        });

        const chunks: Buffer[] = [];
        let totalSize = 0;
        const maxSize = 10 * 1024 * 1024; // 10MB limit

        request.on('response', (response) => {
          if (response.statusCode !== 200) {
            reject(new Error(`HTTP ${response.statusCode}`));
            return;
          }

          response.on('data', (chunk) => {
            totalSize += chunk.length;
            if (totalSize > maxSize) {
              request.abort();
              reject(new Error('Image too large'));
              return;
            }
            chunks.push(chunk);
          });

          response.on('end', () => {
            resolve(Buffer.concat(chunks));
          });

          response.on('error', (error) => {
            reject(error);
          });
        });

        request.on('error', (error) => {
          reject(error);
        });

        // Timeout after 1200ms (balanced for reliability)
        setTimeout(() => {
          request.abort();
          reject(new Error('Request timeout'));
        }, 1200);

        request.end();
      } catch (error) {
        reject(error);
      }
    });
  }

  /**
   * Convert hex color to RGB tuple
   */
  private hexToRgb(hex: string): [number, number, number] {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    if (result) {
      return [
        parseInt(result[1], 16),
        parseInt(result[2], 16),
        parseInt(result[3], 16)
      ];
    }
    return [99, 102, 241]; // Default indigo
  }

  /**
   * Get the most saturated color from a list
   */
  private getMostSaturated(colors: string[]): string {
    let maxSaturation = 0;
    let mostSaturated = colors[0];

    for (const color of colors) {
      const saturation = this.getSaturation(color);
      if (saturation > maxSaturation) {
        maxSaturation = saturation;
        mostSaturated = color;
      }
    }

    return mostSaturated;
  }

  /**
   * Calculate saturation of a hex color
   */
  private getSaturation(hex: string): number {
    const rgb = this.hexToRgb(hex);
    const r = rgb[0] / 255;
    const g = rgb[1] / 255;
    const b = rgb[2] / 255;
    
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    
    if (max === min) return 0;
    
    const l = (max + min) / 2;
    const d = max - min;
    
    return l > 0.5 ? d / (2 - max - min) : d / (max + min);
  }

  /**
   * Get appropriate contrast color (black or white) for text
   */
  private getContrastColor(hex: string): string {
    const rgb = this.hexToRgb(hex);
    // Calculate relative luminance
    const luminance = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
    return luminance > 0.5 ? '#000000' : '#ffffff';
  }

  /**
   * Generate a procedural color palette based on a seed (e.g., track name)
   */
  generateProceduralPalette(seed: string): ColorPalette {
    // Simple hash function
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      const char = seed.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }

    // Generate hue from hash (0-360)
    const hue = Math.abs(hash) % 360;
    
    // Create colors with different saturation/lightness
    const vibrant = this.hslToHex(hue, 0.7, 0.5);
    const darkVibrant = this.hslToHex(hue, 0.8, 0.3);
    const lightVibrant = this.hslToHex(hue, 0.6, 0.7);
    const muted = this.hslToHex(hue, 0.3, 0.5);
    const darkMuted = this.hslToHex(hue, 0.2, 0.25);
    const lightMuted = this.hslToHex(hue, 0.25, 0.7);

    return {
      vibrant,
      darkVibrant,
      lightVibrant,
      muted,
      darkMuted,
      lightMuted,
      gradient: `linear-gradient(135deg, ${darkVibrant} 0%, ${vibrant} 50%, ${darkMuted} 100%)`,
      radialGradient: `radial-gradient(ellipse at center, ${vibrant} 0%, ${darkVibrant} 50%, ${darkMuted} 100%)`,
      vibrantRgb: this.hexToRgb(vibrant),
      darkVibrantRgb: this.hexToRgb(darkVibrant),
      dominant: vibrant,
      textColor: this.getContrastColor(vibrant)
    };
  }

  /**
   * Convert HSL to Hex
   */
  private hslToHex(h: number, s: number, l: number): string {
    const hue2rgb = (p: number, q: number, t: number): number => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1/6) return p + (q - p) * 6 * t;
      if (t < 1/2) return q;
      if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
      return p;
    };

    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const r = hue2rgb(p, q, h / 360 + 1/3);
    const g = hue2rgb(p, q, h / 360);
    const b = hue2rgb(p, q, h / 360 - 1/3);

    const toHex = (x: number): string => {
      const hex = Math.round(x * 255).toString(16);
      return hex.length === 1 ? '0' + hex : hex;
    };

    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  /**
   * Blend two color palettes (for transitions)
   */
  blendPalettes(from: ColorPalette, to: ColorPalette, factor: number): ColorPalette {
    const blend = (c1: string, c2: string): string => {
      const rgb1 = this.hexToRgb(c1);
      const rgb2 = this.hexToRgb(c2);
      const r = Math.round(rgb1[0] + (rgb2[0] - rgb1[0]) * factor);
      const g = Math.round(rgb1[1] + (rgb2[1] - rgb1[1]) * factor);
      const b = Math.round(rgb1[2] + (rgb2[2] - rgb1[2]) * factor);
      return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
    };

    const vibrant = blend(from.vibrant, to.vibrant);
    const darkVibrant = blend(from.darkVibrant, to.darkVibrant);
    const darkMuted = blend(from.darkMuted, to.darkMuted);

    return {
      vibrant,
      darkVibrant,
      lightVibrant: blend(from.lightVibrant, to.lightVibrant),
      muted: blend(from.muted, to.muted),
      darkMuted,
      lightMuted: blend(from.lightMuted, to.lightMuted),
      gradient: `linear-gradient(135deg, ${darkVibrant} 0%, ${vibrant} 50%, ${darkMuted} 100%)`,
      radialGradient: `radial-gradient(ellipse at center, ${vibrant} 0%, ${darkVibrant} 50%, ${darkMuted} 100%)`,
      vibrantRgb: this.hexToRgb(vibrant),
      darkVibrantRgb: this.hexToRgb(darkVibrant),
      dominant: vibrant,
      textColor: this.getContrastColor(vibrant)
    };
  }

  /**
   * Clean expired cache entries
   */
  private cleanCache(): void {
    const now = Date.now();
    let cleaned = 0;
    
    for (const url of Object.keys(this.cache)) {
      if (now - this.cache[url].timestamp > this.cacheTimeout) {
        delete this.cache[url];
        cleaned++;
      }
    }
    
    if (cleaned > 0) {
      console.log(`[ColorExtraction] Cleaned ${cleaned} cached entries`);
    }
  }

  /**
   * Clear all cache
   */
  clearCache(): void {
    this.cache = {};
    console.log('[ColorExtraction] Cache cleared');
  }

  /**
   * Get cache stats
   */
  getCacheStats(): { size: number; oldestAge: number } {
    const urls = Object.keys(this.cache);
    if (urls.length === 0) {
      return { size: 0, oldestAge: 0 };
    }

    const now = Date.now();
    let oldestAge = 0;
    
    for (const url of urls) {
      const age = now - this.cache[url].timestamp;
      if (age > oldestAge) oldestAge = age;
    }

    return { size: urls.length, oldestAge };
  }
}

// Singleton instance
let colorExtractionService: ColorExtractionService | null = null;

export function getColorExtractionService(): ColorExtractionService {
  if (!colorExtractionService) {
    colorExtractionService = new ColorExtractionService();
  }
  return colorExtractionService;
}

