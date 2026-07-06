/**
 * Multi-Source Search Service
 * 
 * Integrates with multiple search APIs:
 * - SerpAPI (Google, Google News, YouTube, etc.)
 * - Apify (Website scraping actors)
 * - X API (Twitter search)
 * - Reddit API (Reddit search)
 * 
 * Provides unified search interface with result normalization.
 */

import { logger } from '../config/logger.js';

// ============= Types =============

export interface SearchResult {
  id: string;
  url: string;
  title: string;
  snippet: string;
  source: 'serpapi-google' | 'serpapi-news' | 'serpapi-youtube' | 'serpapi-scholar' | 'apify' | 'twitter' | 'reddit';
  domain?: string;
  relevanceScore?: number;
  timestamp?: number;
  author?: string; // For social media
  upvotes?: number; // For Reddit
  thumbnail?: string;
  metadata?: Record<string, any>;
}

export interface SearchOptions {
  query: string;
  sources?: ('serpapi' | 'apify' | 'twitter' | 'reddit')[];
  limit?: number;
  engine?: 'google' | 'news' | 'youtube' | 'scholar'; // For SerpAPI
  apifyActor?: string; // For Apify
  location?: string; // For local searches
}

export interface SearchResponse {
  results: SearchResult[];
  totalResults: number;
  sourcesUsed: string[];
  errors?: Array<{ source: string; error: string }>;
}

// ============= Search Service =============

export class SearchService {
  private serpapiKey: string | null = null;
  private apifyKey: string | null = null;
  private twitterBearerToken: string | null = null;
  private redditClientId: string | null = null;
  private redditClientSecret: string | null = null;

  constructor() {
    this.serpapiKey = process.env.SERPAPI_API_KEY || null;
    this.apifyKey = process.env.APIFY_API_KEY || process.env.APIFY_API_TOKEN || null;
    this.twitterBearerToken = process.env.TWITTER_BEARER_TOKEN || null;
    this.redditClientId = process.env.REDDIT_CLIENT_ID || null;
    this.redditClientSecret = process.env.REDDIT_CLIENT_SECRET || null;

    if (this.serpapiKey) {
      logger.info('SerpAPI key loaded');
    } else {
      logger.warn('SerpAPI API key not set - Google search disabled');
    }

    if (this.apifyKey) {
      logger.info('Apify API key loaded');
    } else {
      logger.warn('Apify API key not set - Website scraping disabled');
    }

    if (this.twitterBearerToken) {
      logger.info('Twitter Bearer token loaded');
    } else {
      logger.warn('Twitter Bearer token not set - Twitter search disabled');
    }

    if (this.redditClientId && this.redditClientSecret) {
      logger.info('Reddit API credentials loaded');
    } else {
      logger.warn('Reddit API credentials not set - Reddit search disabled');
    }
  }

  /**
   * Perform multi-source search
   */
  async search(options: SearchOptions): Promise<SearchResponse> {
    const sources = options.sources || ['serpapi'];
    const limit = options.limit || 10;
    const errors: Array<{ source: string; error: string }> = [];
    const allResults: SearchResult[] = [];
    const sourcesUsed: string[] = [];

    // Execute searches in parallel
    const searchPromises: Promise<SearchResult[]>[] = [];

    if (sources.includes('serpapi')) {
      searchPromises.push(
        this.searchSerpAPI(options.query, options.engine || 'google', limit)
          .then(results => {
            sourcesUsed.push('serpapi');
            return results;
          })
          .catch(error => {
            errors.push({ source: 'serpapi', error: error.message });
            return [];
          })
      );
    }

    if (sources.includes('apify') && options.apifyActor) {
      searchPromises.push(
        this.searchApify(options.query, options.apifyActor, limit)
          .then(results => {
            sourcesUsed.push('apify');
            return results;
          })
          .catch(error => {
            errors.push({ source: 'apify', error: error.message });
            return [];
          })
      );
    }

    if (sources.includes('twitter')) {
      searchPromises.push(
        this.searchTwitter(options.query, limit)
          .then(results => {
            sourcesUsed.push('twitter');
            return results;
          })
          .catch(error => {
            errors.push({ source: 'twitter', error: error.message });
            return [];
          })
      );
    }

    if (sources.includes('reddit')) {
      searchPromises.push(
        this.searchReddit(options.query, limit)
          .then(results => {
            sourcesUsed.push('reddit');
            return results;
          })
          .catch(error => {
            errors.push({ source: 'reddit', error: error.message });
            return [];
          })
      );
    }

    // Wait for all searches to complete
    const resultsArrays = await Promise.all(searchPromises);
    for (const results of resultsArrays) {
      allResults.push(...results);
    }

    // Sort by relevance score (if available) or by source priority
    allResults.sort((a, b) => {
      const scoreA = a.relevanceScore || (a.source.startsWith('serpapi') ? 100 : 50);
      const scoreB = b.relevanceScore || (b.source.startsWith('serpapi') ? 100 : 50);
      return scoreB - scoreA;
    });

    // Limit results
    const limitedResults = allResults.slice(0, limit);

    return {
      results: limitedResults,
      totalResults: limitedResults.length,
      sourcesUsed,
      errors: errors.length > 0 ? errors : undefined,
    };
  }

