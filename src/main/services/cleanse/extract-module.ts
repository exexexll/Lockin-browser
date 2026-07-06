/**
 * Extract Module - OCR and Text Extraction
 * 
 * Extracts text from captured content using DOM parsing and OCR.
 * Merges results for highest confidence output.
 */

import { v4 as uuidv4 } from 'uuid';
import Tesseract from 'tesseract.js';
import {
  CaptureResult,
  ExtractResult,
  TextBlock,
  TextBlockType,
  EnrichedMedia,
  BoundingBox,
} from './types';

// Singleton OCR worker pool - initialized ONCE at app startup
let globalOCRWorkers: Tesseract.Worker[] = [];
let globalOCRInitPromise: Promise<void> | null = null;
let globalOCRInitialized = false;
const WORKER_COUNT = 4;

/**
 * EARLY INITIALIZATION - Call this at app startup to pre-warm OCR workers
 * This is the key to fast first-time Cleanse - OCR is ready before user clicks
 */
export async function preWarmOCRWorkers(): Promise<void> {
  if (globalOCRInitialized || globalOCRInitPromise) {
    console.log('[ExtractModule] OCR workers already initializing/initialized');
    return globalOCRInitPromise || Promise.resolve();
  }
    
  console.log(`[ExtractModule] PRE-WARMING ${WORKER_COUNT} OCR workers at app startup...`);
    const startTime = Date.now();
    
  globalOCRInitPromise = (async () => {
    try {
      // Create workers in parallel for faster startup
      const workerPromises = Array.from({ length: WORKER_COUNT }, async () => {
        const worker = await Tesseract.createWorker('eng');
        await worker.setParameters({
          tessedit_pageseg_mode: Tesseract.PSM.AUTO,
        });
        return worker;
      });
      
      globalOCRWorkers = await Promise.all(workerPromises);
      globalOCRInitialized = true;
      console.log(`[ExtractModule] ✅ OCR workers pre-warmed in ${Date.now() - startTime}ms`);
    } catch (error) {
      console.error('[ExtractModule] OCR pre-warm failed:', error);
      // Try single worker fallback
      try {
        const worker = await Tesseract.createWorker('eng');
        globalOCRWorkers = [worker];
        globalOCRInitialized = true;
        console.log('[ExtractModule] Single OCR worker ready (fallback)');
      } catch (e) {
        console.error('[ExtractModule] All OCR initialization failed');
        globalOCRInitialized = true; // Mark done to prevent retry
      }
    }
  })();
  
  return globalOCRInitPromise;
}

export class ExtractModule {
  private readonly WORKER_COUNT = WORKER_COUNT;

  constructor() {
    console.log('[ExtractModule] Module created (using global OCR worker pool)');
    // If OCR not started yet, start it now (fallback)
    if (!globalOCRInitPromise && !globalOCRInitialized) {
      console.log('[ExtractModule] OCR not pre-warmed, starting now...');
      preWarmOCRWorkers();
    }
  }

  /**
   * Wait for global OCR workers to be ready (with timeout)
   */
  private async ensureOCRReady(): Promise<boolean> {
    if (globalOCRInitialized) return globalOCRWorkers.length > 0;
    
    if (globalOCRInitPromise) {
      // Wait with timeout
      try {
        await Promise.race([
          globalOCRInitPromise,
          new Promise<void>((_, reject) => 
            setTimeout(() => reject(new Error('OCR wait timeout')), 10000)
          ),
        ]);
      } catch (e) {
        console.warn('[ExtractModule] OCR wait timed out');
      }
    }
    
    return globalOCRWorkers.length > 0;
  }

  /**
   * Get an available OCR worker (round-robin) from global pool
   */
  private workerIndex = 0;
  private getWorker(): Tesseract.Worker | null {
    if (globalOCRWorkers.length === 0) return null;
    const worker = globalOCRWorkers[this.workerIndex % globalOCRWorkers.length];
    this.workerIndex++;
    return worker;
  }

