# Product Requirements Document: Cleanse Feature

## Executive Summary

**Cleanse** is an AI-powered content extraction and restructuring feature that transforms cluttered, ad-heavy, or poorly formatted web pages into clean, readable, article-style documents. It extracts text via OCR, preserves meaningful media, and provides an intelligent Q&A interface for deeper exploration of the content.

---

## 1. Product Vision

### 1.1 Problem Statement
Modern web pages are cluttered with:
- Intrusive advertisements and pop-ups
- Complex multi-column layouts
- Cookie banners and newsletter prompts
- Infinite scroll and lazy-loaded content
- Paywalls and content gates
- Poor typography and readability

Users spend significant cognitive effort filtering out noise to reach the actual content.

### 1.2 Solution
Cleanse uses a multi-stage AI pipeline to:
1. **Capture** the visible page content (screenshots + DOM)
2. **Extract** text via OCR and HTML parsing
3. **Identify** meaningful media (images, videos, embeds)
4. **Restructure** content into a clean, linear article format
5. **Enable** contextual Q&A for deeper understanding

### 1.3 Target Users
- Researchers gathering information from multiple sources
- Students reading academic or reference materials
- Professionals consuming industry news/reports
- Anyone who wants a distraction-free reading experience

---

## 2. User Stories

### Primary User Stories

| ID | As a... | I want to... | So that... |
|----|---------|--------------|------------|
| US-01 | Reader | Click one button to clean any webpage | I can read without distractions |
| US-02 | Researcher | Extract text and images in order | I can reference the original content |
| US-03 | Student | Ask follow-up questions about the content | I can understand complex topics |
| US-04 | User | See citations for AI answers | I can verify information sources |
| US-05 | Power User | Copy the cleansed content | I can paste into notes/documents |
| US-06 | User | Adjust cleanse settings | I can customize the output format |

### Edge Case Stories

| ID | As a... | I want to... | So that... |
|----|---------|--------------|------------|
| EC-01 | User | Cleanse pages with heavy JavaScript | Dynamic content is captured |
| EC-02 | User | Cleanse pages behind soft paywalls | I can still extract visible content |
| EC-03 | User | Cleanse image-heavy pages (infographics) | OCR extracts embedded text |
| EC-04 | User | Cancel a long-running cleanse | I don't have to wait |

---

## 3. User Interface Design

### 3.1 Entry Point: Cleanse Button

**Location:** Top-right toolbar, between Boost and Downloads buttons

```
┌─────────────────────────────────────────────────────────────────┐
│ [←] [→] [↻]  │ 🔒 example.com/article          │ ⭐ 🎨 ✨ 📥 ⋮ │
│              │                                  │    ^Cleanse   │
└─────────────────────────────────────────────────────────────────┘
```

**Icon:** Sparkles (✨) or Magic Wand - represents transformation/cleaning

**States:**
- **Default:** White/gray icon
- **Hover:** Accent color glow
- **Active (Cleansing):** Pulsing animation
- **Complete:** Filled icon with checkmark badge

### 3.2 Cleanse Panel (Overlay)

When activated, the Cleanse panel slides in from the right as an overlay (similar to Boost panel):

```
┌────────────────────────────────────────┬──────────────────────────────┐
│                                        │  ✨ Cleanse                 ✕│
│                                        │─────────────────────────────│
│           Original Webpage             │  [Cleansing... 45%]         │
│           (BrowserView)                │  ▓▓▓▓▓▓▓▓▓▓▓▓░░░░░░░░░░░   │
│                                        │                             │
│                                        │  ┌─ Extracting text...     │
│                                        │  ├─ Identifying media...   │
│                                        │  └─ Restructuring...       │
│                                        │                             │
└────────────────────────────────────────┴──────────────────────────────┘
```

### 3.3 Cleansed View (Reader Mode)

Once complete, the panel transforms into a reader view:

```
┌──────────────────────────────────────────────────────────────────────┐
│  ✨ Cleanse                                        📋 Copy  📤 ✕    │
│─────────────────────────────────────────────────────────────────────│
│                                                                      │
│  # Article Title                                                     │
│  ─────────────────────────────────────────────────────────────────  │
│  Source: example.com • 5 min read • Extracted just now               │
│                                                                      │
│  Lorem ipsum dolor sit amet, consectetur adipiscing elit.            │
│  Sed do eiusmod tempor incididunt ut labore et dolore magna          │
│  aliqua. Ut enim ad minim veniam, quis nostrud exercitation.         │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐ │
│  │  [IMAGE: Descriptive caption extracted from alt/context]       │ │
│  │  ┌─────────────────────────────────────────────────────────┐  │ │
│  │  │                                                         │  │ │
│  │  │                    📷 Image                             │  │ │
│  │  │                                                         │  │ │
│  │  └─────────────────────────────────────────────────────────┘  │ │
│  └────────────────────────────────────────────────────────────────┘ │
│                                                                      │
│  ## Section Heading                                                  │
│                                                                      │
│  More content here with proper formatting preserved...               │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐ │
│  │  ▶️ [VIDEO EMBED: YouTube/Vimeo player]                        │ │
│  └────────────────────────────────────────────────────────────────┘ │
│                                                                      │
│─────────────────────────────────────────────────────────────────────│
│  💬 Ask about this content...                                    ➤  │
│─────────────────────────────────────────────────────────────────────│
│                                                                      │
│  📚 Related Topics: [Topic 1] [Topic 2] [Topic 3]                   │
│                                                                      │
└──────────────────────────────────────────────────────────────────────┘
```

### 3.4 Q&A Interface (Bottom Section)

The Q&A section expands when the user types:

