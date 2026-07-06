/**
 * Capture Module - Progressive Scroll OCR Capture
 * 
 * Systematically scrolls through the entire page, capturing
 * screenshots at each viewport position for OCR processing.
 * This ensures FULL page content extraction regardless of page length.
 */

import { BrowserView } from 'electron';
import { CaptureResult, MediaElement } from './types';

/**
 * Result from progressive scroll capture
 */
export interface ScrollCaptureResult {
  screenshots: Buffer[];  // Array of viewport screenshots
  totalHeight: number;    // Total page height
  viewportHeight: number; // Single viewport height
  scrollPositions: number[]; // Y positions where each screenshot was taken
  metadata: {
    title: string;
    url: string;
    domain: string;
    timestamp: number;
  };
  media: MediaElement[];
}

export class CaptureModule {
  private readonly MAX_SCREENSHOTS = 20; // Maximum number of scroll captures
  private readonly SCROLL_DELAY_MS = 150; // Delay between scrolls for rendering

  constructor() {
    console.log('[CaptureModule] Module created - Progressive Scroll OCR mode');
  }

  /**
   * Main capture method - Progressive scroll capture for OCR
   * Returns CaptureResult with screenshots array for multi-page OCR processing
   */
  async capture(view: BrowserView, onProgress?: (progress: number, message: string) => void): Promise<CaptureResult> {
    const startTime = Date.now();
    const webContents = view.webContents;
    const url = webContents.getURL();
    
    console.log('[CaptureModule] Starting progressive scroll capture...');
    onProgress?.(5, 'Analyzing page dimensions...');
    
    // Get page dimensions
    const dimensions = await webContents.executeJavaScript(`
      ({
        totalHeight: Math.max(
          document.body.scrollHeight,
          document.documentElement.scrollHeight,
          document.body.offsetHeight,
          document.documentElement.offsetHeight
        ),
        viewportHeight: window.innerHeight,
        viewportWidth: window.innerWidth,
        title: document.title || '',
      })
    `);
    
    const { totalHeight, viewportHeight, title } = dimensions;
    const numScrolls = Math.min(
      Math.ceil(totalHeight / viewportHeight),
      this.MAX_SCREENSHOTS
    );
    
    console.log(`[CaptureModule] Page: ${totalHeight}px tall, viewport: ${viewportHeight}px, will capture ${numScrolls} screenshots`);
    onProgress?.(10, `Capturing ${numScrolls} page sections...`);
    
    // Scroll to top
    await webContents.executeJavaScript('window.scrollTo(0, 0)');
    await this.delay(this.SCROLL_DELAY_MS);
    
    // Capture screenshots at each scroll position
    const screenshots: Buffer[] = [];
    
    for (let i = 0; i < numScrolls; i++) {
      const scrollY = i * viewportHeight;
      
      // Scroll to position
      await webContents.executeJavaScript(`window.scrollTo(0, ${scrollY})`);
      await this.delay(this.SCROLL_DELAY_MS);
      
      // Capture screenshot
      try {
        const image = await webContents.capturePage();
        const buffer = image.toPNG();
        screenshots.push(buffer);
        
        // Report progress (10-70% for capture phase)
        const progress = 10 + Math.floor(((i + 1) / numScrolls) * 60);
        onProgress?.(progress, `Captured section ${i + 1}/${numScrolls}`);
        
        console.log(`[CaptureModule] Captured ${i + 1}/${numScrolls} at y=${scrollY} (${buffer.length} bytes)`);
      } catch (e) {
        console.error(`[CaptureModule] Failed to capture screenshot ${i + 1}:`, e);
      }
    }
    
    // Scroll back to top
    await webContents.executeJavaScript('window.scrollTo(0, 0)');
    
    // Get media elements
    onProgress?.(72, 'Collecting media...');
    const media = await this.collectMediaElements(webContents);
    
    const result: CaptureResult = {
      screenshot: screenshots[0] || null,  // First screenshot for backward compat
      screenshots,                          // ALL screenshots for OCR
      viewport: {
        width: dimensions.viewportWidth,
        height: viewportHeight,
      },
      dom: {
        html: '',
        title,
        textContent: '', // Will be populated by OCR
      },
      media,
      metadata: {
        title,
        url,
        domain: this.extractDomain(url),
        timestamp: Date.now(),
      },
    };
    
    console.log(`[CaptureModule] Capture complete in ${Date.now() - startTime}ms: ${screenshots.length} screenshots, ${media.length} media`);
    onProgress?.(75, 'Capture complete');
    
    return result;
  }
  
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
  
  /**
   * Collect media elements from the page
   */
  private async collectMediaElements(webContents: Electron.WebContents): Promise<MediaElement[]> {
    try {
      const mediaData = await webContents.executeJavaScript(`
        (function() {
          const media = [];
          const seen = new Set();
          
          // Images
          document.querySelectorAll('img[src]').forEach(img => {
            if (media.length >= 20) return;
            const w = img.naturalWidth || img.width || 0;
            const h = img.naturalHeight || img.height || 0;
            if (w < 100 || h < 80) return;
            if (seen.has(img.src)) return;
            const src = img.src.toLowerCase();
            if (src.includes('logo') || src.includes('icon') || src.includes('pixel') || 
                src.includes('avatar') || src.includes('sprite') || src.includes('tracking')) return;
            seen.add(img.src);
            media.push({ 
              type: 'image', 
              src: img.src, 
              alt: img.alt || '', 
              width: w, 
              height: h,
              position: { x: 0, y: 0, width: w, height: h },
              context: '',
              relevanceScore: 0.5,
            });
          });
          
          // Videos
          document.querySelectorAll('video, iframe[src*="youtube"], iframe[src*="vimeo"]').forEach(v => {
            if (media.length >= 25) return;
            const src = v.src || '';
            if (!src || seen.has(src)) return;
            seen.add(src);
            media.push({ 
              type: v.tagName === 'IFRAME' ? 'embed' : 'video', 
              src, 
              alt: '', 
              width: v.width || 640, 
              height: v.height || 360,
              position: { x: 0, y: 0, width: v.width || 640, height: v.height || 360 },
              context: '',
              relevanceScore: 0.5,
            });
          });
          
          return media;
        })()
      `);
      
      return mediaData.map((m: any, i: number) => ({ id: `media-${i}`, ...m }));
    } catch (e) {
      console.error('[CaptureModule] Failed to collect media:', e);
      return [];
    }
  }

  /**
   * Extract domain from URL
   */
  private extractDomain(url: string): string {
    try {
      return new URL(url).hostname;
    } catch {
      return '';
    }
  }
}
