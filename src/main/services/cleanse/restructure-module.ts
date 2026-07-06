/**
 * Restructure Module - AI Content Organization
 * 
 * Uses AI to reorganize extracted content into a clean, readable format.
 * Generates summaries, identifies topics, and creates source mappings.
 */

import { v4 as uuidv4 } from 'uuid';
import OpenAI from 'openai';
import {
  ExtractResult,
  CleanseDocument,
  ContentBlock,
  SourceReference,
  TextBlock,
  EnrichedMedia,
} from './types';

// Load from .env - try multiple sources
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || 
  (typeof require !== 'undefined' ? (() => {
    try {
      const path = require('path');
      const fs = require('fs');
      const envPath = path.join(process.cwd(), '.env');
      if (fs.existsSync(envPath)) {
        const content = fs.readFileSync(envPath, 'utf8');
        const match = content.match(/OPENAI_API_KEY=(.+)/);
        return match ? match[1].trim() : '';
      }
    } catch (e) {}
    return '';
  })() : '');

export class RestructureModule {
  private openai: OpenAI | null = null;

  constructor() {
    console.log('[RestructureModule] Module created');
    this.initOpenAI();
  }

  /**
   * Initialize OpenAI client
   */
  private initOpenAI(): void {
    const apiKey = OPENAI_API_KEY;
    console.log(`[RestructureModule] API Key: ${apiKey ? apiKey.slice(0, 20) + '...' : 'NOT FOUND'}`);
    
    if (apiKey && apiKey.length > 10) {
      this.openai = new OpenAI({ apiKey });
      console.log('[RestructureModule] OpenAI client initialized successfully');
    } else {
      console.error('[RestructureModule] NO OPENAI_API_KEY - AI features DISABLED');
    }
  }