```
┌──────────────────────────────────────────────────────────────────────┐
│─────────────────────────────────────────────────────────────────────│
│  💬 What are the main arguments in this article?                     │
│─────────────────────────────────────────────────────────────────────│
│                                                                      │
│  🤖 Based on the article, the main arguments are:                   │
│                                                                      │
│  1. **First point** - Lorem ipsum dolor sit amet [1]                │
│  2. **Second point** - Consectetur adipiscing elit [2]              │
│  3. **Third point** - Sed do eiusmod tempor [1][3]                  │
│                                                                      │
│  ─────────────────────────────────────────────────────────────────  │
│  📖 Citations:                                                       │
│  [1] Paragraph 2: "Original quote from article..."                  │
│  [2] Paragraph 5: "Another quote..."                                │
│  [3] Image caption: "Description text..."                           │
│                                                                      │
│─────────────────────────────────────────────────────────────────────│
│  💬 Follow-up question...                                        ➤  │
└──────────────────────────────────────────────────────────────────────┘
```

---

## 4. User Flow Diagrams

### 4.1 Primary Flow: One-Click Cleanse

```
┌─────────────┐     ┌─────────────────┐     ┌──────────────────┐
│  User views │────▶│ Clicks Cleanse  │────▶│ Panel opens with │
│  webpage    │     │ button (✨)      │     │ loading state    │
└─────────────┘     └─────────────────┘     └────────┬─────────┘
                                                      │
                                                      ▼
┌─────────────┐     ┌─────────────────┐     ┌──────────────────┐
│  User reads │◀────│ Content renders │◀────│ AI processes     │
│  clean view │     │ progressively   │     │ (3-15 seconds)   │
└─────────────┘     └─────────────────┘     └──────────────────┘
```

### 4.2 Q&A Flow

```
┌──────────────┐     ┌─────────────────┐     ┌──────────────────┐
│ User types   │────▶│ Press Enter or  │────▶│ AI streams       │
│ question     │     │ click send      │     │ response         │
└──────────────┘     └─────────────────┘     └────────┬─────────┘
                                                       │
                                                       ▼
┌──────────────┐     ┌─────────────────┐     ┌──────────────────┐
│ User clicks  │────▶│ Panel scrolls   │◀────│ Citations appear │
│ citation [1] │     │ to source       │     │ below response   │
└──────────────┘     └─────────────────┘     └──────────────────┘
```

### 4.3 State Machine

```
                    ┌─────────────────┐
                    │      IDLE       │
                    │  (Button ready) │
                    └────────┬────────┘
                             │ click
                             ▼
                    ┌─────────────────┐
           ┌───────│   CAPTURING     │
           │       │ (Screenshot/DOM)│
           │       └────────┬────────┘
           │                │ complete
           │ error          ▼
           │       ┌─────────────────┐
           │       │   EXTRACTING    │
           ├───────│   (OCR + Parse) │
           │       └────────┬────────┘
           │                │ complete
           │                ▼
           │       ┌─────────────────┐
           │       │  RESTRUCTURING  │
           ├───────│  (AI organize)  │
           │       └────────┬────────┘
           │                │ complete
           │                ▼
           │       ┌─────────────────┐
           └──────▶│     READY       │◀──┐
                   │ (Reader view)   │   │
                   └────────┬────────┘   │
                            │ ask Q      │ answer complete
                            ▼            │
                   ┌─────────────────┐   │
                   │   ANSWERING     │───┘
                   │ (Streaming AI)  │
                   └─────────────────┘
```

---

## 5. Technical Architecture

### 5.1 System Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                        RENDERER PROCESS                              │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐              │
│  │ CleansePanel │  │ ReaderView   │  │ QAInterface  │              │
│  │  Component   │  │  Component   │  │  Component   │              │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘              │
│         │                 │                 │                       │
│         └─────────────────┼─────────────────┘                       │
│                           │                                         │
│                    ┌──────┴──────┐                                  │
│                    │ useCleanse  │  (React Hook)                    │
│                    │    Hook     │                                  │
│                    └──────┬──────┘                                  │
└───────────────────────────┼─────────────────────────────────────────┘
                            │ IPC
┌───────────────────────────┼─────────────────────────────────────────┐
│                     MAIN PROCESS                                     │
│                    ┌──────┴──────┐                                  │
│                    │  Cleanse    │                                  │
│                    │  Service    │                                  │
│                    └──────┬──────┘                                  │
│         ┌─────────────────┼─────────────────┐                       │
│         │                 │                 │                       │
│  ┌──────┴──────┐  ┌───────┴──────┐  ┌──────┴──────┐                │
│  │  Capture    │  │   Extract    │  │ Restructure │                │
│  │  Module     │  │   Module     │  │   Module    │                │
│  └──────┬──────┘  └───────┬──────┘  └──────┬──────┘                │
│         │                 │                 │                       │
└─────────┼─────────────────┼─────────────────┼───────────────────────┘
          │                 │                 │
          ▼                 ▼                 ▼
    ┌──────────┐     ┌──────────┐      ┌──────────┐
    │ Browser  │     │ OCR API  │      │ LLM API  │
    │ webview  │     │(Vision)  │      │(Claude)  │
    └──────────┘     └──────────┘      └──────────┘
```

### 5.2 Module Breakdown

#### 5.2.1 Capture Module (`cleanse-capture.ts`)

**Responsibilities:**
- Take full-page screenshot (stitch if needed)
- Extract DOM structure (HTML + computed styles)
- Identify media elements (img, video, iframe)
- Handle dynamic/lazy-loaded content

**Input:** BrowserView webContents
**Output:** CaptureResult

```typescript
interface CaptureResult {
  screenshot: Buffer;           // Full-page PNG
  viewport: { width: number; height: number };
  dom: {
    html: string;               // Cleaned HTML
    styles: ComputedStyleMap;   // Key element styles
  };
  media: MediaElement[];        // Images, videos, embeds
  metadata: {
    title: string;
    url: string;
    timestamp: number;
  };
}

