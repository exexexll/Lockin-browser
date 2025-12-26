/**
 * Sid Focus Detector
 * Advanced focus monitoring using screenshots, OCR, camera, and activity tracking
 */

import { BrowserWindow, desktopCapturer, screen, systemPreferences } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { app } from 'electron';

// Dynamic import for tesseract - optional dependency
let Tesseract: any = null;
try {
  Tesseract = require('tesseract.js');
} catch {
  console.log('[SidFocusDetector] Tesseract.js not available - OCR disabled');
}

// ============= Types =============

export interface FocusState {
  isFocused: boolean;
  confidence: number; // 0-100
  distractionDuration: number; // seconds
  currentActivity: string;
  distractionType?: 'social_media' | 'entertainment' | 'shopping' | 'news' | 'unknown';
  screenshotAnalysis?: {
    detectedText: string[];
    distractionIndicators: string[];
  };
  cameraAnalysis?: {
    faceDetected: boolean;
    lookingAtScreen: boolean;
    attentionScore: number;
  };
  activityMetrics: {
    mouseMovements: number;
    keystrokes: number;
    tabSwitches: number;
    scrolls: number;
  };
}

export interface FocusDetectorConfig {
  screenshotInterval: number; // ms
  cameraInterval: number; // ms
  distractionThreshold: number; // seconds before triggering
  sensitivityLevel: 'low' | 'medium' | 'high';
  enableCamera: boolean;
  enableOCR: boolean;
  sessionGoal?: string;
  allowedDomains: string[];
}

interface ActivityTracker {
  lastActivity: number;
  mouseMovements: number;
  keystrokes: number;
  tabSwitches: number;
  scrolls: number;
  resetTime: number;
}

// ============= Focus Detector =============

export class SidFocusDetector {
  private config: FocusDetectorConfig;
  private isRunning: boolean = false;
  private screenshotTimer: NodeJS.Timeout | null = null;
  private cameraTimer: NodeJS.Timeout | null = null;
  private activityCheckTimer: NodeJS.Timeout | null = null;
  
  private currentUrl: string = '';
  private currentTitle: string = '';
  private distractionStartTime: number | null = null;
  private lastFocusedTime: number = Date.now();
  
  private activity: ActivityTracker = {
    lastActivity: Date.now(),
    mouseMovements: 0,
    keystrokes: 0,
    tabSwitches: 0,
    scrolls: 0,
    resetTime: Date.now(),
  };

  private ocrWorker: any = null; // Tesseract.Worker when available
  private screenshotCache: string | null = null;
  private cameraStream: any = null; // MediaStream when available

  private onDistractionDetected: ((state: FocusState) => void) | null = null;
  private onFocusRestored: (() => void) | null = null;

  // Distraction site patterns
  private readonly DISTRACTION_PATTERNS = {
    social_media: [
      /twitter\.com/i, /x\.com/i, /facebook\.com/i, /instagram\.com/i,
      /tiktok\.com/i, /snapchat\.com/i, /linkedin\.com\/feed/i,
      /reddit\.com(?!.*\/r\/(programming|learnprogramming|webdev))/i,
    ],
    entertainment: [
      /youtube\.com(?!.*watch.*tutorial|learn|course)/i,
      /netflix\.com/i, /hulu\.com/i, /disneyplus\.com/i, /hbomax\.com/i,
      /twitch\.tv/i, /primevideo\.com/i, /crunchyroll\.com/i,
    ],
    shopping: [
      /amazon\.com(?!.*documentation|aws)/i, /ebay\.com/i, /etsy\.com/i,
      /walmart\.com/i, /target\.com/i, /aliexpress\.com/i,
    ],
    news: [
      /cnn\.com/i, /foxnews\.com/i, /bbc\.com\/news/i,
      /buzzfeed\.com/i, /tmz\.com/i,
    ],
    gaming: [
      /store\.steampowered\.com/i, /epicgames\.com/i, /roblox\.com/i,
      /miniclip\.com/i, /poki\.com/i, /coolmathgames\.com/i,
    ],
  };