  /**
   * Extract text from a SINGLE screenshot (for streaming pipeline)
   * Uses pre-warmed worker for speed
   */
  async extractSingleScreenshot(screenshot: Buffer): Promise<string> {
    // Ensure OCR is ready (uses global pre-warmed pool)
    const ready = await this.ensureOCRReady();
    if (!ready) {
      console.warn('[ExtractModule] OCR not available - skipping screenshot');
      return '';
    }
    
    const worker = this.getWorker();
    if (!worker) {
      console.warn('[ExtractModule] No OCR worker available - skipping screenshot');
      return '';
    }
    
    try {
      const startTime = Date.now();
      const result = await worker.recognize(screenshot);
      const text = result.data.text || '';
      console.log(`[ExtractModule] OCR: ${text.length} chars in ${Date.now() - startTime}ms`);
      return text.trim();
    } catch (error) {
      console.error('[ExtractModule] Single screenshot OCR failed:', error);
      return '';
    }
  }

  /**
   * PARALLEL OCR - Process multiple screenshots simultaneously
   * This is how Perplexity achieves fast OCR
   */
  async extractMultipleParallel(screenshots: Buffer[]): Promise<string[]> {
    // Ensure OCR is ready (uses global pre-warmed pool)
    const ready = await this.ensureOCRReady();
    if (!ready || globalOCRWorkers.length === 0) {
      console.warn('[ExtractModule] OCR not available - returning empty (DOM will be used instead)');
      return [];
    }
    
    const startTime = Date.now();
    console.log(`[ExtractModule] Processing ${screenshots.length} screenshots with ${globalOCRWorkers.length} workers...`);
    
    // Process in batches based on worker count
    const results: string[] = [];
    const batchSize = globalOCRWorkers.length;
    
    for (let i = 0; i < screenshots.length; i += batchSize) {
      const batch = screenshots.slice(i, i + batchSize);
      const batchPromises = batch.map(async (screenshot, idx) => {
        const worker = globalOCRWorkers[idx % globalOCRWorkers.length];
        try {
          const result = await worker.recognize(screenshot);
          const text = result.data.text || '';
          console.log(`[ExtractModule] Screenshot ${i + idx + 1}: ${text.length} chars, ${result.data.confidence?.toFixed(1)}% confidence`);
          return text;
        } catch (err) {
          console.error(`[ExtractModule] OCR failed for screenshot ${i + idx + 1}:`, err);
          return '';
        }
      });
      
      const batchResults = await Promise.all(batchPromises);
      results.push(...batchResults);
    }
    
    const totalChars = results.reduce((sum, t) => sum + t.length, 0);
    const nonEmptyCount = results.filter(t => t.length > 50).length;
    console.log(`[ExtractModule] Parallel OCR complete:`);
    console.log(`  - ${results.length} screenshots processed`);
    console.log(`  - ${nonEmptyCount} pages with content`);
    console.log(`  - ${totalChars} total chars extracted`);
    console.log(`  - ${Date.now() - startTime}ms elapsed`);
    
    // Log per-page stats
    results.forEach((text, i) => {
      console.log(`  Page ${i + 1}: ${text.length} chars`);
    });
    
    return results;
  }