interface MediaElement {
  type: 'image' | 'video' | 'embed';
  src: string;
  alt?: string;
  caption?: string;
  position: { top: number; left: number };
  dimensions: { width: number; height: number };
  context: string;  // Surrounding text for relevance
}
```

**Key Techniques:**
1. **Screenshot stitching:** Scroll page in segments, capture each, stitch together
2. **Wait for dynamic content:** Use MutationObserver to detect load completion
3. **Lazy-load trigger:** Scroll to trigger lazy images before capture

#### 5.2.2 Extract Module (`cleanse-extract.ts`)

**Responsibilities:**
- OCR processing of screenshot
- DOM text extraction (parallel approach)
- Merge OCR and DOM results (highest confidence)
- Image reverse search for context

**Input:** CaptureResult
**Output:** ExtractResult

```typescript
interface ExtractResult {
  text: TextBlock[];
  media: EnrichedMedia[];
  confidence: number;           // 0-1 extraction quality score
}

interface TextBlock {
  content: string;
  type: 'heading' | 'paragraph' | 'list' | 'quote' | 'caption';
  level?: number;               // For headings (1-6)
  boundingBox: BoundingBox;
  source: 'ocr' | 'dom' | 'merged';
  confidence: number;
}

interface EnrichedMedia extends MediaElement {
  ocrText?: string;             // Text extracted from image
  reverseSearchContext?: string; // Context from image search
  relevanceScore: number;       // How relevant to main content
}
```

**Dual Extraction Strategy:**
```
┌──────────────────┐     ┌──────────────────┐
│   Screenshot     │     │      DOM         │
│   (Pixel-based)  │     │   (Text nodes)   │
└────────┬─────────┘     └────────┬─────────┘
         │                        │
         ▼                        ▼
┌──────────────────┐     ┌──────────────────┐
│    OCR Engine    │     │   Text Parser    │
│ (Tesseract/Cloud)│     │ (readability.js) │
└────────┬─────────┘     └────────┬─────────┘
         │                        │
         └──────────┬─────────────┘
                    │
                    ▼
         ┌──────────────────┐
         │   Merge Engine   │
         │ (Confidence-based)│
         └──────────────────┘
```

#### 5.2.3 Restructure Module (`cleanse-restructure.ts`)

**Responsibilities:**
- AI-powered content organization
- Generate article structure
- Create citations/source map
- Extract key topics/entities

**Input:** ExtractResult
**Output:** CleanseDocument

```typescript
interface CleanseDocument {
  id: string;
  title: string;
  summary: string;              // AI-generated 2-3 sentence summary
  readTime: number;             // Estimated minutes
  content: ContentBlock[];
  sourceMap: SourceReference[]; // For citations
  topics: string[];             // Extracted topics for related Q&A
  metadata: {
    url: string;
    domain: string;
    extractedAt: number;
    wordCount: number;
  };
}

interface ContentBlock {
  id: string;
  type: 'heading' | 'paragraph' | 'image' | 'video' | 'quote' | 'list';
  content: string | MediaContent;
  sourceRef: string;            // Maps to SourceReference.id
}

interface SourceReference {
  id: string;                   // e.g., "src-1", "src-2"
  originalText: string;         // Exact text from source
  location: string;             // "Paragraph 3" or "Image caption"
  boundingBox?: BoundingBox;    // For highlighting in original
}
```

**AI Restructuring Prompt Template:**
```
You are a content restructuring assistant. Given extracted text and media from a webpage, create a clean, readable article.

RULES:
1. Preserve the original meaning and key information
2. Remove advertisements, navigation, and boilerplate
3. Organize content with clear headings
4. Keep media (images/videos) in relevant positions
5. Maintain factual accuracy - do not add information
6. Create source references for every paragraph

INPUT:
- Extracted text blocks with positions
- Media elements with context
- Page metadata

OUTPUT:
- Structured article in JSON format
- Source map for citations
```

### 5.3 Q&A Module (`cleanse-qa.ts`)

**Responsibilities:**
- Context-aware question answering
- Citation generation with source references
- Streaming response handling
- Topic suggestion

```typescript
interface QARequest {
  question: string;
  document: CleanseDocument;
  conversationHistory: QAMessage[];
}

interface QAResponse {
  answer: string;
  citations: Citation[];
  suggestedFollowups: string[];
  confidence: number;
}

interface Citation {
  refId: string;                // Maps to SourceReference.id
  quote: string;                // Relevant excerpt
  relevance: number;            // How relevant to the answer
}

interface QAMessage {
  role: 'user' | 'assistant';
  content: string;
  citations?: Citation[];
  timestamp: number;
}
```

**Q&A System Prompt:**
```
You are a helpful assistant answering questions about a specific article. 

CONTEXT:
{document.content}

SOURCE MAP:
{document.sourceMap}

RULES:
1. ONLY answer based on the provided content
2. If the answer isn't in the content, say so clearly
3. ALWAYS cite your sources using [ref-X] format
4. For questions outside the content scope, acknowledge and provide general guidance
5. Suggest follow-up questions based on the content
```

---

## 6. IPC API Specification

### 6.1 Main Process Handlers

```typescript
// Start cleanse process
ipcMain.handle('cleanse:start', async (event, tabId: string): Promise<{
  sessionId: string;
  status: 'started' | 'error';
  error?: string;
}> => { ... });

// Get cleanse progress
ipcMain.handle('cleanse:progress', async (event, sessionId: string): Promise<{
  stage: 'capturing' | 'extracting' | 'restructuring' | 'complete';
  progress: number;  // 0-100
  message: string;
}> => { ... });

// Get cleansed document
ipcMain.handle('cleanse:get-document', async (event, sessionId: string): Promise<{
  document: CleanseDocument | null;
  error?: string;
}> => { ... });

// Ask question about document
ipcMain.handle('cleanse:ask', async (event, request: {
  sessionId: string;
  question: string;
}): Promise<void> => { 
  // Streams response via 'cleanse:answer-chunk' event
});

// Cancel ongoing cleanse
ipcMain.handle('cleanse:cancel', async (event, sessionId: string): Promise<{
  success: boolean;
}> => { ... });

// Copy document content
ipcMain.handle('cleanse:copy', async (event, sessionId: string, format: 'markdown' | 'html' | 'text'): Promise<{
  success: boolean;
  content?: string;
}> => { ... });
```

### 6.2 Renderer Events

```typescript
// Progress updates
window.lockin.onCleanseProgress((data: {
  sessionId: string;
  stage: string;
  progress: number;
  message: string;
}) => { ... });