  // OCR indicators of distraction
  private readonly DISTRACTION_TEXT_PATTERNS = [
    /trending/i, /for you/i, /reels/i, /stories/i, /notifications/i,
    /add to cart/i, /buy now/i, /subscribe/i, /follow/i,
    /episode \d+/i, /season \d+/i, /watch now/i, /play/i,
    /memes/i, /viral/i, /breaking news/i, /celebrity/i,
  ];

  constructor(config?: Partial<FocusDetectorConfig>) {
    this.config = {
      screenshotInterval: 15000, // 15 seconds
      cameraInterval: 30000, // 30 seconds
      distractionThreshold: 45, // 45 seconds
      sensitivityLevel: 'medium',
      enableCamera: false,
      enableOCR: true,
      allowedDomains: [],
      ...config,
    };
  }

  // ============= Lifecycle =============

  async start(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;

    console.log('[SidFocusDetector] Starting focus detection...');

    // Initialize OCR worker
    if (this.config.enableOCR) {
      await this.initOCR();
    }

    // Start periodic checks
    this.startActivityMonitoring();
    this.startScreenshotAnalysis();
    
    if (this.config.enableCamera) {
      await this.startCameraAnalysis();
    }

    console.log('[SidFocusDetector] Focus detection started');
  }

  stop(): void {
    this.isRunning = false;

    if (this.screenshotTimer) {
      clearInterval(this.screenshotTimer);
      this.screenshotTimer = null;
    }

    if (this.cameraTimer) {
      clearInterval(this.cameraTimer);
      this.cameraTimer = null;
    }

    if (this.activityCheckTimer) {
      clearInterval(this.activityCheckTimer);
      this.activityCheckTimer = null;
    }

    if (this.ocrWorker) {
      this.ocrWorker.terminate();
      this.ocrWorker = null;
    }

    if (this.cameraStream) {
      this.cameraStream.getTracks().forEach((track: any) => track.stop());
      this.cameraStream = null;
    }

    console.log('[SidFocusDetector] Focus detection stopped');
  }

  // ============= OCR Setup =============

  private async initOCR(): Promise<void> {
    if (!Tesseract) {
      console.log('[SidFocusDetector] Tesseract not available - OCR disabled');
      this.config.enableOCR = false;
      return;
    }
    
    try {
      this.ocrWorker = await Tesseract.createWorker('eng');
      console.log('[SidFocusDetector] OCR worker initialized');
    } catch (error) {
      console.error('[SidFocusDetector] Failed to initialize OCR:', error);
      this.config.enableOCR = false;
    }
  }

  // ============= Activity Monitoring =============

  private startActivityMonitoring(): void {
    // Check activity every 5 seconds
    this.activityCheckTimer = setInterval(() => {
      this.checkActivityLevels();
    }, 5000);
  }

  recordMouseMovement(): void {
    this.activity.mouseMovements++;
    this.activity.lastActivity = Date.now();
  }

  recordKeystroke(): void {
    this.activity.keystrokes++;
    this.activity.lastActivity = Date.now();
  }

  recordTabSwitch(): void {
    this.activity.tabSwitches++;
    this.activity.lastActivity = Date.now();
  }

  recordScroll(): void {
    this.activity.scrolls++;
    this.activity.lastActivity = Date.now();
  }

  private checkActivityLevels(): void {
    const now = Date.now();
    const timeSinceReset = (now - this.activity.resetTime) / 1000;

    // Calculate activity rate
    const activityRate = (
      this.activity.mouseMovements +
      this.activity.keystrokes * 2 +
      this.activity.scrolls
    ) / timeSinceReset;

    // Very low activity might indicate user is just passively watching
    const isPassive = activityRate < 0.5 && this.activity.keystrokes === 0;

    // Reset counters every minute
    if (timeSinceReset > 60) {
      this.activity = {
        lastActivity: this.activity.lastActivity,
        mouseMovements: 0,
        keystrokes: 0,
        tabSwitches: 0,
        scrolls: 0,
        resetTime: now,
      };
    }

    // Check if on distraction site with passive consumption
    if (isPassive && this.isDistractionSite(this.currentUrl)) {
      this.handleDistraction('passive_consumption');
    }
  }

  // ============= Screenshot Analysis =============

  private startScreenshotAnalysis(): void {
    this.screenshotTimer = setInterval(async () => {
      if (!this.isRunning) return;
      await this.captureAndAnalyzeScreen();
    }, this.config.screenshotInterval);

    // Initial capture
    this.captureAndAnalyzeScreen();
  }

