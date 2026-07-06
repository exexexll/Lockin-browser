/**
 * Research Handler
 * 
 * Handles research operation messages and orchestrates multi-source searches.
 * Integrates with SearchService for SerpAPI, Apify, X API, and Reddit API.
 */

import { FastifyInstance } from 'fastify';
import { WebSocket } from 'ws';
import {
  WSMessage,
  ResearchStartMessage,
  ResearchProgressMessage,
  ResearchResultMessage,
  ResearchErrorMessage,
  createErrorMessage,
  createMessage,
} from '../protocol.js';
import { logger } from '../../config/logger.js';
import { SearchService, SearchOptions } from '../../services/search-service.js';
import { getOpenAIService } from '../../services/openai-service.js';
import { getScreenshotService } from '../../services/screenshot-service.js';

// ============= Research Handler =============

export class ResearchHandler {
  private searchService: SearchService;
  private activeResearch: Map<string, {
    requestId: string;
    query: string;
    mode: 'regular' | 'deep-research';
    startTime: number;
  }> = new Map();

  constructor(
    private _fastify: FastifyInstance,
    private userId: string,
    private _deviceId: string,
    private socket: WebSocket
  ) {
    this.searchService = new SearchService();
  }

  /**
   * Handle research messages
   */
  handleMessage(message: WSMessage): void {
    switch (message.type) {
      case 'research:start':
        this.handleResearchStart(message as ResearchStartMessage);
        break;

      default:
        logger.warn({ type: message.type }, 'Unknown research message type');
    }
  }

  /**
   * Handle research start request
   */
  private async handleResearchStart(message: ResearchStartMessage): Promise<void> {
    const { query, mode = 'regular', sources, requestId } = message.data || {};

    if (!query || !requestId) {
      this.sendErrorMessage(
        requestId || 'unknown',
        'INVALID_REQUEST',
        'Missing required fields: query and requestId are required'
      );
      return;
    }

    logger.info({ query, mode, requestId, userId: this.userId }, 'Research operation started');

    // Track active research
    this.activeResearch.set(requestId, {
      requestId,
      query,
      mode,
      startTime: Date.now(),
    });

    try {
      // Send initial progress
      this.sendProgress(requestId, 0, 'analyzing', 'Analyzing query and selecting sources...');

      // Determine sources to use - use LLM for deep research mode
      const searchSources = mode === 'deep-research' 
        ? await this.determineSourcesWithLLM(query)
        : this.determineSources(sources, query);

      // Send progress
      this.sendProgress(requestId, 20, 'searching', `Searching ${searchSources.join(', ')}...`);

      // Execute search
      const searchOptions: SearchOptions = {
        query,
        sources: searchSources as any,
        limit: mode === 'deep-research' ? 20 : 10,
      };

      const searchResponse = await this.searchService.search(searchOptions);

      // Send progress
      this.sendProgress(requestId, 70, 'processing', 'Processing and analyzing results...');

      // For deep research mode, use OpenAI to analyze and synthesize results
      let summary: string | undefined;
      if (mode === 'deep-research' && searchResponse.results.length > 0) {
        summary = await this.generateResearchSummary(query, searchResponse.results);
        this.sendProgress(requestId, 90, 'synthesizing', 'Generating research summary...');
      }

      // Send final results (include screenshots for deep research mode)
      await this.sendResults(
        requestId, 
        query, 
        searchResponse.results, 
        searchResponse.sourcesUsed, 
        summary,
        mode === 'deep-research' // Include screenshots for deep research
      );

      // Clean up
      this.activeResearch.delete(requestId);

      logger.info({ requestId, resultCount: searchResponse.results.length }, 'Research operation completed');
    } catch (error: any) {
      logger.error({ error: error.message, requestId }, 'Research operation failed');

      this.sendErrorMessage(
        requestId,
        'RESEARCH_FAILED',
        error.message || 'Research operation failed'
      );

      // Clean up
      this.activeResearch.delete(requestId);
    }
  }