  /**
   * FAST chunk cleaning - LOCAL FILTER ONLY (no API call!)
   * 
   * Why: API calls add 500ms-2s latency per chunk
   * Local filtering is <5ms and preserves all readable content
   * AI is only used ONCE at the end for summary/topics
   * 
   * This is how Perplexity achieves fast loading - do heavy processing (OCR)
   * first, then use fast local heuristics for filtering
   */
  async cleanChunkWithAI(rawText: string, _pageTitle: string): Promise<string[]> {
    const startTime = Date.now();
    
    // Split into lines (OCR typically uses newlines)
    const lines = rawText.split(/\n+/).filter(l => l.trim().length > 0);
    
    // Merge short lines into paragraphs (OCR often breaks at line width)
    const paragraphs: string[] = [];
    let current = '';
    
    for (const line of lines) {
      const trimmed = line.trim();
      
      // Skip obvious junk immediately
      if (this.isObviousJunk(trimmed)) continue;
      
      // If line ends mid-sentence, merge with next
      if (current && !current.match(/[.!?:"]$/) && trimmed.length > 20) {
        current += ' ' + trimmed;
      } else {
        if (current && this.isGoodParagraph(current)) {
          paragraphs.push(current);
        }
        current = trimmed;
      }
    }
    
    // Don't forget the last paragraph
    if (current && this.isGoodParagraph(current)) {
      paragraphs.push(current);
    }
    
    console.log(`[RestructureModule] Fast clean: ${lines.length} lines → ${paragraphs.length} paragraphs (${Date.now() - startTime}ms)`);
    return paragraphs;
  }
  
  /**
   * Fast check for obvious junk text (UI elements, ads, etc.)
   */
  private isObviousJunk(text: string): boolean {
    const t = text.toLowerCase();
    const len = text.length;
    
    // Too short to be meaningful
    if (len < 15) return true;
    
    // Common UI/navigation patterns
    const junkStarts = [
      'cookie', 'accept ', 'reject ', 'subscribe', 'sign in', 'sign up', 
      'log in', 'log out', 'menu', 'navigation', 'search', 'share', 
      'follow us', 'advertisement', 'sponsored', 'loading', 'please wait',
      'copyright', 'all rights reserved', 'privacy policy', 'terms of',
      'prev', 'next', 'older', 'newer', 'page ', 'read more', 'continue',
      'related articles', 'you may also', 'recommended', 'trending',
      'comments (', 'reply', 'like', 'share on'
    ];
    
    for (const start of junkStarts) {
      if (t.startsWith(start)) return true;
    }
    
    // All caps blocks (usually headers/menus)
    if (len < 50 && text === text.toUpperCase()) return true;
    
    // Mostly numbers/symbols
    const alphaCount = (text.match(/[a-zA-Z]/g) || []).length;
    if (alphaCount / len < 0.5) return true;
    
    return false;
  }
  
  /**
   * Check if paragraph has enough substance to keep
   */
  private isGoodParagraph(text: string): boolean {
    const t = text.trim();
    
    // Must have minimum length
    if (t.length < 25) return false;
    
    // Must have multiple words
    const words = t.split(/\s+/).length;
    if (words < 5) return false;
    
    // Should be mostly readable text
    const alphaCount = (t.match(/[a-zA-Z]/g) || []).length;
    if (alphaCount / t.length < 0.6) return false;
    
    return true;
  }

  /**
   * PATTERN-BASED EXTRACTION - No AI, no scoring, just filter garbage
   */
  async extractArticleWithAI(
    text: string,
    _title: string,
    _url: string
  ): Promise<string[]> {
    const startTime = Date.now();
    
    // Step 1: Split and deduplicate
    const lines = text.split(/\n+/);
    const seen = new Set<string>();
    const uniqueLines: string[] = [];    
    for (const line of lines) {
      const cleaned = line.replace(/\s+/g, ' ').trim();
      if (cleaned.length < 30) continue;
      
      const fp = cleaned.slice(0, 100).toLowerCase().replace(/[^a-z0-9]/g, '');
      if (fp.length > 15 && !seen.has(fp)) {
        seen.add(fp);
        uniqueLines.push(cleaned);
      }
    }
    
    // Step 2: Filter out garbage (keep everything else)
    const kept = uniqueLines.filter(line => !this.isGarbage(line));
    
    // Step 3: Merge into paragraphs
    let paragraphs = this.mergeIntoParagraphs(kept);
    
    // Step 4: Cut off unrelated content at the end (related articles, different topics)
    paragraphs = this.trimRelatedArticles(paragraphs, _title);
    
    console.log(`[RestructureModule] Filter: ${uniqueLines.length} → ${kept.length} → ${paragraphs.length} paragraphs in ${Date.now() - startTime}ms`);
    return paragraphs;
  }
  
  /**
   * Detect and remove unrelated articles that appear at the end
   * These are often "related stories" or content from completely different topics
   */
  private trimRelatedArticles(paragraphs: string[], title: string): string[] {
    if (paragraphs.length < 5) return paragraphs;
    
    // Extract key terms from title for topic matching
    const titleWords = new Set(
      title.toLowerCase()
        .replace(/[^a-z0-9\s]/g, '')
        .split(/\s+/)
        .filter(w => w.length > 3 && !['this', 'that', 'with', 'from', 'have', 'been', 'were', 'will', 'about'].includes(w))
    );
    
    // Indicators that we've hit a "related articles" section
    const relatedSectionIndicators = [
      /^(the opening day|on day \d|in other news|meanwhile|elsewhere|in a separate|a separate)/i,
      /\b(spinner|revealed|celebration|recall|selectors?'? decision)\b/i, // Specific to the bad example
      /^(a \w+-test|new \w+ \w+ has revealed|chasing an? .* recall)\b/i,
    ];
    
    let cutoffIndex = paragraphs.length;
    let consecutiveUnrelated = 0;
    
    // Scan from end backwards looking for topic drift
    for (let i = paragraphs.length - 1; i >= Math.floor(paragraphs.length * 0.6); i--) {
      const p = paragraphs[i].toLowerCase();
      
      // Check if this paragraph matches any related section indicator
      let isRelatedSection = relatedSectionIndicators.some(pattern => pattern.test(p));
      
      // Check topic relevance - does it share key terms with title?
      const pWords = p.split(/\s+/);
      const sharedTerms = pWords.filter(w => titleWords.has(w)).length;
      const topicRelevance = sharedTerms / Math.max(titleWords.size, 1);
      
      // If low topic relevance AND hits indicator, likely unrelated
      if (isRelatedSection && topicRelevance < 0.15) {
        consecutiveUnrelated++;
        if (consecutiveUnrelated >= 2) {
          cutoffIndex = i;
        }
      } else if (topicRelevance > 0.2) {
        // Found relevant content, reset
        consecutiveUnrelated = 0;
      }
    }
    
    if (cutoffIndex < paragraphs.length) {
      console.log(`[RestructureModule] Trimmed ${paragraphs.length - cutoffIndex} unrelated paragraphs from end`);
      return paragraphs.slice(0, cutoffIndex);
    }
    
    return paragraphs;
  }
  
  /**
   * Returns TRUE if line is garbage (should be removed)
   */
  private isGarbage(text: string): boolean {
    const t = text.toLowerCase();
    const len = text.length;
    
    // === BASIC QUALITY ===
    if (len < 35) return true;
    
    const words = text.split(/\s+/).filter(w => w.length > 1);
    if (words.length < 5) return true;
    
    const alphaCount = (text.match(/[a-zA-Z]/g) || []).length;
    if (alphaCount / len < 0.4) return true;
    
    // All caps short (menus)
    if (len < 80 && text === text.toUpperCase()) return true;
    
    // === GARBAGE PATTERNS ===
    
    // ========== MODAL/DIALOG/UI CHROME ==========
    if (/\b(dialog window|modal window|modal can be closed|escape will cancel|close the window|activating the close button|beginning of dialog)\b/i.test(t)) return true;
    if (/\b(this is a modal|end of dialog|press escape|overlay|popup window)\b/i.test(t)) return true;
    
    // ========== VIDEO PLAYER / STREAMING ==========
    if (/\b(watch .* live|live and ad-break|ad-break free|new to kayo|join now and get|first month for just|streaming on|available on .* sports)\b/i.test(t)) return true;
    if (/\b(watch now|stream now|watch live|play video|pause video|mute|unmute|fullscreen|quality settings)\b/i.test(t)) return true;
    if (/\b(kayo sports|fox sports|espn\+|paramount\+|peacock|dazn|bein sports)\s*([\|•\-]|$)/i.test(t)) return true;
    
    // ========== SUBSCRIPTION / PAYWALL ==========
    if (/\b(subscribe to|sign up for|become a member|premium content|exclusive access|unlock full|get unlimited|join for \$|month free)\b/i.test(t)) return true;
    if (/\b(already a subscriber|log in to continue|create an account to|members only)\b/i.test(t)) return true;
    
    // ========== COMMENTS / USER INTERACTION ==========
    if (/\b(join the conversation|you are commenting|commenting as|post a comment|add your comment|leave a reply|sign in to comment)\b/i.test(t)) return true;
    if (/^(comment|comments|reply|replies|leave a comment|add comment|post comment|join the discussion)\b/i.test(t)) return true;
    if (/^\d+ (comments?|replies|reactions)$/i.test(t)) return true;
    
    // ========== NAVIGATION ==========
    if (/^(home|menu|nav|search|share|about us?|contact|login|log in|sign in|sign up|subscribe|register|account|profile|settings|help|faq)\b/i.test(t)) return true;
    if (/^(skip to|jump to|go to|back to|return to|view all|see all|browse)\b/i.test(t)) return true;
    
    // ========== SOCIAL ==========
    if (/^(follow|connect|like us|share this|tweet|facebook|twitter|instagram|linkedin|youtube|tiktok|pinterest|reddit|whatsapp|telegram|email this)\b/i.test(t)) return true;
    if (/\b(share on facebook|share on twitter|share on linkedin|tweet this|pin it|share via)\b/i.test(t)) return true;
    
    // ========== COOKIE/PRIVACY ==========
    if (/^(cookie|cookies|accept|reject|privacy|terms|disclaimer|gdpr|consent)\b/i.test(t)) return true;
    if (/\b(we use cookies|cookie policy|privacy policy|terms of service|terms of use|terms and conditions|manage preferences)\b/i.test(t)) return true;
    
    // ========== ADS / PROMO ==========
    if (/^(ad|ads|advertisement|sponsored|promoted|partner content|paid content|affiliate)\b/i.test(t)) return true;
    if (/\b(click here|buy now|shop now|order now|subscribe now|sign up now|get started|free trial|limited time|special offer|discount|promo code)\b/i.test(t)) return true;
    
    // ========== PAGINATION / LOAD MORE ==========
    if (/^(prev|next|previous|older|newer|first|last|page \d|load more|read more|see more|show more|continue reading|expand|collapse)\b/i.test(t)) return true;
    if (/^(trending|popular|recommended|related|you may|also like|more from|latest|most read|top stories|featured|don't miss)\b/i.test(t)) return true;
    
    // ========== APP / DOWNLOAD ==========
    if (/^(download|install|get the app|app store|play store|available on|get it on)\b/i.test(t)) return true;
    
    // ========== NEWSLETTER ==========
    if (/^(newsletter|subscribe|email|notify|alert|notification|updates|sign up for)\b/i.test(t)) return true;
    if (/\b(enter your email|your email address|subscribe to our|stay updated|breaking news alerts)\b/i.test(t)) return true;
    
    // ========== FOOTER / LEGAL ==========
    if (/^(©|copyright|\(c\)|all rights reserved)/i.test(t)) return true;
    if (/^(posted|published|updated|modified|written by|by\s+[a-z]+\s+[a-z]+\s*$)/i.test(t)) return true;
    if (/^(source|via|photo|image|credit|caption|credit:|image credit|photo credit)/i.test(t)) return true;
    
    // ========== META / TAGS ==========
    if (/^(topic:|tags?:|categories?:|filed under:|in:|section:|keywords:)/i.test(t)) return true;
    
    // ========== TIMESTAMP ONLY ==========
    if (/^\d+\s*(seconds?|mins?|minutes?|hrs?|hours?|days?|weeks?|months?|years?)\s*ago$/i.test(t)) return true;
    if (/^(just now|yesterday|today|last week|last month|last year)$/i.test(t)) return true;
    if (/^\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}$/i.test(t)) return true;
    
    // ========== NEWS ORG STANDALONE ==========
    if (/^(abc|bbc|cnn|nbc|cbs|fox|reuters|afp|ap|associated press|al jazeera|guardian|nyt|washington post)(\s+news)?$/i.test(t)) return true;
    
    // ========== SECTION HEADERS ==========
    if (/^(breaking|live|watch|listen|video|audio|podcast|gallery|photos|slideshow)$/i.test(t)) return true;
    if (/^(world|politics|business|tech|science|health|sports|entertainment|opinion|weather)$/i.test(t)) return true;
    
    // ========== UI ELEMENTS ==========
    if (/^(close|open|show|hide|expand|collapse|more|less|view|edit|delete|save|cancel|submit|send|ok|yes|no)$/i.test(t)) return true;
    if (/^(loading|please wait|processing)\.{0,3}$/i.test(t)) return true;
    
    // ========== RELATED ARTICLES INDICATORS ==========
    // Short lines that indicate related content section
    if (/^(related:|see also:|more stories|more news|you might like|read next|up next|also in|elsewhere on)\b/i.test(t)) return true;
    
    // ========== LINKS ONLY ==========
    if (len < 60 && /^https?:\/\//i.test(t)) return true;
    
    // ========== SHORT WITHOUT PUNCTUATION ==========
    if (len < 50 && !/[.!?,;:]/.test(text)) return true;
    
    return false;
  }
  
  /**
   * Merge lines into proper paragraphs
   */
  private mergeIntoParagraphs(lines: string[]): string[] {
    const paragraphs: string[] = [];
    let current = '';
    
    for (const line of lines) {
      const endsWithPunct = /[.!?;:"]$/.test(current);
      const startsLower = /^[a-z]/.test(line);
      
      if (current && !endsWithPunct && startsLower) {
        current += ' ' + line;
      } else {
        if (current && current.length >= 40) {
          paragraphs.push(current);
        }
        current = line;
      }
      
      if (current.length > 800 && /[.!?]/.test(current)) {
        paragraphs.push(current);
        current = '';
      }
    }
    
    if (current && current.length >= 40) {
      paragraphs.push(current);
    }
    
    return paragraphs;
  }

  /**
   * Basic extraction without AI - simple text splitting
   */
  private basicExtract(text: string): string[] {
    const paragraphs = text
      .split(/\n\n+|---PAGE BREAK---/)
      .flatMap(chunk => chunk.split(/\n(?=[A-Z])/))
      .map(p => p.replace(/\s+/g, ' ').trim())
      .filter(p => {
        if (p.length < 40) return false;
        const alpha = (p.match(/[a-zA-Z]/g) || []).length;
        return alpha / p.length > 0.5;
      });
    
    console.log(`[RestructureModule] Basic extract: ${paragraphs.length} paragraphs`);
    return paragraphs.slice(0, 100);
  }

  /**
   * Emergency extraction - just split text into paragraphs without any filtering
   * Used when everything else fails
   */
  private emergencyExtract(text: string): string[] {
    console.log('[RestructureModule] EMERGENCY EXTRACT');
    const paragraphs = text
      .split(/\n\n+|\.\s+(?=[A-Z])/)
      .map(p => p.replace(/\s+/g, ' ').trim())
      .filter(p => p.length > 30 && /[a-zA-Z]{3,}/.test(p));
    
    return paragraphs.slice(0, 50); // Limit to 50 paragraphs
  }

  /**
   * Generate summary and topics from cleaned paragraphs
   */
  async generateSummaryAndTopics(
    text: string, 
    title: string
  ): Promise<{ summary: string; topics: string[] }> {
    if (!this.openai || text.length < 100) {
      return { 
        summary: text.slice(0, 200), 
        topics: [] 
      };
    }

    try {
      const prompt = `Given this article titled "${title}":

${text.slice(0, 5000)}

Return JSON:
{
  "summary": "2-3 sentence summary",
  "topics": ["topic1", "topic2", "topic3"]
}`;

      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.3,
        max_tokens: 500,
      });

      const content = response.choices[0]?.message?.content || '';
      const match = content.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        return {
          summary: parsed.summary || text.slice(0, 200),
          topics: parsed.topics || [],
        };
      }
    } catch (e) {
      console.error('[RestructureModule] Summary generation failed:', e);
    }

    return { summary: text.slice(0, 200), topics: [] };
  }

  /**
   * Basic text cleaning without AI - more lenient to capture content
   */
  private basicClean(text: string): string[] {
    // Split by double newlines or single newlines followed by uppercase (new paragraph)
    const paragraphs = text.split(/\n\s*\n|\n(?=[A-Z])/);
    const cleaned: string[] = [];
    
    for (const para of paragraphs) {
      // Join lines within paragraph
      const trimmed = para.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();
      
      // Skip very short
      if (trimmed.length < 30) continue;
      
      const lower = trimmed.toLowerCase();
      
      // Skip ONLY if it STARTS with obvious garbage
      if (/^(menu|nav|home|about us|contact|log ?in|sign ?in|subscribe|cookie|privacy|copyright|©|share this|follow us)/i.test(lower)) continue;
      if (/^(advertisement|sponsored content|ad:|promoted|trending now|popular articles|latest news|related:)/i.test(lower)) continue;
      
      // Skip if it's ONLY social media text
      if (/^(facebook|twitter|instagram|linkedin|share|tweet|like|follow)/i.test(lower) && trimmed.length < 60) continue;
      
      // Skip footer patterns
      if (/^(all rights reserved|terms of|privacy policy|©\s*\d{4})/i.test(lower)) continue;
      
      // Keep if it has reasonable alpha content (lowered threshold)
      const alphaCount = (trimmed.match(/[a-zA-Z]/g) || []).length;
      const alphaRatio = alphaCount / trimmed.length;
      
      if (alphaRatio > 0.4 && alphaCount > 20) {
        cleaned.push(trimmed);
      }
    }
    
    console.log(`[RestructureModule] basicClean: ${paragraphs.length} → ${cleaned.length} paragraphs`);
    return cleaned;
  }

  /**
   * STREAMING: Restructure from text chunks (for streaming pipeline)
   * Uses aggressive AI filtering to produce clean article
   */
  async restructureFromChunks(
    textChunks: string[],
    media: any[],
    metadata: { title: string; url: string; domain: string }
  ): Promise<CleanseDocument> {
    const docId = uuidv4();
    const allText = textChunks.join('\n\n');
    
    console.log(`[RestructureModule] Restructuring ${textChunks.length} chunks, ${allText.length} chars`);
    
    if (!this.openai) {
      // Fallback without AI
      return this.restructureChunksSimple(docId, allText, media, metadata);
    }
    
    try {
      // AGGRESSIVE AI FILTERING
      const prompt = `You are an expert editor. Clean this messy OCR-extracted webpage into a professional article.

=== RAW OCR TEXT (messy, contains garbage) ===
${allText.slice(0, 30000)}

=== YOUR TASK ===
Extract ONLY the actual article content. REMOVE ALL of the following:
- Navigation menus, headers, footers
- Advertisements, sponsored content, promotions
- Social media buttons/links (Share, Tweet, Like, Follow)
- Cookie notices, privacy banners
- Related articles, recommended content
- Author bios, subscription prompts
- Copyright notices, legal text
- Broken/gibberish text from OCR errors
- Website branding, logos, taglines
- Comments sections
- Timestamps that aren't publication dates
- Repeated text

KEEP ONLY:
- Article headline/title
- Publication date (if present)
- Author name (if present)
- The actual article body paragraphs
- Relevant quotes
- Key facts and information

Output ONLY valid JSON (no markdown):
{
  "title": "Clean article title",
  "summary": "2-3 sentence summary of the article",
  "topics": ["topic1", "topic2", "topic3"],
  "paragraphs": [
    "First paragraph of clean article content...",
    "Second paragraph...",
    "Continue with all substantive paragraphs..."
  ],
  "readTimeMinutes": 5
}`;

      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.3,
        max_tokens: 4000,
      });

      const content = response.choices[0]?.message?.content || '';
      
      // Parse JSON response
      let parsed: any;
      try {
        // Extract JSON from response
        const jsonMatch = content.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          parsed = JSON.parse(jsonMatch[0]);
        } else {
          throw new Error('No JSON found');
        }
      } catch (e) {
        console.error('[RestructureModule] Failed to parse AI response:', e);
        return this.restructureChunksSimple(docId, allText, media, metadata);
      }

      // Build clean document
      const paragraphs = parsed.paragraphs || [];
      const contentBlocks: ContentBlock[] = paragraphs.map((p: string, i: number) => ({
        id: `p-${i}`,
        type: 'paragraph' as const,
        content: p,
        sourceRef: '',
      }));

      // Add select media (max 3, no icons/logos)
      const cleanMedia = media.filter((m: any) => 
        m.type === 'image' && 
        m.width > 200 && 
        m.height > 150 &&
        !m.src?.toLowerCase().includes('logo') &&
        !m.src?.toLowerCase().includes('icon') &&
        !m.src?.toLowerCase().includes('avatar')
      ).slice(0, 3);

      // Insert media at natural breaks
      if (cleanMedia.length > 0 && contentBlocks.length > 3) {
        const insertIdx = Math.floor(contentBlocks.length / 3);
        contentBlocks.splice(insertIdx, 0, {
          id: 'media-0',
          type: 'image',
          content: cleanMedia[0].src,
          sourceRef: '',
        });
      }

      const wordCount = paragraphs.join(' ').split(/\s+/).length;

      return {
        id: docId,
        title: parsed.title || metadata.title || 'Article',
        summary: parsed.summary || paragraphs[0]?.slice(0, 200) || '',
        topics: parsed.topics || [],
        content: contentBlocks,
        sourceMap: [],
        readTime: parsed.readTimeMinutes || Math.ceil(wordCount / 200),
        metadata: { url: metadata.url, domain: metadata.domain, extractedAt: Date.now(), wordCount, language: 'en' },
      };

    } catch (error) {
      console.error('[RestructureModule] AI restructure failed:', error);
      return this.restructureChunksSimple(docId, allText, media, metadata);
    }
  }

