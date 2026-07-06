/**
 * Cleanse Service - Main Orchestrator
 * 
 * Coordinates the cleanse pipeline: Capture → Extract → Restructure
 * Manages sessions and provides IPC interface.
 */

import { EventEmitter } from 'events';
import { BrowserView, ipcMain, clipboard, BrowserWindow } from 'electron';
import { v4 as uuidv4 } from 'uuid';
import {
  CleanseSession,
  CleanseStage,
  CleanseProgress,
  CleanseDocument,
  CleanseStartResult,
  CleanseDocumentResult,
  CleanseCopyResult,
  QAMessage,
  QARequest,
  CopyFormat,
  CleanseSettings,
  DEFAULT_CLEANSE_SETTINGS,
  ContentBlock,
} from './types';
import { CaptureModule } from './capture-module';
import { ExtractModule } from './extract-module';
import { RestructureModule } from './restructure-module';
import { QAModule } from './qa-module';

// Search engine hostnames to block cleanse on (exact match or subdomain)
const SEARCH_ENGINE_HOSTNAMES = [
  'www.google.com', 'google.com',
  'www.bing.com', 'bing.com',
  'duckduckgo.com', 'www.duckduckgo.com',
  'www.ecosia.org', 'ecosia.org',
  'search.brave.com',
  'search.yahoo.com',
  'www.baidu.com', 'baidu.com',
  'yandex.com', 'yandex.ru',
  'www.startpage.com', 'startpage.com',
  'www.qwant.com', 'qwant.com',
];

// Search paths that indicate SERP (only checked on search engine domains)
const SEARCH_PATHS = ['/search', '/results'];

// Default/internal pages that should not be cleansed
const BLOCKED_URL_PATTERNS = [
  /^about:/,
  /^chrome:/,
  /^chrome-extension:/,
  /^electron:/,
  /^file:/,
  /^data:/,
  /^javascript:/,
  /^blob:/,
  /^lockin:/,  // Internal app pages
];

export class CleanseService extends EventEmitter {
  private sessions: Map<string, CleanseSession> = new Map();
  private documentCache: Map<string, CleanseDocument> = new Map(); // URL -> Document cache
  private captureModule: CaptureModule;
  private extractModule: ExtractModule;
  private restructureModule: RestructureModule;
  private qaModule: QAModule;
  private settings: CleanseSettings = DEFAULT_CLEANSE_SETTINGS;
  private mainWindow: BrowserWindow | null = null;
  private getViewCallback: ((tabId: string) => BrowserView | null) | null = null;

  constructor() {
    super();
    this.captureModule = new CaptureModule();
    this.extractModule = new ExtractModule();
    this.restructureModule = new RestructureModule();
    this.qaModule = new QAModule();
    
    console.log('[CleanseService] Service created');
  }

  /**
   * Check if URL is a blocked page (default/internal pages)
   */
  isBlockedPage(url: string): boolean {
    if (!url || url === '' || url === 'about:blank') return true;
    
    // Check internal/default page patterns
    for (const pattern of BLOCKED_URL_PATTERNS) {
      if (pattern.test(url)) {
        return true;
      }
    }
    
    // Block new tab pages
    if (url.includes('newtab') || url.includes('new-tab')) return true;
    
    return false;
  }