  /**
   * PROGRESSIVE OCR EXTRACTION
   * Processes all captured screenshots from scroll capture,
   * running OCR on each and merging results.
   */
  async extract(
    capture: CaptureResult, 
    onProgress?: (progress: number, message: string) => void
  ): Promise<ExtractResult> {
    const startTime = Date.now();
    let textBlocks: TextBlock[] = [];
    
    // Get all screenshots from progressive capture
    const screenshots = capture.screenshots || (capture.screenshot ? [capture.screenshot] : []);
    const numScreenshots = screenshots.length;
    
    console.log(`[ExtractModule] Starting extraction - ${numScreenshots} screenshots to process`);
    onProgress?.(5, `Processing ${numScreenshots} page sections...`);
    
    if (numScreenshots === 0) {
      console.warn('[ExtractModule] No screenshots to process');
      // Fall back to DOM if available
      if (capture.dom.textContent && capture.dom.textContent.length > 100) {
        textBlocks = this.parseTextContentFast(capture.dom.textContent);
      }
    } else {
      // Process each screenshot with OCR
      const allOcrBlocks: TextBlock[] = [];
      
      for (let i = 0; i < numScreenshots; i++) {
        const screenshot = screenshots[i];
        
        // Report progress (5-75% for OCR phase, distributed across screenshots)
        const progressStart = 5 + Math.floor((i / numScreenshots) * 70);
        const progressEnd = 5 + Math.floor(((i + 1) / numScreenshots) * 70);
        
        onProgress?.(progressStart, `OCR processing section ${i + 1}/${numScreenshots}...`);
        
        try {
          console.log(`[ExtractModule] Running OCR on screenshot ${i + 1}/${numScreenshots} (${screenshot.length} bytes)`);
          
          // Run OCR on this screenshot
          const ocrBlocks = await this.extractWithOCRSingle(screenshot, (p, m) => {
            // Map individual OCR progress to overall progress
            const mapped = progressStart + Math.floor((p / 100) * (progressEnd - progressStart));
            onProgress?.(mapped, m);
          });
          
          // Tag blocks with their source section for deduplication
          ocrBlocks.forEach(block => {
            (block as any).sourceSection = i;
          });
          
          allOcrBlocks.push(...ocrBlocks);
          console.log(`[ExtractModule] Screenshot ${i + 1} yielded ${ocrBlocks.length} text blocks`);
          
        } catch (error) {
          console.error(`[ExtractModule] OCR failed for screenshot ${i + 1}:`, error);
        }
      }
      
      // Deduplicate and merge OCR results
      onProgress?.(76, 'Merging and deduplicating text...');
      textBlocks = this.deduplicateBlocks(allOcrBlocks);
      
      console.log(`[ExtractModule] Merged ${allOcrBlocks.length} blocks into ${textBlocks.length} unique blocks`);
    }
    
    onProgress?.(80, 'Finalizing extraction...');
    
    // Fast filter (single pass)
    textBlocks = this.filterGarbageTextFast(textBlocks);
    
    // Quick stats
    const wordCount = this.countWordsFast(capture.dom.textContent);
    const language = capture.dom.textContent.length > 50 ? this.detectLanguageFast(capture.dom.textContent) : 'en';

    // Media passthrough (no OCR)
    const enrichedMedia = capture.media.map(m => ({ ...m }));

    // Simple confidence
    const confidence = textBlocks.length > 5 ? 0.9 : textBlocks.length > 2 ? 0.7 : 0.5;

    const result: ExtractResult = {
      textBlocks,
      media: enrichedMedia,
      language,
      confidence,
      wordCount,
    };

    console.log(`[ExtractModule] Fast extraction: ${textBlocks.length} blocks, ${wordCount} words in ${Date.now() - startTime}ms`);
    return result;
  }

  /**
   * Parse text content into blocks - KEEP EVERYTHING meaningful
   */
  private parseTextContentFast(textContent: string): TextBlock[] {
    const blocks: TextBlock[] = [];
    // Split on double newlines OR single newlines for dense content
    const paragraphs = textContent.split(/\n\n+|\n(?=[A-Z])/);
    
    for (let i = 0; i < paragraphs.length && blocks.length < 500; i++) {
      const text = paragraphs[i].trim();
      // Accept anything with at least 10 chars (a short sentence)
      if (text.length >= 10) {
        blocks.push({
          id: `p-${i}`,
          content: text,
          type: text.length < 100 && /^[A-Z]/.test(text) ? 'heading' : 'paragraph',
          source: 'dom',
          confidence: 0.9,
        });
      }
    }
    
    console.log(`[ExtractModule] Parsed ${blocks.length} blocks from ${textContent.length} chars`);
    return blocks;
  }

  /**
   * Minimal garbage filter - only remove OBVIOUS junk, keep everything else
   */
  private filterGarbageTextFast(blocks: TextBlock[]): TextBlock[] {
    const before = blocks.length;
    const filtered = blocks.filter(block => {
      const text = block.content;
      const len = text.length;
      
      // Only filter very short (less than a sentence)
      if (len < 10) return false;
      
      // Only filter obvious UI/cookie text at START of block
      const lower = text.toLowerCase();
      if (lower.startsWith('cookie') || lower.startsWith('accept all') || 
          lower.startsWith('subscribe to') || lower.startsWith('sign in') ||
          lower.startsWith('sign up') || lower.startsWith('log in') ||
          lower === 'loading...' || lower === 'please wait') {
        return false;
      }
      
      // Keep EVERYTHING else - let AI decide what's important
      return true;
    });
    
    console.log(`[ExtractModule] Filtered: ${before} -> ${filtered.length} blocks`);
    return filtered;
  }