// Streaming Q&A response
window.lockin.onCleanseAnswerChunk((data: {
  sessionId: string;
  chunk: string;
  done: boolean;
  citations?: Citation[];
}) => { ... });

// Error events
window.lockin.onCleanseError((data: {
  sessionId: string;
  error: string;
  recoverable: boolean;
}) => { ... });
```

---

## 7. UI Component Specifications

### 7.1 CleanseButton Component

```typescript
interface CleanseButtonProps {
  tabId: string;
  isActive: boolean;            // Panel is open
  isProcessing: boolean;        // Cleanse in progress
  hasDocument: boolean;         // Document ready
  onClick: () => void;
}
```

**Visual States:**
| State | Icon | Background | Animation |
|-------|------|------------|-----------|
| Default | ✨ outline | transparent | none |
| Hover | ✨ outline | white/5 | glow |
| Processing | ✨ filled | accent/20 | pulse |
| Ready | ✨ filled + ✓ | accent/20 | none |
| Error | ✨ + ⚠️ | red/20 | none |

### 7.2 CleansePanel Component

```typescript
interface CleansePanelProps {
  isOpen: boolean;
  onClose: () => void;
  tabId: string;
}

// Internal state
interface CleansePanelState {
  stage: 'idle' | 'processing' | 'ready' | 'error';
  progress: number;
  document: CleanseDocument | null;
  qaMessages: QAMessage[];
  isAsking: boolean;
}
```

**Panel Dimensions:**
- Width: 480px (fixed)
- Height: 100% viewport
- Position: Right side, over BrowserView
- Backdrop: Semi-transparent blur

### 7.3 ReaderContent Component

```typescript
interface ReaderContentProps {
  document: CleanseDocument;
  onCitationClick: (refId: string) => void;
  onCopy: (format: string) => void;
}
```

**Typography:**
- Title: 24px, bold, white
- Headings: 18px, semibold, white/90
- Body: 15px, regular, white/80, 1.7 line-height
- Captions: 13px, regular, white/60

### 7.4 QASection Component

```typescript
interface QASectionProps {
  document: CleanseDocument;
  messages: QAMessage[];
  isAsking: boolean;
  onAsk: (question: string) => void;
  onCitationClick: (refId: string) => void;
}
```

**Features:**
- Auto-expanding input
- Streaming text render (character by character)
- Inline citation badges [1] [2]
- Collapsible citation list
- Suggested question chips

---

## 8. Settings & Configuration

### 8.1 User Settings

```typescript
interface CleanseSettings {
  // Extraction
  ocrProvider: 'tesseract' | 'google-vision' | 'azure';
  extractImages: boolean;
  extractVideos: boolean;
  maxImageCount: number;        // Default: 10
  
  // Restructuring
  aiProvider: 'claude' | 'openai';
  includeAiSummary: boolean;
  defaultCopyFormat: 'markdown' | 'html' | 'text';
  
  // Q&A
  enableQA: boolean;
  maxConversationLength: number; // Default: 10
  