  /**
   * Check if URL is a search engine results page
   */
  isSearchEnginePage(url: string): boolean {
    // First check if it's a blocked page
    if (this.isBlockedPage(url)) {
      return true; // Treat blocked pages as "search pages" for UI purposes
    }
    
    try {
      const parsed = new URL(url);
      const hostname = parsed.hostname.toLowerCase();
      const pathname = parsed.pathname.toLowerCase();
      
      // Only block specific search engine hostnames with search query/path
      const isSearchHost = SEARCH_ENGINE_HOSTNAMES.includes(hostname) ||
                           hostname.match(/^(www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/); // google.co.uk, google.de, etc
      
      if (isSearchHost) {
        // Must have search query or path to be blocked
        if (parsed.searchParams.has('q') || 
            parsed.searchParams.has('query') ||
            SEARCH_PATHS.some(p => pathname.startsWith(p))) {
          return true;
        }
      }
      
      return false;
    } catch {
      return true; // Invalid URLs are blocked
    }
  }

  /**
   * Get cached document for URL
   */
  getCachedDocument(url: string): CleanseDocument | null {
    // Normalize URL for cache lookup (remove hash, normalize trailing slash)
    const normalizedUrl = this.normalizeUrl(url);
    return this.documentCache.get(normalizedUrl) || null;
  }

  /**
   * Cache a document by URL
   */
  private cacheDocument(url: string, document: CleanseDocument): void {
    const normalizedUrl = this.normalizeUrl(url);
    this.documentCache.set(normalizedUrl, document);
    console.log(`[CleanseService] Cached document for: ${normalizedUrl}`);
    
    // Limit cache size to 50 entries
    if (this.documentCache.size > 50) {
      const firstKey = this.documentCache.keys().next().value;
      if (firstKey) {
        this.documentCache.delete(firstKey);
      }
    }
  }

  /**
   * Normalize URL for cache key
   */
  private normalizeUrl(url: string): string {
    try {
      const parsed = new URL(url);
      // Remove hash, normalize trailing slash
      parsed.hash = '';
      let normalized = parsed.toString();
      if (normalized.endsWith('/')) {
        normalized = normalized.slice(0, -1);
      }
      return normalized;
    } catch {
      return url;
    }
  }

  /**
   * Clear cache for a specific domain (called on domain change)
   */
  clearCacheForDomain(domain: string): void {
    const keysToDelete: string[] = [];
    for (const [url] of this.documentCache) {
      try {
        const parsed = new URL(url);
        if (parsed.hostname === domain) {
          keysToDelete.push(url);
        }
      } catch {
        // ignore
      }
    }
    for (const key of keysToDelete) {
      this.documentCache.delete(key);
    }
    console.log(`[CleanseService] Cleared ${keysToDelete.length} cached docs for domain: ${domain}`);
  }

  /**
   * Initialize the service with the main window reference
   */
  init(mainWindow: BrowserWindow): void {
    this.mainWindow = mainWindow;
    this.registerIPCHandlers();
    console.log('[CleanseService] Service initialized');
  }

  /**
   * Register all IPC handlers for cleanse operations
   * Uses safeHandle to prevent duplicate registration errors
   */
  private registerIPCHandlers(): void {
    // Helper to safely register handlers (removes existing first)
    const safeHandle = (channel: string, handler: (...args: any[]) => any) => {
      try {
        ipcMain.removeHandler(channel);
      } catch (e) {
        // Handler didn't exist, that's fine
      }
      ipcMain.handle(channel, handler);
    };

    // Start cleanse process
    safeHandle('cleanse:start', async (event: any, tabId: string): Promise<CleanseStartResult> => {
      return this.startCleanse(tabId, event.sender);
    });

    // Get cleanse progress
    safeHandle('cleanse:progress', async (_: any, sessionId: string): Promise<CleanseProgress | null> => {
      return this.getProgress(sessionId);
    });

    // Get cleansed document
    safeHandle('cleanse:get-document', async (_: any, sessionId: string): Promise<CleanseDocumentResult> => {
      return this.getDocument(sessionId);
    });

    // Ask question about document
    safeHandle('cleanse:ask', async (event: any, request: QARequest): Promise<void> => {
      return this.askQuestion(request, event.sender);
    });

    // Cancel ongoing cleanse
    safeHandle('cleanse:cancel', async (_: any, sessionId: string): Promise<{ success: boolean }> => {
      return this.cancelCleanse(sessionId);
    });

    // Copy document content
    safeHandle('cleanse:copy', async (_: any, sessionId: string, format: CopyFormat): Promise<CleanseCopyResult> => {
      return this.copyDocument(sessionId, format);
    });

    // Get session
    safeHandle('cleanse:get-session', async (_: any, sessionId: string): Promise<CleanseSession | null> => {
      return this.sessions.get(sessionId) || null;
    });

    // Get active session for tab
    safeHandle('cleanse:get-session-for-tab', async (_: any, tabId: string): Promise<CleanseSession | null> => {
      for (const session of this.sessions.values()) {
        if (session.tabId === tabId) {
          return session;
        }
      }
      return null;
    });

    // Check if URL is a search engine page
    safeHandle('cleanse:is-search-page', async (_: any, url: string): Promise<boolean> => {
      return this.isSearchEnginePage(url);
    });

    // Get cached document for URL
    safeHandle('cleanse:get-cached', async (_: any, url: string): Promise<CleanseDocument | null> => {
      return this.getCachedDocument(url);
    });

    // Clear session for tab (called on domain change)
    safeHandle('cleanse:clear-for-tab', async (_: any, tabId: string): Promise<{ success: boolean }> => {
      // Remove session for this tab
      for (const [sessionId, session] of this.sessions.entries()) {
        if (session.tabId === tabId) {
          this.sessions.delete(sessionId);
          console.log(`[CleanseService] Cleared session for tab: ${tabId}`);
        }
      }
      return { success: true };
    });

    console.log('[CleanseService] IPC handlers registered');
  }

  /**
   * Start the cleanse process for a tab
   */
  private async startCleanse(tabId: string, sender: Electron.WebContents): Promise<CleanseStartResult> {
    const sessionId = uuidv4();
    
    console.log(`[CleanseService] Starting cleanse for tab ${tabId}, session ${sessionId}`);

    // Create session
    const session: CleanseSession = {
      id: sessionId,
      tabId,
      url: '',
      stage: 'capturing',
      progress: 0,
      document: null,
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    this.sessions.set(sessionId, session);

    // Start async pipeline (don't await - let it run in background)
    this.runPipeline(sessionId, tabId, sender).catch(error => {
      console.error(`[CleanseService] Pipeline error for session ${sessionId}:`, error);
      this.updateSession(sessionId, {
        stage: 'error',
        error: error.message || 'Unknown error occurred',
      });
      this.emitProgress(sessionId, sender);
    });

    return { sessionId, status: 'started' };
  }

  /**
   * Run the STREAMING cleanse pipeline
   * - Shows overlay immediately
   * - Streams content chunks as they're processed
   * - Capture, OCR, and AI run concurrently with pipelining
   */
  private async runPipeline(sessionId: string, tabId: string, sender: Electron.WebContents): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    try {
      // IMMEDIATE: Show overlay in loading state
      this.updateSession(sessionId, { stage: 'capturing', progress: 2 });
      this.emitProgress(sessionId, sender);

      // Get the BrowserView
      const view = this.getBrowserViewForTab(tabId);
      if (!view) {
        throw new Error(`Tab not found or has no view (tabId: ${tabId})`);
      }

      const webContents = view.webContents;
      
      // CRITICAL: Use synchronous methods - executeJavaScript hangs when view is detached
      // (Frontend calls hideWebContent which removes BrowserView from window)
      const url = webContents.getURL();
      const title = webContents.getTitle() || 'Untitled';
      const domain = this.extractDomain(url);
      
      console.log(`[CleanseService] Got page info: title="${title.slice(0,50)}", url="${url.slice(0,50)}"`);
      
      // Create initial document structure - stream to UI immediately
      const initialDoc = this.createInitialDocument(sessionId, title, url, domain);
      this.updateSession(sessionId, { url, progress: 5, document: initialDoc });
      this.emitProgress(sessionId, sender);

      // Check search page
      if (this.isSearchEnginePage(url)) {
        throw new Error('Cannot cleanse search engine results pages.');
      }

      // Check cache
      const cached = this.getCachedDocument(url);
      if (cached) {
        console.log(`[CleanseService] Using cached document`);
        this.updateSession(sessionId, { stage: 'complete', progress: 100, document: cached });
        this.emitProgress(sessionId, sender);
        return;
      }

      // STREAMING PIPELINE: Capture → OCR → AI in parallel chunks
      await this.runStreamingPipeline(sessionId, view, sender, { title, url, domain });

    } catch (error: any) {
      console.error(`[CleanseService] Pipeline error:`, error);
      this.updateSession(sessionId, { stage: 'error', error: error.message || 'Failed to cleanse page' });
      this.emitProgress(sessionId, sender);
    }
  }

  /**
   * Create initial empty document for immediate display
   */
  private createInitialDocument(sessionId: string, title: string, url: string, domain: string): CleanseDocument {
    return {
      id: sessionId,
      title: title || 'Loading...',
      summary: 'Processing page content...',
      topics: [],
      content: [],
      sourceMap: [],
      readTime: 0,
      metadata: { url, domain, extractedAt: Date.now(), wordCount: 0, language: 'en' },
    };
  }

  /**
   * FAST PIPELINE - Target: <5 seconds for web, <15 seconds for PDF
   * DOM first, OCR only if needed
   */
  private async runStreamingPipeline(
    sessionId: string, 
    view: BrowserView, 
    sender: Electron.WebContents,
    metadata: { title: string; url: string; domain: string }
  ): Promise<void> {
    const webContents = view.webContents;
    const cleanedParagraphs: string[] = [];
    const allMedia: any[] = [];
    
    console.log('[CleanseService] FAST pipeline starting...');
    const startTime = Date.now();
    
    // Detect PDF - comprehensive URL patterns
    const urlLower = metadata.url.toLowerCase();
    const isPDF = 
      urlLower.endsWith('.pdf') || 
      urlLower.includes('/pdf/') || 
      urlLower.includes('/pdf?') ||
      urlLower.includes('.pdf?') ||
      urlLower.includes('.pdf#') ||
      urlLower.includes('arxiv.org/pdf') ||
      urlLower.includes('arxiv.org/abs') || // Arxiv abstract pages often need special handling too
      urlLower.includes('/viewer/') && urlLower.includes('pdf') ||
      urlLower.includes('type=pdf') ||
      urlLower.includes('format=pdf');
    
    console.log(`[CleanseService] PDF detected: ${isPDF}, URL: ${urlLower.slice(0, 80)}`);
    
    let contentToProcess = '';
    let screenshots: Buffer[] = [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let structuredData: any = null; // JSON-LD/meta extraction result
    
    // ======= PHASE 1: CAPTURE (keep view attached) =======
    // CRITICAL: Stay in 'capturing' stage while using webContents
    // This prevents the frontend from hiding the BrowserView
    
    if (!isPDF) {
      // === WEB PAGE: DOM ONLY - NO OCR ===
      // DOM extraction is FASTER and MORE ACCURATE than OCR for web pages
      // OCR is only useful for PDFs/images where DOM doesn't work
      this.updateSession(sessionId, { progress: 20 });
      this.emitProgress(sessionId, sender);
      
      // Brief wait for dynamic content (200ms is enough for most SPAs)
      await this.delay(200);
      
      // Try to dismiss cookie consent overlays (non-blocking, 500ms max)
      this.dismissCookieOverlays(webContents).catch(() => {});
      
      // RUN ALL EXTRACTIONS IN PARALLEL - first one to succeed wins
      console.log(`[CleanseService] Starting parallel extraction...`);
      
      const extractionResults = await Promise.all([
        // Method 1: Readability (2s timeout)
        this.withTimeout(this.extractDOMText(webContents), 2000, '', 'Readability').then(t => ({ method: 'readability', text: t })),
        // Method 2: Simple DOM (2s timeout)  
        this.withTimeout(this.extractDOMTextSimple(webContents), 2000, '', 'SimpleDom').then(t => ({ method: 'simple', text: t })),
        // Method 3: Structured data (1.5s timeout)
        this.withTimeout(this.extractStructuredData(webContents), 1500, null, 'StructuredData').then(d => ({ method: 'jsonld', text: d?.articleBody || '', data: d })),
      ]);
      
      // Find best result (longest text wins)
      let domText = '';
      let structuredData: any = null;
      let winningMethod = 'none';
      
      for (const result of extractionResults) {
        if (result.text && result.text.length > domText.length) {
          domText = result.text;
          winningMethod = result.method;
        }
        if (result.method === 'jsonld' && (result as any).data) {
          structuredData = (result as any).data;
        }
      }
      
      console.log(`[CleanseService] Best extraction: ${winningMethod} with ${domText.length} chars in ${Date.now() - startTime}ms`);
      
      // Collect images in parallel (don't block on this)
      const mediaPromise = this.withTimeout(
        this.collectMedia(webContents),
        3000,
        [],
        'Media collection'
      );
      
      // If parallel extraction found too little, try one more retry after delay
      if (domText.length < 300) {
        console.log('[CleanseService] All parallel extractions found little content, trying delayed retry...');
        await this.delay(500);
        
        // Try simple extraction one more time (most reliable)
        const retryText = await this.withTimeout(
          this.extractDOMTextSimple(webContents),
          2000,
          '',
          'Simple DOM retry'
        );
        
        if (retryText.length > domText.length) {
          console.log(`[CleanseService] Retry improved: ${domText.length} → ${retryText.length} chars`);
          domText = retryText;
        }
      }
      
      // Use DOM directly - no OCR for web pages
      contentToProcess = domText;
      
      if (domText.length < 200) {
        // Page has almost no text - might be a canvas/image-heavy site
        // Fall back to basic screenshot OCR as last resort
        console.log('[CleanseService] DOM too short, falling back to single screenshot OCR');
        screenshots = await this.quickCapture(webContents, 1, 90); // Just 1 high-quality screenshot
      }
      
      // Wait for media collection
      const collectedMedia = await mediaPromise;
      allMedia.push(...collectedMedia);
      
      console.log('[CleanseService] Using DOM-only extraction (fast path)');
    } else {
      // === PDF: Try DOM first (some PDFs have accessible text), then OCR ===
      this.updateSession(sessionId, { progress: 15 });
      this.emitProgress(sessionId, sender);
      
      // Try to extract text from PDF viewer's DOM with 5s timeout
      let pdfDomText = '';
      try {
        pdfDomText = await this.withTimeout(
          webContents.executeJavaScript(`
            (function() {
              // Try to get text from Chrome's PDF viewer text layer
              const textLayers = document.querySelectorAll('.textLayer span, [data-text-content], .text-container');
              if (textLayers.length > 0) {
                return Array.from(textLayers).map(el => el.textContent).join(' ');
              }
              // Fallback: get all text content
              return document.body?.innerText || '';
            })()
          `),
          5000,
          '',
          'PDF DOM extraction'
        );
        console.log(`[CleanseService] PDF DOM text: ${pdfDomText.length} chars`);
      } catch (e) {
        console.log('[CleanseService] PDF DOM extraction failed (expected for some viewers)');
      }
      
      // For PDFs, capture more pages and use longer delays for rendering
      screenshots = await this.quickCapturePDF(webContents, 15, 400);
      console.log(`[CleanseService] PDF: captured ${screenshots.length} pages`);
      
      // If DOM extraction got significant content, use it as a base
      if (pdfDomText.length > 500) {
        contentToProcess = pdfDomText;
        console.log('[CleanseService] PDF: Using DOM text as base');
      }
    }
    
    // ======= PHASE 2: EXTRACT (view can be hidden now) =======
    // Now we're done with webContents - safe to hide the view
    this.updateSession(sessionId, { stage: 'extracting', progress: 40 });
    this.emitProgress(sessionId, sender);
    
    // Process screenshots with OCR ONLY if needed (PDFs or empty DOM)
    if (screenshots.length > 0) {
      console.log(`[CleanseService] Running OCR on ${screenshots.length} screenshots...`);
      const ocrResults = await this.withTimeout(
        this.extractModule.extractMultipleParallel(screenshots),
        isPDF ? 30000 : 10000, // 30s for PDFs, 10s for fallback
        [],
        'OCR extraction'
      );
      const ocrText = ocrResults.join('\n\n');
      console.log(`[CleanseService] OCR: ${ocrText.length} chars in ${Date.now() - startTime}ms`);
      
      if (isPDF) {
        // For PDFs, OCR is the primary source
        contentToProcess = ocrText || contentToProcess;
      } else {
        // For web pages, only use OCR if it's better than DOM
        if (ocrText.length > contentToProcess.length * 2) {
          contentToProcess = ocrText;
        }
      }
    }
    
    if (contentToProcess.length < 50) {
      throw new Error('No content could be extracted');
    }
    
    // ======= PHASE 3: FAST LOCAL RESTRUCTURE =======
    this.updateSession(sessionId, { stage: 'restructuring', progress: 60 });
    this.emitProgress(sessionId, sender);
    
    // FAST: Use enhanced local heuristics (no API call)
    const paragraphs = this.fastLocalRestructure(contentToProcess, metadata.title);
    cleanedParagraphs.push(...paragraphs);
    
    if (cleanedParagraphs.length === 0) {
      const basic = contentToProcess.split(/\n\n+/).map(p => p.trim()).filter(p => p.length > 40);
      cleanedParagraphs.push(...basic.slice(0, 80));
    }
    
    console.log(`[CleanseService] Restructured: ${cleanedParagraphs.length} paragraphs in ${Date.now() - startTime}ms`);
    
    // ======= PHASE 4: SHOW CONTENT IMMEDIATELY =======
    // structuredData was already extracted in phase 1 (parallel extraction)
    
    // Use structured data description if available, otherwise generate from content
    const fallbackSummary = structuredData?.description || 
                            this.generateFallbackSummary(cleanedParagraphs, metadata.title);
    const fallbackTopics = this.extractTopicsFromContent(cleanedParagraphs, metadata.title);
    
    // Calculate extraction quality score (0-100)
    const qualityScore = this.calculateExtractionQuality(cleanedParagraphs, contentToProcess);
    console.log(`[CleanseService] Extraction quality score: ${qualityScore}/100`);
    
    // Build document with fallback summary - SHOW IMMEDIATELY
    const doc = this.buildCleanedDocument(sessionId, metadata, cleanedParagraphs, allMedia, false);
    doc.summary = fallbackSummary;
    doc.topics = fallbackTopics;
    
    // Add author and date from structured data if available
    if (structuredData) {
      if (structuredData.author) {
        (doc.metadata as any).author = structuredData.author;
      }
      if (structuredData.datePublished) {
        (doc.metadata as any).publishedAt = structuredData.datePublished;
      }
    }
    
    this.updateSession(sessionId, { document: doc, progress: 90 });
    this.emitProgress(sessionId, sender);
    
    console.log(`[CleanseService] Content shown in ${Date.now() - startTime}ms (AI summary in background)`);
    
    // ======= PHASE 5: AI SUMMARY (non-blocking background) =======
    // Fire AI request but don't wait - update when ready
    const aiSummaryPromise = this.withTimeout(
      this.restructureModule.generateSummaryAndTopics(
        cleanedParagraphs.slice(0, 8).join('\n\n'),
        metadata.title
      ),
      4000, // 4 second timeout (aggressive)
      null, // Return null on timeout (we already have fallback)
      'AI summary generation'
    );
    
    // Don't await - let it complete in background
    aiSummaryPromise.then(result => {
      if (result && result.summary && result.summary.length > 20) {
        doc.summary = result.summary;
        doc.topics = result.topics || fallbackTopics;
        this.updateSession(sessionId, { document: doc });
        this.emitProgress(sessionId, sender);
        console.log(`[CleanseService] AI summary updated in ${Date.now() - startTime}ms`);
      }
    }).catch(e => {
      console.log('[CleanseService] AI summary failed, using fallback');
    });
    
    // Use fallback values for immediate display
    const summary = fallbackSummary;
    const topics = fallbackTopics;
    
    // Update document with summary and topics
    doc.summary = summary;
    doc.topics = topics;
    
    // Cache and complete
    this.cacheDocument(metadata.url, doc);
    this.updateSession(sessionId, { stage: 'complete', progress: 100, document: doc });
    this.emitProgress(sessionId, sender);
    
    console.log(`[CleanseService] Complete: ${cleanedParagraphs.length} paragraphs in ${Date.now() - startTime}ms`);
  }
  
  /**
   * Quick capture - fast screenshot collection
   */
  private async quickCapture(webContents: Electron.WebContents, maxPages: number, delayMs: number): Promise<Buffer[]> {
    const screenshots: Buffer[] = [];
    
    const { pageHeight, viewportHeight } = await webContents.executeJavaScript(`
      ({ pageHeight: document.documentElement.scrollHeight, viewportHeight: window.innerHeight })
    `);
    
    const totalPages = Math.min(Math.ceil(pageHeight / viewportHeight), maxPages);
    
    await webContents.executeJavaScript('window.scrollTo(0, 0)');
    await this.delay(delayMs);
    
    for (let i = 0; i < totalPages; i++) {
      await webContents.executeJavaScript(`window.scrollTo(0, ${i * viewportHeight})`);
      await this.delay(delayMs);
      
      try {
        const image = await webContents.capturePage();
        screenshots.push(image.toPNG());
      } catch (e) {
        console.error(`[CleanseService] Capture ${i + 1} failed`);
      }
    }
    
    await webContents.executeJavaScript('window.scrollTo(0, 0)');
    return screenshots;
  }

  /**
   * Quick capture for PDFs - uses multiple strategies for different PDF viewers
   * Chrome's PDF viewer responds to Page Down key, but we also try scroll-based fallback
   */
  private async quickCapturePDF(webContents: Electron.WebContents, maxPages: number, delayMs: number): Promise<Buffer[]> {
    const screenshots: Buffer[] = [];
    console.log(`[CleanseService] PDF capture starting (max ${maxPages} pages, ${delayMs}ms delay)`);
    
    // Wait for PDF to fully load
    await this.delay(delayMs * 3);
    
    // Try to focus and go to start
    try {
      // Chrome PDF viewer - send Ctrl+Home or just Home
      webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Home', modifiers: ['control'] });
      webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Home', modifiers: ['control'] });
      await this.delay(200);
      
      // Also try clicking to ensure focus
      await webContents.executeJavaScript(`
        document.body.click();
        document.body.focus();
        if (document.querySelector('embed')) {
          document.querySelector('embed').focus?.();
        }
      `).catch(() => {});
    } catch (e) {
      console.log('[CleanseService] PDF focus attempt failed (expected for some viewers)');
    }
    
    await this.delay(delayMs);
    
    // Capture first page with retry
    for (let retry = 0; retry < 3; retry++) {
      try {
        const firstImage = await webContents.capturePage();
        const png = firstImage.toPNG();
        if (png.length > 5000) { // Reasonable size check
          screenshots.push(png);
          console.log(`[CleanseService] PDF page 1 captured (${png.length} bytes)`);
          break;
        }
      } catch (e) {
        console.error(`[CleanseService] PDF capture 1 attempt ${retry + 1} failed:`, e);
        await this.delay(200);
      }
    }
    
    if (screenshots.length === 0) {
      console.error('[CleanseService] Failed to capture first PDF page after retries');
      return screenshots;
    }
    
    // Navigate through PDF pages using keyboard (Page Down) and scroll fallback
    let previousHash = '';
    let sameCount = 0;
    let scrollPosition = 0;
    const scrollIncrement = 800; // Fallback scroll amount
    
    for (let i = 1; i < maxPages; i++) {
      // Try keyboard navigation first (works for Chrome PDF viewer)
      webContents.sendInputEvent({ type: 'keyDown', keyCode: 'PageDown' });
      webContents.sendInputEvent({ type: 'keyUp', keyCode: 'PageDown' });
      
      // Also try scroll-based navigation (works for embedded PDFs)
      scrollPosition += scrollIncrement;
      try {
        await webContents.executeJavaScript(`
          window.scrollTo(0, ${scrollPosition});
          // Also try scrolling embed element
          const embed = document.querySelector('embed, iframe, object');
          if (embed && embed.contentWindow) {
            try { embed.contentWindow.scrollTo(0, ${scrollPosition}); } catch(e) {}
          }
        `).catch(() => {});
      } catch (e) {
        // Ignore - keyboard nav might work
      }
      
      await this.delay(delayMs);
      
      try {
        const image = await webContents.capturePage();
        const png = image.toPNG();
        
        // Improved duplicate detection - hash multiple portions
        const hashParts = [
          png.slice(1000, 2000).toString('base64'),
          png.slice(5000, 6000).toString('base64'),
          png.slice(10000, 11000).toString('base64')
        ].join('');
        const hash = hashParts.slice(0, 100);
        
        if (hash === previousHash) {
          sameCount++;
          if (sameCount >= 2) {
            console.log(`[CleanseService] PDF: End of document detected at page ${i}`);
            break; // Likely end of PDF
          }
        } else {
          sameCount = 0;
          // Only add if significantly different
          if (png.length > 5000) {
            screenshots.push(png);
            console.log(`[CleanseService] PDF page ${i + 1} captured (${png.length} bytes)`);
          }
        }
        previousHash = hash;
      } catch (e) {
        console.error(`[CleanseService] PDF capture ${i + 1} failed:`, e);
        // Continue trying other pages
      }
    }
    
    // Try to go back to start (for user experience)
    try {
      webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Home', modifiers: ['control'] });
      webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Home', modifiers: ['control'] });
    } catch (e) {
      // Ignore
    }
    
    console.log(`[CleanseService] PDF capture complete: ${screenshots.length} pages captured`);
    return screenshots;
  }

  /**
   * PROPER READABILITY-STYLE EXTRACTION
   * Based on Mozilla Readability - extracts content with proper structure preservation
   */
  private async extractDOMText(webContents: Electron.WebContents): Promise<string> {
    try {
      return await webContents.executeJavaScript(`
        (function() {
          try {
            // ========== STEP 1: FIND MAIN CONTENT CONTAINER ==========
            const contentSelectors = [
              // Schema.org / semantic selectors (most reliable)
              'article[itemprop="articleBody"]',
              '[itemprop="articleBody"]',
              '[itemtype*="Article"] [itemprop="text"]',
              // News/article body classes
              'article .article-body',
              '.article-body',
              '.article-content',
              '.article__body',
              '.post-content',
              '.entry-content',
              '.story-body',
              '.story-content',
              '.news-body',
              '.page-content',
              '.wysiwyg-content',
              '[data-testid="article-body"]',
              '[data-component="text-block"]',
              // Generic article containers
              'article',
              'main article',
              '[role="article"]',
              'main [role="main"]',
              'main',
              '[role="main"]',
              '#article',
              '#article-body',
              '#content',
              '#main-content',
              '.main-content',
              '.content',
            ];
            
            let contentRoot = null;
            for (const sel of contentSelectors) {
              try {
                const el = document.querySelector(sel);
                if (el) {
                  const textLen = (el.innerText || '').length;
                  if (textLen > 200) {
                    contentRoot = el;
                    console.log('[Extract] Found content root:', sel, textLen, 'chars');
                    break;
                  }
                }
              } catch (e) { /* ignore */ }
            }
            
            if (!contentRoot) {
              contentRoot = document.body;
              console.log('[Extract] Using body as root');
            }
            
            // ========== STEP 2: CLONE AND CLEAN ==========
            const clone = contentRoot.cloneNode(true);
            
            // Remove non-content elements - be conservative, keep more content
            const removeSelectors = [
              'script', 'style', 'noscript', 'iframe', 'svg', 'canvas', 'form',
              'nav', 'header:not(article header)', 'footer:not(article footer)',
              '.sidebar', '.nav', '.menu', '.navigation', '.breadcrumb',
              '.ad', '.advertisement', '.ads',
              '.share', '.share-buttons', '.social-share',
              '.comments', '.comment-section',
              '.newsletter', '.subscribe',
              '.cookie', '.consent',
              '[role="navigation"]', '[aria-hidden="true"]',
            ].join(', ');
            
            clone.querySelectorAll(removeSelectors).forEach(el => el.remove());
            
            // ========== STEP 3: COLLECT CONTENT IN DOCUMENT ORDER ==========
            const blocks = [];
            const seen = new Set();
            
            // Walk all text-bearing elements
            const walker = document.createTreeWalker(clone, NodeFilter.SHOW_ELEMENT, {
              acceptNode: function(node) {
                const tag = node.tagName.toLowerCase();
                // Accept headings, paragraphs, list items, blockquotes, divs with direct text
                if (['h1','h2','h3','h4','h5','h6','p','li','blockquote','pre','td'].includes(tag)) {
                  return NodeFilter.FILTER_ACCEPT;
                }
                // Accept divs that have text but no block children (leaf content divs)
                if (tag === 'div') {
                  const hasBlockChild = node.querySelector('p, div, article, section, ul, ol, table');
                  if (!hasBlockChild && node.innerText && node.innerText.trim().length > 20) {
                    return NodeFilter.FILTER_ACCEPT;
                  }
                }
                return NodeFilter.FILTER_SKIP;
              }
            });
            
            let node;
            while (node = walker.nextNode()) {
              let text = (node.innerText || '').trim();
              if (!text || text.length < 10) continue;
              
              // Dedup with generous fingerprint
              const fp = text.slice(0, 120).toLowerCase().replace(/[^a-z0-9]/g, '');
              if (fp.length > 15 && seen.has(fp)) continue;
              seen.add(fp);
              
              // Format by tag type for structure preservation
              const tag = node.tagName.toLowerCase();
              if (tag.match(/^h[1-6]$/)) {
                text = '\\n## ' + text + '\\n';
              } else if (tag === 'li') {
                text = '• ' + text;
              } else if (tag === 'blockquote') {
                text = '> ' + text;
              }
              
              blocks.push(text);
            }
            
            // ========== STEP 4: PARAGRAPH FALLBACK ==========
            if (blocks.length < 5) {
              console.log('[Extract] Few blocks, collecting paragraphs');
              clone.querySelectorAll('p').forEach(p => {
                const text = (p.innerText || '').trim();
                if (text.length > 25) {
                  const fp = text.slice(0, 120).toLowerCase().replace(/[^a-z0-9]/g, '');
                  if (!seen.has(fp)) {
                    seen.add(fp);
                    blocks.push(text);
                  }
                }
              });
            }
            
            // ========== STEP 5: BODY TEXT FALLBACK ==========
            if (blocks.length < 3) {
              console.log('[Extract] Using full innerText');
              return (clone.innerText || '').slice(0, 80000);
            }
            
            console.log('[Extract] Collected', blocks.length, 'blocks');
            return blocks.join('\\n\\n');
            
          } catch (e) {
            console.error('[Extract] Error:', e);
            return document.body?.innerText || '';
          }
        })()
      `);
    } catch (e) {
      console.error('[CleanseService] DOM extraction failed:', e);
      return '';
    }
  }

  /**
   * SIMPLE DOM EXTRACTION - Fallback when Readability finds too little
   * Gets body text directly, minimal processing
   */
  private async extractDOMTextSimple(webContents: Electron.WebContents): Promise<string> {
    try {
      return await webContents.executeJavaScript(`
        (function() {
          try {
            // Just get body text directly
            const body = document.body;
            if (!body) return '';
            
            // Clone and remove unwanted elements aggressively
            const clone = body.cloneNode(true);
            
            // Remove ALL these element types - AGGRESSIVE CLEANUP
            const removeSelectors = [
              // Scripts and embeds
              'script', 'style', 'noscript', 'iframe', 'svg', 'canvas', 'video', 'audio',
              // Navigation
              'nav', 'header', 'footer', 'aside',
              '.sidebar', '.nav', '.menu', '.navigation', '.breadcrumb', '.breadcrumbs',
              '[role="navigation"]', '[role="banner"]', '[role="complementary"]',
              // Ads
              '.ad', '.advertisement', '.ads', '.adsbygoogle', '.ad-container',
              '[data-ad]', '[data-advertisement]', '[class*="promo"]', '[class*="sponsored"]', '[class*="partner"]',
              // Social/Share
              '.social', '.share', '.social-share', '.share-buttons', '.social-links',
              '[class*="share"]', '[class*="social"]',
              // Related content
              '.related', '.related-posts', '.recommended', '.trending', '.popular',
              '[class*="related"]', '[class*="recommend"]', '[class*="also-like"]',
              // Newsletter/signup
              '.newsletter', '.subscribe', '.email-signup', '.signup', '.cta',
              '[class*="newsletter"]', '[class*="subscribe"]', '[class*="signup"]',
              // Comments
              '.comments', '.comment-section', '[id*="comment"]', '[class*="comment"]',
              // Author bios
              '.author-bio', '.author-info', '.byline-container', '.author-card',
              '[class*="author-bio"]', '[class*="author-info"]',
              // Consent/cookies
              '.cookie', '.gdpr', '.consent', '[class*="cookie"]', '[class*="consent"]',
              // Forms
              'form', '.form-container',
              // App promos (Spectrum News specific)
              '[class*="app-promo"]', '[class*="download-app"]', '[class*="get-app"]',
              '[data-app-promo]', '.app-download', '.mobile-app',
              // Tags/categories
              '.tags', '.categories', '.topics', '[class*="tag-"]',
              // Photo captions/credits
              'figcaption', '.caption', '.credit', '.photo-credit', '[class*="caption"]',
            ].join(', ');
            clone.querySelectorAll(removeSelectors).forEach(el => el.remove());
            
            // Also remove elements with tracking src attributes
            clone.querySelectorAll('[src*="googletagmanager"], [src*="facebook.com/tr"], [src*="analytics"]').forEach(el => el.remove());
            
            const text = (clone.innerText || '').trim();
            console.log('[SimpleDom] Extracted', text.length, 'chars');
            return text.slice(0, 100000); // Limit to 100k chars
          } catch (e) {
            console.error('[SimpleDom] Error:', e);
            return document.body?.innerText || '';
          }
        })()
      `);
    } catch (e) {
      console.error('[CleanseService] Simple DOM extraction failed:', e);
      return '';
    }
  }

  /**
   * DISMISS COOKIE CONSENT OVERLAYS
   * Clicks common "Accept" buttons to reveal content
   */
  private async dismissCookieOverlays(webContents: Electron.WebContents): Promise<void> {
    try {
      await webContents.executeJavaScript(`
        (function() {
          try {
            // Common cookie consent button selectors
            const buttonSelectors = [
              '[data-testid="cookie-accept"]',
              '[data-testid="accept-cookies"]',
              '#onetrust-accept-btn-handler',
              '.cookie-accept', '.accept-cookies', '.cookie-consent-accept',
              '[aria-label*="Accept"]', '[aria-label*="accept"]',
              'button[id*="accept"]', 'button[class*="accept"]',
              '.fc-cta-consent', // Funding Choices
              '.qc-cmp2-summary-buttons button:first-child', // Quantcast
              '#didomi-notice-agree-button', // Didomi
              '.css-47sehv', // Some news sites
              'button:contains("Accept")', 'button:contains("I agree")',
              'button:contains("Got it")', 'button:contains("OK")',
            ];
            
            for (const sel of buttonSelectors) {
              try {
                const btn = document.querySelector(sel);
                if (btn && btn.offsetParent !== null) { // Check if visible
                  console.log('[CookieDismiss] Clicking:', sel);
                  btn.click();
                  return;
                }
              } catch (e) { /* ignore selector errors */ }
            }
            
            // Try text-based matching
            const buttons = document.querySelectorAll('button, a[role="button"], [role="button"]');
            for (const btn of buttons) {
              const text = (btn.innerText || '').toLowerCase().trim();
              if ((text === 'accept' || text === 'accept all' || text === 'i agree' || 
                   text === 'agree' || text === 'ok' || text === 'got it' ||
                   text === 'accept cookies' || text === 'allow all') && 
                  btn.offsetParent !== null) {
                console.log('[CookieDismiss] Clicking button with text:', text);
                btn.click();
                return;
              }
            }
            
            console.log('[CookieDismiss] No cookie overlay found');
          } catch (e) {
            console.error('[CookieDismiss] Error:', e);
          }
        })()
      `);
    } catch (e) {
      // Ignore - not critical
    }
  }

  /**
   * EXTRACT STRUCTURED DATA (JSON-LD, meta tags)
   * Many news sites have rich schema.org data that's more accurate than DOM parsing
   */
  private async extractStructuredData(webContents: Electron.WebContents): Promise<{
    title?: string;
    description?: string;
    articleBody?: string;
    author?: string;
    datePublished?: string;
    image?: string;
  } | null> {
    try {
      return await webContents.executeJavaScript(`
        (function() {
          try {
            const result = {};
            
            // ========== JSON-LD (most reliable) ==========
            const jsonLdScripts = document.querySelectorAll('script[type="application/ld+json"]');
            for (const script of jsonLdScripts) {
              try {
                const data = JSON.parse(script.textContent);
                const items = Array.isArray(data) ? data : [data];
                
                for (const item of items) {
                  // Handle @graph structure
                  const entities = item['@graph'] || [item];
                  
                  for (const entity of entities) {
                    const type = entity['@type'];
                    if (type === 'Article' || type === 'NewsArticle' || type === 'BlogPosting' || 
                        type === 'WebPage' || type === 'Report') {
                      if (entity.headline) result.title = entity.headline;
                      if (entity.description) result.description = entity.description;
                      if (entity.articleBody) result.articleBody = entity.articleBody;
                      if (entity.datePublished) result.datePublished = entity.datePublished;
                      if (entity.image) {
                        result.image = typeof entity.image === 'string' ? entity.image : 
                                      (entity.image.url || entity.image[0]?.url);
                      }
                      if (entity.author) {
                        result.author = typeof entity.author === 'string' ? entity.author :
                                       (entity.author.name || entity.author[0]?.name);
                      }
                    }
                  }
                }
              } catch (e) { /* ignore parse errors */ }
            }
            
            // ========== META TAGS (fallback) ==========
            if (!result.title) {
              result.title = document.querySelector('meta[property="og:title"]')?.content ||
                            document.querySelector('meta[name="twitter:title"]')?.content ||
                            document.title;
            }
            
            if (!result.description) {
              result.description = document.querySelector('meta[property="og:description"]')?.content ||
                                   document.querySelector('meta[name="description"]')?.content ||
                                   document.querySelector('meta[name="twitter:description"]')?.content;
            }
            
            if (!result.author) {
              result.author = document.querySelector('meta[name="author"]')?.content ||
                             document.querySelector('[rel="author"]')?.textContent ||
                             document.querySelector('.author-name, .byline, [itemprop="author"]')?.textContent;
            }
            
            if (!result.datePublished) {
              result.datePublished = document.querySelector('meta[property="article:published_time"]')?.content ||
                                     document.querySelector('time[datetime]')?.getAttribute('datetime') ||
                                     document.querySelector('[itemprop="datePublished"]')?.getAttribute('content');
            }
            
            if (!result.image) {
              result.image = document.querySelector('meta[property="og:image"]')?.content ||
                            document.querySelector('meta[name="twitter:image"]')?.content;
            }
            
            console.log('[StructuredData] Extracted:', Object.keys(result).filter(k => result[k]).join(', '));
            return Object.keys(result).length > 0 ? result : null;
            
          } catch (e) {
            console.error('[StructuredData] Error:', e);
            return null;
          }
        })()
      `);
    } catch (e) {
      return null;
    }
  }

  /**
   * Process a single chunk: OCR → AI Clean → Return cleaned paragraphs
   */
  private async processChunkWithAI(
    screenshot: Buffer, 
    chunkIndex: number,
    pageTitle: string
  ): Promise<string[]> {
    try {
      // OCR the screenshot
      const rawText = await this.extractModule.extractSingleScreenshot(screenshot);
      if (!rawText || rawText.length < 50) return [];
      
      // Pre-filter obvious garbage
      const filteredText = this.filterGarbageText(rawText);
      if (filteredText.length < 30) return [];
      
      // AI-clean this chunk (fast, focused prompt)
      const cleaned = await this.restructureModule.cleanChunkWithAI(filteredText, pageTitle);
      return cleaned;
      
    } catch (e) {
      console.error(`[CleanseService] Chunk ${chunkIndex} processing failed:`, e);
      return [];
    }
  }

  /**
   * Build document from cleaned paragraphs with images distributed
   */
  private buildCleanedDocument(
    sessionId: string,
    metadata: { title: string; url: string; domain: string },
    paragraphs: string[],
    media: any[],
    isFinal: boolean
  ): CleanseDocument {
    // Dedupe paragraphs
    const seen = new Set<string>();
    const uniqueParagraphs = paragraphs.filter(p => {
      const key = p.slice(0, 100).toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    // Filter good images
    const goodMedia = media.filter((m: any) => 
      m.type === 'image' && m.width >= 200 && m.height >= 150
    );
    
    // Build content blocks with images distributed
    const contentBlocks: ContentBlock[] = [];
    const maxImages = Math.min(goodMedia.length, 4); // Max 4 images
    const paragraphsPerImage = uniqueParagraphs.length > 8 
      ? Math.floor(uniqueParagraphs.length / (maxImages + 1))
      : 999; // Don't add images if too few paragraphs
    
    let imageIndex = 0;
    
    for (let i = 0; i < uniqueParagraphs.length; i++) {
      contentBlocks.push({
        id: `p-${i}`,
        type: 'paragraph' as const,
        content: uniqueParagraphs[i],
        sourceRef: '',
      });
      
      // Insert image after every N paragraphs (but not at the very end)
      if (imageIndex < maxImages && 
          (i + 1) % paragraphsPerImage === 0 && 
          i < uniqueParagraphs.length - 2) {
        // Images need to be objects with src, alt, caption
        contentBlocks.push({
          id: `img-${imageIndex}`,
          type: 'image',
          content: {
            src: goodMedia[imageIndex].src,
            alt: goodMedia[imageIndex].alt || '',
            caption: '',
          },
          sourceRef: '',
        });
        imageIndex++;
      }
    }
    
    // If no images were added but we have good media, add one after first few paragraphs
    if (imageIndex === 0 && goodMedia.length > 0 && uniqueParagraphs.length > 3) {
      contentBlocks.splice(3, 0, {
        id: 'img-0',
        type: 'image',
        content: {
          src: goodMedia[0].src,
          alt: goodMedia[0].alt || '',
          caption: '',
        },
        sourceRef: '',
      });
    }

    const wordCount = uniqueParagraphs.join(' ').split(/\s+/).length;

    return {
      id: sessionId,
      title: metadata.title || 'Article',
      summary: isFinal ? uniqueParagraphs[0]?.slice(0, 250) || '' : 'Processing...',
      topics: [],
      content: contentBlocks,
      sourceMap: [],
      readTime: Math.ceil(wordCount / 200),
      metadata: { 
        url: metadata.url, 
        domain: metadata.domain, 
        extractedAt: Date.now(), 
        wordCount, 
        language: 'en' 
      },
    };
  }

  /**
   * Final organization pass - generate summary and topics
   */
  private async finalOrganizeDocument(
    sessionId: string,
    metadata: { title: string; url: string; domain: string },
    paragraphs: string[],
    media: any[]
  ): Promise<CleanseDocument> {
    // Get summary and topics from AI
    const { summary, topics } = await this.restructureModule.generateSummaryAndTopics(
      paragraphs.slice(0, 20).join('\n\n'),
      metadata.title
    );

    const doc = this.buildCleanedDocument(sessionId, metadata, paragraphs, media, true);
    doc.summary = summary;
    doc.topics = topics;
    
    return doc;
  }

  /**
   * Prepare page for capture - dismiss popups, overlays, cookie banners
   */
  private async preparePageForCapture(webContents: Electron.WebContents): Promise<void> {
    try {
      await webContents.executeJavaScript(`
        (function() {
          // Common popup/overlay selectors to click (accept/dismiss)
          const dismissButtons = [
            // Cookie consent
            '[class*="cookie"] button',
            '[id*="cookie"] button',
            '[class*="consent"] button',
            '[class*="gdpr"] button',
            'button[class*="accept"]',
            'button[class*="agree"]',
            'button[class*="dismiss"]',
            'button[class*="close"]',
            // Paywall/subscription
            '[class*="paywall"] button[class*="close"]',
            '[class*="modal"] button[class*="close"]',
            '[class*="overlay"] button[class*="close"]',
            '[class*="popup"] button[class*="close"]',
            // Newsletter
            '[class*="newsletter"] button[class*="close"]',
            '[class*="subscribe"] button[class*="close"]',
            // Generic close buttons
            'button[aria-label*="close"]',
            'button[aria-label*="Close"]',
            'button[aria-label*="dismiss"]',
            '[role="dialog"] button[class*="close"]',
          ];
          
          // Try to click dismiss buttons
          for (const selector of dismissButtons) {
            try {
              const btn = document.querySelector(selector);
              if (btn && btn.offsetParent !== null) { // visible
                btn.click();
                console.log('[Cleanse] Dismissed:', selector);
              }
            } catch (e) {}
          }
          
          // Hide/remove overlay elements
          const overlaySelectors = [
            '[class*="overlay"]:not(video)',
            '[class*="modal"]:not([class*="content"])',
            '[class*="popup"]:not([class*="content"])',
            '[class*="paywall"]',
            '[class*="cookie-banner"]',
            '[class*="cookie-notice"]',
            '[class*="gdpr"]',
            '[class*="subscribe-modal"]',
            '[class*="newsletter-modal"]',
          ];
          
          for (const selector of overlaySelectors) {
            try {
              document.querySelectorAll(selector).forEach(el => {
                if (el.offsetParent !== null) {
                  el.style.display = 'none';
                  console.log('[Cleanse] Hidden overlay:', selector);
                }
              });
            } catch (e) {}
          }
          
          // Remove fixed position blocking elements
          document.querySelectorAll('*').forEach(el => {
            try {
              const style = getComputedStyle(el);
              if (style.position === 'fixed' && style.zIndex > 1000) {
                const text = el.textContent?.toLowerCase() || '';
                if (text.includes('cookie') || text.includes('subscribe') || 
                    text.includes('newsletter') || text.includes('sign up')) {
                  el.style.display = 'none';
                }
              }
            } catch (e) {}
          });
        })()
      `);
      
      // Wait for any animations to complete
      await this.delay(300);
      
      // Pre-scroll to trigger lazy loading
      await webContents.executeJavaScript(`
        (function() {
          // Quick scroll to bottom and back to trigger lazy loading
          const scrollHeight = document.body.scrollHeight;
          window.scrollTo(0, scrollHeight / 2);
        })()
      `);
      await this.delay(200);
      
      await webContents.executeJavaScript('window.scrollTo(0, 0)');
      await this.delay(200);
      
      console.log('[CleanseService] Page prepared for capture');
    } catch (error) {
      console.error('[CleanseService] Failed to prepare page:', error);
    }
  }

  /**
   * Collect media elements from page
   */
  private async collectMedia(webContents: Electron.WebContents): Promise<any[]> {
    try {
      return await webContents.executeJavaScript(`
        (function() {
          const media = [];
          const seen = new Set();
          
          // Get images from article area first
          const articleSelectors = ['article', '.article-body', '.content', 'main', '[role="main"]'];
          let container = null;
          for (const sel of articleSelectors) {
            container = document.querySelector(sel);
            if (container) break;
          }
          if (!container) container = document.body;
          
          container.querySelectorAll('img[src]').forEach(img => {
            if (media.length >= 8) return;
            
            const src = img.src;
            const srcLower = src.toLowerCase();
            
            // Skip duplicates
            if (seen.has(src)) return;
            seen.add(src);
            
            // Skip junk images
            if (srcLower.includes('logo') || srcLower.includes('icon') || 
                srcLower.includes('avatar') || srcLower.includes('emoji') ||
                srcLower.includes('button') || srcLower.includes('banner') ||
                srcLower.includes('ad') || srcLower.includes('pixel') ||
                srcLower.includes('tracking') || srcLower.includes('badge') ||
                srcLower.includes('share') || srcLower.includes('social') ||
                srcLower.includes('twitter') || srcLower.includes('facebook') ||
                srcLower.includes('data:image/svg') || srcLower.includes('1x1') ||
                srcLower.includes('spacer') || srcLower.includes('transparent')) return;
            
            const w = img.naturalWidth || img.width || 0;
            const h = img.naturalHeight || img.height || 0;
            
            // Must be reasonable size (not tiny icons or huge banners)
            if (w < 200 || h < 150) return;
            if (w > 3000 || h > 3000) return;
            
            // Aspect ratio check (avoid super wide banners)
            const ratio = w / h;
            if (ratio > 4 || ratio < 0.25) return;
            
            // Get alt text for context
            const alt = img.alt || '';
            
            media.push({ 
              type: 'image', 
              src: src, 
              width: w, 
              height: h,
              alt: alt
            });
          });
          
          console.log('[Cleanse] Collected', media.length, 'images');
          return media;
        })()
      `);
    } catch { return []; }
  }

  /**
   * Build partial document from accumulated chunks (for streaming display)
   */
  private async buildPartialDocument(
    sessionId: string,
    metadata: { title: string; url: string; domain: string },
    textChunks: string[],
    media: any[],
    progress: number
  ): Promise<CleanseDocument> {
    // Simple paragraph split for streaming display
    const allText = textChunks.join('\n\n');
    const paragraphs = allText.split(/\n\s*\n/).filter(p => p.trim().length > 20);
    const wordCount = allText.split(/\s+/).length;
    
    // Create content blocks
    const content: ContentBlock[] = paragraphs.slice(0, 50).map((p, i) => ({
      id: `p-${i}`,
      type: 'paragraph' as const,
      content: p.trim(),
      sourceRef: '',
    }));
    
    return {
      id: sessionId,
      title: metadata.title || 'Article',
      summary: progress < 100 ? 'Processing...' : paragraphs[0]?.slice(0, 200) || '',
      topics: [],
      content,
      sourceMap: [],
      readTime: Math.ceil(wordCount / 200),
      metadata: { url: metadata.url, domain: metadata.domain, extractedAt: Date.now(), wordCount, language: 'en' },
    };
  }

  /**
   * SIMPLIFIED LOCAL RESTRUCTURE - Trust DOM extraction, minimal filtering
   * Only remove obvious boilerplate, preserve content structure
   */
  private fastLocalRestructure(text: string, title: string): string[] {
    const startTime = Date.now();
    
    // Step 1: Clean HTML entities only (DOM extraction already removed tags)
    let cleanText = text
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&rsquo;/g, "'")
      .replace(/&lsquo;/g, "'")
      .replace(/&rdquo;/g, '"')
      .replace(/&ldquo;/g, '"')
      .replace(/&mdash;/g, '—')
      .replace(/&ndash;/g, '–');
    
    // Step 2: Split by double newlines (paragraph boundaries from DOM)
    // The DOM extraction already preserved paragraph structure
    const paragraphs = cleanText
      .split(/\n\s*\n+/)
      .map(p => p.trim())
      .filter(p => p.length > 0);
    
    // Step 3: Deduplicate only exact matches
    const seen = new Set<string>();
    const uniqueParagraphs: string[] = [];
    
    for (const p of paragraphs) {
      const fp = p.slice(0, 200).toLowerCase().replace(/\s+/g, ' ');
      if (!seen.has(fp)) {
        seen.add(fp);
        uniqueParagraphs.push(p);
      }
    }
    
    // Step 4: MINIMAL filtering - only remove obvious UI elements
    const filtered = uniqueParagraphs.filter(p => {
      const t = p.toLowerCase();
      const len = p.length;
      
      // Skip very short content (likely UI)
      if (len < 20) return false;
      
      // Skip if mostly non-alphabetic (broken content)
      const alphaCount = (p.match(/[a-zA-Z]/g) || []).length;
      if (alphaCount / len < 0.4) return false;
      
      // Skip obvious UI patterns (be conservative)
      if (/^(skip to|menu|search|log ?in|sign ?in|sign ?up|subscribe now|share this|follow us)\s*$/i.test(t)) return false;
      if (/^(cookie|accept all|privacy policy|terms of service|©|copyright)\s*$/i.test(t)) return false;
      if (/^(prev|next|page \d|load more|show more|read more)\s*$/i.test(t)) return false;
      
      // Skip .gov website headers
      if (/secure\s*\.gov\s*websites?\s*(use|are)/i.test(t)) return false;
      if (/official\s*website\s*of\s*(the|a)\s*(united\s*states|u\.?s\.?)/i.test(t)) return false;
      if (/a\s*lock\s*\(\s*\)\s*(or|and)\s*https/i.test(t)) return false;
      
      // Keep everything else!
      return true;
    });
    
    // Step 5: Clean up whitespace within paragraphs
    const cleaned = filtered.map(p => {
      // Normalize internal whitespace but keep paragraph breaks
      return p.replace(/\s+/g, ' ').trim();
    });
    
    console.log(`[CleanseService] fastLocalRestructure: ${paragraphs.length} → ${uniqueParagraphs.length} → ${cleaned.length} in ${Date.now() - startTime}ms`);
    
    return cleaned;
  }
  
  /**
   * Extract only the main article from a page (handles newsletters/digests)
   */
  private extractMainArticle(paragraphs: string[], title: string): string[] {
    if (paragraphs.length < 5) return paragraphs;
    
    // Extract key terms from title for relevance matching
    const titleWords = new Set(
      title.toLowerCase()
        .replace(/[^a-z0-9\s]/g, '')
        .split(/\s+/)
        .filter(w => w.length > 3)
    );
    
    // Newsletter/digest section headers that indicate new articles
    const sectionBreakPatterns = [
      /^(also in this (issue|edition)|in today's edition|in this issue)/i,
      /^(bonus|read more|more from|elsewhere|in other news|also|meanwhile)/i,
      /^(the .+ (examines|reports|profiles|spotlights))/i,
      /^(jewish insider|jewish telegraphic agency|jta|forward|haaretz)/i,
      /^(sign up for|subscribe to|get the|read the full)/i,
      /^(original source|source:|via:|from:)/i,
      /^\d+ words? • [A-Z]{2}$/i, // "2564 words • EN"
    ];
    
    // Find where the main article ends
    let mainArticleEnd = paragraphs.length;
    let foundMainContent = false;
    let relevantParagraphCount = 0;
    
    for (let i = 0; i < paragraphs.length; i++) {
      const p = paragraphs[i];
      const pLower = p.toLowerCase();
      
      // Check if this is a section break
      const isSectionBreak = sectionBreakPatterns.some(pattern => pattern.test(p));
      
      // Check topic relevance
      const pWords = pLower.split(/\s+/);
      const sharedTerms = pWords.filter(w => titleWords.has(w)).length;
      const relevance = titleWords.size > 0 ? sharedTerms / titleWords.size : 0;
      
      // Track if we've found the main article content
      if (relevance > 0.15) {
        foundMainContent = true;
        relevantParagraphCount++;
      }
      
      // Once we have main content, look for where it ends
      if (foundMainContent && relevantParagraphCount >= 3) {
        // Section break after main content = end of article
        if (isSectionBreak) {
          console.log(`[CleanseService] Found section break at paragraph ${i}: "${p.slice(0, 50)}..."`);
          mainArticleEnd = i;
          break;
        }
        
        // Several consecutive unrelated paragraphs = likely new article
        if (relevance < 0.05 && i > relevantParagraphCount + 2) {
          // Look ahead to see if content becomes relevant again
          let futureRelevance = 0;
          for (let j = i; j < Math.min(i + 3, paragraphs.length); j++) {
            const futureWords = paragraphs[j].toLowerCase().split(/\s+/);
            futureRelevance += futureWords.filter(w => titleWords.has(w)).length;
          }
          
          if (futureRelevance < 2) {
            console.log(`[CleanseService] Topic drift detected at paragraph ${i}`);
            mainArticleEnd = i;
            break;
          }
        }
      }
    }
    
    if (mainArticleEnd < paragraphs.length) {
      console.log(`[CleanseService] Extracted main article: ${mainArticleEnd}/${paragraphs.length} paragraphs`);
    }
    
    return paragraphs.slice(0, mainArticleEnd);
  }
  
  /**
   * Check if a line is garbage (should be removed)
   */
  private isGarbageLine(text: string): boolean {
    const t = text.toLowerCase();
    const len = text.length;
    
    // ========== STRIP HTML TAGS FIRST ==========
    
    // Contains HTML tags (iframes, tracking pixels, etc.)
    if (/<(iframe|img|script|style|noscript|link|meta)\b[^>]*>/i.test(text)) return true;
    if (/src\s*=\s*["'][^"']*googletagmanager|facebook\.com\/tr/i.test(text)) return true;
    
    // ========== GOVERNMENT WEBSITE HEADERS ==========
    
    // .gov website security headers
    if (/secure\s*\.gov\s*websites?\s*(use\s*https|are\s*secure)/i.test(t)) return true;
    if (/\.gov\s*website.*https/i.test(t)) return true;
    if (/a\s*lock\s*\(\s*\)\s*(or|and)\s*https/i.test(t)) return true;
    if (/safely\s*connected\s*to\s*the\s*\.gov/i.test(t)) return true;
    if (/an\s*official\s*website\s*(of\s*the|of\s*a)/i.test(t)) return true;
    if (/official\s*website\s*(of\s*the\s*)?(united\s*states|u\.?s\.?\s*government)/i.test(t)) return true;
    
    // ========== PRESERVE IMPORTANT CONTENT ==========
    
    // Preserve quoted text (blockquotes, citations)
    if (text.startsWith('"') || text.startsWith('"') || text.startsWith("'") ||
        text.startsWith('—') || text.startsWith('–') || text.startsWith('-')) {
      // If it looks like a quote, keep it
      if (len > 50 && /[.!?]$/.test(text)) return false;
    }
    
    // Preserve numbered lists (1. 2. 3. etc)
    if (/^\d+[\.\)]\s+\w/.test(text) && len > 40) return false;
    
    // Preserve bullet points with substance
    if (/^[\•\-\*]\s+\w/.test(text) && len > 40) return false;
    
    // ========== BASIC QUALITY CHECKS ==========
    
    // Too short
    if (len < 30) return true;
    
    // Word count check
    const words = text.split(/\s+/).filter(w => w.length > 1);
    if (words.length < 4) return true;
    
    // Alpha ratio check (filter broken text/symbols)
    const alphaCount = (text.match(/[a-zA-Z]/g) || []).length;
    if (alphaCount / len < 0.5) return true;
    
    // All caps short text (menus/headers)
    if (len < 60 && text === text.toUpperCase()) return true;
    
    // ========== GARBAGE PATTERNS ==========
    
    // Navigation/UI - including "Skip to content"
    if (/^(home|menu|nav|search|about|contact|log ?in|sign ?in|sign ?up|subscribe|register|account|profile|settings|help|faq)\b/i.test(t)) return true;
    if (/^(skip to|jump to|go to|back to|return to|view all|see all|browse|show more|load more|read more)\b/i.test(t)) return true;
    if (/^skip to (content|main|navigation)/i.test(t)) return true;
    
    // Social/Share
    if (/^(follow|share|like|tweet|facebook|twitter|instagram|linkedin|youtube|tiktok|pinterest|reddit|whatsapp|email this)\b/i.test(t)) return true;
    if (/\b(share on facebook|share on twitter|share on linkedin|tweet this|pin it)\b/i.test(t)) return true;
    
    // Cookie/Privacy
    if (/^(cookie|accept|reject|privacy|terms|disclaimer|gdpr|consent)\b/i.test(t)) return true;
    if (/\b(we use cookies|cookie policy|privacy policy|terms of service|manage preferences)\b/i.test(t)) return true;
    
    // Ads/Promo
    if (/^(ad|ads|advertisement|sponsored|promoted|partner content|paid content)\b/i.test(t)) return true;
    if (/\b(click here|buy now|shop now|order now|sign up now|free trial|limited time|special offer)\b/i.test(t)) return true;
    
    // App promotion / mobile app CTAs
    if (/\b(open in our app|open in .+ app|get the .+ app|download the app|get the best experience|stay connected to your community)\b/i.test(t)) return true;
    if (/\b(continue in browser|learn more open in|open in spectrum news)\b/i.test(t)) return true;
    if (/^learn more$/i.test(t)) return true;
    
    // Repeated category labels
    if (/^(community\s*)+$/i.test(t)) return true; // "COMMUNITY COMMUNITY COMMUNITY"
    if (/^(public safety\s*)+$/i.test(t)) return true;
    
    // Related/Recommended (section headers)
    if (/^(related|trending|popular|recommended|you may|also like|more from|latest|most read|top stories|featured|don't miss|read next|see also|more stories|related stories)\b/i.test(t)) return true;
    if (/\byou may also be interested in\b/i.test(t)) return true;
    
    // Footer/Legal
    if (/^(©|copyright|\(c\)|all rights reserved)/i.test(t)) return true;
    if (/^(source|via|photo|image|credit|caption)\b/i.test(t)) return true;
    
    // Timestamps only (anywhere in line or standalone)
    if (/^\d+\s*(seconds?|mins?|minutes?|hrs?|hours?|days?|weeks?|months?|years?)\s*ago$/i.test(t)) return true;
    if (/^(just now|yesterday|today|last week)$/i.test(t)) return true;
    // Timestamps at end of lines (like news article teasers)
    if (/\d+\s*(hours?|days?|weeks?)\s*ago\s*$/i.test(t) && len < 200) return true;
    
    // Comments/User interaction
    if (/^(comment|comments|reply|replies|leave a comment|add comment|join the discussion)\b/i.test(t)) return true;
    if (/^\d+ (comments?|replies|reactions)$/i.test(t)) return true;
    
    // Newsletter and form patterns
    if (/^(newsletter|subscribe|email|notify|updates|sign up for)\b/i.test(t)) return true;
    if (/\b(enter your email|your email address|subscribe to our|stay updated|breaking news alerts)\b/i.test(t)) return true;
    if (/\b(subscribe to the .+ newsletter|dining in and dining out newsletters)\b/i.test(t)) return true;
    if (/\b(we will never send spam|unsubscribe anytime)\b/i.test(t)) return true;
    
    // Form honeypot/spam protection
    if (/^form trap\b/i.test(t)) return true;
    if (/\b(recaptcha|protected by recaptcha|google privacy policy)\b/i.test(t)) return true;
    
    // Video/Modal UI
    if (/\b(watch now|play video|pause video|fullscreen|mute|unmute|quality settings)\b/i.test(t)) return true;
    if (/\b(modal|dialog|popup|overlay|close the window|press escape)\b/i.test(t)) return true;
    
    // Subscription/Paywall
    if (/\b(subscribe to|become a member|premium content|exclusive access|unlock full|get unlimited|members only)\b/i.test(t)) return true;
    
    // Newsletter/Digest patterns
    if (/^(also in this issue|in today's edition|in this newsletter|bonus:|read more:|elsewhere:)/i.test(t)) return true;
    if (/^(sign up for|subscribe to|get the daily|read the full report)/i.test(t)) return true;
    if (/\b(jewish insider's daily kickoff|sign up here|click here to subscribe)\b/i.test(t)) return true;
    
    // Image/photo captions and credits
    if (/^\(?(courtesy|photo|image|credit|getty|ap|reuters|afp|anadolu|washington post)\)?/i.test(t)) return true;
    if (/\((courtesy|via getty|getty images|for the washington post)\)$/i.test(t)) return true;
    if (/^courtesy of\b/i.test(t)) return true;
    if (/^photography by\b/i.test(t)) return true;
    if (/\(photo courtesy of\b/i.test(t)) return true;
    
    // Photo captions with timestamps (e.g., "Jan. 5, 2026 at 12:18 p.m.")
    if (/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\.?\s+\d{1,2},?\s+\d{4}\s*(at\s+\d{1,2}:\d{2}\s*(a\.?m\.?|p\.?m\.?))?/i.test(t) && len < 150) return true;
    // Timestamp only lines
    if (/^\d{1,2}:\d{2}\s*(a\.?m\.?|p\.?m\.?)\s*$/i.test(t)) return true;
    
    // Word count / metadata lines
    if (/^\d+\s*words?\s*•\s*[A-Z]{2}$/i.test(t)) return true; // "2564 words • EN"
    if (/^original source:/i.test(t)) return true;
    if (/^https?:\/\//i.test(t) && len < 200) return true; // Standalone URLs
    
    // Illustrative/placeholder markers
    if (/^illustrative\.?\s/i.test(t)) return true;
    
    // Repeated text patterns (like "Listen Here Listen Here Listen Here")
    const uniqueWords = new Set(words.map(w => w.toLowerCase()));
    if (words.length >= 4 && uniqueWords.size <= 2) return true;
    
    // Author bio patterns (repeated name)
    if (/^([A-Z][a-z]+\s+[A-Z][a-z]+)\s+\1\s+is\b/i.test(text)) return true;
    if (/\b(more by|send .+ an email at|have a question for)\b/i.test(t)) return true;
    
    // Author bio with career history - these are always at the end
    if (/\b(became .+ editor at|joined the team in \d{4}|prior to gaining|when not writing|previously contributed to|can still be found|freelanced as|these days with varying)\b/i.test(t)) return true;
    if (/\b(focusing on all things|before this,? she spent|before this,? he spent)\b/i.test(t)) return true;
    
    // "READ MORE" sections
    if (/^read more\b/i.test(t)) return true;
    if (/\bread more\s+\d+\b/i.test(t)) return true; // "READ MORE 4 high-end..."
    
    // "LATEST IN X" section headers
    if (/^latest in\s+(hi-fi|features|news|tech|audio|gaming|mobile|computing|entertainment|lifestyle)/i.test(t)) return true;
    if (/^latest\s+(articles?|stories|posts|updates)/i.test(t)) return true;
    
    // Numbered article lists (1, 2, 3... at start with titles, not content)
    if (/^\d+\s+[A-Z][a-z]+\s+[A-Za-z]+\s+[A-Za-z]+/.test(text) && len < 200 && !t.includes(' is ') && !t.includes(' are ') && !t.includes(' was ') && !t.includes(' has ') && !t.includes(' said ')) return true;
    
    // Article titles without sentences (no periods, just titles)
    if (len > 50 && len < 150 && !t.includes('.') && /^[A-Z]/.test(text) && !/\b(is|are|was|were|has|have|had|said|says|told|announced)\b/i.test(t)) return true;
    
    // Section labels without content
    if (/^(dining|news|opinion|sports|entertainment|lifestyle|business|tech)\s*\/?\s*$/i.test(t)) return true;
    if (/^dining\s+[A-Z]/i.test(text) && len < 80 && !t.includes(' is ') && !t.includes(' was ') && !t.includes(' has ')) return true;
    
    // Partner/sponsored content markers
    if (/^by slm partner studio$/i.test(t)) return true;
    if (/\bpartner studio\b/i.test(t)) return true;
    
    // Tech site specific patterns
    if (/\b(best deals from \$|slashes up to \$|here are the \d+ best deals)\b/i.test(t)) return true;
    if (/\b(officially unveils|specs predictions|rumored specs)\b/i.test(t) && len < 150) return true;
    
    // ========== NEWS SITE SPECIFIC ==========
    
    // Breadcrumb navigation
    if (/^you are at:|home[»›>]|news[»›>]|»/i.test(t)) return true;
    if (/^(monday|tuesday|wednesday|thursday|friday|saturday|sunday),?\s+(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d/i.test(t) && len < 100) return true;
    
    // Social media button lists (repeated social platform names)
    const socialPlatforms = (t.match(/\b(facebook|twitter|instagram|youtube|telegram|tiktok|linkedin|threads|whatsapp|pinterest|reddit)\b/gi) || []);
    if (socialPlatforms.length >= 3 && len < 150) return true;
    
    // Share/social prompts
    if (/^(share|share this|share on|for the freshest news|join .+ telegram|join .+ channel)/i.test(t)) return true;
    
    // Previous/Next article navigation
    if (/^(previous article|next article|related articles?|you may also like|more stories)/i.test(t)) return true;
    if (/^(prev|next)$/i.test(t)) return true;
    
    // Tag lists (short words separated by spaces, no punctuation)
    if (len < 80 && !/[.!?,;:"]/.test(text) && words.length >= 3 && words.every(w => w.length < 15)) {
      // Check if it looks like a tag list (capitalized words, no articles)
      const hasArticles = /\b(the|a|an|is|are|was|were|to|for|of|in|on|at)\b/i.test(t);
      if (!hasArticles) return true;
    }
    
    // Search prompts
    if (/^×?search$/i.test(t) || /^search\s*$/i.test(t)) return true;
    
    // Author bylines that are just names
    if (/^by\s+[A-Z][a-z]+\s+[A-Z][a-z]+$/i.test(text) && len < 50) return true;
    
    // Short without punctuation (likely navigation) - but allow short sentences with verbs
    if (len < 50 && !/[.!?,;:]/.test(text) && !/\b(is|are|was|were|has|have|had|will|would|can|could|may|might|must|shall|should)\b/i.test(t)) return true;
    
    // Single-word metadata (Maunakea, Hawaii, Photo, Courtesy, Snow)
    if (words.length === 1 && len < 20 && /^[A-Z]/.test(text)) return true;
    
    // Two-word metadata without verbs
    if (words.length === 2 && len < 30 && !/\b(is|are|was|were|has|have|had)\b/i.test(t) && /^[A-Z]/.test(text) && !/[.!?,;:]/.test(text)) return true;
    
    // Webcam/camera references (photo credit patterns)
    if (/\b(webcam|webcams|research camera|positioned on)\b/i.test(t) && len < 200) return true;
    
    // Author email patterns
    if (/\b[a-z]+\.[a-z]+@[a-z]+\.(com|net|org)\b/i.test(t)) return true;
    if (/email (her|him|them|us) at\b/i.test(t)) return true;
    if (/covers the .+ for\b/i.test(t) && len < 100) return true;
    
    // Editor's notes
    if (/^editor'?s? note:/i.test(t)) return true;
    
    // Location-only lines (short capitalized location names)
    if (/^(hawaii island|honolulu|maui|kauai|oahu)\s*$/i.test(t)) return true;
    
    // News site metadata patterns
    if (/^(share|share this article?|updated|published)\s*$/i.test(t)) return true;
    if (/^(updated|published)\s+\d{1,2}:\d{2}\s*(am|pm)\s*(et|pt|ct|mt)?/i.test(t)) return true;
    if (/^(updated|published)\s+(january|february|march|april|may|june|july|august|september|october|november|december)/i.test(t) && len < 80) return true;
    
    // Byline patterns (BY AUTHOR NAME)
    if (/^by\s+[a-z]+\s+[a-z]+(\s+[a-z]+)?\s*$/i.test(t) && len < 60) return true;
    
    // Image alt text / captions that snuck through
    if (/^(crews work to clear|this image is from|the camera looks)/i.test(t) && len < 150) return true;
    
    // Photo galleries / slideshows
    if (/^(below are photos|see photos|view gallery|photo gallery|slideshow)/i.test(t)) return true;
    
    // State/region labels
    if (/^(hawaii|california|texas|florida|new york|washington)\s*$/i.test(t)) return true;
    
    // Category section headers appearing mid-content
    if (/^(communit(y|ies)|public safety|breaking news|local news|national news)\s*$/i.test(t)) return true;
    
    // Spectrum News specific patterns
    if (/spectrum news (app|hawaii|texas|florida)/i.test(t)) return true;
    
    return false;
  }
  
  /**
   * Merge lines into proper paragraphs intelligently
   */
  private mergeIntoSmartParagraphs(lines: string[]): string[] {
    const paragraphs: string[] = [];
    let current = '';
    
    for (const line of lines) {
      const endsWithPunct = /[.!?;:"]$/.test(current);
      const startsLower = /^[a-z]/.test(line);
      const isShort = line.length < 100;
      
      // Merge if current doesn't end with punctuation and next starts lowercase
      if (current && !endsWithPunct && startsLower && isShort) {
        current += ' ' + line;
      } else {
        if (current && current.length >= 35) {
          paragraphs.push(current);
        }
        current = line;
      }
      
      // Break very long paragraphs at sentence boundaries
      if (current.length > 1000 && /[.!?]/.test(current)) {
        paragraphs.push(current);
        current = '';
      }
    }
    
    // Don't forget the last paragraph
    if (current && current.length >= 35) {
      paragraphs.push(current);
    }
    
    return paragraphs;
  }
  
  /**
   * Trim related articles and unrelated content from the end
   */
  private trimRelatedContent(paragraphs: string[], title: string): string[] {
    if (paragraphs.length < 5) return paragraphs;
    
    // Extract key terms from title
    const titleWords = new Set(
      title.toLowerCase()
        .replace(/[^a-z0-9\s]/g, '')
        .split(/\s+/)
        .filter(w => w.length > 3 && !['this', 'that', 'with', 'from', 'have', 'been', 'were', 'will', 'about', 'their', 'what', 'when', 'where', 'which', 'there', 'would', 'could', 'should'].includes(w))
    );
    
    // Related section indicators - these indicate the main article has ended
    const relatedPatterns = [
      /^(related|more from|you may also|recommended|trending|popular|latest|also read|read next|see also|more stories|editor)/i,
      /^(in other news|meanwhile|elsewhere|in a separate|a separate)/i,
      /^(dining|news|opinion|sports|entertainment|lifestyle|business)\s+[A-Z]/i, // Section headers like "Dining Midtown..."
      /^why\s+[A-Z][a-z]+\s+[A-Z][a-z]+\s+(drives|thinks|believes|says)/i, // "Why Person Name drives..."
      /^where to\s+(find|celebrate|get|eat|drink)/i, // "Where to find..."
      /^\d+\s+(highlights?|reasons?|things?|ways?|tips?)\s+from\b/i, // "12 highlights from..."
      /^(rural|urban)\s+\w+\s+is\s+(quickly|rapidly|slowly)/i, // "Rural Missouri is quickly..."
      /^two new\s+\w+\s+concepts?\s+opening/i, // "Two new dining concepts opening..."
      /^listen here/i, // Podcast sections
      /^dining newsletters$/i, // Newsletter signup sections
      /^find the best\s+\w+\s+in/i, // "Find the best food in..."
    ];
    
    // Strong content ending patterns - these ALWAYS indicate end of article
    const strongEndPatterns = [
      /^george mahe george mahe is/i, // Author bio with repeated name
      /^by\s+[a-z]+\s+[a-z]+\s+(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d/i, // "by Author Name January 6"
      /\beditor['']?s?\s+(note|pick)/i,
      /^read more\b/i, // READ MORE section
      /^latest in\s+/i, // LATEST IN HI-FI, etc.
      /^latest\s+(articles?|stories)/i, // LATEST ARTICLES
      /\b(became .+ editor at|joined the team in \d{4})/i, // Author bio career history
      /\bprior to gaining (her|his|their|a) (ma|ba|degree)/i, // Education bio
      /\bwhen not writing,?\s+(she|he|they)\b/i, // "When not writing, she can..."
      /\bcovers the .+ for spectrum news/i, // Author attribution
      /\bemail (her|him|them) at\b/i, // Author email
      /\bhas been updated with\b/i, // "This story has been updated..."
      /^related stories\b/i, // Related Stories section
      /\byou may also be interested in\b/i, // "You May Also Be Interested In"
      /^(community|public safety)\s*(community|public safety)+/i, // Repeated category labels
      /\d+\s*(hours?|days?)\s*ago\s*$/i, // Ends with "X hours ago"
    ];
    
    let cutoffIndex = paragraphs.length;
    let consecutiveUnrelated = 0;
    
    // Scan from 50% through the content (earlier to catch more)
    for (let i = Math.floor(paragraphs.length * 0.5); i < paragraphs.length; i++) {
      const p = paragraphs[i];
      const pLower = p.toLowerCase();
      
      // Strong end patterns immediately cut off
      if (strongEndPatterns.some(pattern => pattern.test(p))) {
        console.log(`[CleanseService] Strong end pattern at paragraph ${i}: "${p.slice(0, 50)}..."`);
        cutoffIndex = i;
        break;
      }
      
      // Check for related section indicators
      const hasRelatedIndicator = relatedPatterns.some(pattern => pattern.test(pLower));
      
      // Check topic relevance
      const pWords = pLower.split(/\s+/);
      const sharedTerms = pWords.filter(w => titleWords.has(w)).length;
      const topicRelevance = titleWords.size > 0 ? sharedTerms / titleWords.size : 0.5;
      
      // Short paragraph with low relevance = likely related article title
      const isShortUnrelated = p.length < 120 && topicRelevance < 0.1;
      
      // Looks like a byline/date pattern for a different article
      const looksLikeNewArticleByline = /^by\s+[A-Z][a-z]+\s+[A-Z][a-z]+\s+(january|february|march|april|may|june|july|august|september|october|november|december)/i.test(p);
      
      if (hasRelatedIndicator || looksLikeNewArticleByline) {
        console.log(`[CleanseService] Related indicator at paragraph ${i}: "${p.slice(0, 60)}..."`);
        cutoffIndex = i;
        break;
      }
      
      if (isShortUnrelated) {
        consecutiveUnrelated++;
        if (consecutiveUnrelated >= 2) {
          cutoffIndex = i - 1;
          break;
        }
      } else if (topicRelevance > 0.2) {
        consecutiveUnrelated = 0;
      }
    }
    
    if (cutoffIndex < paragraphs.length) {
      console.log(`[CleanseService] Trimmed ${paragraphs.length - cutoffIndex} unrelated paragraphs`);
    }
    
    return paragraphs.slice(0, cutoffIndex);
  }
  
  /**
   * Generate a fallback summary instantly from content (no API)
   */
  private generateFallbackSummary(paragraphs: string[], title: string): string {
    if (paragraphs.length === 0) return 'Content extracted successfully.';
    
    // Find the first substantive paragraph (not too short, looks like intro)
    let bestParagraph = paragraphs[0];
    
    for (let i = 0; i < Math.min(3, paragraphs.length); i++) {
      const p = paragraphs[i];
      // Skip if it's just the title repeated
      if (p.toLowerCase().includes(title.toLowerCase().slice(0, 30))) continue;
      // Skip very short paragraphs
      if (p.length < 80) continue;
      
      bestParagraph = p;
      break;
    }
    
    // Truncate to ~250 chars at a sentence boundary
    if (bestParagraph.length > 280) {
      const sentenceEnd = bestParagraph.slice(0, 280).lastIndexOf('.');
      if (sentenceEnd > 100) {
        return bestParagraph.slice(0, sentenceEnd + 1);
      }
      return bestParagraph.slice(0, 250) + '...';
    }
    
    return bestParagraph;
  }
  
  /**
   * Calculate extraction quality score (0-100)
   * Helps determine if extraction was successful
   */
  private calculateExtractionQuality(paragraphs: string[], rawContent: string): number {
    let score = 0;
    
    // Base score from paragraph count (up to 30 points)
    const pCount = paragraphs.length;
    if (pCount >= 10) score += 30;
    else if (pCount >= 5) score += 20;
    else if (pCount >= 3) score += 10;
    else if (pCount >= 1) score += 5;
    
    // Average paragraph length (up to 20 points)
    const avgLen = paragraphs.reduce((sum, p) => sum + p.length, 0) / Math.max(pCount, 1);
    if (avgLen >= 150) score += 20;
    else if (avgLen >= 100) score += 15;
    else if (avgLen >= 50) score += 10;
    else score += 5;
    
    // Content preservation ratio (up to 25 points)
    const cleanedLen = paragraphs.join(' ').length;
    const rawLen = rawContent.length;
    const ratio = rawLen > 0 ? cleanedLen / rawLen : 0;
    if (ratio >= 0.3 && ratio <= 0.8) score += 25; // Good filtering
    else if (ratio >= 0.2 && ratio <= 0.9) score += 15;
    else if (ratio > 0) score += 5;
    
    // Sentence structure quality (up to 15 points)
    // Check if paragraphs have proper sentence structure
    let goodSentences = 0;
    for (const p of paragraphs.slice(0, 10)) {
      if (/^[A-Z]/.test(p) && /[.!?]$/.test(p)) goodSentences++;
    }
    const sentenceRatio = pCount > 0 ? goodSentences / Math.min(pCount, 10) : 0;
    score += Math.round(sentenceRatio * 15);
    
    // Variety in content (up to 10 points)
    // Check for diverse vocabulary
    const allWords = paragraphs.join(' ').toLowerCase().split(/\s+/);
    const uniqueWords = new Set(allWords.filter(w => w.length > 3));
    const uniqueRatio = allWords.length > 0 ? uniqueWords.size / allWords.length : 0;
    if (uniqueRatio >= 0.4) score += 10;
    else if (uniqueRatio >= 0.3) score += 7;
    else if (uniqueRatio >= 0.2) score += 4;
    
    return Math.min(100, Math.max(0, score));
  }

  /**
   * Extract topics from content using keyword frequency (no API)
   */
  private extractTopicsFromContent(paragraphs: string[], title: string): string[] {
    const text = paragraphs.join(' ').toLowerCase();
    const words = text.split(/\s+/);
    
    // Common words to exclude
    const stopWords = new Set([
      'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with',
      'by', 'from', 'as', 'is', 'was', 'are', 'were', 'been', 'be', 'have', 'has', 'had',
      'do', 'does', 'did', 'will', 'would', 'could', 'should', 'may', 'might', 'must',
      'that', 'this', 'these', 'those', 'it', 'its', 'they', 'them', 'their', 'he', 'she',
      'his', 'her', 'we', 'our', 'you', 'your', 'who', 'what', 'when', 'where', 'why', 'how',
      'which', 'there', 'here', 'all', 'some', 'any', 'each', 'every', 'both', 'few', 'more',
      'most', 'other', 'into', 'through', 'during', 'before', 'after', 'above', 'below',
      'between', 'under', 'again', 'further', 'then', 'once', 'here', 'there', 'when',
      'where', 'why', 'how', 'all', 'each', 'few', 'more', 'most', 'other', 'some', 'such',
      'only', 'same', 'so', 'than', 'too', 'very', 'just', 'also', 'now', 'said', 'says',
      'according', 'about', 'over', 'after', 'being', 'while', 'still', 'even', 'first',
      'last', 'since', 'many', 'much', 'new', 'year', 'years', 'time', 'people', 'one', 'two',
    ]);
    
    // Count word frequencies
    const freq = new Map<string, number>();
    for (const word of words) {
      const clean = word.replace(/[^a-z]/g, '');
      if (clean.length < 4 || stopWords.has(clean)) continue;
      freq.set(clean, (freq.get(clean) || 0) + 1);
    }
    
    // Get top words
    const sorted = Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([word]) => word.charAt(0).toUpperCase() + word.slice(1));
    
    // Return 3-5 topics
    return sorted.slice(0, 5);
  }

  /**
   * Filter obvious garbage text (nav, ads, footer, etc.)
   */
  private filterGarbageText(text: string): string {
    const lines = text.split('\n');
    const filtered = lines.filter(line => {
      const l = line.trim().toLowerCase();
      if (l.length < 10) return false;
      
      // Skip navigation/menu patterns
      if (/^(home|about|contact|login|sign in|sign up|subscribe|menu|search|nav)$/i.test(l)) return false;
      if (/^(privacy|terms|cookies?|copyright|©|\d{4}.*rights reserved)/i.test(l)) return false;
      if (/^(share|tweet|like|follow|facebook|twitter|instagram|linkedin)/i.test(l)) return false;
      if (/^(advertisement|sponsored|ad|promoted)/i.test(l)) return false;
      if (/^(prev|next|page \d|load more|show more|read more)/i.test(l)) return false;
      if (/^(latest|trending|popular|related|recommended|you may also)/i.test(l)) return false;
      
      // Skip lines that are mostly non-alphabetic (broken OCR)
      const alphaCount = (l.match(/[a-z]/gi) || []).length;
      if (alphaCount / l.length < 0.4) return false;
      
      // Skip very short "word soup" lines (broken nav)
      const words = l.split(/\s+/);
      if (words.length < 3 && l.length < 30) return false;
      
      return true;
    });
    
    return filtered.join('\n');
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Wrap an async operation with a timeout
   * Returns default value if operation times out
   */
  private async withTimeout<T>(
    operation: Promise<T>,
    timeoutMs: number,
    defaultValue: T,
    operationName: string
  ): Promise<T> {
    return Promise.race([
      operation,
      new Promise<T>((resolve) => {
        setTimeout(() => {
          console.warn(`[CleanseService] ${operationName} timed out after ${timeoutMs}ms`);
          resolve(defaultValue);
        }, timeoutMs);
      }),
    ]);
  }

  private extractDomain(url: string): string {
    try { return new URL(url).hostname; } catch { return ''; }
  }

  /**
   * Get BrowserView for a tab ID
   * Uses the callback set by setGetViewCallback
   */
  private getBrowserViewForTab(tabId: string): BrowserView | null {
    if (!this.getViewCallback) {
      console.error('[CleanseService] No getViewCallback set - call setGetViewCallback first');
      return null;
    }
    
    const view = this.getViewCallback(tabId);
    console.log(`[CleanseService] getBrowserViewForTab(${tabId}) → ${view ? 'found' : 'NOT FOUND'}`);
    return view;
  }

  /**
   * Update session state
   */
  private updateSession(sessionId: string, updates: Partial<CleanseSession>): void {
    const session = this.sessions.get(sessionId);
    if (session) {
      Object.assign(session, updates, { updatedAt: Date.now() });
      this.sessions.set(sessionId, session);
    }
  }

  /**
   * Emit progress update to renderer
   */
  private emitProgress(sessionId: string, sender: Electron.WebContents): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    const progress: CleanseProgress & { document?: CleanseDocument } = {
      sessionId,
      stage: session.stage,
      progress: session.progress,
      message: this.getStageMessage(session.stage, session.progress),
      // Include document for streaming updates (no extra IPC round-trip)
      document: session.document || undefined,
    };

    // Send to the specific renderer that started the cleanse
    if (!sender.isDestroyed()) {
      sender.send('cleanse:progress', progress);
    }
  }

  /**
   * Get human-readable message for current stage
   */
  private getStageMessage(stage: CleanseStage, progress: number): string {
    switch (stage) {
      case 'capturing':
        return 'Capturing page content...';
      case 'extracting':
        return 'Extracting text and media...';
      case 'restructuring':
        return 'Organizing content with AI...';
      case 'complete':
        return 'Cleanse complete!';
      case 'error':
        return 'An error occurred';
      default:
        return 'Preparing...';
    }
  }

  /**
   * Get progress for a session
   */
  private getProgress(sessionId: string): CleanseProgress | null {
    const session = this.sessions.get(sessionId);
    if (!session) return null;

    return {
      sessionId,
      stage: session.stage,
      progress: session.progress,
      message: this.getStageMessage(session.stage, session.progress),
    };
  }

  /**
   * Get cleansed document
   */
  private getDocument(sessionId: string): CleanseDocumentResult {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return { document: null, error: 'Session not found' };
    }
    if (session.stage === 'error') {
      return { document: null, error: session.error };
    }
    return { document: session.document };
  }

  /**
   * Ask a question about the document
   */
  private async askQuestion(request: QARequest, sender: Electron.WebContents): Promise<void> {
    const session = this.sessions.get(request.sessionId);
    if (!session || !session.document) {
      sender.send('cleanse:answer-chunk', {
        sessionId: request.sessionId,
        chunk: 'Error: No document found for this session.',
        done: true,
        citations: [],
      });
      return;
    }

    // Add user message to history
    const userMessage: QAMessage = {
      id: uuidv4(),
      role: 'user',
      content: request.question,
      timestamp: Date.now(),
    };
    session.messages.push(userMessage);

    // Stream the response
    await this.qaModule.ask(
      request.question,
      session.document,
      session.messages,
      (chunk, done, citations) => {
        sender.send('cleanse:answer-chunk', {
          sessionId: request.sessionId,
          chunk,
          done,
          citations,
        });

        // On completion, add assistant message to history
        if (done) {
          const assistantMessage: QAMessage = {
            id: uuidv4(),
            role: 'assistant',
            content: chunk, // Full accumulated response
            citations,
            timestamp: Date.now(),
          };
          session.messages.push(assistantMessage);
        }
      }
    );
  }

  /**
   * Cancel an ongoing cleanse
   */
  private cancelCleanse(sessionId: string): { success: boolean } {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return { success: false };
    }

    // Mark as cancelled (stage: error with specific message)
    this.updateSession(sessionId, {
      stage: 'error',
      error: 'Cancelled by user',
    });

    return { success: true };
  }

  /**
   * Copy document content in specified format
   */
  private copyDocument(sessionId: string, format: CopyFormat): CleanseCopyResult {
    const session = this.sessions.get(sessionId);
    if (!session || !session.document) {
      return { success: false, error: 'No document found' };
    }

    try {
      const content = this.formatDocument(session.document, format);
      clipboard.writeText(content);
      return { success: true, content };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }

  /**
   * Format document for copying
   */
  private formatDocument(doc: CleanseDocument, format: CopyFormat): string {
    switch (format) {
      case 'markdown':
        return this.toMarkdown(doc);
      case 'html':
        return this.toHTML(doc);
      case 'text':
      default:
        return this.toPlainText(doc);
    }
  }

  private toMarkdown(doc: CleanseDocument): string {
    let md = `# ${doc.title}\n\n`;
    md += `> ${doc.summary}\n\n`;
    md += `---\n\n`;

    for (const block of doc.content) {
      switch (block.type) {
        case 'heading':
          const level = block.level || 2;
          md += `${'#'.repeat(level)} ${block.content}\n\n`;
          break;
        case 'paragraph':
          md += `${block.content}\n\n`;
          break;
        case 'quote':
          md += `> ${block.content}\n\n`;
          break;
        case 'list':
          md += `${block.content}\n\n`;
          break;
        case 'code':
          md += `\`\`\`\n${block.content}\n\`\`\`\n\n`;
          break;
        case 'image':
          const img = block.content as { src: string; alt?: string; caption?: string };
          md += `![${img.alt || ''}](${img.src})\n`;
          if (img.caption) md += `*${img.caption}*\n`;
          md += '\n';
          break;
        case 'video':
          const vid = block.content as { src: string; caption?: string };
          md += `[Video: ${vid.caption || vid.src}](${vid.src})\n\n`;
          break;
      }
    }

    md += `---\n\n`;
    md += `*Source: ${doc.metadata.url}*\n`;
    md += `*Extracted: ${new Date(doc.metadata.extractedAt).toLocaleString()}*\n`;

    return md;
  }

  private toHTML(doc: CleanseDocument): string {
    let html = `<article>\n`;
    html += `<h1>${doc.title}</h1>\n`;
    html += `<blockquote>${doc.summary}</blockquote>\n`;
    html += `<hr>\n`;

    for (const block of doc.content) {
      switch (block.type) {
        case 'heading':
          const level = block.level || 2;
          html += `<h${level}>${block.content}</h${level}>\n`;
          break;
        case 'paragraph':
          html += `<p>${block.content}</p>\n`;
          break;
        case 'quote':
          html += `<blockquote>${block.content}</blockquote>\n`;
          break;
        case 'list':
          html += `<ul><li>${(block.content as string).split('\n').join('</li><li>')}</li></ul>\n`;
          break;
        case 'code':
          html += `<pre><code>${block.content}</code></pre>\n`;
          break;
        case 'image':
          const img = block.content as { src: string; alt?: string; caption?: string };
          html += `<figure><img src="${img.src}" alt="${img.alt || ''}">\n`;
          if (img.caption) html += `<figcaption>${img.caption}</figcaption>`;
          html += `</figure>\n`;
          break;
        case 'video':
          const vid = block.content as { src: string; caption?: string };
          html += `<video src="${vid.src}" controls></video>\n`;
          break;
      }
    }

    html += `<hr>\n`;
    html += `<footer>Source: <a href="${doc.metadata.url}">${doc.metadata.url}</a></footer>\n`;
    html += `</article>`;

    return html;
  }

  private toPlainText(doc: CleanseDocument): string {
    let text = `${doc.title}\n${'='.repeat(doc.title.length)}\n\n`;
    text += `${doc.summary}\n\n`;
    text += `---\n\n`;

    for (const block of doc.content) {
      if (typeof block.content === 'string') {
        text += `${block.content}\n\n`;
      } else if (block.type === 'image') {
        const img = block.content as { alt?: string; caption?: string };
        text += `[Image: ${img.alt || img.caption || 'No description'}]\n\n`;
      } else if (block.type === 'video') {
        const vid = block.content as { caption?: string };
        text += `[Video: ${vid.caption || 'No description'}]\n\n`;
      }
    }

    text += `---\n`;
    text += `Source: ${doc.metadata.url}\n`;

    return text;
  }

  /**
   * Set callback for getting BrowserView from TabManager
   */
  setGetViewCallback(callback: (tabId: string) => BrowserView | null): void {
    this.getViewCallback = callback;
    console.log('[CleanseService] getViewCallback set');
  }

  /**
   * Clean up old sessions
   */
  cleanupOldSessions(maxAgeMs: number = 3600000): void {
    const now = Date.now();
    for (const [id, session] of this.sessions.entries()) {
      if (now - session.updatedAt > maxAgeMs) {
        this.sessions.delete(id);
        console.log(`[CleanseService] Cleaned up old session ${id}`);
      }
    }
  }

  /**
   * Destroy the service
   */
  destroy(): void {
    this.sessions.clear();
    this.removeAllListeners();
    console.log('[CleanseService] Service destroyed');
  }
}

// Singleton instance
let cleanseService: CleanseService | null = null;

export function initCleanseService(mainWindow: BrowserWindow): CleanseService {
  if (!cleanseService) {
    cleanseService = new CleanseService();
  }
  cleanseService.init(mainWindow);
  return cleanseService;
}

export function getCleanseService(): CleanseService | null {
  return cleanseService;
}


