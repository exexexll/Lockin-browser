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

export class ResearchService extends EventEmitter {
  private openai: OpenAI | null = null;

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

      // Step 2: Execute all search configurations
      const numResults = parsedIntent.numSources || 15;
      const searchResults = await this.executeSearches(parsedIntent.searchConfigs, numResults);
      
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
4. CRITICAL: Detect if user wants to organize results into a SINGLE folder/album with a specific name

ALBUM/FOLDER ORGANIZATION (VERY IMPORTANT):
- If user says "organize into one folder named X", "put in folder X", "save to album X", etc.:
  → Set singleAlbum: true AND albumName: "X"
- Phrases that indicate single folder: "one folder", "single album", "into folder", "named", "into one"
- Examples:
  - "find about dbx 707 on reddit and organize into one folder named dbx 707"
    → singleAlbum: true, albumName: "dbx 707"
  - "research React hooks and put everything in folder React Tutorials"
    → singleAlbum: true, albumName: "React Tutorials"

AVAILABLE SERPAPI ENGINES:
- "google" - General web search (DEFAULT, most reliable)
- "google_news" - News articles
- "google_scholar" - Academic papers
- "google_shopping" - Products
- "youtube" - Videos
- "yelp" - Business reviews (needs location in query)

LOCATION/PLACE SEARCHES (IMPORTANT):
- For places, attractions, restaurants, etc: use "google" with location in query
- Example: "top restaurants in Sydney" → engine: "google", query: "top restaurants Sydney Australia"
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
- "find what everyone says about dbx 707 on reddit and organize it into one folder named dbx 707"
  → searchQuery: "dbx 707 opinions reviews", albumName: "dbx 707", singleAlbum: true,
    searchConfigs: [{ engine: "google", query: "site:reddit.com dbx 707 opinions reviews", label: "Reddit" }]

- "find top 10 places to visit in Sydney with Google Maps links"
  → searchConfigs: [
      { engine: "google", query: "top 10 places to visit Sydney Australia", label: "Travel Sites" },
      { engine: "google", query: "best attractions Sydney site:google.com/maps", label: "Google Maps" }
    ]

- "find coffee shops in NYC on Yelp"
  → searchConfigs: [
      { engine: "yelp", query: "coffee shops New York City", label: "Yelp" }
    ]

- "find academic papers on transformers and organize into AI Research folder"
  → searchQuery: "transformers neural networks", albumName: "AI Research", singleAlbum: true,
    searchConfigs: [{ engine: "google_scholar", query: "transformer architecture neural networks", label: "Scholar" }]

Respond ONLY with JSON:
{
  "searchQuery": "optimized search query (no organization words)",
  "albumName": "user-specified folder/album name or null",
  "singleAlbum": true/false,
  "categoryHints": ["hint1", "hint2"] or null,
  "numAlbums": number or null,
  "numSources": number (max 100) or null,
  "exactCategories": ["exact", "category", "names"] or null,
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
          numSources: Math.min(parsed.numSources || 15, 100),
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
          // Yelp needs a location
          if (params.find_loc) cleanParams.find_loc = params.find_loc;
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
    totalResults: number = 15
  ): Promise<any[]> {
    // Cap at 100 results total
    const maxResults = Math.min(Math.max(totalResults, 5), 100);
    
    // Distribute results among search configs
    const resultsPerConfig = Math.ceil(maxResults / searchConfigs.length);
    
    const allResults: any[] = [];
    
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
    
    // Merge results, interleaving from different sources
    const maxLength = Math.max(...resultsArrays.map(arr => arr.length));
    for (let i = 0; i < maxLength && allResults.length < maxResults; i++) {
      for (const results of resultsArrays) {
        if (results[i] && allResults.length < maxResults) {
          allResults.push(results[i]);
        }
      }
    }
    
    return allResults;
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
CRITICAL: The user explicitly specified these EXACT categories: ${intent.exactCategories.map(c => `"${c}"`).join(', ')}
- You MUST use ONLY these exact category names
- Every result MUST be assigned to one of these categories
- Do NOT create additional categories
- Do NOT modify the category names
${intent.numAlbums ? `- The user requested exactly ${intent.numAlbums} folders - use exactly that many categories` : ''}`;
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
      
      // Step 2: Execute all search configurations
      this.emit(`research:progress:${requestId}`, { stage: 'searching', percent: 20 });
      const numResults = parsedIntent.numSources || 15;
      const searchResults = await this.executeSearches(parsedIntent.searchConfigs, numResults);
      
      if (!searchResults || searchResults.length === 0) {
        this.emit(`research:error:${requestId}`, 'No search results found');
        return;
      }

      // Step 3: Analyze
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
      if (parsedIntent.singleAlbum && parsedIntent.albumName) {
        categoryInstructions = `
IMPORTANT CATEGORIZATION RULE: The user wants ALL results in a SINGLE category named "${parsedIntent.albumName}".
- Put EVERY result in the category "${parsedIntent.albumName}"
- Do NOT create multiple categories`;
      } else if (parsedIntent.exactCategories && parsedIntent.exactCategories.length > 0) {
        categoryInstructions = `
CATEGORIZATION RULE: Use ONLY these exact categories: ${parsedIntent.exactCategories.map(c => `"${c}"`).join(', ')}`;
      } else if (parsedIntent.numAlbums) {
        categoryInstructions = `
CATEGORIZATION RULE: Create exactly ${parsedIntent.numAlbums} categories`;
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
    {"index": 1, "category": "${parsedIntent.singleAlbum && parsedIntent.albumName ? parsedIntent.albumName : 'Category Name'}", "relevanceScore": 85},
    {"index": 2, "category": "${parsedIntent.singleAlbum && parsedIntent.albumName ? parsedIntent.albumName : 'Category Name'}", "relevanceScore": 80}
  ]
}
${categoryInstructions || 'Categories should be meaningful and specific to the query.'}
${sourceLabels.length > 1 && !parsedIntent.singleAlbum ? 'You may use source type as part of category names.' : ''}`;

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

      this.emit(`research:progress:${requestId}`, { stage: 'complete', percent: 100 });

      // Emit key insights
      if (analysis.key_insights && Array.isArray(analysis.key_insights)) {
        for (const insight of analysis.key_insights) {
          this.emit(`research:insight:${requestId}`, insight);
        }
      }

      // Emit sources (after summary is complete)
      this.emit(`research:sources:${requestId}`, results);

      // Emit complete response
      const finalResponse: ResearchResponse = {
        results,
        summary: summaryText.replace(/```json[\s\S]*$/, '').trim(),
        keyInsights: analysis.key_insights || [],
      };

      this.emit(`research:complete:${requestId}`, finalResponse);

      logger.debug(`[ResearchService] Streaming complete. Summary: ${summaryText.length} chars, Sources: ${results.length}`);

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