  // UI
  autoOpenPanel: boolean;       // Open panel immediately on cleanse
  fontSize: 'small' | 'medium' | 'large';
}
```

### 8.2 Per-Site Overrides

```typescript
interface SiteCleanseConfig {
  domain: string;
  enabled: boolean;             // Allow cleanse on this site
  customSelectors?: {
    content: string;            // CSS selector for main content
    exclude: string[];          // Selectors to exclude
  };
  preserveComments: boolean;    // For sites like Reddit/HN
}
```

---

## 9. Edge Cases & Error Handling

### 9.1 Error Scenarios

| Scenario | Detection | User Message | Recovery |
|----------|-----------|--------------|----------|
| Page still loading | `document.readyState !== 'complete'` | "Waiting for page to load..." | Auto-retry |
| OCR fails | API error or low confidence | "Could not extract text. Try again?" | Retry button |
| No extractable content | Empty result | "No readable content found" | Show original |
| AI rate limited | 429 response | "AI busy, retrying..." | Exponential backoff |
| Large page (>10 scrolls) | Capture timeout | "Page too large. Cleansing visible area." | Partial cleanse |
| Paywall detected | Known paywall selectors | "Paywalled content detected" | Cleanse visible only |
| Network error | Fetch failure | "Network error. Check connection." | Retry button |

### 9.2 Special Content Types

| Content Type | Strategy |
|--------------|----------|
| PDF embedded | Extract via pdf.js |
| Twitter/X posts | Use embed API |
| GitHub code | Preserve syntax highlighting |
| Tables | Convert to Markdown tables |
| Math equations | Preserve LaTeX if detected |
| Comments section | Optional inclusion (setting) |

---

## 10. Performance Targets

| Metric | Target | Acceptable |
|--------|--------|------------|
| Time to first content | < 3s | < 5s |
| Full cleanse (avg page) | < 10s | < 15s |
| Q&A first token | < 500ms | < 1s |
| Memory overhead | < 100MB | < 200MB |
| OCR accuracy | > 95% | > 90% |

---

## 11. Privacy & Security

### 11.1 Data Handling

- Screenshots are processed in memory, never persisted to disk
- OCR is performed locally (Tesseract) by default
- Cloud OCR (Google Vision) requires explicit opt-in
- Cleansed documents stored in encrypted local DB
- Q&A conversations are session-only (not persisted)

### 11.2 Content Restrictions

- Cleanse disabled on banking/financial sites by default
- No cleanse on browser internal pages (lockin://)
- Warning before cleansing authenticated pages
- No extraction of password/credit card fields

---

## 12. Success Metrics

### 12.1 Usage Metrics

- Daily Active Cleanse Users (DAU)
- Cleanses per user per week
- Q&A engagement rate
- Copy/export rate

### 12.2 Quality Metrics

- User satisfaction (thumbs up/down on results)
- OCR accuracy (validated sample)
- Q&A relevance (citation accuracy)
- Error rate per 100 cleanses

### 12.3 Target KPIs (Post-Launch 30 Days)

| Metric | Target |
|--------|--------|
| DAU using Cleanse | 15% of browser DAU |
| Avg cleanses/user/week | 3 |
| Q&A questions/cleanse | 1.5 |
| User satisfaction | > 4.0/5.0 |
| Error rate | < 5% |

---

## 13. Implementation Phases

### Phase 1: MVP (2 weeks)
- [ ] Basic capture (screenshot only)
- [ ] Local OCR (Tesseract)
- [ ] Simple AI restructuring
- [ ] Reader view UI
- [ ] Copy functionality

### Phase 2: Enhanced Extraction (2 weeks)
- [ ] DOM + OCR hybrid extraction
- [ ] Image preservation
- [ ] Video embed support
- [ ] Progress indicators

### Phase 3: Q&A System (2 weeks)
- [ ] Basic Q&A with citations
- [ ] Streaming responses
- [ ] Conversation history
- [ ] Suggested questions

### Phase 4: Polish (1 week)
- [ ] Settings panel
- [ ] Per-site configs
- [ ] Error handling refinement
- [ ] Performance optimization

---

## 14. Open Questions

1. **Should cleansed documents be saveable/exportable to files?**
   - Pro: Users can reference later
   - Con: Increases storage complexity

2. **Multi-page article support (pagination)?**
   - Could auto-detect "Next page" links
   - Complexity vs. value tradeoff

3. **Collaborative cleanse (share with others)?**
   - Could generate shareable links
   - Privacy implications

4. **Browser extension version?**
   - Separate product or integrated?
   - Different technical constraints

---

## Appendix A: Competitive Analysis

| Feature | Lockin Cleanse | Reader View (Firefox) | Mercury Parser | Pocket |
|---------|----------------|----------------------|----------------|--------|
| One-click clean | ✅ | ✅ | ❌ (API) | ✅ |
| Image preservation | ✅ | Partial | ✅ | ✅ |
| Video support | ✅ | ❌ | ❌ | ❌ |
| OCR for image text | ✅ | ❌ | ❌ | ❌ |
| AI restructuring | ✅ | ❌ | ❌ | ❌ |
| Q&A interface | ✅ | ❌ | ❌ | ❌ |
| Citations | ✅ | ❌ | ❌ | ❌ |
| Offline support | Future | ✅ | N/A | ✅ |

---

## Appendix B: File Structure

```
src/
├── main/
│   └── services/
│       └── cleanse/
│           ├── cleanse-service.ts      # Main service orchestrator
│           ├── capture-module.ts       # Screenshot & DOM capture
│           ├── extract-module.ts       # OCR & text extraction
│           ├── restructure-module.ts   # AI content organization
│           ├── qa-module.ts            # Question answering
│           └── types.ts                # Shared types
├── renderer/
│   └── components/
│       └── Cleanse/
│           ├── CleanseButton.tsx       # Toolbar button
│           ├── CleansePanel.tsx        # Main panel container
│           ├── ProcessingView.tsx      # Loading/progress view
│           ├── ReaderView.tsx          # Cleansed content display
│           ├── QASection.tsx           # Q&A interface
│           ├── ContentBlock.tsx        # Individual content blocks
│           ├── CitationBadge.tsx       # Inline citation component
│           ├── useCleanse.ts           # React hook for cleanse state
│           └── cleanse.css             # Component styles
└── preload.ts                          # IPC bindings
```

---

## Appendix C: Accessibility Requirements

### C.1 Screen Reader Support

| Element | ARIA Label | Announcement |
|---------|------------|--------------|
| Cleanse button | "Cleanse page, button" | State changes announced |
| Progress bar | "Cleanse progress, X percent" | Progress updates at 25% intervals |
| Reader content | "Cleansed article, heading level X" | Proper heading hierarchy |
| Citation badge | "Citation X, button" | "Reference from paragraph Y" |
| Q&A input | "Ask about this article, text field" | Placeholder read |
| Q&A response | "Assistant response" | Live region for streaming |

### C.2 Keyboard Navigation

| Shortcut | Action | Context |
|----------|--------|---------|
| `Ctrl/Cmd + Shift + C` | Toggle Cleanse panel | Global |
| `Escape` | Close panel | Panel open |
| `Tab` | Navigate between sections | Panel |
| `Enter` | Activate button/link | Focused element |
| `Ctrl/Cmd + C` | Copy content | Reader view |
| `Up/Down` | Navigate Q&A history | Q&A section |
| `Ctrl/Cmd + Enter` | Submit question | Q&A input |

### C.3 Visual Accessibility

- **Color contrast:** All text meets WCAG AA (4.5:1 for body, 3:1 for large)
- **Focus indicators:** Visible 2px outline on all interactive elements
- **Motion:** Respect `prefers-reduced-motion` system preference
- **Font scaling:** Support 200% browser zoom without layout breakage
- **High contrast mode:** Provide alternative theme

---

## Appendix D: Internationalization (i18n)

### D.1 Supported Languages for OCR

| Tier | Languages | OCR Engine |
|------|-----------|------------|
| Tier 1 | English, Spanish, French, German, Portuguese | Tesseract (local) |
| Tier 2 | Chinese (Simplified/Traditional), Japanese, Korean | Google Cloud Vision |
| Tier 3 | Arabic, Hebrew, Hindi, Thai | Google Cloud Vision (RTL support) |

### D.2 RTL Language Support

```typescript
interface LocaleConfig {
  direction: 'ltr' | 'rtl';
  fontFamily: string;
  lineHeight: number;
  letterSpacing: number;
}

const RTL_LANGUAGES = ['ar', 'he', 'fa', 'ur'];

