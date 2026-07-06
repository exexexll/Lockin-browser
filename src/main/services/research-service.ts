import OpenAI from 'openai';
import { net, BrowserWindow } from 'electron';
import { logger } from '../utils/logger';
import * as dotenv from 'dotenv';
import * as path from 'path';
import { app } from 'electron';
import { EventEmitter } from 'events';

// Load .env from project root - use app.isPackaged as the reliable check
const isDev = !app.isPackaged;
if (isDev) {
  dotenv.config({ path: path.join(__dirname, '../../..', '.env') });
} else {
  dotenv.config({ path: path.join(process.resourcesPath, '.env') });
}

// API Keys from environment
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
const SERPAPI_KEY = process.env.SERPAPI_API_KEY || '';

interface ResearchResult {
  id: string;
  url: string;
  title: string;
  snippet: string;
  category: string;
  categoryColor: string;
  relevanceScore: number;
  readingTime: number;
  isRead: boolean;
  // Extended analysis fields
  detailedAnalysis?: string;
  keyFacts?: string[];
}

interface ResearchResponse {
  results: ResearchResult[];
  summary: string;
  keyInsights?: string[];
  error?: string;
}

// Dynamic search configuration - AI generates these based on user query
interface SearchConfig {
  engine: string;  // SerpAPI engine: google, google_maps, google_news, google_scholar, yelp, youtube, etc.
  query: string;   // Optimized search query
  params?: Record<string, string>;  // Additional engine-specific parameters
  label?: string;  // Human-readable label for this search
}

// Chat message interface for follow-up context
interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

// Follow-up response type
interface FollowUpResponse {
  newConversation?: boolean;
  suggestedQuery?: string;
  response?: string;
  updatedResults?: ResearchResult[];
}

// Streaming callback types
export interface StreamingCallbacks {
  onSummaryChunk: (chunk: string) => void;
  onKeyInsight: (insight: string) => void;
  onSourcesReady: (results: ResearchResult[]) => void;
  onProgress: (progress: { stage: string; percent: number }) => void;
  onComplete: (response: ResearchResponse) => void;
  onError: (error: string) => void;
}

// Category colors - base palette for AI-generated categories
const CATEGORY_COLORS: Record<string, string> = {
  'Overview': '#3B82F6',
  'Technical': '#8B5CF6',
  'Research': '#22C55E',
  'News': '#F59E0B',
  'Tutorial': '#EC4899',
  'Analysis': '#06B6D4',
  'Documentation': '#6366F1',
  'Business Model': '#10B981',
  'Revenue': '#F97316',
  'Funding': '#A855F7',
  'Strategy': '#0EA5E9',
  'Case Study': '#84CC16',
  'Opinion': '#F43F5E',
  'Comparison': '#14B8A6',
  'Other': '#6B7280',
};

// Color palette for dynamically generated categories
const DYNAMIC_COLORS = [
  '#EF4444', '#F97316', '#F59E0B', '#84CC16', '#22C55E', 
  '#14B8A6', '#06B6D4', '#3B82F6', '#6366F1', '#8B5CF6', 
  '#A855F7', '#EC4899', '#F43F5E', '#10B981', '#0EA5E9',
];

function getCategoryColor(category: string, existingCategories: Set<string>): string {
  // Check if we have a predefined color
  if (CATEGORY_COLORS[category]) {
    return CATEGORY_COLORS[category];
  }
  // Assign a dynamic color based on category index
  const index = existingCategories.size % DYNAMIC_COLORS.length;
  return DYNAMIC_COLORS[index];
}

// Content cache for fetched page content
const contentCache = new Map<string, { content: string; fetchedAt: number }>();
const CONTENT_CACHE_TTL = 30 * 60 * 1000; // 30 minutes

export class ResearchService extends EventEmitter {
  private openai: OpenAI | null = null
  private activeContentFetches = new Map<string, Promise<Map<string, string>>>(); // requestId -> content promise;

  constructor() {
    super();
    if (OPENAI_API_KEY) {
      this.openai = new OpenAI({ apiKey: OPENAI_API_KEY });
    } else {
      logger.warn('[ResearchService] OPENAI_API_KEY not set in .env');
    }
    
    if (!SERPAPI_KEY) {
      logger.warn('[ResearchService] SERPAPI_API_KEY not set in .env');
    }
  }