  /**
   * Determine which sources to use for search using intelligent analysis
   */
  private async determineSourcesWithLLM(
    query: string
  ): Promise<Array<'serpapi' | 'apify' | 'twitter' | 'reddit'>> {
    const openaiService = getOpenAIService();

    if (!openaiService.isAvailable()) {
      logger.warn('OpenAI not available, falling back to heuristic source selection');
      return this.determineSourcesHeuristic(query);
    }

    try {
      const systemPrompt = `You are a search source selector. Given a user query, determine which search sources are most appropriate.

Available sources:
- serpapi: Google web search - best for general queries, factual information, articles, documentation
- twitter: X/Twitter - best for real-time news, trending topics, social discussions, public opinions on current events
- reddit: Reddit - best for community discussions, user reviews, niche topics, "what do people think" queries, recommendations
- apify: Web scraping - best for specific websites like Amazon products, LinkedIn profiles, e-commerce data

Rules:
1. Always include 'serpapi' as it provides comprehensive web results
2. Add 'reddit' for opinion-seeking, review, or recommendation queries
3. Add 'twitter' for current events, trending topics, or real-time information
4. Only add 'apify' for specific site data extraction needs

Respond with a JSON array of source names, e.g., ["serpapi", "reddit"]`;

      const completion = await openaiService.createChatCompletion({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `Query: "${query}"` },
        ],
        temperature: 0.3,
        max_tokens: 100,
      });