// Reader view adjusts layout for RTL
const readerDirection = RTL_LANGUAGES.includes(detectedLanguage) ? 'rtl' : 'ltr';
```

### D.3 AI Restructuring Language

- **Primary:** English prompts, outputs in detected content language
- **Multilingual Q&A:** Questions and answers in user's preferred language
- **Translation option:** "Translate to [language]" button (future feature)

---

## Appendix E: Caching & Offline Strategy

### E.1 Cache Layers

```
┌─────────────────────────────────────────────────────────────────┐
│                      CACHE HIERARCHY                             │
├─────────────────────────────────────────────────────────────────┤
│  Layer 1: In-Memory (Current Session)                           │
│  ├─ TTL: Session lifetime                                       │
│  ├─ Max entries: 10 documents                                   │
│  └─ Eviction: LRU                                               │
├─────────────────────────────────────────────────────────────────┤
│  Layer 2: IndexedDB (Persistent)                                │
│  ├─ TTL: 7 days                                                 │
│  ├─ Max size: 100MB                                             │
│  ├─ Key: URL hash + timestamp                                   │
│  └─ Stores: Document JSON + compressed images                   │
├─────────────────────────────────────────────────────────────────┤
│  Layer 3: Screenshot Cache (Temporary)                          │
│  ├─ TTL: 1 hour                                                 │
│  ├─ Location: Temp directory                                    │
│  └─ Purpose: Re-extraction without re-capture                   │
└─────────────────────────────────────────────────────────────────┘
```

### E.2 Cache Key Strategy

```typescript
interface CacheKey {
  urlHash: string;           // SHA-256 of normalized URL
  contentHash?: string;      // SHA-256 of page content (for dynamic pages)
  timestamp: number;
  version: string;           // Cleanse algorithm version
}

// Cache hit conditions:
// 1. Same URL hash
// 2. Within TTL
// 3. Same algorithm version
// 4. Optional: Content hash match (stricter)
```

### E.3 Offline Behavior

| Feature | Online | Offline |
|---------|--------|---------|
| Cleanse new page | ✅ Full | ⚠️ DOM-only extraction (no cloud OCR) |
| View cached cleanse | ✅ | ✅ |
| Q&A (cached doc) | ✅ Streaming | ❌ Disabled (show message) |
| Copy/Export | ✅ | ✅ |
| Re-cleanse | ✅ | ⚠️ Uses cached screenshot |

### E.4 Sync Indicator

```
┌─────────────────────────────────────────────────────────────────┐
│  ✨ Cleanse                                    📋 Copy  📤 ✕   │
│─────────────────────────────────────────────────────────────────│
│  ⚡ Cached • Last cleansed 2 hours ago         [↻ Re-cleanse]  │
│                                                                 │
│  # Article Title...                                             │
└─────────────────────────────────────────────────────────────────┘
```

---

## Appendix F: Integration with Existing Features

### F.1 Boost Integration

| Scenario | Behavior |
|----------|----------|
| Boost active on page | Cleanse extracts from boosted view (user's customizations applied) |
| Cleanse → Boost | Reader view has its own styling, not affected by page boost |
| Vibrancy mode | Reader view background adapts to vibrancy color scheme |

### F.2 Session Tracking Integration

```typescript
// Track cleanse usage in focus sessions
interface SessionCleanseMetrics {
  cleansesThisSession: number;
  questionsAsked: number;
  contentCopied: boolean;
  avgTimeInReader: number;      // seconds
}

// Contribution to focus score
// +5 points for cleansing (indicates focused reading)
// +2 points per Q&A question (indicates engagement)
```

### F.3 Music Visualizer Integration

- Reader view respects vibrancy color when music is playing
- Subtle accent color for headings/links from album art
- Animation-reduced mode when reading (less distraction)

### F.4 Tab Albums Integration

- Cleansed pages can be saved to albums
- Album context preserved: "Research: AI Ethics" album → Q&A aware of research context
- Batch cleanse option for album (future)

### F.5 Mini Player Interaction

- Cleanse panel remains open when mini player is active
- Audio continues playing while reading cleansed content
- No conflict with mini player z-index

---

## Appendix G: Onboarding & Education

### G.1 First-Time User Experience

**Step 1: Feature Discovery**
```
┌─────────────────────────────────────────────────────────────────┐
│                    ✨ New Feature: Cleanse                      │
│                                                                 │
│     Transform any cluttered webpage into a clean,               │
│     readable article with AI-powered extraction.                │
│                                                                 │
│     ┌─────────────────────────────────────────────────────┐    │
│     │  Before           →           After                 │    │
│     │  [cluttered]                  [clean]               │    │
│     └─────────────────────────────────────────────────────┘    │
│                                                                 │
│                    [Try It Now]  [Maybe Later]                  │
└─────────────────────────────────────────────────────────────────┘
```

**Step 2: Interactive Tutorial (on first cleanse)**
```
┌─────────────────────────────────────────────────────────────────┐
│  💡 Tip 1/3                                              [Skip] │
│─────────────────────────────────────────────────────────────────│
│                                                                 │
│  Ask follow-up questions below!                                 │
│                                                                 │
│  Try: "What are the key points?"                               │
│       "Explain [topic] in simpler terms"                       │
│       "What sources are cited?"                                │
│                                                                 │
│                                               [Got it! →]      │
└─────────────────────────────────────────────────────────────────┘
```

### G.2 Contextual Hints

| Trigger | Hint |
|---------|------|
| First citation click | "Click any [1] to see the original source text" |
| Empty Q&A | "Try asking: 'Summarize this in 3 bullet points'" |
| Long article | "Use Ctrl+F to search within the cleansed content" |
| Copy action | "Tip: Choose Markdown format for best formatting" |

### G.3 Progressive Feature Unlock

| Usage Level | Unlocked Features |
|-------------|-------------------|
| First cleanse | Basic reader view, copy |
| 5 cleanses | Q&A section enabled |
| 10 cleanses | Citation highlighting |
| 25 cleanses | Custom extraction selectors |
| 50 cleanses | Batch cleanse for albums |

---

## Appendix H: Analytics & Telemetry

### H.1 Events to Track (Privacy-First)

```typescript
// All events are anonymized - no page content or URLs stored
interface CleanseAnalytics {
  // Usage patterns (aggregated)
  event: 'cleanse_started' | 'cleanse_completed' | 'cleanse_failed' |
         'qa_question' | 'qa_satisfied' | 'content_copied' | 'panel_closed';
  