  /**
   * Fetch and extract text content from a single URL
   * Uses Electron's net module for better performance
   */
  private async fetchPageContent(url: string, timeout: number = 5000): Promise<string> {
    // Check cache first
    const cached = contentCache.get(url);
    if (cached && Date.now() - cached.fetchedAt < CONTENT_CACHE_TTL) {
      return cached.content;
    }

    return new Promise((resolve) => {
      try {
        const request = net.request({
          url,
          method: 'GET',
        });

        let responseData = '';
        let resolved = false;

        // Timeout handler
        const timeoutId = setTimeout(() => {
          if (!resolved) {
            resolved = true;
            request.abort();
            resolve(''); // Return empty on timeout
          }
        }, timeout);

        request.setHeader('User-Agent', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36');
        request.setHeader('Accept', 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8');

        request.on('response', (response) => {
          // Only process successful responses
          if (response.statusCode !== 200) {
            clearTimeout(timeoutId);
            if (!resolved) {
              resolved = true;
              resolve('');
            }
            return;
          }

          response.on('data', (chunk) => {
            responseData += chunk.toString();
            // Limit response size to 500KB
            if (responseData.length > 500000) {
              request.abort();
            }
          });

          response.on('end', () => {
            clearTimeout(timeoutId);
            if (!resolved) {
              resolved = true;
              const extractedContent = this.extractTextFromHtml(responseData, url);
              // Cache the result
              contentCache.set(url, { content: extractedContent, fetchedAt: Date.now() });
              resolve(extractedContent);
            }
          });
        });

        request.on('error', () => {
          clearTimeout(timeoutId);
          if (!resolved) {
            resolved = true;
            resolve('');
          }
        });

        request.end();
      } catch (error) {
        resolve('');
      }
    });
  }

  /**
   * Extract readable text content from HTML
   * Removes scripts, styles, and extracts main content
   */
  private extractTextFromHtml(html: string, url: string): string {
    try {
      // Remove scripts, styles, and comments
      let text = html
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<noscript[^>]*>[\s\S]*?<\/noscript>/gi, '')
        .replace(/<nav[^>]*>[\s\S]*?<\/nav>/gi, '')
        .replace(/<footer[^>]*>[\s\S]*?<\/footer>/gi, '')
        .replace(/<header[^>]*>[\s\S]*?<\/header>/gi, '');

      // Try to find main content area
      const mainContentPatterns = [
        /<article[^>]*>([\s\S]*?)<\/article>/gi,
        /<main[^>]*>([\s\S]*?)<\/main>/gi,
        /<div[^>]*class="[^"]*(?:content|article|post|entry|main)[^"]*"[^>]*>([\s\S]*?)<\/div>/gi,
        /<div[^>]*id="[^"]*(?:content|article|post|entry|main)[^"]*"[^>]*>([\s\S]*?)<\/div>/gi,
      ];

      let mainContent = '';
      for (const pattern of mainContentPatterns) {
        const match = pattern.exec(html);
        if (match && match[1] && match[1].length > 200) {
          mainContent = match[1];
          break;
        }
      }

      // If we found main content, use it; otherwise use cleaned full text
      if (mainContent) {
        text = mainContent;
      }

      // Remove remaining HTML tags
      text = text.replace(/<[^>]+>/g, ' ');

      // Decode HTML entities
      text = text
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&mdash;/g, '—')
        .replace(/&ndash;/g, '–')
        .replace(/&#\d+;/g, '');

      // Clean up whitespace
      text = text
        .replace(/\s+/g, ' ')
        .replace(/\n\s*\n/g, '\n')
        .trim();

      // Limit to ~2000 words (roughly 12000 chars)
      if (text.length > 12000) {
        text = text.substring(0, 12000) + '...';
      }

      return text;
    } catch (error) {
      logger.warn(`[ResearchService] Failed to extract text from ${url}`);
      return '';
    }
  }

  /**
   * Fetch content from all URLs in parallel with race condition
   * Returns a Map of URL -> extracted content
   * Optimized: Returns as soon as we have enough good content OR timeout
   */
  private async fetchAllContentParallel(
    urls: string[],
    timeout: number = 4000 // Reduced from 5000 for faster response
  ): Promise<Map<string, string>> {
    const contentMap = new Map<string, string>();
    
    // Filter and prioritize URLs - skip known slow/bad domains
    const slowDomains = ['linkedin.com', 'facebook.com', 'twitter.com', 'x.com', 'instagram.com'];
    const validUrls = urls
      .filter(url => {
        if (!url || !url.startsWith('http')) return false;
        const hostname = new URL(url).hostname.toLowerCase();
        return !slowDomains.some(d => hostname.includes(d));
      })
      .slice(0, 10); // Reduced from 15 for faster completion

    if (validUrls.length === 0) {
      return contentMap;
    }

    logger.debug(`[ResearchService] Fetching content from ${validUrls.length} URLs in parallel`);
    const startTime = Date.now();

    // Fetch all URLs in parallel with individual timeouts
    const fetchPromises = validUrls.map(async (url) => {
      const content = await this.fetchPageContent(url, timeout);
      return { url, content };
    });

    // Race: get results as they come in, with overall timeout
    const overallTimeout = new Promise<void>((resolve) => setTimeout(resolve, timeout + 500));
    
    const results = await Promise.race([
      Promise.allSettled(fetchPromises),
      overallTimeout.then(() => fetchPromises.map(() => ({ status: 'rejected' as const, reason: 'timeout' })))
    ]);

    for (const result of results) {
      if (result.status === 'fulfilled' && result.value?.content) {
        contentMap.set(result.value.url, result.value.content);
      }
    }

    const elapsed = Date.now() - startTime;
    logger.debug(`[ResearchService] Content fetch complete: ${contentMap.size}/${validUrls.length} URLs, ${elapsed}ms`);

    return contentMap;
  }

  /**
   * Get cached content for a request
   */
  getContentForRequest(requestId: string): Promise<Map<string, string>> | undefined {
    return this.activeContentFetches.get(requestId);
  }

  async research(query: string): Promise<ResearchResponse> {
    try {
      // Check for required API keys
      if (!SERPAPI_KEY) {
        return { results: [], summary: '', error: 'SERPAPI_API_KEY not configured in .env file' };
      }

      logger.debug(`[ResearchService] Starting research for: ${query}`);

      // Step 1: Parse user intent and generate search configurations
      const parsedIntent = await this.parseUserIntent(query);
      logger.debug(`[ResearchService] Parsed intent - Search: "${parsedIntent.searchQuery}", Album: "${parsedIntent.albumName || 'auto'}", NumSources: ${parsedIntent.numSources || 'auto'}, Configs: ${parsedIntent.searchConfigs.length}`);

      // Step 2: Execute all search configurations (default 10 sources if not specified)
      const numResults = parsedIntent.numSources || 10;
      const searchResults = await this.executeSearches(parsedIntent.searchConfigs, numResults, parsedIntent.searchQuery);
      
      if (!searchResults || searchResults.length === 0) {
        return { results: [], summary: 'No results found.', error: 'No search results' };
      }

      // Step 3: Analyze and categorize with OpenAI (if available)
      const analyzed = await this.analyzeResults(parsedIntent.searchQuery, searchResults, parsedIntent);
      
      return analyzed;
    } catch (error: any) {
      logger.error(`[ResearchService] Error:`, error.message);
      return { 
        results: [], 
        summary: '', 
        error: error.message || 'Research failed' 
      };
    }
  }

  // Parse user intent and generate dynamic search configurations
  private async parseUserIntent(rawQuery: string): Promise<{
    searchQuery: string;
    albumName?: string;
    categoryHints?: string[];
    singleAlbum: boolean;
    numAlbums?: number;
    numSources?: number;
    exactCategories?: string[];
    searchConfigs: SearchConfig[];
  }> {
    // If no OpenAI, do basic parsing
    if (!this.openai || !OPENAI_API_KEY) {
      return { 
        searchQuery: rawQuery, 
        singleAlbum: false, 
        searchConfigs: [{ engine: 'google', query: rawQuery, label: 'Web Search' }] 
      };
    }

    try {
      const prompt = `You are an expert at understanding user research requests and generating optimal search configurations.

User's request: "${rawQuery}"

Your job: 
1. Extract what they ACTUALLY want to search for
2. Detect if they want results from specific sources/platforms  
3. Generate the optimal SerpAPI search configurations
4. CRITICAL: Detect folder/album organization preferences

ALBUM/FOLDER ORGANIZATION (HIGHEST PRIORITY - READ CAREFULLY):

TYPE 1: SINGLE FOLDER
- If user says "organize into one folder named X", "put in folder X", "save to album X"
  → singleAlbum: true, albumName: "X"

TYPE 2: MULTIPLE NAMED FOLDERS (VERY IMPORTANT!)
- If user says "organize into two/three/N folders named X and Y" or "categorize into X and Y"
  → singleAlbum: false, numAlbums: N, exactCategories: ["X", "Y", ...]
- Examples:
  - "organize into two folders named 'positive' and 'negative'"
    → numAlbums: 2, exactCategories: ["positive", "negative"], singleAlbum: false
  - "sort results into pros, cons, and neutral"
    → numAlbums: 3, exactCategories: ["pros", "cons", "neutral"], singleAlbum: false
  - "categorize by sentiment into good reviews and bad reviews"
    → numAlbums: 2, exactCategories: ["good reviews", "bad reviews"], singleAlbum: false

TYPE 3: NUMBER OF SOURCES
- If user says "find 20 sources" or "get 50 results"
  → numSources: 20 or 50

TYPE 4: CATEGORY HINTS
- If user mentions categories loosely without exact names
  → categoryHints: ["hint1", "hint2"]

DETECTION KEYWORDS:
- "positive/negative", "pros/cons", "good/bad", "for/against" → sentiment categories
- "two folders", "three albums", "N categories" → numAlbums with exactCategories
- "organize into X and Y" → exactCategories: ["X", "Y"]

AVAILABLE SERPAPI ENGINES:
- "google" - General web search (DEFAULT, most reliable)
- "google_news" - News articles
- "google_scholar" - Academic papers
- "google_shopping" - Products
- "youtube" - Videos
- DO NOT USE "yelp" - it often fails, use Google instead with "reviews" in query

LOCATION/PLACE SEARCHES (IMPORTANT):
- For places, attractions, restaurants, etc: ALWAYS use "google" with location in query
- Example: "top restaurants in Sydney" → engine: "google", query: "best restaurants Sydney Australia reviews"
- For reviews: engine: "google", query: "[place] [location] reviews"
- Include "maps" or "directions" in query if user wants map links
- For Google Maps links specifically: engine: "google", query: "[place] [location] site:google.com/maps"

SITE-SPECIFIC SEARCHES (use google with site: operator):
- Reddit: engine="google", query="site:reddit.com [topic]"
- Twitter/X: engine="google", query="site:twitter.com [topic]"
- Amazon: engine="google", query="site:amazon.com [product]"
- TripAdvisor: engine="google", query="site:tripadvisor.com [place/location]"
- Google Maps links: engine="google", query="[place] site:google.com/maps"
- Any site: engine="google", query="site:[domain] [topic]"

SEARCH CONFIG RULES:
1. Generate 1-5 search configs based on user's request
2. Use "google" engine for most searches - it's most reliable
3. Always include location context in queries for place searches
4. If user wants Google Maps links, use site:google.com/maps

EXAMPLES:

Example 1 - Single folder:
Input: "find about dbx 707 on reddit and organize into one folder named dbx 707"
Output: { "searchQuery": "dbx 707 opinions reviews", "albumName": "dbx 707", "singleAlbum": true, "searchConfigs": [...] }

Example 2 - Multiple named folders (IMPORTANT):
Input: "what is the user saying about n8n, organize source into two folders named positive and negative"
Output: { "searchQuery": "n8n user reviews opinions", "numAlbums": 2, "exactCategories": ["positive", "negative"], "singleAlbum": false, "searchConfigs": [...] }

Example 3 - Sentiment analysis:
Input: "research Tesla stock and sort into bullish and bearish views"
Output: { "searchQuery": "Tesla stock analysis opinions", "numAlbums": 2, "exactCategories": ["bullish", "bearish"], "singleAlbum": false, "searchConfigs": [...] }

Example 4 - Number of sources:
Input: "find 50 sources about machine learning"
Output: { "searchQuery": "machine learning", "numSources": 50, "singleAlbum": false, "searchConfigs": [...] }

Example 5 - Multiple categories with count:
Input: "find coffee reviews and organize into 3 albums: taste, price, service"
Output: { "searchQuery": "coffee shop reviews", "numAlbums": 3, "exactCategories": ["taste", "price", "service"], "singleAlbum": false, "searchConfigs": [...] }

Example 6 - Large source request:
Input: "get me 100 articles about cryptocurrency"
Output: { "searchQuery": "cryptocurrency articles analysis", "numSources": 100, "singleAlbum": false, "searchConfigs": [multiple configs for variety] }

IMPORTANT DEFAULTS:
- If user doesn't specify source count, default to ~10 sources
- Maximum sources: 200
- If user wants many sources, generate MULTIPLE search configs with different angles

Respond ONLY with valid JSON:
{
  "searchQuery": "optimized search query (no organization words)",
  "albumName": "single folder name or null",
  "singleAlbum": true if one folder, false otherwise,
  "categoryHints": ["hint1", "hint2"] or null,
  "numAlbums": number of folders/albums or null,
  "numSources": number of results wanted (default 10, max 200) or null,
  "exactCategories": ["exact", "category", "names"] when user specifies folder names - MUST MATCH EXACTLY what user said,
  "searchConfigs": [
    { "engine": "engine_name", "query": "optimized query", "label": "Human-readable label" }
  ]
}`;

      const completion = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.1,
        max_tokens: 1000,
        response_format: { type: 'json_object' },
      });

      const response = completion.choices[0]?.message?.content;
      if (response) {
        const parsed = JSON.parse(response);
        
        // Validate and sanitize search configs
        const searchConfigs: SearchConfig[] = (parsed.searchConfigs || []).map((config: any) => ({
          engine: config.engine || 'google',
          query: config.query || parsed.searchQuery || rawQuery,
          label: config.label || config.engine || 'Search',
          params: config.params || {},
        }));
        
        // Ensure at least one search config
        if (searchConfigs.length === 0) {
          searchConfigs.push({ engine: 'google', query: parsed.searchQuery || rawQuery, label: 'Web Search' });
        }

        return {
          searchQuery: parsed.searchQuery || rawQuery,
          albumName: parsed.albumName || undefined,
          categoryHints: parsed.categoryHints || undefined,
          singleAlbum: parsed.singleAlbum || false,
          numAlbums: parsed.numAlbums || undefined,
          numSources: Math.min(parsed.numSources || 10, 200),  // Default 10, max 200
          exactCategories: parsed.exactCategories || undefined,
          searchConfigs,
        };
      }
    } catch (error: any) {
      logger.warn(`[ResearchService] Intent parsing failed, using raw query:`, error.message);
    }