  /**
   * Simple restructure without AI (fallback)
   */
  private restructureChunksSimple(
    docId: string,
    text: string,
    media: any[],
    metadata: { title: string; url: string; domain: string }
  ): CleanseDocument {
    // Basic paragraph split with filtering
    const paragraphs = text.split(/\n\s*\n/)
      .map(p => p.trim())
      .filter(p => {
        if (p.length < 40) return false;
        const lower = p.toLowerCase();
        // Filter obvious garbage
        if (/^(menu|nav|home|about|contact|login|subscribe|cookie|privacy|copyright)/i.test(lower)) return false;
        if (/share|tweet|follow|facebook|twitter/i.test(lower) && p.length < 100) return false;
        return true;
      });

    const contentBlocks: ContentBlock[] = paragraphs.slice(0, 30).map((p, i) => ({
      id: `p-${i}`,
      type: 'paragraph' as const,
      content: p,
      sourceRef: '',
    }));

    const wordCount = text.split(/\s+/).length;

    return {
      id: docId,
      title: metadata.title || 'Article',
      summary: paragraphs[0]?.slice(0, 200) || '',
      topics: [],
      content: contentBlocks,
      sourceMap: [],
      readTime: Math.ceil(wordCount / 200),
      metadata: { url: metadata.url, domain: metadata.domain, extractedAt: Date.now(), wordCount, language: 'en' },
    };
  }