  // Metadata (no PII)
  duration?: number;           // Processing time in ms
  contentLength?: number;      // Approximate word count bucket
  mediaCount?: number;         // Number of images/videos
  errorType?: string;          // Generic error category
  qaCount?: number;            // Questions asked in session
  copyFormat?: string;         // markdown/html/text
  
  // Quality signals
  ocrConfidence?: number;      // 0-1 bucketed
  userRating?: number;         // If feedback provided
}
```

### H.2 What We DON'T Track

- ❌ Page URLs or titles
- ❌ Extracted content or text
- ❌ User questions or Q&A responses
- ❌ IP addresses or device identifiers
- ❌ Browsing history correlation

### H.3 Opt-Out

```typescript
// Settings → Privacy → Analytics
interface AnalyticsSettings {
  enableUsageAnalytics: boolean;     // Default: true
  enableCrashReports: boolean;       // Default: true
  enableFeatureSuggestions: boolean; // Default: true
}
```

---

## Appendix I: API Cost Management

### I.1 Cost Estimation

| Service | Cost Per Unit | Avg Usage/Cleanse | Cost/Cleanse |
|---------|--------------|-------------------|--------------|
| Tesseract (local) | $0 | N/A | $0 |
| Google Vision OCR | $1.50/1K images | 1-3 images | $0.002-0.005 |
| Claude Sonnet (restructure) | $3/1M input tokens | ~2K tokens | $0.006 |
| Claude Sonnet (Q&A) | $3/1M input + $15/1M output | ~1K in + 500 out | $0.011 |

**Estimated cost per full cleanse + 2 questions:** ~$0.02-0.03

### I.2 Cost Controls

```typescript
interface CostLimits {
  dailyBudget: number;           // Default: $1.00
  maxOCRImagesPerCleanse: number; // Default: 5
  maxQuestionsPerSession: number; // Default: 20
  maxTokensPerQuestion: number;   // Default: 4000
}

// Warning thresholds
const BUDGET_WARNING_THRESHOLD = 0.8;  // Warn at 80%
const BUDGET_HARD_LIMIT = 1.0;         // Block at 100%
```

### I.3 Local-First Strategy

```
Extraction Priority:
1. DOM text extraction (free)
2. Local OCR with Tesseract (free)
3. Cloud OCR only for:
   - Complex layouts where DOM fails
   - Image-embedded text (infographics)
   - User explicitly requests "deep extraction"
```

---

## Appendix J: Site-Specific Handling

### J.1 Special Site Templates

```typescript
const SITE_TEMPLATES: Record<string, SiteTemplate> = {
  'twitter.com': {
    contentSelector: '[data-testid="tweetText"]',
    mediaSelector: '[data-testid="tweetPhoto"], video',
    excludeSelectors: ['[data-testid="sidebarColumn"]'],
    threadMode: true,              // Combine thread tweets
    preserveTimestamps: true,
  },
  
  'reddit.com': {
    contentSelector: '.Post, .Comment',
    mediaSelector: 'img, video, .Gallery',
    excludeSelectors: ['.promotedlink', '.ad-container'],
    commentsMode: 'optional',      // User can include/exclude
    preserveVotes: true,
  },
  
  'medium.com': {
    contentSelector: 'article',
    mediaSelector: 'figure img, figure video',
    excludeSelectors: ['.metabar', '.post-actions'],
    payloadCleanup: true,          // Remove Medium-specific bloat
  },
  
  'wikipedia.org': {
    contentSelector: '#mw-content-text',
    mediaSelector: '.thumbimage',
    excludeSelectors: ['.navbox', '.ambox', '#toc'],
    preserveCitations: true,       // Keep [1][2] references
    infoboxMode: 'table',          // Convert infobox to table
  },
  
  'github.com': {
    contentSelector: '.markdown-body, .blob-code',
    mediaSelector: 'img',
    excludeSelectors: ['.file-navigation', '.js-header-wrapper'],
    codeBlockMode: 'preserve',     // Keep syntax highlighting
  },
  
  'news.ycombinator.com': {
    contentSelector: '.comment, .storylink',
    excludeSelectors: [],
    commentsMode: 'threaded',      // Preserve comment hierarchy
    preservePoints: true,
  },
};
```

### J.2 Paywall Detection & Handling

```typescript
const PAYWALL_INDICATORS = [
  // Class names
  'paywall', 'subscribe-wall', 'metered-content',
  
  // Text patterns
  /subscribe to (continue|read|unlock)/i,
  /\d+ (free )?articles? remaining/i,
  /premium (content|article)/i,
  
  // Meta tags
  'isAccessibleForFree": false',
];

// Behavior when paywall detected
interface PaywallResponse {
  strategy: 'visible-only' | 'archive-lookup' | 'user-prompt';
  message: string;
  alternativeUrl?: string;  // web.archive.org, etc.
}
```

### J.3 Dynamic Content Handling

```typescript
interface DynamicContentStrategy {
  // Wait strategies
  waitForSelector?: string;      // Wait until element appears
  waitForNetworkIdle?: boolean;  // Wait until no requests for 500ms
  waitTimeout: number;           // Max wait time (default: 10s)
  
  // Scroll strategies
  scrollToLoad: boolean;         // Trigger lazy loading
  scrollIntervals: number;       // Number of scroll steps
  scrollDelay: number;           // Delay between scrolls (ms)
  