  private async captureAndAnalyzeScreen(): Promise<void> {
    try {
      const mainWindow = BrowserWindow.getAllWindows()[0];
      if (!mainWindow || mainWindow.isDestroyed()) return;

      // Capture the window
      const image = await mainWindow.webContents.capturePage();
      const dataUrl = image.toDataURL();
      this.screenshotCache = dataUrl;

      // Run OCR if enabled
      if (this.config.enableOCR && this.ocrWorker) {
        const ocrResult = await this.runOCR(dataUrl);
        this.analyzeOCRResult(ocrResult);
      }
    } catch (error) {
      console.error('[SidFocusDetector] Screenshot capture failed:', error);
    }
  }

  private async runOCR(imageData: string): Promise<string[]> {
    if (!this.ocrWorker) return [];

    try {
      const { data: { text } } = await this.ocrWorker.recognize(imageData);
      return text.split('\n').filter((line: string) => line.trim().length > 0);
    } catch (error) {
      console.error('[SidFocusDetector] OCR failed:', error);
      return [];
    }
  }

  private analyzeOCRResult(textLines: string[]): void {
    const fullText = textLines.join(' ').toLowerCase();
    const distractionIndicators: string[] = [];

    for (const pattern of this.DISTRACTION_TEXT_PATTERNS) {
      const match = fullText.match(pattern);
      if (match) {
        distractionIndicators.push(match[0]);
      }
    }

    // Check for session goal relevance
    if (this.config.sessionGoal) {
      const goalKeywords = this.config.sessionGoal.toLowerCase().split(/\s+/);
      const hasGoalRelevance = goalKeywords.some(kw => 
        kw.length > 3 && fullText.includes(kw)
      );

      if (!hasGoalRelevance && distractionIndicators.length > 0) {
        this.handleDistraction('off_topic_content', distractionIndicators);
      }
    }

    // Multiple distraction indicators = likely distracted
    if (distractionIndicators.length >= 3) {
      this.handleDistraction('distraction_content', distractionIndicators);
    }
  }

  // ============= Camera Analysis =============

  private async startCameraAnalysis(): Promise<void> {
    // Check camera permission on macOS
    if (process.platform === 'darwin') {
      const status = systemPreferences.getMediaAccessStatus('camera');
      if (status !== 'granted') {
        console.log('[SidFocusDetector] Camera permission not granted');
        this.config.enableCamera = false;
        return;
      }
    }

    this.cameraTimer = setInterval(async () => {
      if (!this.isRunning) return;
      await this.captureAndAnalyzeCamera();
    }, this.config.cameraInterval);
  }

  private async captureAndAnalyzeCamera(): Promise<void> {
    // Camera capture would require additional native modules
    // For now, we'll use a simpler heuristic based on activity
    const timeSinceActivity = Date.now() - this.activity.lastActivity;
    
    // If no activity for 2+ minutes, user might be away
    if (timeSinceActivity > 120000) {
      console.log('[SidFocusDetector] User appears to be away (no activity)');
    }
  }

  // ============= URL Analysis =============

  updateCurrentPage(url: string, title: string): void {
    const previousUrl = this.currentUrl;
    this.currentUrl = url;
    this.currentTitle = title;

    // Check if switching to/from distraction
    const wasDistraction = this.isDistractionSite(previousUrl);
    const isDistraction = this.isDistractionSite(url);

    if (!wasDistraction && isDistraction) {
      // Just started distracting
      this.distractionStartTime = Date.now();
    } else if (wasDistraction && !isDistraction) {
      // Returned to focus
      this.handleFocusRestored();
    }

    // Immediate check for obvious distractions
    if (isDistraction) {
      this.checkDistractionDuration();
    }
  }

  private isDistractionSite(url: string): boolean {
    if (!url) return false;

    // Check if in allowed domains
    for (const domain of this.config.allowedDomains) {
      if (url.includes(domain)) return false;
    }

    // Check against distraction patterns
    for (const category of Object.values(this.DISTRACTION_PATTERNS)) {
      for (const pattern of category) {
        if (pattern.test(url)) return true;
      }
    }

    return false;
  }