  /**
   * Fast word count (no regex)
   */
  private countWordsFast(text: string): number {
    if (!text) return 0;
    let count = 0;
    let inWord = false;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      const isSpace = c === 32 || c === 10 || c === 13 || c === 9;
      if (!isSpace && !inWord) {
        count++;
        inWord = true;
      } else if (isSpace) {
        inWord = false;
      }
    }
    return count;
  }

  /**
   * Fast language detection (first 200 chars only)
   */
  private detectLanguageFast(text: string): string {
    const sample = text.slice(0, 200).toLowerCase();
    // Check for common non-English characters
    if (/[\u4e00-\u9fff]/.test(sample)) return 'zh';
    if (/[\u3040-\u309f\u30a0-\u30ff]/.test(sample)) return 'ja';
    if (/[\uac00-\ud7af]/.test(sample)) return 'ko';
    if (/[\u0400-\u04ff]/.test(sample)) return 'ru';
    if (/[\u0600-\u06ff]/.test(sample)) return 'ar';
    return 'en';
  }
  
  /**
   * Aggressively filter garbage text that OCR or DOM extraction produces
   */
  private filterGarbageText(blocks: TextBlock[]): TextBlock[] {
    return blocks.filter(block => {
      const text = block.content.trim();
      
      // Too short
      if (text.length < 25) return false;
      
      // Contains repeated brackets/symbols (OCR garbage)
      if (/\[\s*\]\s*\[\s*\]\s*\[\s*\]/.test(text)) return false;
      if (/[□■○●◆◇]{3,}/.test(text)) return false;
      
      // Mostly non-alphanumeric
      const alphaNumCount = (text.match(/[a-zA-Z0-9]/g) || []).length;
      if (alphaNumCount / text.length < 0.5) return false;
      
      // Repeated short words (navigation junk)
      if (/^(\w{1,4}\s+){5,}$/.test(text)) return false;
      
      // Cookie/privacy/nav patterns
      const junkPatterns = [
        /^(accept|reject|cookie|privacy|subscribe|sign up|log in|menu|nav|footer)/i,
        /^(loading|please wait|javascript|enable)/i,
        /^(copyright|©|all rights reserved)/i,
        /^(prev|next|page \d|older|newer)/i,
        /^(share|tweet|like|follow|subscribe)/i,
        /^(advertisement|sponsored|ad)\b/i,
        /^[0-9\s\-\.\(\)]+$/, // Phone numbers
        /^(more|less|show|hide|expand|collapse)\s/i,
      ];
      
      for (const pattern of junkPatterns) {
        if (pattern.test(text)) return false;
      }
      
      // Gibberish detection: words with no vowels or too many consonants in a row
      const words = text.split(/\s+/);
      const gibberishWords = words.filter(w => 
        w.length > 4 && (!/[aeiouAEIOU]/.test(w) || /[bcdfghjklmnpqrstvwxz]{5,}/i.test(w))
      );
      if (gibberishWords.length > words.length * 0.3) return false;
      
      return true;
    });
  }

  /**
   * Extract structured text blocks from HTML
   */
  private extractTextBlocks(html: string, textContent: string): TextBlock[] {
    const blocks: TextBlock[] = [];

    // Use regex to find content patterns (simplified approach)
    // In production, use a proper HTML parser

    // Extract headings
    const headingRegex = /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi;
    let match;
    while ((match = headingRegex.exec(html)) !== null) {
      const level = parseInt(match[1]);
      const content = this.stripHTML(match[2]).trim();
      if (content.length > 0) {
        blocks.push({
          id: uuidv4(),
          content,
          type: 'heading',
          level,
          source: 'dom',
          confidence: 0.95,
        });
      }
    }

    // Extract paragraphs
    const paragraphRegex = /<p[^>]*>([\s\S]*?)<\/p>/gi;
    while ((match = paragraphRegex.exec(html)) !== null) {
      const content = this.stripHTML(match[1]).trim();
      if (content.length > 20) { // Skip very short paragraphs
        blocks.push({
          id: uuidv4(),
          content,
          type: 'paragraph',
          source: 'dom',
          confidence: 0.9,
        });
      }
    }

    // Extract blockquotes
    const quoteRegex = /<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi;
    while ((match = quoteRegex.exec(html)) !== null) {
      const content = this.stripHTML(match[1]).trim();
      if (content.length > 0) {
        blocks.push({
          id: uuidv4(),
          content,
          type: 'quote',
          source: 'dom',
          confidence: 0.9,
        });
      }
    }

    // Extract lists
    const listRegex = /<(ul|ol)[^>]*>([\s\S]*?)<\/\1>/gi;
    while ((match = listRegex.exec(html)) !== null) {
      const listItems = match[2].match(/<li[^>]*>([\s\S]*?)<\/li>/gi) || [];
      const content = listItems.map(li => '• ' + this.stripHTML(li).trim()).join('\n');
      if (content.length > 0) {
        blocks.push({
          id: uuidv4(),
          content,
          type: 'list',
          source: 'dom',
          confidence: 0.9,
        });
      }
    }

    // Extract code blocks
    const codeRegex = /<(pre|code)[^>]*>([\s\S]*?)<\/\1>/gi;
    while ((match = codeRegex.exec(html)) !== null) {
      const content = this.stripHTML(match[2]).trim();
      if (content.length > 0) {
        blocks.push({
          id: uuidv4(),
          content,
          type: 'code',
          source: 'dom',
          confidence: 0.95,
        });
      }
    }

    // If no structured content found, fall back to text content
    if (blocks.length === 0 && textContent.length > 0) {
      const paragraphs = textContent.split(/\n\n+/).filter(p => p.trim().length > 20);
      for (const p of paragraphs) {
        blocks.push({
          id: uuidv4(),
          content: p.trim(),
          type: 'paragraph',
          source: 'dom',
          confidence: 0.7,
        });
      }
    }

    // Sort blocks by their order of appearance (implicit from regex order)
    return blocks;
  }

  /**
   * Strip HTML tags from string
   */
  private stripHTML(html: string): string {
    return html
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Detect language from text content
   */
  private detectLanguage(text: string): string {
    // Simple language detection based on character analysis
    // In production, use a proper library like franc or langdetect
    
    const sample = text.slice(0, 1000);
    
    // Check for CJK characters
    if (/[\u4e00-\u9fff]/.test(sample)) {
      return 'zh'; // Chinese
    }
    if (/[\u3040-\u309f\u30a0-\u30ff]/.test(sample)) {
      return 'ja'; // Japanese
    }
    if (/[\uac00-\ud7af]/.test(sample)) {
      return 'ko'; // Korean
    }
    if (/[\u0600-\u06ff]/.test(sample)) {
      return 'ar'; // Arabic
    }
    if (/[\u0400-\u04ff]/.test(sample)) {
      return 'ru'; // Russian
    }

    // Default to English
    return 'en';
  }

  /**
   * Count words in text
   */
  private countWords(text: string): number {
    return text.split(/\s+/).filter(w => w.length > 0).length;
  }

  /**
   * Enrich media elements with OCR text extraction
   */
  private async enrichMediaWithOCR(media: any[], screenshot: Buffer | null): Promise<EnrichedMedia[]> {
    const enrichedMedia: EnrichedMedia[] = [];
    
    for (const m of media) {
      const enriched: EnrichedMedia = {
        ...m,
        ocrText: undefined,
        reverseSearchContext: undefined,
      };
      
      // Only attempt OCR on images that might contain text (infographics, charts, etc.)
      // Skip photos which are unlikely to have extractable text
      if (m.type === 'image' && this.mightContainText(m)) {
        try {
          // For now, we'd need to fetch the image and OCR it
          // This is a placeholder - full implementation would fetch the image
          enriched.ocrText = await this.ocrImageUrl(m.src);
        } catch (error) {
          console.warn(`[ExtractModule] OCR failed for image ${m.src}:`, error);
        }
      }
      
      enrichedMedia.push(enriched);
    }
    
    return enrichedMedia;
  }
  
  /**
   * Heuristic to determine if an image might contain text
   */
  private mightContainText(media: any): boolean {
    const src = (media.src || '').toLowerCase();
    const alt = (media.alt || '').toLowerCase();
    
    // Skip obvious photos
    if (src.includes('photo') || src.includes('avatar') || src.includes('profile')) {
      return false;
    }
    
    // Include likely text-containing images
    if (alt.includes('chart') || alt.includes('graph') || alt.includes('diagram') ||
        alt.includes('infographic') || alt.includes('table') || alt.includes('screenshot')) {
      return true;
    }
    
    // Include images with certain dimensions (wide = likely infographic)
    if (media.position && media.position.width > 600 && media.position.height > 400) {
      return true;
    }
    
    return false;
  }
  
  /**
   * OCR an image from URL
   */
  private async ocrImageUrl(url: string): Promise<string | undefined> {
    const ready = await this.ensureOCRReady();
    if (!ready) return undefined;
    
    const worker = this.getWorker();
    if (!worker) return undefined;
    
    try {
      // Tesseract can handle URLs directly
      const result = await worker.recognize(url);
      const text = result.data.text.trim();
      
      // Only return if we got meaningful text
      if (text.length > 20) {
        console.log(`[ExtractModule] OCR extracted ${text.length} chars from image`);
        return text;
      }
    } catch (error) {
      console.warn(`[ExtractModule] OCR failed for ${url}:`, error);
    }
    
    return undefined;
  }

  /**
   * Calculate overall extraction confidence
   */
  private calculateConfidence(blocks: TextBlock[], capture: CaptureResult): number {
    if (blocks.length === 0) return 0;

    // Average confidence of all blocks
    const avgBlockConfidence = blocks.reduce((sum, b) => sum + b.confidence, 0) / blocks.length;

    // Bonus for having structured content
    const hasHeadings = blocks.some(b => b.type === 'heading');
    const hasParagraphs = blocks.some(b => b.type === 'paragraph');
    const structureBonus = (hasHeadings ? 0.05 : 0) + (hasParagraphs ? 0.05 : 0);

    // Penalty for very short content
    const lengthPenalty = capture.dom.textContent.length < 500 ? 0.1 : 0;

    return Math.min(avgBlockConfidence + structureBonus - lengthPenalty, 1);
  }

  /**
   * Deduplicate text blocks from multiple screenshots
   * Uses text similarity to remove overlapping content
   */
  private deduplicateBlocks(blocks: TextBlock[]): TextBlock[] {
    if (blocks.length === 0) return [];
    
    const unique: TextBlock[] = [];
    const seenTexts = new Set<string>();
    
    for (const block of blocks) {
      // Normalize text for comparison
      const normalizedText = block.content.toLowerCase().trim().replace(/\s+/g, ' ');
      
      // Skip very short blocks
      if (normalizedText.length < 15) continue;
      
      // Check for duplicates using first 100 chars as key
      const textKey = normalizedText.slice(0, 100);
      
      // Check for near-duplicates
      let isDuplicate = false;
      for (const seen of seenTexts) {
        // Calculate simple overlap
        if (seen.includes(textKey) || textKey.includes(seen)) {
          isDuplicate = true;
          break;
        }
        // Jaccard-like similarity for longer texts
        if (textKey.length > 50 && seen.length > 50) {
          const words1 = new Set(textKey.split(' '));
          const words2 = new Set(seen.split(' '));
          let overlap = 0;
          words1.forEach(w => { if (words2.has(w)) overlap++; });
          const similarity = overlap / Math.max(words1.size, words2.size);
          if (similarity > 0.7) {
            isDuplicate = true;
            break;
          }
        }
      }
      
      if (!isDuplicate) {
        unique.push(block);
        seenTexts.add(textKey);
      }
    }
    
    return unique;
  }

  /**
   * Run OCR on a single screenshot
   */
  private async extractWithOCRSingle(
    screenshot: Buffer,
    onProgress?: (progress: number, message: string) => void
  ): Promise<TextBlock[]> {
    // Ensure OCR workers ready (using global pre-warmed pool)
    onProgress?.(15, 'Preparing OCR engine...');
    const ready = await this.ensureOCRReady();
    if (!ready) {
      console.warn('[ExtractModule] OCR not available');
      return [];
    }
    
    const worker = this.getWorker();
    if (!worker) {
      console.warn('[ExtractModule] No OCR worker available');
      return [];
    }

    try {
      console.log(`[ExtractModule] Running OCR on screenshot (${screenshot.length} bytes)...`);
      onProgress?.(20, 'Running OCR recognition...');
      
      // Run OCR (logger not supported in Node worker - causes DataCloneError)
      const result = await worker.recognize(screenshot);
      
      onProgress?.(75, 'Processing OCR results...');
      
      const blocks: TextBlock[] = [];
      const fullText = result.data.text || '';
      const confidence = result.data.confidence || 0;
      
      console.log(`[ExtractModule] OCR complete: ${fullText.length} chars, ${confidence}% confidence`);
      
      if (fullText.length < 50) {
        console.warn('[ExtractModule] OCR returned very little text');
        return blocks;
      }
      
      // Split into paragraphs
      const paragraphs = fullText.split(/\n\s*\n/).filter((p: string) => p.trim().length > 0);
      
      for (const paragraphText of paragraphs) {
        const text = paragraphText.trim().replace(/\s+/g, ' '); // Normalize whitespace
        if (text.length < 10) continue;
        
        // Determine block type
        const isHeading = text.length < 120 && 
                          (text === text.toUpperCase() || 
                           /^[A-Z][^.!?]*$/.test(text) ||
                           /^\d+\.?\s*[A-Z]/.test(text));
        
        blocks.push({
          id: uuidv4(),
          content: text,
          type: isHeading ? 'heading' : 'paragraph',
          level: isHeading ? 2 : undefined,
          source: 'ocr',
          confidence: confidence / 100,
        });
      }
      
      console.log(`[ExtractModule] OCR parsed ${blocks.length} text blocks`);
      return blocks;
      
    } catch (error) {
      console.error('[ExtractModule] OCR extraction failed:', error);
      return [];
    }
  }
  
  /**
   * Merge two sets of text blocks, removing duplicates
   */
  private mergeBlocks(blocks1: TextBlock[], blocks2: TextBlock[]): TextBlock[] {
    const merged = [...blocks1];
    const existingTexts = new Set(blocks1.map(b => b.content.toLowerCase().slice(0, 100)));
    
    for (const block of blocks2) {
      const textKey = block.content.toLowerCase().slice(0, 100);
      if (!existingTexts.has(textKey)) {
        merged.push(block);
        existingTexts.add(textKey);
      }
    }
    
    return merged;
  }

  /**
   * Merge DOM and OCR results intelligently
   */
  mergeResults(domBlocks: TextBlock[], ocrBlocks: TextBlock[]): TextBlock[] {
    if (ocrBlocks.length === 0) return domBlocks;
    if (domBlocks.length === 0) return ocrBlocks;
    
    const merged: TextBlock[] = [...domBlocks];
    
    // Add OCR blocks that don't significantly overlap with DOM blocks
    for (const ocrBlock of ocrBlocks) {
      const isDuplicate = domBlocks.some(domBlock => {
        // Check for content similarity (simple Jaccard-like check)
        const domWords = new Set(domBlock.content.toLowerCase().split(/\s+/));
        const ocrWords = ocrBlock.content.toLowerCase().split(/\s+/);
        const overlap = ocrWords.filter(w => domWords.has(w)).length;
        const similarity = overlap / Math.max(domWords.size, ocrWords.length);
        return similarity > 0.5; // 50% word overlap = duplicate
      });
      
      if (!isDuplicate) {
        merged.push(ocrBlock);
      }
    }
    
    // Sort by vertical position if available
    merged.sort((a, b) => {
      const aY = a.boundingBox?.y || 0;
      const bY = b.boundingBox?.y || 0;
      return aY - bY;
    });
    
    console.log(`[ExtractModule] Merged: ${domBlocks.length} DOM + ${ocrBlocks.length} OCR → ${merged.length} total`);
    return merged;
  }
  
  /**
   * Cleanup: Terminate all OCR workers (uses global pool)
   */
  async destroy(): Promise<void> {
    await destroyOCRWorkers();
  }
}

/**
 * Terminate global OCR workers (call on app quit)
 */
export async function destroyOCRWorkers(): Promise<void> {
  for (const worker of globalOCRWorkers) {
      try {
        await worker.terminate();
      } catch (e) {
        console.error('[ExtractModule] Failed to terminate worker:', e);
      }
    }
  globalOCRWorkers = [];
  globalOCRInitialized = false;
  globalOCRInitPromise = null;
    console.log('[ExtractModule] All OCR workers terminated');
}