  // Infinite scroll
  infiniteScrollLimit: number;   // Max items to load (default: 50)
  infiniteScrollMarker?: string; // Element that triggers more content
}
```

---

## Appendix K: Testing Strategy

### K.1 Unit Tests

| Module | Test Coverage Target | Key Test Cases |
|--------|---------------------|----------------|
| capture-module | 90% | Screenshot stitching, DOM extraction, media detection |
| extract-module | 85% | OCR accuracy, merge logic, confidence scoring |
| restructure-module | 80% | Prompt handling, JSON parsing, error recovery |
| qa-module | 85% | Context building, citation extraction, streaming |

### K.2 Integration Tests

```typescript
describe('Cleanse E2E', () => {
  test('cleanses simple article page', async () => {
    // Load test page with known content
    // Trigger cleanse
    // Verify document structure matches expected
    // Verify media preserved
  });
  
  test('handles JavaScript-heavy SPA', async () => {
    // Load React/Vue app page
    // Wait for hydration
    // Cleanse and verify dynamic content captured
  });
  
  test('Q&A provides accurate citations', async () => {
    // Cleanse test article
    // Ask factual question
    // Verify answer cites correct source reference
  });
});
```

### K.3 Visual Regression Tests

- Screenshot comparison of reader view across themes
- RTL layout verification
- Mobile/narrow viewport rendering
- Animation smoothness (frame timing)

### K.4 Performance Benchmarks

| Metric | Test | Target |
|--------|------|--------|
| Time to Interactive | Load panel, measure interaction ready | < 100ms |
| Extraction Speed | Cleanse 10 standard articles | Avg < 8s |
| Memory Usage | Cleanse then measure heap | < 150MB delta |
| Scroll Performance | 60fps in reader view | > 55fps |

---

## Appendix L: Error Recovery Playbook

### L.1 Common Errors and Recovery

| Error | Detection | Auto-Recovery | User Action |
|-------|-----------|---------------|-------------|
| OCR timeout | > 30s no response | Retry with smaller chunks | "Retry" button |
| Empty extraction | 0 text blocks | Fallback to DOM-only | Show original page |
| AI rate limit | 429 response | Exponential backoff (3 retries) | "Try again in X minutes" |
| Invalid JSON from AI | Parse error | Retry with stricter prompt | "Retry" button |
| Network error | Fetch failure | Check connectivity, retry | "Check connection" |
| Out of memory | Heap > 500MB | Release cached screenshots | Auto-recover |
| Crash | Process exit | Restart service | Auto-recover |

### L.2 Graceful Degradation

```
Full Feature Set
       │
       ▼ [Cloud OCR fails]
DOM + Local OCR only
       │
       ▼ [Local OCR fails]
DOM extraction only
       │
       ▼ [AI restructure fails]
Raw extracted text (unformatted)
       │
       ▼ [All extraction fails]
"Unable to cleanse - show original page"
```

### L.3 User Feedback Loop

```
┌─────────────────────────────────────────────────────────────────┐
│  Was this cleanse helpful?                                      │
│                                                                 │
│  [👍 Yes]  [👎 No]  [🐛 Report Issue]                           │
│                                                                 │
│  ─────────────────────────────────────────────────────────────  │
│  Optional: What went wrong?                                     │
│  [ ] Missing content                                            │
│  [ ] Wrong formatting                                           │
│  [ ] Images not showing                                         │
│  [ ] Other: _____________                                       │
│                                                                 │
│                                              [Submit Feedback]  │
└─────────────────────────────────────────────────────────────────┘
```

---

## Appendix M: Future Roadmap

### M.1 Post-Launch Features (3-6 months)

| Feature | Description | Priority |
|---------|-------------|----------|
| **Batch Cleanse** | Cleanse all tabs in an album | High |
| **Export to PDF** | Generate styled PDF from cleansed content | High |
| **Translation** | Translate cleansed content to other languages | Medium |
| **Highlights & Notes** | Annotate cleansed content | Medium |
| **Share Link** | Generate shareable cleanse snapshot | Medium |
| **Read Aloud** | TTS for cleansed content | Low |
| **Comparison View** | Side-by-side original vs cleansed | Low |

### M.2 Long-Term Vision (6-12 months)

| Feature | Description |
|---------|-------------|
| **Cleanse Collections** | Save and organize cleansed articles like Pocket |
| **Cross-Article Q&A** | Ask questions across multiple cleansed articles |
| **Auto-Cleanse Rules** | Automatically cleanse pages matching patterns |
| **Collaborative Cleanse** | Share cleansed docs with annotations |
| **API/Extension** | Expose Cleanse as API for other apps |
| **AI Summarization Feed** | Daily digest of cleansed content |

### M.3 Research Opportunities

- **Multi-modal understanding:** Integrate image understanding with text for richer Q&A
- **Structured data extraction:** Convert tables/charts to queryable data
- **Entity linking:** Connect mentions to knowledge bases
- **Fact-checking integration:** Flag potentially inaccurate claims
- **Reading comprehension metrics:** Track understanding via quiz-style Q&A

---

## Appendix N: Launch Checklist

### N.1 Pre-Launch (1 week before)

- [ ] All P0 bugs resolved
- [ ] Performance targets met
- [ ] Accessibility audit passed
- [ ] Security review completed
- [ ] Privacy policy updated
- [ ] Help documentation written
- [ ] Onboarding flow tested
- [ ] Analytics events verified
- [ ] Cost monitoring in place
- [ ] Rollback plan documented

### N.2 Launch Day

- [ ] Feature flag enabled (gradual rollout)
- [ ] Monitor error rates
- [ ] Monitor API costs
- [ ] Monitor user feedback channels
- [ ] Engineering on-call

### N.3 Post-Launch (1 week after)

- [ ] Review usage metrics
- [ ] Analyze error patterns
- [ ] Collect user feedback
- [ ] Prioritize hotfixes
- [ ] Plan iteration based on data

---

## Appendix O: Glossary

| Term | Definition |
|------|------------|
| **Cleanse** | The act of transforming a webpage into clean, readable content |
| **Cleansed Document** | The structured output of the cleanse process |
| **Extraction** | Process of pulling text and media from a page |
| **Restructuring** | AI-powered organization of extracted content |
| **Citation** | Reference to original source text in Q&A responses |
| **Source Map** | Mapping between cleansed content and original page locations |
| **Reader View** | The clean, article-style presentation of cleansed content |
| **Deep Extraction** | Cloud-powered OCR for complex layouts |
| **Paywall** | Content access restriction requiring subscription |

---

*Document Version: 1.1*
*Last Updated: January 4, 2026*
*Author: Lockin Browser Team*
*Reviewers: [Pending]*