    return { 
      searchQuery: rawQuery, 
      singleAlbum: false, 
      searchConfigs: [{ engine: 'google', query: rawQuery, label: 'Web Search' }] 
    };
  }

  // Fetch results for a single search configuration (with pagination support)
  private async fetchSearchResults(config: SearchConfig, numResults: number): Promise<any[]> {
    const allResults: any[] = [];
    const resultsPerPage = 10;
    const maxPages = Math.ceil(numResults / resultsPerPage);
    
    for (let page = 0; page < maxPages && allResults.length < numResults; page++) {
      try {
        const start = page * resultsPerPage;
        const pageResults = await this.fetchPage(config.engine, { 
          ...config.params,
          q: config.query,
          search_query: config.query, // For YouTube
          find_desc: config.query, // For Yelp
          start: start.toString(),
        });
        
        if (pageResults.length === 0) break;
        
        // Tag results with source label
        const taggedResults = pageResults.map(r => ({
          ...r,
          _sourceLabel: config.label,
          _sourceEngine: config.engine,
        }));
        
        allResults.push(...taggedResults);
        
        // Small delay between pages to avoid rate limiting
        if (page < maxPages - 1) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      } catch (error) {
        logger.warn(`[ResearchService] Failed to fetch page ${page} for ${config.label}:`, error);
        break;
      }
    }
    
    return allResults.slice(0, numResults);
  }

  // Fetch a single page of results from SerpAPI
  private async fetchPage(engine: string, params: Record<string, string>): Promise<any[]> {
    return new Promise((resolve, reject) => {
      try {
        // Clean params - remove empty values
        const cleanParams: Record<string, string> = { engine, api_key: SERPAPI_KEY };
        
        // Add query parameter based on engine type
        if (engine === 'youtube') {
          cleanParams.search_query = params.search_query || params.q || '';
        } else if (engine === 'yelp') {
          cleanParams.find_desc = params.find_desc || params.q || '';
          // Yelp REQUIRES a location - extract from query or params
          if (params.find_loc) {
            cleanParams.find_loc = params.find_loc;
          } else {
            // Try to extract location from query - look for common patterns
            const query = params.find_desc || params.q || '';
            const locationMatch = query.match(/(?:in|near|at|around)\s+([^,]+(?:,\s*[^,]+)?)/i);
            if (locationMatch) {
              cleanParams.find_loc = locationMatch[1].trim();
            } else {
              // Fall back to Google search instead of failing
              logger.warn(`[ResearchService] Yelp requires location, falling back to Google for: ${query}`);
              return this.fetchPage('google', { ...params, q: `${query} reviews` });
            }
          }
        } else if (engine === 'google_maps') {
          // Google Maps requires specific parameters
          cleanParams.q = params.q || '';
          cleanParams.type = 'search'; // Required for Google Maps
          // If location hint is in query, extract it
          // Google Maps works better with "place type + location" queries
        } else if (engine === 'google_local') {
          // Google Local is better for place searches
          cleanParams.q = params.q || '';
        } else {
          cleanParams.q = params.q || '';
        }
        
        // Add start for pagination if provided
        if (params.start && parseInt(params.start) > 0) {
          cleanParams.start = params.start;
        }
        
        const queryParams = new URLSearchParams(cleanParams);
        const url = `https://serpapi.com/search.json?${queryParams.toString()}`;
        
        const request = net.request(url);
        let responseData = '';

        request.on('response', (response) => {
          response.on('data', (chunk) => {
            responseData += chunk.toString();
          });

          response.on('end', () => {
            try {
              const data = JSON.parse(responseData);
              if (data.error) {
                reject(new Error(data.error));
              } else {
                // Extract results based on engine type
                const results = data.organic_results || 
                               data.local_results || 
                               data.news_results ||
                               data.video_results ||
                               data.shopping_results ||
                               data.images_results ||
                               data.places_results ||
                               [];
                resolve(results);
              }
            } catch (parseError: any) {
              reject(new Error('Failed to parse search results'));
            }
          });
        });

        request.on('error', (error) => {
          reject(error);
        });

        request.end();
      } catch (error: any) {
        reject(error);
      }
    });
  }

  // Execute all search configurations and aggregate results
  private async executeSearches(
    searchConfigs: SearchConfig[], 
    totalResults: number = 10,  // Default 10 sources (was 15)
    originalQuery?: string
  ): Promise<any[]> {
    // Cap at 200 results total (increased from 100)
    const maxResults = Math.min(Math.max(totalResults, 5), 200);
    const seenUrls = new Set<string>();  // For deduplication
    
    // Distribute results among search configs
    const resultsPerConfig = Math.ceil(maxResults / searchConfigs.length);
    
    let allResults: any[] = [];
    
    // Execute searches in parallel for speed
    const searchPromises = searchConfigs.map(async (config) => {
      try {
        return await this.fetchSearchResults(config, resultsPerConfig);
      } catch (error) {
        logger.warn(`[ResearchService] Search failed for ${config.label}:`, error);
        return [];
      }
    });
    
    const resultsArrays = await Promise.all(searchPromises);
    
    // Merge results with deduplication
    const maxLength = Math.max(...resultsArrays.map(arr => arr.length));
    for (let i = 0; i < maxLength; i++) {
      for (const results of resultsArrays) {
        if (results[i]) {
          const url = results[i].link || results[i].url || '';
          if (url && !seenUrls.has(url)) {
            seenUrls.add(url);
            allResults.push(results[i]);
          }
        }
      }
    }
    
    // If we need more results than we got, generate additional search variations
    if (allResults.length < maxResults && originalQuery) {
      const needed = maxResults - allResults.length;
      logger.debug(`[ResearchService] Need ${needed} more results, generating additional searches`);
      
      const additionalResults = await this.fetchAdditionalResults(
        originalQuery, 
        needed, 
        seenUrls,
        searchConfigs[0]?.engine || 'google'
      );
      allResults = [...allResults, ...additionalResults];
    }
    
    return allResults.slice(0, maxResults);
  }

  // Generate additional search variations to get more unique results
  private async fetchAdditionalResults(
    originalQuery: string,
    needed: number,
    seenUrls: Set<string>,
    engine: string
  ): Promise<any[]> {
    const additionalResults: any[] = [];
    
    // Generate search variations
    const variations = [
      `${originalQuery} review`,
      `${originalQuery} analysis`,
      `${originalQuery} opinion`,
      `${originalQuery} discussion`,
      `${originalQuery} experience`,
      `${originalQuery} guide`,
      `${originalQuery} tutorial`,
      `${originalQuery} comparison`,
      `site:reddit.com ${originalQuery}`,
      `site:medium.com ${originalQuery}`,
      `site:quora.com ${originalQuery}`,
      `${originalQuery} 2024`,
      `${originalQuery} 2023`,
      `best ${originalQuery}`,
      `${originalQuery} pros cons`,
    ];
    
    // Try each variation until we have enough results
    for (const variation of variations) {
      if (additionalResults.length >= needed) break;
      
      try {
        const results = await this.fetchSearchResults(
          { engine, query: variation, label: 'Extended Search' },
          Math.min(10, needed - additionalResults.length)
        );
        
        for (const r of results) {
          const url = r.link || r.url || '';
          if (url && !seenUrls.has(url)) {
            seenUrls.add(url);
            additionalResults.push(r);
            if (additionalResults.length >= needed) break;
          }
        }
        
        // Small delay between searches
        await new Promise(resolve => setTimeout(resolve, 200));
      } catch (error) {
        logger.warn(`[ResearchService] Additional search failed for: ${variation}`);
      }
    }
    
    return additionalResults;
  }

  private async analyzeResults(
    query: string, 
    searchResults: any[], 
    intent?: { albumName?: string; categoryHints?: string[]; singleAlbum: boolean; numAlbums?: number; numSources?: number; exactCategories?: string[] }
  ): Promise<ResearchResponse> {
    // Helper to extract fields from various result formats
    const extractUrl = (sr: any) => sr.link || sr.url || sr.website || sr.maps_url || '';
    const extractTitle = (sr: any) => sr.title || sr.name || sr.place_name || 'Untitled';
    const extractSnippet = (sr: any) => sr.snippet || sr.description || sr.address || '';
    
    // If OpenAI is not configured, return results without AI analysis
    if (!this.openai || !OPENAI_API_KEY) {
      logger.debug('[ResearchService] OpenAI not configured, returning results without analysis');
      const categoryName = intent?.albumName || 'Research';
      const results: ResearchResult[] = searchResults.map((sr, index) => ({
        id: `result-${index}`,
        url: extractUrl(sr),
        title: extractTitle(sr),
        snippet: extractSnippet(sr),
        category: sr._sourceLabel || categoryName,
        categoryColor: getCategoryColor(sr._sourceLabel || categoryName, new Set()),
        relevanceScore: 100 - (index * 5),
        readingTime: 3,
        isRead: false,
      }));

      return {
        results,
        summary: `Found ${results.length} results for "${query}"`,
      };
    }

    try {
      // Format search results for analysis - include source labels
      const resultsText = searchResults.map((r, i) => {
        const sourceLabel = r._sourceLabel ? `[${r._sourceLabel}] ` : '';
        return `${i + 1}. ${sourceLabel}${extractTitle(r)}\nURL: ${extractUrl(r)}\nSnippet: ${extractSnippet(r)}`;
      }).join('\n\n');

      // Build categorization instructions based on user intent
      let categorizationInstructions = '';
      
      if (intent?.singleAlbum && intent?.albumName) {
        // User wants ALL results in ONE album
        categorizationInstructions = `
IMPORTANT: The user specifically requested ALL results be grouped under a SINGLE category named "${intent.albumName}".
- Put ALL results in the category "${intent.albumName}"
- Do NOT create multiple categories
- Just score relevance for each result`;
      } else if (intent?.exactCategories && intent.exactCategories.length > 0) {
        // User specified EXACT category names - use them strictly
        categorizationInstructions = `
CRITICAL INSTRUCTION - MUST FOLLOW EXACTLY:
The user explicitly requested these EXACT categories: ${intent.exactCategories.map(c => `"${c}"`).join(', ')}

RULES (MUST FOLLOW):
1. You MUST use ONLY these exact category names - no variations, no additional categories
2. Every single result MUST be assigned to one of: ${intent.exactCategories.map(c => `"${c}"`).join(', ')}
3. Do NOT create any other categories
4. Do NOT use generic categories like "General Web" or "Other"
5. Analyze each result's content/sentiment to determine which category it belongs to:
${intent.exactCategories.includes('positive') || intent.exactCategories.includes('negative') ? 
   `   - "positive" = favorable opinions, praise, recommendations, success stories
   - "negative" = criticism, complaints, problems, failures, concerns` : ''}
${intent.exactCategories.includes('pros') || intent.exactCategories.includes('cons') ? 
   `   - "pros" = advantages, benefits, positive aspects
   - "cons" = disadvantages, drawbacks, negative aspects` : ''}
6. If a result is neutral, assign it to the category it LEANS towards
7. Every result MUST have a category from the list above - NO EXCEPTIONS
${intent.numAlbums ? `8. The user requested exactly ${intent.numAlbums} folders - use all of them` : ''}`;
      } else if (intent?.categoryHints && intent.categoryHints.length > 0) {
        // User provided category hints
        categorizationInstructions = `
The user suggested these categories: ${intent.categoryHints.join(', ')}
- Use these as your PRIMARY categories
- You may add 1-2 additional categories if results don't fit
- Prioritize the user's suggested categorization
${intent.numAlbums ? `- Try to create approximately ${intent.numAlbums} categories as the user requested` : ''}`;
      } else if (intent?.numAlbums) {
        // User specified number of albums
        categorizationInstructions = `
The user requested exactly ${intent.numAlbums} categories/albums.
- Create exactly ${intent.numAlbums} distinct categories
- Make category names specific and relevant to "${query}"
- Distribute results as evenly as possible across categories
- Each category should have a clear, distinct theme`;
      } else {
        // Auto-categorize - NO hardcoded limits
        categorizationInstructions = `
CATEGORIZATION RULES:
1. ANALYZE the user's query to understand their ACTUAL goal
2. Create AS MANY or AS FEW categories as makes sense for the sources found:
   - If all results are about one topic → use 1-2 categories
   - If results span multiple distinct topics → use more categories (up to 10+)
   - Base category count on CONTENT DIVERSITY, not arbitrary limits
   
3. Category names should be SPECIFIC to the query:
   - For product searches → category by product type, brand, or use case
   - For research → category by methodology, source type, or subtopic
   - For tutorials → category by skill level, approach, or tool
   
4. EVERY result must be categorized - no "Other" unless truly uncategorizable

5. If user mentioned specific groupings in their query, PRIORITIZE those`;
      }

      const prompt = `You are a senior research analyst providing COMPREHENSIVE analysis of search results for: "${query}"

Search Results:
${resultsText}

${categorizationInstructions}

SCORING (0-100):
- Direct relevance to "${query}" (most important)
- Source credibility and authority
- Content depth and usefulness
- Actionable information

YOUR ANALYSIS MUST BE:
1. **COMPREHENSIVE** - Cover ALL aspects found across sources
2. **DETAILED** - Include specific facts, numbers, and insights from each source
3. **UNCAPPED LENGTH** - Write as much as needed to fully cover the topic (minimum 500 words for summary)
4. **SOURCE-SPECIFIC** - Reference which sources contain which information
5. **ACTIONABLE** - Provide clear takeaways the user can act on

For each result, also provide:
- A detailed analysis of what unique value this source provides
- Key facts/insights extracted from the snippet
- Why this source is categorized where it is

Respond in JSON:
{
  "summary": "A COMPREHENSIVE, UNCAPPED summary that covers: 1) Overview of the topic based on all sources, 2) Key findings and facts organized by theme, 3) Notable insights or patterns across sources, 4) Recommendations or actionable takeaways. This should be a FULL analysis, NOT a brief overview. Write at least 500-1000 words covering everything found. Do NOT limit yourself.",
  "key_insights": [
    "Important finding 1 with specific details",
    "Important finding 2 with specific details",
    "Important finding 3 with specific details"
  ],
  "results": [
    {
      "index": 1,
      "category": "${intent?.singleAlbum && intent?.albumName ? intent.albumName : 'Category Name'}",
      "relevanceScore": 85,
      "detailed_analysis": "What makes this source valuable and what specific information it provides",
      "key_facts": ["Fact 1", "Fact 2", "Fact 3"]
    }
  ]
}`;

      const completion = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.4,
        max_tokens: 8000,  // Increased significantly for longer responses
        response_format: { type: 'json_object' },
      });

      const response = completion.choices[0]?.message?.content;
      if (!response) {
        throw new Error('No response from AI');
      }

      const analysis = JSON.parse(response);
      
      logger.debug(`[ResearchService] AI categorization: ${analysis.categories_explanation || 'No explanation'}`);

      // Track categories for color assignment
      const seenCategories = new Set<string>();
      const categoryColorMap = new Map<string, string>();

      // First pass: collect all unique categories and assign colors
      for (const r of analysis.results || []) {
        if (r.category && !categoryColorMap.has(r.category)) {
          const color = getCategoryColor(r.category, seenCategories);
          categoryColorMap.set(r.category, color);
          seenCategories.add(r.category);
        }
      }

      // Combine search results with analysis
      const results: ResearchResult[] = searchResults.map((sr, index) => {
        const analyzed = analysis.results?.find((r: any) => r.index === index + 1);
        const category = analyzed?.category || 'Other';
        const categoryColor = categoryColorMap.get(category) || getCategoryColor(category, seenCategories);
        
        // Add to category color map if not present
        if (!categoryColorMap.has(category)) {
          categoryColorMap.set(category, categoryColor);
          seenCategories.add(category);
        }
        
        const url = extractUrl(sr);
        const title = extractTitle(sr);
        const snippet = extractSnippet(sr);
        
        return {
          id: `result-${index}`,
          url,
          title,
          snippet,
          category,
          categoryColor,
          relevanceScore: analyzed?.relevanceScore || 50,
          readingTime: Math.ceil((snippet.length || 100) / 200),
          isRead: false,
          // Include extended analysis fields
          detailedAnalysis: analyzed?.detailed_analysis || analyzed?.detailedAnalysis || undefined,
          keyFacts: analyzed?.key_facts || analyzed?.keyFacts || undefined,
        };
      });

      // Sort by relevance
      results.sort((a, b) => b.relevanceScore - a.relevanceScore);

      logger.debug(`[ResearchService] Categorized ${results.length} results into ${seenCategories.size} categories: ${Array.from(seenCategories).join(', ')}`);
      logger.debug(`[ResearchService] Summary length: ${analysis.summary?.length || 0} chars, Key insights: ${analysis.key_insights?.length || 0}`);

      return {
        results,
        summary: analysis.summary || `Found ${results.length} results for "${query}"`,
        keyInsights: analysis.key_insights || analysis.keyInsights || undefined,
      };
    } catch (error: any) {
      logger.error(`[ResearchService] Analysis error:`, error.message);
      
      // Fallback: use user's preferred category name or source label
      const categoryName = intent?.albumName || 'Research';
      const results: ResearchResult[] = searchResults.map((sr, index) => ({
        id: `result-${index}`,
        url: extractUrl(sr),
        title: extractTitle(sr),
        snippet: extractSnippet(sr),
        category: sr._sourceLabel || categoryName,
        categoryColor: getCategoryColor(sr._sourceLabel || categoryName, new Set()),
        relevanceScore: 100 - (index * 5),
        readingTime: 3,
        isRead: false,
      }));

      return {
        results,
        summary: `Found ${results.length} results for "${query}"`,
      };
    }
  }

  /**
   * Generate enhanced key insights using actual page content
   * This provides much more accurate and specific insights
   */
  private async generateEnhancedInsights(
    query: string,
    results: ResearchResult[],
    contentMap: Map<string, string>,
    originalInsights: string[]
  ): Promise<string[]> {
    if (!this.openai || contentMap.size === 0) {
      return originalInsights;
    }

    // Build content context from fetched pages (limit to avoid token overflow)
    const contentEntries: string[] = [];
    let totalChars = 0;
    const maxChars = 25000; // ~6000 tokens

    for (const result of results) {
      const content = contentMap.get(result.url);
      if (content && content.length > 100) {
        // Truncate each source to ~2000 chars if needed
        const truncatedContent = content.length > 2500 
          ? content.substring(0, 2500) + '...'
          : content;
        
        if (totalChars + truncatedContent.length <= maxChars) {
          contentEntries.push(`SOURCE: ${result.title}\nURL: ${result.url}\nCONTENT:\n${truncatedContent}\n`);
          totalChars += truncatedContent.length;
        }
      }
    }

    if (contentEntries.length === 0) {
      return originalInsights;
    }

    logger.debug(`[ResearchService] Generating enhanced insights from ${contentEntries.length} sources (${totalChars} chars)`);

    try {
      const prompt = `Query: "${query}"

Sources analyzed: ${contentEntries.length}
Content:
${contentEntries.join('\n---\n')}

Extract 3-5 KEY INSIGHTS with these rules:
- Each insight MUST include a specific fact, number, quote, or detail from the content
- Each insight should mention which source it's from (in parentheses)
- No generic statements - only verifiable claims from the text above
- Format: "Insight text with specific detail (Source: title)"

Respond in JSON format with key "insights" containing an array of strings.`;

      const completion = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2, // Very low for factual extraction
        max_tokens: 1200, // Reduced for speed
        response_format: { type: 'json_object' },
      });

      const response = completion.choices[0]?.message?.content;
      if (response) {
        const parsed = JSON.parse(response);
        if (parsed.insights && Array.isArray(parsed.insights) && parsed.insights.length > 0) {
          return parsed.insights;
        }
      }
    } catch (error: any) {
      logger.warn(`[ResearchService] Enhanced insights generation failed: ${error.message}`);
    }

    return originalInsights;
  }

  /**
   * Generate an enhanced summary using actual page content
   * Optimized for speed and accuracy with structured extraction
   */
  private async generateEnhancedSummary(
    query: string,
    results: ResearchResult[],
    contentMap: Map<string, string>
  ): Promise<string> {
    if (!this.openai || contentMap.size === 0) {
      return '';
    }

    // Build content context - prioritize sources with more content
    const contentEntries: { title: string; url: string; content: string; length: number }[] = [];
    
    for (const result of results) {
      const content = contentMap.get(result.url);
      if (content && content.length > 200) {
        contentEntries.push({
          title: result.title,
          url: result.url,
          content: content,
          length: content.length
        });
      }
    }

    // Sort by content length (most content first) and take top sources
    contentEntries.sort((a, b) => b.length - a.length);
    
    // Build prompt with smart truncation - prioritize quality over quantity
    let totalChars = 0;
    const maxChars = 20000; // ~5000 tokens - faster processing
    const formattedEntries: string[] = [];
    
    for (const entry of contentEntries.slice(0, 8)) { // Max 8 sources for speed
      // Extract most relevant portion (first 2000 chars usually has key info)
      const truncatedContent = entry.content.length > 2000 
        ? entry.content.substring(0, 2000) + '...'
        : entry.content;
      
      if (totalChars + truncatedContent.length <= maxChars) {
        formattedEntries.push(`[${entry.title}]\n${truncatedContent}`);
        totalChars += truncatedContent.length;
      }
    }

    if (formattedEntries.length < 2) {
      return '';
    }

    logger.debug(`[ResearchService] Generating enhanced summary from ${formattedEntries.length} sources (${totalChars} chars)`);

    try {
      const prompt = `Research query: "${query}"

EXTRACTED WEB CONTENT:
${formattedEntries.join('\n\n---\n\n')}

Write a research summary based on the ACTUAL CONTENT above. Your response must:

1. DIRECTLY ANSWER "${query}" in the first paragraph
2. Include SPECIFIC facts, numbers, names, or quotes from the sources
3. Synthesize across sources - identify common themes and contradictions
4. Be organized by TOPIC, not by source
5. End with 2-3 actionable takeaways

Format: Plain text only, no markdown. 300-500 words.`;

      const completion = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.3, // Lower for more factual output
        max_tokens: 1800, // Reduced for speed
      });

      const response = completion.choices[0]?.message?.content;
      if (response && response.length > 100) {
        return response.trim();
      }
    } catch (error: any) {
      logger.warn(`[ResearchService] Enhanced summary generation failed: ${error.message}`);
    }

    return '';
  }

  /**
   * Streaming research - sends text chunks first, then sources
   * This provides a typewriter effect for better UX
   */
  async researchStreaming(query: string, requestId: string): Promise<void> {
    try {
      this.emit(`research:progress:${requestId}`, { stage: 'searching', percent: 5 });

      if (!SERPAPI_KEY) {
        this.emit(`research:error:${requestId}`, 'SERPAPI_API_KEY not configured');
        return;
      }

      // Step 1: Parse user intent and generate dynamic search configs
      this.emit(`research:progress:${requestId}`, { stage: 'parsing', percent: 10 });
      const parsedIntent = await this.parseUserIntent(query);
      
      // Step 2: Execute all search configurations (default 10 sources)
      this.emit(`research:progress:${requestId}`, { stage: 'searching', percent: 20 });
      const numResults = parsedIntent.numSources || 10;
      const searchResults = await this.executeSearches(parsedIntent.searchConfigs, numResults, parsedIntent.searchQuery);
      
      if (!searchResults || searchResults.length === 0) {
        this.emit(`research:error:${requestId}`, 'No search results found');
        return;
      }

      // PARALLEL CONTENT FETCHING - Start immediately, don't block AI analysis
      // This runs in the background while AI generates from snippets
      const urls = searchResults.map(r => r.link || r.url || r.website || '').filter(Boolean);
      const contentFetchPromise = this.fetchAllContentParallel(urls, 4000); // 4 second timeout for speed
      this.activeContentFetches.set(requestId, contentFetchPromise);
      logger.debug(`[ResearchService] Started parallel content fetch for ${urls.length} URLs`);

      // Step 3: Analyze (runs in parallel with content fetching)
      this.emit(`research:progress:${requestId}`, { stage: 'analyzing', percent: 40 });

      // Check if OpenAI is available for streaming
      if (!this.openai || !OPENAI_API_KEY) {
        // Fallback: non-streaming response
        const fallbackResponse = await this.analyzeResults(parsedIntent.searchQuery, searchResults, parsedIntent);
        this.emit(`research:summary:${requestId}`, fallbackResponse.summary);
        this.emit(`research:sources:${requestId}`, fallbackResponse.results);
        this.emit(`research:complete:${requestId}`, fallbackResponse);
        return;
      }

      // Build the prompt for streaming - include source labels for multi-source searches
      const resultsText = searchResults.map((r, i) => {
        const sourceLabel = r._sourceLabel ? `[${r._sourceLabel}] ` : '';
        const title = r.title || r.name || 'Untitled';
        const url = r.link || r.url || r.website || '';
        const snippet = r.snippet || r.description || r.address || 'No description';
        return `${i + 1}. ${sourceLabel}${title}\nURL: ${url}\nSnippet: ${snippet}`;
      }).join('\n\n');

      // Get unique source labels for context
      const sourceLabels = [...new Set(searchResults.map(r => r._sourceLabel).filter(Boolean))];
      const sourcesContext = sourceLabels.length > 1 
        ? `\n\nNOTE: Results are from multiple sources: ${sourceLabels.join(', ')}. Consider the source type when analyzing.`
        : '';

      // Build category instructions based on user intent
      let categoryInstructions = '';
      let categoryExample = 'Category Name';
      
      if (parsedIntent.singleAlbum && parsedIntent.albumName) {
        categoryInstructions = `
CRITICAL CATEGORIZATION RULE - MUST FOLLOW:
- Put EVERY SINGLE result in the category "${parsedIntent.albumName}"
- Do NOT create any other categories
- The ONLY category allowed is "${parsedIntent.albumName}"`;
        categoryExample = parsedIntent.albumName;
      } else if (parsedIntent.exactCategories && parsedIntent.exactCategories.length > 0) {
        categoryInstructions = `
CRITICAL CATEGORIZATION RULE - MUST FOLLOW EXACTLY:
- You MUST use ONLY these exact categories: ${parsedIntent.exactCategories.map(c => `"${c}"`).join(', ')}
- EVERY result MUST be assigned to one of these categories
- Do NOT create any other categories - only use: ${parsedIntent.exactCategories.join(', ')}
- Do NOT use "General Web", "Other", or any generic categories
- Analyze each result's content/sentiment to determine the correct category:
${parsedIntent.exactCategories.includes('positive') || parsedIntent.exactCategories.includes('negative') ? 
  `  • "positive" = favorable opinions, praise, success stories, recommendations
  • "negative" = criticism, complaints, problems, concerns, failures` : ''}
${parsedIntent.exactCategories.includes('pros') || parsedIntent.exactCategories.includes('cons') ? 
  `  • "pros" = advantages, benefits, positive aspects
  • "cons" = disadvantages, drawbacks, negative aspects` : ''}
- If a result seems neutral, assign to the category it LEANS towards`;
        categoryExample = parsedIntent.exactCategories[0];
      } else if (parsedIntent.numAlbums) {
        categoryInstructions = `
CATEGORIZATION RULE: Create exactly ${parsedIntent.numAlbums} distinct, meaningful categories`;
      }

      const streamingPrompt = `You are a senior research analyst providing COMPREHENSIVE analysis for: "${parsedIntent.searchQuery}"

Search Results (${searchResults.length} total):
${resultsText}${sourcesContext}

FIRST: Write a comprehensive, detailed summary of these search results. 

FORMATTING RULES (CRITICAL):
- Do NOT use asterisks (**) or markdown formatting
- Use plain text only
- For section headers, start lines with "KEY FINDINGS:" or "RECOMMENDATIONS:" etc. (no asterisks)
- Use numbered lists (1. 2. 3.) or bullet points (•) for lists
- Keep it clean and readable

Cover these topics:
1. Overview of the topic based on all sources
2. Key findings and facts organized by theme  
3. Notable insights or patterns across sources
4. Recommendations or actionable takeaways
${sourceLabels.length > 1 ? '5. Compare insights from different source types' : ''}

Write 400-800 words. Be thorough and specific.

THEN: After your summary, output a JSON block (wrapped in \`\`\`json ... \`\`\`) containing:
{
  "key_insights": ["insight 1", "insight 2", "insight 3"],
  "results": [
    {"index": 1, "category": "${categoryExample}", "relevanceScore": 85},
    {"index": 2, "category": "${categoryExample}", "relevanceScore": 80}
  ]
}
${categoryInstructions || 'Categories should be meaningful and specific to the query.'}
${parsedIntent.exactCategories ? `\nREMINDER: ONLY use categories from this list: ${parsedIntent.exactCategories.join(', ')}` : ''}
${sourceLabels.length > 1 && !parsedIntent.singleAlbum && !parsedIntent.exactCategories ? 'You may use source type as part of category names.' : ''}`;

      // Use streaming API
      this.emit(`research:progress:${requestId}`, { stage: 'generating', percent: 50 });
      
      const stream = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: streamingPrompt }],
        temperature: 0.4,
        max_tokens: 6000,
        stream: true,
      });

      let fullText = '';
      let summaryText = '';
      let jsonStarted = false;
      let jsonBuffer = '';
      let chunkCount = 0;

      for await (const chunk of stream) {
        const content = chunk.choices[0]?.delta?.content || '';
        if (!content) continue;
        
        fullText += content;
        chunkCount++;

        // Update progress periodically
        if (chunkCount % 20 === 0) {
          const progressPercent = Math.min(50 + Math.floor(chunkCount / 5), 90);
          this.emit(`research:progress:${requestId}`, { stage: 'generating', percent: progressPercent });
        }

        // Check if we've started JSON block
        if (fullText.includes('```json')) {
          if (!jsonStarted) {
            jsonStarted = true;
            // Extract any remaining summary before JSON
            const parts = fullText.split('```json');
            summaryText = parts[0].trim();
          }
          // Continue accumulating JSON
          const jsonMatch = fullText.match(/```json\s*([\s\S]*?)(?:```|$)/);
          if (jsonMatch) {
            jsonBuffer = jsonMatch[1];
          }
        } else {
          // Still in summary - emit chunk for streaming display
          this.emit(`research:chunk:${requestId}`, content);
          summaryText = fullText;
        }
      }

      this.emit(`research:progress:${requestId}`, { stage: 'processing', percent: 92 });

      // Parse the JSON block for categorization
      let analysis: any = { results: [], key_insights: [] };
      try {
        if (jsonBuffer.trim()) {
          // Clean up JSON - remove trailing incomplete parts
          let cleanJson = jsonBuffer.trim();
          if (!cleanJson.endsWith('}')) {
            // Try to find last complete JSON object
            const lastBrace = cleanJson.lastIndexOf('}');
            if (lastBrace > 0) {
              cleanJson = cleanJson.substring(0, lastBrace + 1);
            }
          }
          analysis = JSON.parse(cleanJson);
        }
      } catch (e) {
        logger.warn(`[ResearchService] JSON parse error, using fallback categorization`);
      }

      // Build final results with categories
      const seenCategories = new Set<string>();
      const categoryColorMap = new Map<string, string>();

      // First pass: assign colors
      for (const r of analysis.results || []) {
        if (r.category && !categoryColorMap.has(r.category)) {
          const color = getCategoryColor(r.category, seenCategories);
          categoryColorMap.set(r.category, color);
          seenCategories.add(r.category);
        }
      }

      // Build research results - handle different result formats from various engines
      const results: ResearchResult[] = searchResults.map((sr, index) => {
        const analyzed = analysis.results?.find((r: any) => r.index === index + 1);
        
        // Use source label as category fallback if available
        const sourceCategory = sr._sourceLabel || 'Research';
        const category = analyzed?.category || sourceCategory;
        let categoryColor = categoryColorMap.get(category);
        
        if (!categoryColor) {
          categoryColor = getCategoryColor(category, seenCategories);
          categoryColorMap.set(category, categoryColor);
          seenCategories.add(category);
        }
        
        // Extract URL - different engines use different field names
        const url = sr.link || sr.url || sr.website || sr.maps_url || sr.place_url || '';
        
        // Extract title - different engines use different field names
        const title = sr.title || sr.name || sr.place_name || 'Untitled';
        
        // Extract snippet/description - different engines use different field names
        const snippet = sr.snippet || sr.description || sr.address || sr.formatted_address || '';
        
        // Calculate reading time based on snippet length
        const readingTime = Math.ceil((snippet.length || 100) / 200);
        
        return {
          id: `result-${index}`,
          url,
          title,
          snippet,
          category,
          categoryColor,
          relevanceScore: analyzed?.relevanceScore || (100 - index * 3),
          readingTime,
          isRead: false,
        };
      });

      // Sort by relevance
      results.sort((a, b) => b.relevanceScore - a.relevanceScore);

      this.emit(`research:progress:${requestId}`, { stage: 'enhancing', percent: 95 });

      // Wait for content fetching to complete (should be done by now since it ran in parallel)
      let fetchedContent: Map<string, string> = new Map();
      try {
        const contentPromise = this.activeContentFetches.get(requestId);
        if (contentPromise) {
          fetchedContent = await contentPromise;
          logger.debug(`[ResearchService] Content fetch returned ${fetchedContent.size} pages`);
        }
      } catch (e) {
        logger.warn('[ResearchService] Content fetch failed, using snippet-based insights');
      }

      // Enhance BOTH summary AND insights with actual content if available
      let enhancedInsights = analysis.key_insights || [];
      let enhancedSummary = summaryText.replace(/```json[\s\S]*$/, '').trim();
      
      if (fetchedContent.size >= 2 && this.openai) { // Need at least 2 sources
        try {
          // Generate enhanced summary AND insights in parallel with timeout
          const enhancementTimeout = 8000; // 8 second max for enhancements
          const enhancementPromise = Promise.all([
            this.generateEnhancedSummary(parsedIntent.searchQuery, results, fetchedContent),
            this.generateEnhancedInsights(parsedIntent.searchQuery, results, fetchedContent, analysis.key_insights || [])
          ]);
          
          const timeoutPromise = new Promise<[string, string[]]>((resolve) => 
            setTimeout(() => resolve(['', []]), enhancementTimeout)
          );
          
          const [newSummary, newInsights] = await Promise.race([enhancementPromise, timeoutPromise]);
          
          if (newSummary && newSummary.length > 100) {
            enhancedSummary = newSummary;
            // Emit the enhanced summary to replace the streaming one
            this.emit(`research:enhanced-summary:${requestId}`, enhancedSummary);
            logger.debug(`[ResearchService] Generated enhanced summary from actual content (${enhancedSummary.length} chars)`);
          }
          
          if (newInsights && newInsights.length > 0) {
            enhancedInsights = newInsights;
            logger.debug(`[ResearchService] Generated ${enhancedInsights.length} enhanced insights from actual content`);
          }
        } catch (e) {
          logger.warn('[ResearchService] Enhanced content generation failed, using original');
        }
      }

      this.emit(`research:progress:${requestId}`, { stage: 'complete', percent: 100 });

      // Emit key insights (enhanced if content was available)
      if (enhancedInsights && Array.isArray(enhancedInsights)) {
        for (const insight of enhancedInsights) {
          this.emit(`research:insight:${requestId}`, insight);
        }
      }

      // Emit sources (after summary is complete)
      this.emit(`research:sources:${requestId}`, results);

      // Emit complete response with enhanced content
      const finalResponse: ResearchResponse = {
        results,
        summary: enhancedSummary,
        keyInsights: enhancedInsights,
      };

      this.emit(`research:complete:${requestId}`, finalResponse);

      // Clean up content fetch promise
      this.activeContentFetches.delete(requestId);

      logger.debug(`[ResearchService] Streaming complete. Summary: ${summaryText.length} chars, Sources: ${results.length}, ContentFetched: ${fetchedContent.size}`);

    } catch (error: any) {
      logger.error(`[ResearchService] Streaming error:`, error.message);
      this.emit(`research:error:${requestId}`, error.message || 'Research failed');
    }
  }

  /**
   * Streaming follow-up - handles contextual questions with chat history
   * Detects if question is unrelated and suggests new conversation
   */
  async followUpStreaming(
    requestId: string,
    originalQuery: string,
    chatHistory: ChatMessage[],
    followUpQuestion: string,
    currentResults: ResearchResult[]
  ): Promise<void> {
    try {
      if (!this.openai || !OPENAI_API_KEY) {
        this.emit(`followup:error:${requestId}`, 'OpenAI not configured');
        return;
      }

      this.emit(`followup:progress:${requestId}`, { stage: 'analyzing', percent: 10 });

      // First, analyze if the question is related to the original research
      const relevanceCheck = await this.checkQuestionRelevance(
        originalQuery, 
        chatHistory, 
        followUpQuestion
      );

      if (!relevanceCheck.isRelated) {
        // Question is unrelated - suggest new conversation
        this.emit(`followup:new_conversation:${requestId}`, {
          reason: relevanceCheck.reason,
          suggestedQuery: relevanceCheck.suggestedQuery,
        });
        return;
      }

      this.emit(`followup:progress:${requestId}`, { stage: 'generating', percent: 30 });

      // Build context from chat history and current results
      const resultsContext = currentResults.slice(0, 20).map((r, i) => 
        `${i + 1}. [${r.category}] ${r.title}\n   ${r.snippet?.substring(0, 150)}...`
      ).join('\n');

      const chatContext = chatHistory.slice(-6).map(m => 
        `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.substring(0, 500)}`
      ).join('\n\n');

      const followUpPrompt = `You are a helpful research assistant continuing a conversation about: "${originalQuery}"