  /**
   * Restructure extracted content into a clean document
   */
  async restructure(
    extract: ExtractResult,
    metadata: { title: string; url: string; domain: string; timestamp: number }
  ): Promise<CleanseDocument> {
    console.log('[RestructureModule] Starting restructure');

    // Generate document ID
    const docId = uuidv4();

    // If AI is available, use it for smart restructuring
    if (this.openai) {
      try {
        return await this.restructureWithAI(docId, extract, metadata);
      } catch (error) {
        console.error('[RestructureModule] AI restructure failed, falling back:', error);
      }
    }

    // Fallback: Simple restructuring without AI
    return this.restructureSimple(docId, extract, metadata);
  }

  /**
   * AI-powered restructuring using OpenAI
   * Improved: Send more content, keep more paragraphs
   */
  private async restructureWithAI(
    docId: string,
    extract: ExtractResult,
    metadata: { title: string; url: string; domain: string; timestamp: number }
  ): Promise<CleanseDocument> {
    const startTime = Date.now();
    
    // Light filter - only remove obvious junk
    const filteredBlocks = this.preFilterContent(extract.textBlocks);
    
    // If we have very few blocks after filter, use ALL original blocks
    const blocksToUse = filteredBlocks.length < 20 ? extract.textBlocks : filteredBlocks;
    
    console.log(`[RestructureModule] Processing ${blocksToUse.length} blocks (filtered from ${extract.textBlocks.length})`);
    
    // Build numbered content - send up to 300 blocks with more text each
    const compactContent = blocksToUse.slice(0, 300).map((b, i) => 
      `[${i}] ${b.content.slice(0, 600)}`
    ).join('\n');

    // Comprehensive prompt for academic/long-form content
    const prompt = `You are curating a webpage into a clean article. Keep ALL substantive content.

=== EXTRACTED CONTENT (numbered paragraphs) ===
${compactContent.slice(0, 25000)}

=== PAGE INFO ===
Title: ${metadata.title}
URL: ${metadata.url}

=== YOUR TASK ===
1. Select ALL paragraphs that contain meaningful content (articles, explanations, findings, methods, results, discussions)
2. EXCLUDE only: navigation, cookie notices, ads, social buttons, "related articles" links
3. For academic papers: KEEP abstract, introduction, methods, results, discussion, conclusion
4. Create a 2-3 sentence summary
5. Extract 3-5 topic tags
6. Estimate read time in minutes

Reply with ONLY this JSON (include ALL good paragraph indices):
{"title":"Clean Title","summary":"Summary of content.","topics":["topic1","topic2"],"readTime":10,"keep":[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20]}`;

    try {
      const response = await this.openai!.chat.completions.create({
        model: 'gpt-4o-mini',
        max_tokens: 2048, // More tokens for longer keep arrays
        temperature: 0.2,
        messages: [{ role: 'user', content: prompt }],
      });

      const responseText = response.choices[0]?.message?.content || '';
      const jsonMatch = responseText.match(/\{[\s\S]*\}/);
      
      if (!jsonMatch) {
        console.log('[RestructureModule] AI response:', responseText);
        throw new Error('No valid JSON in response');
      }

      const aiResult = JSON.parse(jsonMatch[0]);
      let selectedIndices = aiResult.keep || aiResult.selectedParagraphs || [];
      const selectedImages = aiResult.images || aiResult.selectedImages || [];
      
      // Ensure selectedIndices is an array of numbers
      if (!Array.isArray(selectedIndices)) {
        selectedIndices = [];
      }
      
      // If AI selected very few paragraphs compared to what we have, keep ALL
      const minExpected = Math.min(blocksToUse.length, 20);
      if (selectedIndices.length < minExpected && blocksToUse.length > selectedIndices.length) {
        console.log(`[RestructureModule] AI selected ${selectedIndices.length}/${blocksToUse.length} blocks - using all blocks`);
        selectedIndices = blocksToUse.map((_, i) => i);
      }
      
      console.log(`[RestructureModule] AI done in ${Date.now() - startTime}ms, keeping ${selectedIndices.length}/${blocksToUse.length} paragraphs`);

      // Build curated content blocks
      const contentBlocks = this.buildCuratedContentBlocks(
        blocksToUse,
        extract.media,
        selectedIndices,
        selectedImages.slice(0, 5) // Up to 5 images
      );

      // Build source map from selected content
      const selectedBlocks = selectedIndices
        .filter((i: number) => i < blocksToUse.length)
        .map((i: number) => blocksToUse[i]);
      const sourceMap = this.buildSourceMap(selectedBlocks);

      // Calculate word count
      const selectedWordCount = contentBlocks
        .filter(b => typeof b.content === 'string')
        .reduce((sum, b) => sum + (b.content as string).split(/\s+/).length, 0);

      return {
        id: docId,
        title: aiResult.title || metadata.title,
        summary: aiResult.summary || '',
        readTime: aiResult.readTime || Math.ceil(selectedWordCount / 200),
        content: contentBlocks,
        sourceMap,
        topics: aiResult.topics || [],
        metadata: {
          url: metadata.url,
          domain: metadata.domain,
          extractedAt: metadata.timestamp,
          wordCount: selectedWordCount,
          language: extract.language,
        },
      };
    } catch (error) {
      console.error('[RestructureModule] AI parsing failed:', error);
      throw error;
    }
  }