      if (completion.content) {
        // Extract JSON array from response
        const match = completion.content.match(/\[.*?\]/s);
        if (match) {
          const parsed = JSON.parse(match[0]) as string[];
          const validSources = parsed.filter(
            (s): s is 'serpapi' | 'apify' | 'twitter' | 'reddit' =>
              s === 'serpapi' || s === 'apify' || s === 'twitter' || s === 'reddit'
          );

          if (validSources.length > 0) {
            logger.info({ query, sources: validSources }, 'LLM-selected sources');
            return validSources;
          }
        }
      }
    } catch (error: any) {
      logger.warn({ error: error.message }, 'LLM source selection failed, using heuristics');
    }

    return this.determineSourcesHeuristic(query);
  }

  /**
   * Determine sources using keyword heuristics (fallback)
   */
  private determineSourcesHeuristic(
    query: string
  ): Array<'serpapi' | 'apify' | 'twitter' | 'reddit'> {
    const sources: Array<'serpapi' | 'apify' | 'twitter' | 'reddit'> = ['serpapi'];
    const queryLower = query.toLowerCase();

    // Reddit indicators
    const redditIndicators = [
      'reddit', 'subreddit', 'r/', 
      'user opinion', 'user review', 'user experience',
      'what do people think', 'recommendations',
      'best', 'worst', 'alternatives', 'vs',
      'should i', 'is it worth', 'pros and cons',
      'community', 'discussion', 'experiences with'
    ];
    if (redditIndicators.some(indicator => queryLower.includes(indicator))) {
      sources.push('reddit');
    }

    // Twitter/X indicators
    const twitterIndicators = [
      'twitter', 'tweet', 'x.com', '@',
      'trending', 'viral', 'breaking',
      'news today', 'latest news', 'current',
      'real-time', 'live', 'happening now',
      'social media', 'public reaction'
    ];
    if (twitterIndicators.some(indicator => queryLower.includes(indicator))) {
      sources.push('twitter');
    }

    // Apify indicators (specific site scraping)
    const apifyIndicators = [
      'amazon product', 'amazon review',
      'linkedin profile', 'linkedin company',
      'scrape', 'extract data from',
      'product listing', 'price comparison'
    ];
    if (apifyIndicators.some(indicator => queryLower.includes(indicator))) {
      sources.push('apify');
    }

    return sources;
  }

  /**
   * Determine which sources to use for search
   */
  private determineSources(
    requestedSources: string[] | undefined,
    query: string
  ): Array<'serpapi' | 'apify' | 'twitter' | 'reddit'> {
    // If sources are explicitly requested, use those
    if (requestedSources && requestedSources.length > 0) {
      const validSources = requestedSources.filter(
        s => s === 'serpapi' || s === 'apify' || s === 'twitter' || s === 'reddit'
      ) as Array<'serpapi' | 'apify' | 'twitter' | 'reddit'>;
      
      if (validSources.length > 0) {
        return validSources;
      }
    }

    // Use heuristic fallback for synchronous calls
    return this.determineSourcesHeuristic(query);
  }

  /**
   * Generate research summary using OpenAI (for deep research mode)
   */
  private async generateResearchSummary(
    query: string,
    results: Array<{ title: string; snippet: string; url: string; source: string }>
  ): Promise<string> {
    const openaiService = getOpenAIService();

    if (!openaiService.isAvailable()) {
      logger.warn('OpenAI service not available, skipping summary generation');
      return '';
    }

    try {
      // Prepare context from search results
      const resultsContext = results
        .slice(0, 10) // Use top 10 results
        .map((r, i) => `[${i + 1}] ${r.title}\n${r.snippet}\nSource: ${r.url}`)
        .join('\n\n');

      const systemPrompt = `You are a research assistant. Analyze the search results and provide a comprehensive summary that answers the user's query. Focus on key insights, main findings, and relevant information.`;

      const userPrompt = `Query: ${query}\n\nSearch Results:\n${resultsContext}\n\nPlease provide a comprehensive summary that answers the query based on these search results.`;

      const completion = await openaiService.createChatCompletion({
        model: 'gpt-4o-mini', // Use efficient model for summaries
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.7,
        max_tokens: 500,
      });

      return completion.content || '';
    } catch (error: any) {
      logger.error({ error: error.message }, 'Failed to generate research summary');
      return '';
    }
  }

  /**
   * Send progress message
   */
  private sendProgress(
    requestId: string,
    progress: number,
    stage: string,
    message?: string
  ): void {
    const progressMessage: ResearchProgressMessage = {
      type: 'research:progress',
      id: `progress-${Date.now()}`,
      timestamp: Date.now(),
      data: {
        requestId,
        progress: Math.min(Math.max(progress, 0), 100), // Clamp 0-100
        stage,
        message,
      },
    };

    this.sendMessage(progressMessage);
  }

  /**
   * Send research results with optional screenshots
   */
  private async sendResults(
    requestId: string,
    query: string,
    results: Array<{
      id: string;
      url: string;
      title: string;
      snippet: string;
      source: string;
      domain?: string;
      relevanceScore?: number;
    }>,
    sourcesUsed: string[],
    summary?: string,
    includeScreenshots: boolean = false
  ): Promise<void> {
    // Generate screenshots for top results if requested
    let resultsWithScreenshots = results.map(r => ({
      title: r.title,
      url: r.url,
      snippet: r.snippet,
      source: r.source,
      relevanceScore: r.relevanceScore,
      screenshotThumbnail: undefined as string | undefined,
    }));

    if (includeScreenshots) {
      try {
        const screenshotService = getScreenshotService();
        if (screenshotService.isReady()) {
          // Generate screenshots for top 5 results (async, non-blocking)
          const topResults = results.slice(0, 5);
          const screenshotPromises = topResults.map(async (result, index) => {
            try {
              const screenshot = await screenshotService.capture(result.url, {
                width: 800,
                height: 600,
                thumbnailWidth: 200,
                thumbnailHeight: 150,
                timeout: 15000,
                format: 'jpeg',
                quality: 60,
              });
              return { index, thumbnail: screenshot.thumbnail };
            } catch (err: any) {
              logger.debug({ url: result.url, error: err.message }, 'Screenshot capture failed');
              return { index, thumbnail: undefined };
            }
          });

          // Wait for all screenshots with timeout
          const screenshotResults = await Promise.allSettled(screenshotPromises);
          
          screenshotResults.forEach((settledResult) => {
            if (settledResult.status === 'fulfilled' && settledResult.value.thumbnail) {
              resultsWithScreenshots[settledResult.value.index].screenshotThumbnail = 
                `data:image/jpeg;base64,${settledResult.value.thumbnail}`;
            }
          });

          logger.debug({ count: screenshotResults.length }, 'Screenshots generated for research results');
        }
      } catch (err: any) {
        logger.warn({ error: err.message }, 'Screenshot service error');
      }
    }

    const resultMessage: ResearchResultMessage = {
      type: 'research:result',
      id: `result-${Date.now()}`,
      timestamp: Date.now(),
      data: {
        requestId,
        query,
        results: resultsWithScreenshots,
        summary,
        sources: sourcesUsed,
      },
    };

    this.sendMessage(resultMessage);
  }

  /**
   * Send error message
   */
  private sendErrorMessage(requestId: string, code: string, message: string): void {
    const errorMessage: ResearchErrorMessage = {
      type: 'research:error',
      id: `error-${Date.now()}`,
      timestamp: Date.now(),
      data: {
        requestId,
        error: {
          code,
          message,
        },
      },
    };

    this.sendMessage(errorMessage);
  }

  /**
   * Send message to socket
   */
  private sendMessage(message: WSMessage): void {
    if (this.socket.readyState === WebSocket.OPEN) {
      try {
        this.socket.send(JSON.stringify(message));
      } catch (error: any) {
        logger.error({ error: error.message }, 'Error sending research message');
      }
    } else {
      logger.warn('Cannot send research message: WebSocket not open');
    }
  }

  /**
   * Cancel active research operation
   */
  cancelResearch(requestId: string): void {
    if (this.activeResearch.has(requestId)) {
      this.activeResearch.delete(requestId);
      logger.info({ requestId }, 'Research operation cancelled');
    }
  }

  /**
   * Get active research operations
   */
  getActiveResearch(): string[] {
    return Array.from(this.activeResearch.keys());
  }
}