CURRENT RESEARCH RESULTS (for context):
${resultsContext}

CONVERSATION HISTORY:
${chatContext}

USER'S NEW QUESTION: "${followUpQuestion}"

Provide a helpful, conversational response that:
1. Directly addresses the user's question
2. References relevant information from the research results when applicable
3. Is concise but thorough (100-300 words)
4. Offers to search for more specific information if needed

If the question asks for filtering or specific results, recommend which sources from the list are most relevant.`;

      // Stream the response
      const stream = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: followUpPrompt }],
        temperature: 0.7,
        max_tokens: 1500,
        stream: true,
      });

      let fullResponse = '';
      let chunkCount = 0;

      for await (const chunk of stream) {
        const content = chunk.choices[0]?.delta?.content || '';
        if (!content) continue;
        
        fullResponse += content;
        chunkCount++;
        
        // Emit chunk for streaming display
        this.emit(`followup:chunk:${requestId}`, content);
        
        // Update progress
        if (chunkCount % 10 === 0) {
          const progressPercent = Math.min(30 + Math.floor(chunkCount / 2), 90);
          this.emit(`followup:progress:${requestId}`, { stage: 'generating', percent: progressPercent });
        }
      }

      this.emit(`followup:progress:${requestId}`, { stage: 'complete', percent: 100 });

      // Check if the response suggests needing new search
      const needsNewSearch = this.detectNewSearchSuggestion(fullResponse, followUpQuestion);

      this.emit(`followup:complete:${requestId}`, {
        response: fullResponse,
        needsNewSearch,
        suggestedQuery: needsNewSearch ? this.extractSuggestedQuery(followUpQuestion) : undefined,
      });

    } catch (error: any) {
      logger.error(`[ResearchService] Follow-up error:`, error.message);
      this.emit(`followup:error:${requestId}`, error.message || 'Follow-up failed');
    }
  }

  /**
   * Check if a follow-up question is related to the original research
   */
  private async checkQuestionRelevance(
    originalQuery: string,
    chatHistory: ChatMessage[],
    followUpQuestion: string
  ): Promise<{ isRelated: boolean; reason?: string; suggestedQuery?: string }> {
    if (!this.openai) {
      return { isRelated: true }; // Default to related if no AI
    }

    try {
      const prompt = `Analyze if this follow-up question is related to the original research topic.