  /**
   * Pre-filter obvious junk content before AI processing
   */
  private preFilterContent(blocks: TextBlock[]): TextBlock[] {
    const junkPatterns = [
      /^(accept|reject|cookie|privacy|subscribe|sign up|log in|register|menu|nav|footer|header|sidebar|skip to|share|follow us)/i,
      /^\d+\s*(views?|likes?|comments?|shares?|followers?)/i,
      /^(loading|please wait|javascript|enable cookies)/i,
      /^[\d\s\-\.\(\)]+$/, // Phone numbers
      /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/, // Emails only
      /^(copyright|©|all rights reserved|\d{4})/i,
      /^(prev|next|previous|older|newer|page \d)/i,
      /^(advertisement|sponsored|ad|promo)/i,
    ];

    return blocks.filter(block => {
      const text = block.content.trim();
      
      // Too short
      if (text.length < 20) return false;
      
      // Single word repeated
      if (/^(\w+\s*){1,3}$/.test(text)) return false;
      
      // Matches junk patterns
      for (const pattern of junkPatterns) {
        if (pattern.test(text)) return false;
      }
      
      // Too many special characters
      const specialCharRatio = (text.match(/[^a-zA-Z0-9\s.,!?'"]/g) || []).length / text.length;
      if (specialCharRatio > 0.3) return false;
      
      return true;
    });
  }

  /**
   * Build content blocks using AI-curated selections
   */
  private buildCuratedContentBlocks(
    textBlocks: TextBlock[],
    media: EnrichedMedia[],
    selectedParagraphs: number[],
    selectedImages: number[]
  ): ContentBlock[] {
    const blocks: ContentBlock[] = [];
    let imageInsertionPoints: number[] = [];
    
    // Calculate where to insert images (spread throughout content)
    if (selectedImages.length > 0 && selectedParagraphs.length > 0) {
      const interval = Math.floor(selectedParagraphs.length / (selectedImages.length + 1));
      imageInsertionPoints = selectedImages.map((_, i) => (i + 1) * interval);
    }

    let imageIndex = 0;
    selectedParagraphs.forEach((paragraphIdx, i) => {
      if (paragraphIdx >= textBlocks.length) return;
      
      const block = textBlocks[paragraphIdx];
      
      // Insert image before this paragraph if it's an insertion point
      if (imageInsertionPoints.includes(i) && imageIndex < selectedImages.length) {
        const mediaIdx = selectedImages[imageIndex];
        if (mediaIdx < media.length) {
          const m = media[mediaIdx];
          blocks.push({
            id: `img-${uuidv4()}`,
            type: 'image',
            content: {
              src: m.src,
              alt: m.alt || '',
              caption: m.caption || m.alt || '',
            },
            sourceRef: `media-${mediaIdx}`,
          });
        }
        imageIndex++;
      }

      // Add text block
      blocks.push({
        id: uuidv4(),
        type: block.type === 'heading' ? 'heading' : 'paragraph',
        content: block.content,
        level: block.level,
        sourceRef: block.id,
      });
    });

    // Add remaining images at the end if any
    while (imageIndex < selectedImages.length) {
      const mediaIdx = selectedImages[imageIndex];
      if (mediaIdx < media.length) {
        const m = media[mediaIdx];
        blocks.push({
          id: `img-${uuidv4()}`,
          type: 'image',
          content: {
            src: m.src,
            alt: m.alt || '',
            caption: m.caption || m.alt || '',
          },
          sourceRef: `media-${mediaIdx}`,
        });
      }
      imageIndex++;
    }

    return blocks;
  }

  /**
   * Simple restructuring without AI
   */
  private restructureSimple(
    docId: string,
    extract: ExtractResult,
    metadata: { title: string; url: string; domain: string; timestamp: number }
  ): CleanseDocument {
    console.log('[RestructureModule] Using simple restructure (no AI)');

    // Build content blocks directly from extracted text
    const contentBlocks = this.buildContentBlocks(extract.textBlocks, extract.media);

    // Build source map
    const sourceMap = this.buildSourceMap(extract.textBlocks);

    // Generate simple summary (first paragraph or first 200 chars)
    const firstParagraph = extract.textBlocks.find(b => b.type === 'paragraph');
    const summary = firstParagraph 
      ? firstParagraph.content.slice(0, 200) + (firstParagraph.content.length > 200 ? '...' : '')
      : '';

    // Extract topics from headings
    const topics = extract.textBlocks
      .filter(b => b.type === 'heading')
      .slice(0, 5)
      .map(b => b.content.slice(0, 30));

    return {
      id: docId,
      title: metadata.title || 'Untitled',
      summary,
      readTime: Math.ceil(extract.wordCount / 200),
      content: contentBlocks,
      sourceMap,
      topics,
      metadata: {
        url: metadata.url,
        domain: metadata.domain,
        extractedAt: metadata.timestamp,
        wordCount: extract.wordCount,
        language: extract.language,
      },
    };
  }

  /**
   * Build content blocks from text blocks and media
   */
  private buildContentBlocks(textBlocks: TextBlock[], media: EnrichedMedia[]): ContentBlock[] {
    const blocks: ContentBlock[] = [];
    let mediaIndex = 0;

    for (const textBlock of textBlocks) {
      // Add the text block
      blocks.push({
        id: `block-${blocks.length}`,
        type: textBlock.type as any,
        content: textBlock.content,
        level: textBlock.level,
        sourceRef: textBlock.id,
      });

      // Insert media after relevant paragraphs (simplified logic)
      if (textBlock.type === 'paragraph' && mediaIndex < media.length) {
        const mediaItem = media[mediaIndex];
        
        // Check if this media is relevant to the current paragraph
        if (mediaItem.relevanceScore > 0.5) {
          blocks.push({
            id: `block-${blocks.length}`,
            type: mediaItem.type === 'video' ? 'video' : 'image',
            content: {
              src: mediaItem.src,
              alt: mediaItem.alt,
              caption: mediaItem.caption,
              width: mediaItem.position.width,
              height: mediaItem.position.height,
            },
            sourceRef: mediaItem.id,
          });
          mediaIndex++;
        }
      }
    }

    // Add remaining media at the end
    while (mediaIndex < media.length) {
      const mediaItem = media[mediaIndex];
      if (mediaItem.relevanceScore > 0.3) {
        blocks.push({
          id: `block-${blocks.length}`,
          type: mediaItem.type === 'video' ? 'video' : 'image',
          content: {
            src: mediaItem.src,
            alt: mediaItem.alt,
            caption: mediaItem.caption,
          },
          sourceRef: mediaItem.id,
        });
      }
      mediaIndex++;
    }

    return blocks;
  }

  /**
   * Build source map for citations
   */
  private buildSourceMap(textBlocks: TextBlock[]): SourceReference[] {
    return textBlocks.map((block, index) => ({
      id: block.id,
      originalText: block.content.slice(0, 200),
      location: `${block.type.charAt(0).toUpperCase() + block.type.slice(1)} ${index + 1}`,
      boundingBox: block.boundingBox,
    }));
  }
}