  /**
   * Search using SerpAPI (Google, News, YouTube, Scholar)
   */
  private async searchSerpAPI(
    query: string,
    engine: 'google' | 'news' | 'youtube' | 'scholar' = 'google',
    limit: number = 10
  ): Promise<SearchResult[]> {
    if (!this.serpapiKey) {
      throw new Error('SerpAPI API key not configured');
    }

    const params = new URLSearchParams({
      engine,
      q: query,
      api_key: this.serpapiKey,
      num: String(Math.min(limit, 100)), // SerpAPI max is 100
    });

    const url = `https://serpapi.com/search.json?${params.toString()}`;

    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`SerpAPI error: ${response.status} ${response.statusText}`);
      }

      const data = await response.json() as Record<string, any>;

      if (data.error) {
        throw new Error(data.error);
      }

      // Extract results based on engine type
      const rawResults: any[] =
        data.organic_results ||
        data.news_results ||
        data.video_results ||
        data.shopping_results ||
        data.local_results ||
        [];

      const results: SearchResult[] = rawResults.slice(0, limit).map((result: any, index: number) => {
        const url = result.link || result.url || '';
        let domain: string | undefined;
        try {
          domain = new URL(url).hostname.replace('www.', '');
        } catch {
          // Invalid URL
        }

        return {
          id: `serpapi-${engine}-${index}`,
          url,
          title: result.title || '',
          snippet: result.snippet || result.description || '',
          source: `serpapi-${engine}` as any,
          domain,
          relevanceScore: 100 - index, // Higher score for earlier results
          timestamp: result.date ? new Date(result.date).getTime() : undefined,
          thumbnail: result.thumbnail,
          metadata: {
            position: result.position || index + 1,
            date: result.date,
          },
        };
      });

      return results;
    } catch (error: any) {
      logger.error({ error: error.message, query, engine }, 'SerpAPI search failed');
      throw error;
    }
  }

  /**
   * Search using Apify actors
   */
  private async searchApify(
    query: string,
    actorId: string,
    limit: number = 10
  ): Promise<SearchResult[]> {
    if (!this.apifyKey) {
      throw new Error('Apify API key not configured');
    }

    try {
      // Determine input based on actor
      let input: any = {};
      
      // Common actors and their input schemas
      if (actorId.includes('amazon')) {
        input = { searchKeywords: query, maxItems: limit };
      } else if (actorId.includes('linkedin')) {
        input = { searchQuery: query, limit };
      } else {
        // Generic input
        input = { query, limit };
      }

      // Start actor run
      const runResponse = await fetch(`https://api.apify.com/v2/acts/${actorId}/runs`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apifyKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ input }),
      });

      if (!runResponse.ok) {
        throw new Error(`Apify API error: ${runResponse.status}`);
      }

      const runData = await runResponse.json() as { data: { id: string; defaultDatasetId: string } };
      const runId = runData.data.id;

      // Poll for completion (max 60 seconds)
      const maxWaitTime = 60000;
      const pollInterval = 2000;
      const startTime = Date.now();
      let status = 'RUNNING';

      while ((status === 'RUNNING' || status === 'READY') && Date.now() - startTime < maxWaitTime) {
        await new Promise(resolve => setTimeout(resolve, pollInterval));

        const statusResponse = await fetch(`https://api.apify.com/v2/actor-runs/${runId}`, {
          headers: { Authorization: `Bearer ${this.apifyKey}` },
        });

        if (!statusResponse.ok) {
          throw new Error(`Apify status check failed: ${statusResponse.status}`);
        }

        const statusData = await statusResponse.json() as { data: { status: string } };
        status = statusData.data.status;

        if (status === 'SUCCEEDED') {
          break;
        }

        if (status === 'FAILED' || status === 'ABORTED') {
          throw new Error(`Apify run ${status.toLowerCase()}`);
        }
      }

      if (status !== 'SUCCEEDED') {
        throw new Error('Apify run timeout');
      }

      // Get results
      const resultsResponse = await fetch(
        `https://api.apify.com/v2/datasets/${runData.data.defaultDatasetId}/items`,
        {
          headers: { Authorization: `Bearer ${this.apifyKey}` },
        }
      );

      if (!resultsResponse.ok) {
        throw new Error(`Failed to fetch Apify results: ${resultsResponse.status}`);
      }

      const rawResults = await resultsResponse.json() as any[];

      // Normalize results (format varies by actor)
      const results: SearchResult[] = rawResults.slice(0, limit).map((result: any, index: number) => {
        const url = result.url || result.link || result.productUrl || '';
        let domain: string | undefined;
        try {
          domain = new URL(url).hostname.replace('www.', '');
        } catch {
          // Invalid URL
        }

        return {
          id: `apify-${runId}-${index}`,
          url,
          title: result.title || result.name || result.headline || '',
          snippet: result.description || result.summary || result.snippet || '',
          source: 'apify',
          domain,
          relevanceScore: 80 - index,
          metadata: result,
        };
      });

      return results;
    } catch (error: any) {
      logger.error({ error: error.message, query, actorId }, 'Apify search failed');
      throw error;
    }
  }

  /**
   * Search Twitter using X API v2
   */
  private async searchTwitter(query: string, limit: number = 10): Promise<SearchResult[]> {
    if (!this.twitterBearerToken) {
      throw new Error('Twitter Bearer token not configured');
    }

    try {
      const params = new URLSearchParams({
        query,
        max_results: String(Math.min(limit, 100)), // API max is 100
        'tweet.fields': 'created_at,author_id,public_metrics',
        expansions: 'author_id',
        'user.fields': 'username,name',
      });

      const url = `https://api.twitter.com/2/tweets/search/recent?${params.toString()}`;

      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${this.twitterBearerToken}`,
        },
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({})) as Record<string, any>;
        throw new Error(`Twitter API error: ${response.status} ${errorData.title || response.statusText}`);
      }

      const data = await response.json() as Record<string, any>;

      // Map user IDs to usernames
      const users = new Map<string, any>();
      if (data.includes?.users) {
        for (const user of data.includes.users) {
          users.set(user.id, user);
        }
      }

      const results: SearchResult[] = (data.data || []).slice(0, limit).map((tweet: any, index: number) => {
        const user = users.get(tweet.author_id);
        const username = user?.username || 'unknown';
        const url = `https://twitter.com/${username}/status/${tweet.id}`;

        return {
          id: `twitter-${tweet.id}`,
          url,
          title: `Tweet by @${username}`,
          snippet: tweet.text || '',
          source: 'twitter',
          domain: 'twitter.com',
          author: `@${username}`,
          relevanceScore: 70 - index,
          timestamp: tweet.created_at ? new Date(tweet.created_at).getTime() : undefined,
          metadata: {
            tweetId: tweet.id,
            authorId: tweet.author_id,
            metrics: tweet.public_metrics,
          },
        };
      });

      return results;
    } catch (error: any) {
      logger.error({ error: error.message, query }, 'Twitter search failed');
      throw error;
    }
  }

  /**
   * Search Reddit using Reddit API
   */
  private async searchReddit(query: string, limit: number = 10): Promise<SearchResult[]> {
    if (!this.redditClientId || !this.redditClientSecret) {
      throw new Error('Reddit API credentials not configured');
    }

    try {
      // Get access token (OAuth 2.0 client credentials)
      const tokenResponse = await fetch('https://www.reddit.com/api/v1/access_token', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${this.redditClientId}:${this.redditClientSecret}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'LockinBrowser/1.0',
        },
        body: 'grant_type=client_credentials',
      });

      if (!tokenResponse.ok) {
        throw new Error(`Reddit token error: ${tokenResponse.status}`);
      }

      const tokenData = await tokenResponse.json() as { access_token: string };
      const accessToken = tokenData.access_token;

      // Search Reddit
      const searchParams = new URLSearchParams({
        q: query,
        limit: String(Math.min(limit, 100)), // API max is 100
        sort: 'relevance',
        type: 'link',
      });

      const searchUrl = `https://oauth.reddit.com/search?${searchParams.toString()}`;

      const response = await fetch(searchUrl, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'User-Agent': 'LockinBrowser/1.0',
        },
      });

      if (!response.ok) {
        throw new Error(`Reddit API error: ${response.status}`);
      }

      const data = await response.json() as { data?: { children?: any[] } };

      const results: SearchResult[] = (data.data?.children || []).slice(0, limit).map((child: any, index: number) => {
        const post = child.data;
        const url = post.url.startsWith('/r/') ? `https://reddit.com${post.url}` : post.url;

        return {
          id: `reddit-${post.id}`,
          url,
          title: post.title || '',
          snippet: post.selftext || post.url || '',
          source: 'reddit',
          domain: 'reddit.com',
          author: `u/${post.author}`,
          upvotes: post.ups,
          relevanceScore: 60 - index,
          timestamp: post.created_utc ? post.created_utc * 1000 : undefined,
          metadata: {
            subreddit: post.subreddit,
            score: post.score,
            numComments: post.num_comments,
          },
        };
      });

      return results;
    } catch (error: any) {
      logger.error({ error: error.message, query }, 'Reddit search failed');
      throw error;
    }
  }
}