ORIGINAL RESEARCH QUERY: "${originalQuery}"

RECENT CONVERSATION:
${chatHistory.slice(-4).map(m => `${m.role}: ${m.content.substring(0, 200)}`).join('\n')}

NEW QUESTION: "${followUpQuestion}"

Respond with JSON:
{
  "isRelated": true/false,
  "confidence": 0-100,
  "reason": "Brief explanation if unrelated",
  "suggestedQuery": "If unrelated, suggest a new search query for their question"
}

A question IS related if it:
- Asks for clarification about the topic
- Wants to filter/sort existing results
- Asks follow-up questions about the same subject
- Wants to dive deeper into an aspect of the topic

A question is NOT related if it:
- Is about a completely different topic
- Has no connection to the original research
- Is a general question unrelated to the search`;

      const completion = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.1,
        max_tokens: 300,
        response_format: { type: 'json_object' },
      });

      const response = completion.choices[0]?.message?.content;
      if (response) {
        const parsed = JSON.parse(response);
        return {
          isRelated: parsed.isRelated && parsed.confidence > 40,
          reason: parsed.reason,
          suggestedQuery: parsed.suggestedQuery,
        };
      }
    } catch (error) {
      logger.warn('[ResearchService] Relevance check failed, assuming related');
    }

    return { isRelated: true };
  }

  /**
   * Detect if the AI response suggests needing a new search
   */
  private detectNewSearchSuggestion(response: string, question: string): boolean {
    const lower = response.toLowerCase();
    const newSearchPhrases = [
      'search for more',
      'new search',
      'separate research',
      'look up',
      'find more information',
      'conduct another search',
    ];
    return newSearchPhrases.some(phrase => lower.includes(phrase));
  }

  /**
   * Extract a suggested search query from a question
   */
  private extractSuggestedQuery(question: string): string {
    // Remove common question words and clean up
    return question
      .replace(/^(what|how|why|when|where|who|can you|could you|please|tell me about|find me|search for)/i, '')
      .replace(/\?/g, '')
      .trim();
  }

  /**
   * Clean up event listeners for a specific request
   */
  cleanupRequest(requestId: string): void {
    this.removeAllListeners(`research:chunk:${requestId}`);
    this.removeAllListeners(`research:insight:${requestId}`);
    this.removeAllListeners(`research:sources:${requestId}`);
    this.removeAllListeners(`research:progress:${requestId}`);
    this.removeAllListeners(`research:complete:${requestId}`);
    this.removeAllListeners(`research:error:${requestId}`);
    // Also cleanup follow-up listeners
    this.removeAllListeners(`followup:chunk:${requestId}`);
    this.removeAllListeners(`followup:progress:${requestId}`);
    this.removeAllListeners(`followup:complete:${requestId}`);
    this.removeAllListeners(`followup:error:${requestId}`);
    this.removeAllListeners(`followup:new_conversation:${requestId}`);
  }
}

// Singleton instance
let researchService: ResearchService | null = null;

export function getResearchService(): ResearchService {
  if (!researchService) {
    researchService = new ResearchService();
  }
  return researchService;
}

