/**
 * Cleanse Feature - Type Definitions
 * 
 * This file contains all TypeScript interfaces and types for the Cleanse feature.
 * These are shared between main process and renderer (via IPC).
 */

// ==================== CAPTURE TYPES ====================

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MediaElement {
  id: string;
  type: 'image' | 'video' | 'embed';
  src: string;
  alt?: string;
  caption?: string;
  position: BoundingBox;
  context: string;  // Surrounding text for relevance
  relevanceScore: number;
}

export interface CaptureResult {
  screenshot: Buffer | null;       // First/main screenshot (backward compat)
  screenshots?: Buffer[];          // Array of all scroll-captured screenshots for OCR
  viewport: { width: number; height: number };
  dom: {
    html: string;
    title: string;
    textContent: string;
  };
  media: MediaElement[];
  metadata: {
    title: string;
    url: string;
    domain: string;
    timestamp: number;
  };
}

// ==================== EXTRACTION TYPES ====================

export type TextBlockType = 'heading' | 'paragraph' | 'list' | 'quote' | 'caption' | 'code';

export interface TextBlock {
  id: string;
  content: string;
  type: TextBlockType;
  level?: number;  // For headings (1-6)
  boundingBox?: BoundingBox;
  source: 'ocr' | 'dom' | 'merged';
  confidence: number;
}

export interface EnrichedMedia extends MediaElement {
  ocrText?: string;
  reverseSearchContext?: string;
}

export interface ExtractResult {
  textBlocks: TextBlock[];
  media: EnrichedMedia[];
  language: string;
  confidence: number;
  wordCount: number;
}

// ==================== RESTRUCTURE TYPES ====================

export type ContentBlockType = 'heading' | 'paragraph' | 'image' | 'video' | 'quote' | 'list' | 'code';

export interface MediaContent {
  src: string;
  alt?: string;
  caption?: string;
  width?: number;
  height?: number;
}

export interface ContentBlock {
  id: string;
  type: ContentBlockType;
  content: string | MediaContent;
  level?: number;  // For headings
  sourceRef: string;
}

export interface SourceReference {
  id: string;
  originalText: string;
  location: string;
  boundingBox?: BoundingBox;
}

export interface CleanseDocument {
  id: string;
  title: string;
  summary: string;
  readTime: number;
  content: ContentBlock[];
  sourceMap: SourceReference[];
  topics: string[];
  metadata: {
    url: string;
    domain: string;
    extractedAt: number;
    wordCount: number;
    language: string;
  };
}

// ==================== Q&A TYPES ====================

export interface Citation {
  refId: string;
  quote: string;
  relevance: number;
  url?: string; // Clickable link to source
}

export interface QAMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: Citation[];
  timestamp: number;
}

export interface QARequest {
  sessionId: string;
  question: string;
}

export interface QAResponse {
  answer: string;
  citations: Citation[];
  suggestedFollowups: string[];
  confidence: number;
}

// ==================== SESSION TYPES ====================

export type CleanseStage = 'idle' | 'capturing' | 'extracting' | 'restructuring' | 'complete' | 'error';

export interface CleanseProgress {
  sessionId: string;
  stage: CleanseStage;
  progress: number;  // 0-100
  message: string;
}

export interface CleanseSession {
  id: string;
  tabId: string;
  url: string;
  stage: CleanseStage;
  progress: number;
  document: CleanseDocument | null;
  messages: QAMessage[];
  error?: string;
  createdAt: number;
  updatedAt: number;
}

// ==================== IPC TYPES ====================

export interface CleanseStartResult {
  sessionId: string;
  status: 'started' | 'error';
  error?: string;
}

export interface CleanseDocumentResult {
  document: CleanseDocument | null;
  error?: string;
}

export interface CleanseCopyResult {
  success: boolean;
  content?: string;
  error?: string;
}

// ==================== SETTINGS TYPES ====================

export type OCRProvider = 'tesseract' | 'google-vision' | 'azure';
export type AIProvider = 'claude' | 'openai';
export type CopyFormat = 'markdown' | 'html' | 'text';

export interface CleanseSettings {
  // Extraction
  ocrProvider: OCRProvider;
  extractImages: boolean;
  extractVideos: boolean;
  maxImageCount: number;
  
  // Restructuring
  aiProvider: AIProvider;
  includeAiSummary: boolean;
  defaultCopyFormat: CopyFormat;
  
  // Q&A
  enableQA: boolean;
  maxConversationLength: number;
  
  // UI
  autoOpenPanel: boolean;
  fontSize: 'small' | 'medium' | 'large';
}

export const DEFAULT_CLEANSE_SETTINGS: CleanseSettings = {
  ocrProvider: 'tesseract',
  extractImages: true,
  extractVideos: true,
  maxImageCount: 10,
  aiProvider: 'claude',
  includeAiSummary: true,
  defaultCopyFormat: 'markdown',
  enableQA: true,
  maxConversationLength: 20,
  autoOpenPanel: true,
  fontSize: 'medium',
};