  private getDistractionType(url: string): FocusState['distractionType'] {
    for (const [category, patterns] of Object.entries(this.DISTRACTION_PATTERNS)) {
      for (const pattern of patterns) {
        if (pattern.test(url)) {
          return category as FocusState['distractionType'];
        }
      }
    }
    return 'unknown';
  }

  private checkDistractionDuration(): void {
    if (!this.distractionStartTime) return;

    const duration = (Date.now() - this.distractionStartTime) / 1000;
    
    if (duration >= this.config.distractionThreshold) {
      this.handleDistraction('extended_distraction');
    }
  }

  // ============= Distraction Handling =============

  private handleDistraction(
    reason: string,
    indicators: string[] = []
  ): void {
    if (!this.distractionStartTime) {
      this.distractionStartTime = Date.now();
    }

    const duration = (Date.now() - this.distractionStartTime) / 1000;

    // Only trigger if past threshold
    if (duration < this.config.distractionThreshold) {
      return;
    }

    const focusState: FocusState = {
      isFocused: false,
      confidence: this.calculateDistractionConfidence(reason, indicators),
      distractionDuration: duration,
      currentActivity: this.currentTitle || this.currentUrl,
      distractionType: this.getDistractionType(this.currentUrl),
      screenshotAnalysis: indicators.length > 0 ? {
        detectedText: [],
        distractionIndicators: indicators,
      } : undefined,
      activityMetrics: {
        mouseMovements: this.activity.mouseMovements,
        keystrokes: this.activity.keystrokes,
        tabSwitches: this.activity.tabSwitches,
        scrolls: this.activity.scrolls,
      },
    };

    console.log(`[SidFocusDetector] Distraction detected: ${reason}, duration: ${duration.toFixed(0)}s`);

    if (this.onDistractionDetected) {
      this.onDistractionDetected(focusState);
    }
  }

  private calculateDistractionConfidence(reason: string, indicators: string[]): number {
    let confidence = 50;

    // URL-based detection is highly confident
    if (this.isDistractionSite(this.currentUrl)) {
      confidence += 30;
    }

    // OCR indicators add confidence
    confidence += Math.min(20, indicators.length * 5);

    // Low activity adds confidence
    const timeSinceActivity = (Date.now() - this.activity.lastActivity) / 1000;
    if (timeSinceActivity > 30) {
      confidence += 10;
    }

    return Math.min(100, confidence);
  }

  private handleFocusRestored(): void {
    console.log('[SidFocusDetector] Focus restored');
    this.distractionStartTime = null;
    this.lastFocusedTime = Date.now();

    if (this.onFocusRestored) {
      this.onFocusRestored();
    }
  }

  // ============= Event Handlers =============

  setOnDistractionDetected(handler: (state: FocusState) => void): void {
    this.onDistractionDetected = handler;
  }

  setOnFocusRestored(handler: () => void): void {
    this.onFocusRestored = handler;
  }

  // ============= Configuration =============

  updateConfig(config: Partial<FocusDetectorConfig>): void {
    this.config = { ...this.config, ...config };
  }

  setSessionGoal(goal: string): void {
    this.config.sessionGoal = goal;
  }

  setAllowedDomains(domains: string[]): void {
    this.config.allowedDomains = domains;
  }

  // ============= Status =============

  getCurrentState(): FocusState {
    const isDistraction = this.isDistractionSite(this.currentUrl);
    const duration = this.distractionStartTime 
      ? (Date.now() - this.distractionStartTime) / 1000 
      : 0;

    return {
      isFocused: !isDistraction || duration < this.config.distractionThreshold,
      confidence: isDistraction ? 80 : 20,
      distractionDuration: duration,
      currentActivity: this.currentTitle || this.currentUrl,
      distractionType: isDistraction ? this.getDistractionType(this.currentUrl) : undefined,
      activityMetrics: {
        mouseMovements: this.activity.mouseMovements,
        keystrokes: this.activity.keystrokes,
        tabSwitches: this.activity.tabSwitches,
        scrolls: this.activity.scrolls,
      },
    };
  }

  isCurrentlyDistracted(): boolean {
    return !this.getCurrentState().isFocused;
  }

  getDistractionDuration(): number {
    return this.distractionStartTime 
      ? (Date.now() - this.distractionStartTime) / 1000 
      : 0;
  }
}

