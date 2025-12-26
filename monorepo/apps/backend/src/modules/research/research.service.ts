import type { FastifyInstance, FastifyReply } from 'fastify';
import { eq, and, desc, isNull } from 'drizzle-orm';
import { getDatabase } from '../../config/database.js';
import { researchWorkspaces, researchResults } from '../../database/schema.js';
import { nanoid } from 'nanoid';
import { nowISO } from '@lockin/shared';
import { env } from '../../config/env.js';
import type { ResearchWorkspace, ResearchResult, ResearchDelivery, PreparedTab, ResearchCategory } from '@lockin/shared';

interface Attachment {
  type: 'image' | 'document';
  name: string;
  mimeType?: string;
  data?: string; // Base64 encoded data
  url?: string;  // Or URL to file
}

interface FetchedContent {
  url: string;
  title: string;
  content: string;
  success: boolean;
}

interface CreateResearchOptions {
  userId: string;
  deviceId: string;
  query: string;
  maxResults: number;
  targetDeviceIds?: string[];
  preferredSources?: string[];
  attachments?: Attachment[];
  conversationContext?: string;
}

export class ResearchService {
  private fastify: FastifyInstance;
  private activeResearch: Map<string, boolean> = new Map();

  constructor(fastify: FastifyInstance) {
    this.fastify = fastify;
  }

  async createResearch(options: CreateResearchOptions): Promise<ResearchWorkspace> {
    const db = getDatabase();
    const workspaceId = nanoid();
    const now = nowISO();

    // Create workspace
    await db.insert(researchWorkspaces).values({
      id: workspaceId,
      user_id: options.userId,
      query: options.query,
      status: 'pending',
      progress: 0,
      started_at: now,
      source_device_id: options.deviceId,
      target_device_ids: options.targetDeviceIds || [options.deviceId],
      created_at: now,
      updated_at: now,
    });

    // Get the created workspace
    const workspace = await db.query.researchWorkspaces.findFirst({
      where: eq(researchWorkspaces.id, workspaceId),
    });

    if (!workspace) {
      throw new Error('Failed to create workspace');
    }

    // Start async research process
    this.processResearch(workspaceId, options.query, options.maxResults, options.attachments, options.conversationContext).catch(error => {
      this.fastify.log.error({ error, workspaceId }, 'Research processing failed');
    });

    return this.mapWorkspace(workspace);
  }

  async getWorkspaces(userId: string, limit: number): Promise<ResearchWorkspace[]> {
    const db = getDatabase();
    
    const workspaces = await db.query.researchWorkspaces.findMany({
      where: and(
        eq(researchWorkspaces.user_id, userId),
        isNull(researchWorkspaces.deleted_at),
      ),
      orderBy: [desc(researchWorkspaces.created_at)],
      limit,
    });

    return workspaces.map((w: typeof researchWorkspaces.$inferSelect) => this.mapWorkspace(w));
  }

  async getWorkspace(userId: string, workspaceId: string): Promise<ResearchWorkspace | null> {
    const db = getDatabase();
    
    const workspace = await db.query.researchWorkspaces.findFirst({
      where: and(
        eq(researchWorkspaces.id, workspaceId),
        eq(researchWorkspaces.user_id, userId),
      ),
    });

    return workspace ? this.mapWorkspace(workspace) : null;
  }

  async getResults(userId: string, workspaceId: string): Promise<ResearchResult[]> {
    const db = getDatabase();
    
    // Verify workspace belongs to user
    const workspace = await db.query.researchWorkspaces.findFirst({
      where: and(
        eq(researchWorkspaces.id, workspaceId),
        eq(researchWorkspaces.user_id, userId),
      ),
    });

    if (!workspace) {
      throw new Error('Workspace not found');
    }

    const results = await db.query.researchResults.findMany({
      where: eq(researchResults.workspace_id, workspaceId),
      orderBy: [desc(researchResults.final_score)],
    });

    return results.map((r: typeof researchResults.$inferSelect) => ({
      id: r.id,
      workspace_id: r.workspace_id,
      url: r.url,
      title: r.title,
      snippet: r.snippet,
      full_content: r.full_content,
      source: r.source,
      source_position: r.source_position,
      relevance_score: r.relevance_score,
      quality_score: r.quality_score,
      freshness_score: r.freshness_score,
      final_score: r.final_score,
      category: r.category,
      subcategory: r.subcategory,
      favicon: r.favicon,
      og_image: r.og_image,
      published_at: r.published_at,
      author: r.author,
      domain: r.domain,
      word_count: r.word_count,
      reading_time_minutes: r.reading_time_minutes,
      is_kept: Boolean(r.is_kept),
      rejection_reason: r.rejection_reason,
      created_at: r.created_at,
    }));
  }

  // Get results in internal format for streaming
  async getResultsForStreaming(userId: string, workspaceId: string): Promise<RankedResult[]> {
    const db = getDatabase();
    
    const workspace = await db.query.researchWorkspaces.findFirst({
      where: and(
        eq(researchWorkspaces.id, workspaceId),
        eq(researchWorkspaces.user_id, userId),
      ),
    });

    if (!workspace) {
      throw new Error('Workspace not found');
    }

    const results = await db.query.researchResults.findMany({
      where: eq(researchResults.workspace_id, workspaceId),
      orderBy: [desc(researchResults.final_score)],
    });

    return results.map((r: typeof researchResults.$inferSelect) => ({
      url: r.url,
      title: r.title,
      snippet: r.snippet || '',
      source: r.source || 'unknown',
      source_position: r.source_position || 0,
      relevance_score: r.relevance_score || 0,
      quality_score: r.quality_score || 0,
      freshness_score: r.freshness_score || 0,
      final_score: r.final_score || 0,
      category: r.category || 'Article',
    }));
  }

  async getDelivery(userId: string, workspaceId: string): Promise<ResearchDelivery | null> {
    const db = getDatabase();
    
    const workspace = await db.query.researchWorkspaces.findFirst({
      where: and(
        eq(researchWorkspaces.id, workspaceId),
        eq(researchWorkspaces.user_id, userId),
      ),
    });

    if (!workspace || (workspace.status !== 'ready' && workspace.status !== 'delivered')) {
      return null;
    }

    const results = await this.getResults(userId, workspaceId);
    const keptResults = results.filter(r => r.is_kept);

    const preparedTabs: PreparedTab[] = keptResults.map((r, index) => ({
      url: r.url,
      title: r.title,
      favicon: r.favicon || undefined,
      category: r.category,
      relevance_score: r.relevance_score,
      reading_time_minutes: r.reading_time_minutes || undefined,
      suggested_reading_order: index + 1,
    }));

    const categories = this.parseJSONArray<ResearchCategory>(workspace.categories as string | null) || [];
    const totalReadingTime = preparedTabs.reduce((sum, t) => sum + (t.reading_time_minutes || 3), 0);

    return {
      workspace_id: workspaceId,
      ai_summary: workspace.ai_summary || '',
      categories,
      prepared_tabs: preparedTabs,
      total_sources_searched: workspace.total_sources_searched || 0,
      total_results_found: workspace.total_results_found || 0,
      total_results_kept: workspace.total_results_kept || 0,
      estimated_reading_time_minutes: totalReadingTime,
    };
  }

  async cancelResearch(userId: string, workspaceId: string): Promise<void> {
    const db = getDatabase();
    
    // Stop processing
    this.activeResearch.set(workspaceId, false);

    await db.update(researchWorkspaces)
      .set({
        status: 'failed',
        error_message: 'Cancelled by user',
        updated_at: nowISO(),
      })
      .where(and(
        eq(researchWorkspaces.id, workspaceId),
        eq(researchWorkspaces.user_id, userId),
      ));
  }

  // Private methods

  private async processResearch(
    workspaceId: string, 
    query: string, 
    maxResults: number,
    attachments?: Attachment[],
    conversationContext?: string
  ): Promise<void> {
    const db = getDatabase();
    this.activeResearch.set(workspaceId, true);

    // Log incoming request details
    this.fastify.log.info({
      workspaceId,
      query: query.slice(0, 100),
      attachmentCount: attachments?.length || 0,
      attachmentDetails: attachments?.map(a => ({ 
        type: a.type, 
        name: a.name, 
        hasData: !!a.data,
        dataLength: a.data?.length || 0
      })),
      hasContext: !!conversationContext,
    }, 'Processing research request');

    try {
      // Step 1: Understanding query (and analyzing attachments if present)
      await this.updateStatus(workspaceId, attachments?.length ? 'analyzing_attachments' : 'understanding_query', 10);
      if (!this.activeResearch.get(workspaceId)) return;

      // Analyze images/documents with GPT-4 Vision if attachments present
      let attachmentAnalysis = '';
      if (attachments && attachments.length > 0) {
        this.fastify.log.info({ attachmentCount: attachments.length }, 'Starting attachment analysis');
        attachmentAnalysis = await this.analyzeAttachments(attachments, query);
        this.fastify.log.info({ analysisLength: attachmentAnalysis.length }, 'Attachment analysis completed');
      }

      const refinedQuery = await this.refineQuery(query, attachments);
      await db.update(researchWorkspaces)
        .set({ refined_query: refinedQuery })
        .where(eq(researchWorkspaces.id, workspaceId));

      // Step 2: Searching
      await this.updateStatus(workspaceId, 'searching', 25);
      if (!this.activeResearch.get(workspaceId)) return;

      // Include attachment analysis in search query if available
      const searchQuery = attachmentAnalysis 
        ? `${refinedQuery || query} ${attachmentAnalysis.slice(0, 200)}`
        : (refinedQuery || query);
      
      const searchResults = await this.searchWeb(searchQuery, maxResults);
      
      await db.update(researchWorkspaces)
        .set({
          total_sources_searched: 3, // Google, Bing, etc.
          total_results_found: searchResults.length,
        })
        .where(eq(researchWorkspaces.id, workspaceId));

      // Step 3: Analyzing
      await this.updateStatus(workspaceId, 'analyzing', 50);
      if (!this.activeResearch.get(workspaceId)) return;

      const analyzedResults = await this.analyzeResults(query, searchResults);

      // Step 4: Ranking
      await this.updateStatus(workspaceId, 'ranking', 70);
      if (!this.activeResearch.get(workspaceId)) return;

      const rankedResults = this.rankResults(analyzedResults);

      // Save results
      for (const result of rankedResults) {
        await db.insert(researchResults).values({
          id: nanoid(),
          workspace_id: workspaceId,
          url: result.url,
          title: result.title,
          snippet: result.snippet,
          source: result.source,
          source_position: result.source_position,
          relevance_score: result.relevance_score,
          quality_score: result.quality_score,
          freshness_score: result.freshness_score,
          final_score: result.final_score,
          category: result.category,
          domain: this.extractDomain(result.url),
          is_kept: result.final_score > 0.3 ? 1 : 0,
          created_at: nowISO(),
        });
      }

      // Step 5: Preparing tabs and generating comprehensive summary
      await this.updateStatus(workspaceId, 'preparing_tabs', 85);
      if (!this.activeResearch.get(workspaceId)) return;

      // Keep results with score > 0.2 (lowered from 0.3 to include more results)
      const keptResults = rankedResults.filter(r => r.final_score > 0.2);
      const categories = this.categorizeResults(keptResults);
      
      // Generate comprehensive, cited summary including attachment analysis
      const summary = await this.generateSummary(query, keptResults, attachments, conversationContext);

      // Step 6: Complete
      await db.update(researchWorkspaces)
        .set({
          status: 'ready',
          progress: 100,
          total_results_kept: keptResults.length,
          ai_summary: summary,
          categories: JSON.stringify(categories),
          completed_at: nowISO(),
          updated_at: nowISO(),
        })
        .where(eq(researchWorkspaces.id, workspaceId));

      this.fastify.log.info({ workspaceId, resultsKept: keptResults.length }, 'Research completed');

    } catch (error: any) {
      this.fastify.log.error({ error, workspaceId }, 'Research failed');
      
      await db.update(researchWorkspaces)
        .set({
          status: 'failed',
          error_message: error.message || 'Unknown error',
          updated_at: nowISO(),
        })
        .where(eq(researchWorkspaces.id, workspaceId));
    } finally {
      this.activeResearch.delete(workspaceId);
    }
  }

  // Analyze attachments (images/documents) using GPT-4 Vision
  private async analyzeAttachments(attachments: Attachment[], userQuery: string): Promise<string> {
    this.fastify.log.info({ 
      attachmentCount: attachments.length, 
      hasOpenAIKey: !!env.OPENAI_API_KEY,
      attachmentTypes: attachments.map(a => ({ type: a.type, name: a.name, hasData: !!a.data }))
    }, 'Analyzing attachments with GPT-4 Vision');

    if (!env.OPENAI_API_KEY || attachments.length === 0) {
      this.fastify.log.warn('Skipping attachment analysis: no key or no attachments');
      return '';
    }

    try {
      const messages: Array<{role: string; content: any}> = [
        {
          role: 'system',
          content: `You are an expert at analyzing images and documents. Today's date is ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}. Extract key information, text, data, and insights from the provided files. Be thorough and detailed. Focus on information relevant to the user's query. Note any dates visible in the documents and whether they are recent or potentially outdated.`,
        },
      ];

      // Build content with images
      const content: any[] = [
        { type: 'text', text: `User's research query: "${userQuery}"\n\nPlease analyze the following attached files and extract all relevant information:` },
      ];

      for (const attachment of attachments) {
        if (attachment.type === 'image' && attachment.data) {
          content.push({
            type: 'image_url',
            image_url: {
              url: attachment.data.startsWith('data:') ? attachment.data : `data:${attachment.mimeType || 'image/jpeg'};base64,${attachment.data}`,
              detail: 'high',
            },
          });
          content.push({ type: 'text', text: `[Image: ${attachment.name}]` });
        } else if (attachment.type === 'document' && attachment.data) {
          content.push({ type: 'text', text: `\n--- Document: ${attachment.name} ---\n${attachment.data}\n--- End of ${attachment.name} ---\n` });
        }
      }

      messages.push({ role: 'user', content });

      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o', // Use GPT-4o for vision capabilities
          messages,
          temperature: 0.3,
        }),
      });

      const data = await response.json() as { choices?: Array<{ message?: { content?: string } }>, error?: { message?: string } };
      
      if (data.error) {
        this.fastify.log.error({ error: data.error }, 'OpenAI Vision API error');
        return '';
      }
      
      const result = data.choices?.[0]?.message?.content?.trim() || '';
      this.fastify.log.info({ resultLength: result.length }, 'Vision analysis completed');
      return result;
    } catch (error: any) {
      this.fastify.log.error({ error: error.message, stack: error.stack }, 'Failed to analyze attachments');
      return '';
    }
  }

  private async updateStatus(workspaceId: string, status: string, progress: number): Promise<void> {
    const db = getDatabase();
    await db.update(researchWorkspaces)
      .set({ status: status as any, progress, updated_at: nowISO() })
      .where(eq(researchWorkspaces.id, workspaceId));
  }

  private async refineQuery(query: string, attachments?: Attachment[]): Promise<string | null> {
    if (!env.OPENAI_API_KEY) {
      return null;
    }

    try {
      // Build context from attachments if present
      let attachmentContext = '';
      if (attachments && attachments.length > 0) {
        attachmentContext = `\n\nUser has also attached: ${attachments.map(a => `${a.name} (${a.type})`).join(', ')}. Consider what they might want to learn about these files.`;
      }

      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            {
              role: 'system',
              content: `You are a search query optimizer. Today is ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}. Given a user query, return an optimized search query that will find the most relevant results. Only add the current year (${new Date().getFullYear()}) or "latest" if the topic is clearly time-sensitive (current prices, recent news, latest versions). For evergreen topics (how-to, concepts, history), do not add date qualifiers. Return only the optimized query, nothing else.`,
            },
            { role: 'user', content: query + attachmentContext },
          ],
          temperature: 0.3,
        }),
      });

      const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      return data.choices?.[0]?.message?.content?.trim() || null;
    } catch {
      return null;
    }
  }

  private async searchWeb(query: string, maxResults: number): Promise<SearchResult[]> {
    const results: SearchResult[] = [];

    // Use SerpAPI if available
    if (env.SERPAPI_KEY) {
      this.fastify.log.info({ query, hasKey: true }, 'Searching with SerpAPI...');
      try {
        const serpResults = await this.searchWithSerpAPI(query, maxResults);
        this.fastify.log.info({ resultsCount: serpResults.length }, 'SerpAPI returned results');
        results.push(...serpResults);
      } catch (error: any) {
        this.fastify.log.error({ error: error.message, stack: error.stack }, 'SerpAPI search failed');
      }
    } else {
      this.fastify.log.warn('No SERPAPI_KEY configured, using mock results');
    }

    // If no results or no API key, return mock results for demo
    if (results.length === 0) {
      this.fastify.log.info('Using mock results (SerpAPI returned none or failed)');
      results.push(...this.getMockResults(query, maxResults));
    }

    return results;
  }

  private async searchWithSerpAPI(query: string, maxResults: number): Promise<SearchResult[]> {
    const params = new URLSearchParams({
      api_key: env.SERPAPI_KEY,
      q: query,
      num: String(Math.min(maxResults, 100)),
      engine: 'google',
    });

    const response = await fetch(`https://serpapi.com/search?${params}`);
    const data = await response.json() as { organic_results?: Array<{ link: string; title: string; snippet?: string }> };

    if (!data.organic_results) {
      return [];
    }

    return data.organic_results.map((r, index: number) => ({
      url: r.link,
      title: r.title,
      snippet: r.snippet || '',
      source: 'google',
      source_position: index + 1,
    }));
  }

  private getMockResults(query: string, maxResults: number): SearchResult[] {
    // Generate helpful mock results when no API key is available
    // Common informative sources based on query type
    const mockSources = [
      {
        domain: 'wikipedia.org',
        path: `/wiki/${encodeURIComponent(query.replace(/\s+/g, '_'))}`,
        titlePrefix: '',
        titleSuffix: ' - Wikipedia',
        snippetTemplate: `${query} is a topic of interest. This Wikipedia article provides comprehensive information about ${query}, including background, details, and related topics.`,
      },
      {
        domain: 'google.com',
        path: `/search?q=${encodeURIComponent(query)}`,
        titlePrefix: '',
        titleSuffix: ' - Google Search',
        snippetTemplate: `Search results for "${query}" - Find the latest information, news, and resources about ${query}.`,
      },
      {
        domain: 'reddit.com',
        path: `/search/?q=${encodeURIComponent(query)}`,
        titlePrefix: '',
        titleSuffix: ' - Reddit',
        snippetTemplate: `Community discussions and posts about ${query}. Join the conversation and discover what people are saying about ${query}.`,
      },
      {
        domain: 'youtube.com',
        path: `/results?search_query=${encodeURIComponent(query)}`,
        titlePrefix: '',
        titleSuffix: ' - YouTube Videos',
        snippetTemplate: `Watch videos about ${query}. Find tutorials, explanations, and content related to ${query}.`,
      },
      {
        domain: 'stackoverflow.com',
        path: `/search?q=${encodeURIComponent(query)}`,
        titlePrefix: 'Questions about ',
        titleSuffix: ' - Stack Overflow',
        snippetTemplate: `Find answers to questions about ${query}. Browse expert solutions and community discussions.`,
      },
      {
        domain: 'medium.com',
        path: `/search?q=${encodeURIComponent(query)}`,
        titlePrefix: 'Articles about ',
        titleSuffix: ' - Medium',
        snippetTemplate: `Read insightful articles about ${query}. Discover expert perspectives and detailed guides.`,
      },
      {
        domain: 'github.com',
        path: `/search?q=${encodeURIComponent(query)}`,
        titlePrefix: '',
        titleSuffix: ' - GitHub Repositories',
        snippetTemplate: `Explore open source projects and code related to ${query}. Find repositories, tools, and libraries.`,
      },
      {
        domain: 'news.google.com',
        path: `/search?q=${encodeURIComponent(query)}`,
        titlePrefix: 'Latest news: ',
        titleSuffix: ' - Google News',
        snippetTemplate: `Stay updated with the latest news about ${query}. Breaking stories and recent developments.`,
      },
      {
        domain: 'twitter.com',
        path: `/search?q=${encodeURIComponent(query)}`,
        titlePrefix: '',
        titleSuffix: ' - Twitter/X',
        snippetTemplate: `See what people are saying about ${query} on Twitter/X. Real-time updates and discussions.`,
      },
    ];

    return mockSources.slice(0, maxResults).map((source, index) => ({
      url: `https://${source.domain}${source.path}`,
      title: `${source.titlePrefix}${query}${source.titleSuffix}`,
      snippet: source.snippetTemplate,
      source: 'suggested',
      source_position: index + 1,
    }));
  }

  private async analyzeResults(query: string, results: SearchResult[]): Promise<AnalyzedResult[]> {
    return results.map(r => ({
      ...r,
      relevance_score: this.calculateRelevanceScore(query, r),
      quality_score: this.calculateQualityScore(r),
      freshness_score: 0.7, // Would need actual dates
      category: this.categorizeResult(r),
    }));
  }

  private calculateRelevanceScore(query: string, result: SearchResult): number {
    const queryTerms = query.toLowerCase().split(/\s+/).filter(t => t.length > 2);
    const titleLower = result.title.toLowerCase();
    const snippetLower = result.snippet.toLowerCase();
    const urlLower = result.url.toLowerCase();

    let score = 0.3; // Base score to ensure results aren't filtered out
    
    for (const term of queryTerms) {
      if (titleLower.includes(term)) score += 0.15;
      if (snippetLower.includes(term)) score += 0.1;
      if (urlLower.includes(term)) score += 0.05;
    }

    // Position bonus
    score += Math.max(0, (10 - result.source_position) * 0.03);
    
    // Source type bonus
    if (result.source === 'google' || result.source === 'serpapi') score += 0.2;
    else if (result.source === 'suggested') score += 0.1; // Suggested results still useful

    return Math.min(1, score);
  }

  private calculateQualityScore(result: SearchResult): number {
    const domain = this.extractDomain(result.url);
    
    // Quality domains
    const highQuality = ['wikipedia.org', 'github.com', 'stackoverflow.com', 'developer.mozilla.org', 'google.com', 'youtube.com'];
    const mediumQuality = ['medium.com', 'dev.to', 'css-tricks.com', 'smashingmagazine.com', 'reddit.com', 'twitter.com', 'news.google.com'];

    if (highQuality.some(d => domain.includes(d))) return 0.85;
    if (mediumQuality.some(d => domain.includes(d))) return 0.7;
    
    return 0.5;
  }

  private categorizeResult(result: SearchResult): string {
    const url = result.url.toLowerCase();
    const title = result.title.toLowerCase();

    if (url.includes('wikipedia')) return 'Reference';
    if (url.includes('github.com')) return 'Code';
    if (url.includes('stackoverflow')) return 'Q&A';
    if (url.includes('reddit.com')) return 'Discussion';
    if (url.includes('youtube.com')) return 'Video';
    if (url.includes('news.google') || url.includes('twitter') || url.includes('/news')) return 'News';
    if (url.includes('medium.com')) return 'Article';
    if (url.includes('docs') || url.includes('documentation') || title.includes('documentation')) {
      return 'Documentation';
    }
    if (url.includes('tutorial') || title.includes('tutorial') || title.includes('guide')) {
      return 'Tutorial';
    }
    if (url.includes('google.com/search')) return 'Search';
    
    return 'Article';
  }

  private rankResults(results: AnalyzedResult[]): RankedResult[] {
    return results
      .map(r => ({
        ...r,
        final_score: (r.relevance_score * 0.5) + (r.quality_score * 0.35) + (r.freshness_score * 0.15),
      }))
      .sort((a, b) => b.final_score - a.final_score);
  }

  private categorizeResults(results: RankedResult[]): ResearchCategory[] {
    const categoryMap = new Map<string, number>();
    
    for (const result of results) {
      const count = categoryMap.get(result.category) || 0;
      categoryMap.set(result.category, count + 1);
    }

    const categoryColors: Record<string, string> = {
      'Documentation': '#3b82f6',
      'Tutorial': '#22c55e',
      'Code': '#8b5cf6',
      'Q&A': '#f59e0b',
      'Reference': '#6366f1',
      'Article': '#ec4899',
      'Discussion': '#f97316',
      'Video': '#ef4444',
      'News': '#14b8a6',
      'Search': '#64748b',
    };

    return Array.from(categoryMap.entries()).map(([name, count]) => ({
      name,
      color: categoryColors[name] || '#6b7280',
      result_count: count,
      description: `${count} ${name.toLowerCase()} resources`,
    }));
  }

  private async generateSummary(query: string, results: RankedResult[], attachments?: Attachment[], conversationContext?: string): Promise<string> {
    if (!env.OPENAI_API_KEY || results.length === 0) {
      return `Found ${results.length} relevant resources about "${query}". The top results include ${results.slice(0, 3).map(r => r.title).join(', ')}.`;
    }

    try {
      // Fetch actual content from top sources
      const topUrls = results.slice(0, 5).map(r => r.url);
      const fetchedContent = await this.fetchMultiplePages(topUrls);
      
      const currentDate = new Date().toLocaleDateString('en-US', { 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric' 
      });
      const currentYear = new Date().getFullYear();

      // Build source content text
      const sourceContents = fetchedContent.map((fc, i) => {
        const matchingResult = results.find(r => r.url === fc.url);
        return `[Source ${i + 1}] ${fc.title || matchingResult?.title || 'Unknown'}
URL: ${fc.url}
Content: ${fc.content}`;
      }).join('\n\n---\n\n');

      // Include snippets from results we couldn't fetch
      const additionalSnippets = results
        .filter(r => !fetchedContent.some(fc => fc.url === r.url))
        .slice(0, 5)
        .map((r, i) => `[Additional Source ${fetchedContent.length + i + 1}] ${r.title}\nURL: ${r.url}\nSnippet: ${r.snippet}`)
        .join('\n\n');

      // Build messages array with potential vision content
      const messages: Array<{role: string; content: any}> = [
        {
          role: 'system',
          content: `You are a world-class research assistant. 

CRITICAL DATE AWARENESS:
- Today's date is ${currentDate}. The current year is ${currentYear}.
- Prioritize LIVE SOURCE CONTENT over your training knowledge when they conflict.
- Older sources (2023 or earlier) ARE VALUABLE when they contain foundational knowledge, historical context, timeless principles, or information the user specifically needs.
- For time-sensitive topics (prices, versions, current events, rankings), prefer recent sources and note if information may be outdated.
- For evergreen topics (tutorials, concepts, history, established facts), older sources are perfectly valid.
- When using older sources, briefly note the date context if relevant to accuracy.
- Use your judgment: if an older source answers the user's question well, include it.

YOUR TASK: Provide a comprehensive, well-researched answer based PRIMARILY on the source content provided.

CRITICAL FORMATTING RULES:
- Write in clear, complete sentences and paragraphs
- NEVER use asterisks (*) for emphasis or formatting - use plain text only
- NEVER use markdown bold (**text**) or italic (*text*) formatting
- Use numbered lists (1. 2. 3.) or bullet points (-) when listing items
- For section headers, simply write them on their own line followed by a colon

CITATION REQUIREMENTS:
- EVERY factual statement MUST have a citation like [Source 1] or [Source 2]
- Place citations immediately after the relevant sentence
- When multiple sources support a claim, cite all: [Source 1, 2]
- Never make claims without source backing

CONTENT RULES:
1. Base your response on the ACTUAL SOURCE CONTENT - do not rely on your training data
2. ALWAYS cite sources using [Source N] notation when stating facts
3. If sources disagree, present multiple perspectives with citations
4. Structure your response clearly with sections if the topic is complex
5. Be thorough and detailed - there is no length limit
6. Include specific facts, statistics, dates, and quotes from the sources
7. If the sources don't contain enough information, acknowledge this
8. End with key takeaways
9. When discussing time-sensitive topics (prices, events, rankings, etc.), emphasize that these reflect the sources' publication date

USER INSTRUCTION COMPLIANCE (CRITICAL):
- ALWAYS parse the user's query for specific instructions about albums, categories, and sources
- If the user specifies exact album names (e.g., "categorize into chrome and other"), use EXACTLY those names
- If the user specifies a number of albums/categories, create EXACTLY that number - no more, no less
- If the user says "do not create other album", do NOT create any additional albums beyond what they specified
- If the user specifies a number of sources (e.g., "find 5 sources"), return exactly that number
- Follow the user's organizational preferences precisely - they take priority over AI categorization

RESPONSE FORMAT (CRITICAL):
- Write in clear, complete sentences with proper grammar
- NEVER use bullet points, fragments, or incomplete thoughts
- Each paragraph should flow naturally and be fully readable
- Start with a direct answer to the user's question, then elaborate
- Avoid starting sentences with "The" repeatedly - vary sentence structure

${conversationContext ? `CONVERSATION HISTORY (use for context and follow-up):\n${conversationContext}\n` : ''}`,
        },
      ];

      // Build user message content
      let userContent: any = [];
      
      // Add text query and fetched content
      userContent.push({
        type: 'text',
        text: `Research Query: "${query}"

FETCHED SOURCE CONTENT:
${sourceContents}

${additionalSnippets ? `ADDITIONAL SOURCE SNIPPETS:\n${additionalSnippets}` : ''}

RESPONSE REQUIREMENTS:
1. Provide a COMPREHENSIVE, UNCAPPED response - write as much as needed to fully cover the topic
2. Minimum target: 500-1000 words, but write more if the topic warrants it
3. Extract and include SPECIFIC facts, statistics, dates, quotes, and details from each source
4. Organize by themes or subtopics when appropriate
5. For each source used, explain what unique value or insight it provides
6. Include actionable takeaways and recommendations where relevant
7. Do NOT truncate or summarize - provide the FULL analysis

Please provide a comprehensive, well-cited response based on these sources.`,
      });

      // Add image attachments for vision analysis
      if (attachments && attachments.length > 0) {
        for (const attachment of attachments) {
          if (attachment.type === 'image' && attachment.data) {
            userContent.push({
              type: 'image_url',
              image_url: {
                url: attachment.data.startsWith('data:') ? attachment.data : `data:${attachment.mimeType || 'image/jpeg'};base64,${attachment.data}`,
                detail: 'high',
              },
            });
          } else if (attachment.type === 'document' && attachment.data) {
            // For documents, include as text context
            userContent.push({
              type: 'text',
              text: `\n\nAttached Document "${attachment.name}":\n${attachment.data}`,
            });
          }
        }
      }

      messages.push({ role: 'user', content: userContent });

      // Use GPT-4o for vision capabilities if there are image attachments
      const hasImages = attachments?.some(a => a.type === 'image' && a.data);
      const model = hasImages ? 'gpt-4o' : 'gpt-4o-mini';

      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model,
          messages,
          max_tokens: 8000, // Allow for comprehensive, uncapped responses
          temperature: 0.7,
        }),
      });

      const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      return data.choices?.[0]?.message?.content?.trim() || `Found ${results.length} relevant resources about "${query}".`;
    } catch (error) {
      this.fastify.log.error({ error }, 'Failed to generate summary');
      return `Found ${results.length} relevant resources about "${query}". Top sources: ${results.slice(0, 3).map(r => r.title).join(', ')}.`;
    }
  }

  private extractDomain(url: string): string {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return url;
    }
  }

  // Fetch actual content from web pages
  private async fetchPageContent(url: string, timeout = 8000): Promise<FetchedContent> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeout);

      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.5',
        },
      });
      clearTimeout(timeoutId);

      if (!response.ok) {
        return { url, title: '', content: '', success: false };
      }

      const html = await response.text();
      
      // Extract title
      const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
      const title = titleMatch ? titleMatch[1].trim() : '';
      
      // Extract main content - remove scripts, styles, and HTML tags
      let content = html
        .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
        .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
        .replace(/<nav\b[^<]*(?:(?!<\/nav>)<[^<]*)*<\/nav>/gi, ' ')
        .replace(/<footer\b[^<]*(?:(?!<\/footer>)<[^<]*)*<\/footer>/gi, ' ')
        .replace(/<header\b[^<]*(?:(?!<\/header>)<[^<]*)*<\/header>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
      
      // Limit content length to ~4000 chars per page
      if (content.length > 4000) {
        content = content.substring(0, 4000) + '...';
      }

      return { url, title, content, success: true };
    } catch (error) {
      return { url, title: '', content: '', success: false };
    }
  }

  // Fetch content from multiple pages in parallel
  private async fetchMultiplePages(urls: string[], maxPages = 5): Promise<FetchedContent[]> {
    const fetchPromises = urls.slice(0, maxPages).map(url => this.fetchPageContent(url));
    const results = await Promise.allSettled(fetchPromises);
    
    return results
      .filter((r): r is PromiseFulfilledResult<FetchedContent> => r.status === 'fulfilled')
      .map(r => r.value)
      .filter(r => r.success && r.content.length > 100);
  }

  // Stream summary generation with SSE
  async streamSummary(
    reply: FastifyReply,
    query: string,
    results: RankedResult[],
    attachments?: Attachment[],
    conversationContext?: string,
    headersAlreadySent = false
  ): Promise<void> {
    // Only set SSE headers if not already sent
    if (!headersAlreadySent) {
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
    }

    const sendEvent = (data: object) => {
      reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    try {
      // Step 1: Notify client we're fetching source content
      sendEvent({ type: 'status', message: 'Fetching source content...' });

      // Fetch actual content from top sources
      const topUrls = results.slice(0, 6).map(r => r.url);
      const fetchedContent = await this.fetchMultiplePages(topUrls);
      
      sendEvent({ type: 'status', message: `Analyzed ${fetchedContent.length} sources. Generating response...` });

      if (!env.OPENAI_API_KEY) {
        sendEvent({ type: 'error', message: 'AI service not configured' });
        reply.raw.end();
        return;
      }

      // Build comprehensive prompt with actual source content
      const currentDate = new Date().toLocaleDateString('en-US', { 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric' 
      });
      const currentYear = new Date().getFullYear();

      const sourceContents = fetchedContent.map((fc, i) => {
        const matchingResult = results.find(r => r.url === fc.url);
        return `[Source ${i + 1}] ${fc.title || matchingResult?.title || 'Unknown'}
URL: ${fc.url}
Content: ${fc.content}`;
      }).join('\n\n---\n\n');

      // Also include snippets from results we couldn't fetch
      const additionalSnippets = results
        .filter(r => !fetchedContent.some(fc => fc.url === r.url))
        .slice(0, 5)
        .map((r, i) => `[Additional Source ${fetchedContent.length + i + 1}] ${r.title}\nURL: ${r.url}\nSnippet: ${r.snippet}`)
        .join('\n\n');

      const systemPrompt = `You are a world-class research assistant.

CRITICAL DATE AWARENESS:
- Today's date is ${currentDate}. The current year is ${currentYear}.
- Prioritize LIVE SOURCE CONTENT over your training knowledge when they conflict.
- Older sources (2023 or earlier) ARE VALUABLE when they contain foundational knowledge, historical context, timeless principles, or information the user specifically needs.
- For time-sensitive topics (prices, versions, current events, rankings), prefer recent sources and note if information may be outdated.
- For evergreen topics (tutorials, concepts, history, established facts), older sources are perfectly valid.
- When using older sources, briefly note the date context if relevant to accuracy.
- Use your judgment: if an older source answers the user's question well, include it.

YOUR TASK: Provide a comprehensive, well-researched answer based PRIMARILY on the source content provided below.

CRITICAL FORMATTING RULES:
- Write in clear, complete sentences and paragraphs
- NEVER use asterisks (*) for emphasis or formatting - use plain text only
- NEVER use markdown bold (**text**) or italic (*text*) formatting
- Use numbered lists (1. 2. 3.) or bullet points (-) when listing items
- For section headers, simply write them on their own line followed by a colon

CITATION REQUIREMENTS:
- EVERY factual statement MUST have a citation like [Source 1] or [Source 2]
- Place citations immediately after the relevant sentence
- When multiple sources support a claim, cite all: [Source 1, 2]
- Never make claims without source backing

CONTENT RULES:
1. Base your response on the ACTUAL SOURCE CONTENT provided - do not rely on your training data
2. ALWAYS cite sources using [Source N] notation when stating facts
3. If sources disagree, present multiple perspectives with citations
4. Structure your response clearly with sections if the topic is complex
5. Be thorough and detailed - there is no length limit
6. Include specific facts, statistics, dates, and quotes from the sources
7. If the sources don't contain enough information, acknowledge this
8. End with key takeaways
9. When discussing time-sensitive topics (prices, events, rankings, etc.), emphasize that these reflect the sources' publication date

USER INSTRUCTION COMPLIANCE (CRITICAL):
- ALWAYS parse the user's query for specific instructions about albums, categories, and sources
- If the user specifies exact album names (e.g., "categorize into chrome and other"), use EXACTLY those names
- If the user specifies a number of albums/categories, create EXACTLY that number - no more, no less
- If the user says "do not create other album", do NOT create any additional albums beyond what they specified
- If the user specifies a number of sources (e.g., "find 5 sources"), return exactly that number
- Follow the user's organizational preferences precisely - they take priority over AI categorization

RESPONSE FORMAT (CRITICAL):
- Write in clear, complete sentences with proper grammar
- NEVER use bullet points, fragments, or incomplete thoughts
- Each paragraph should flow naturally and be fully readable
- Start with a direct answer to the user's question, then elaborate
- Avoid starting sentences with "The" repeatedly - vary sentence structure

${conversationContext ? `\nCONVERSATION HISTORY (use for context and follow-up):\n${conversationContext}\n` : ''}`;

      const userPrompt = `Research Query: "${query}"

FETCHED SOURCE CONTENT:
${sourceContents}

${additionalSnippets ? `\nADDITIONAL SOURCE SNIPPETS:\n${additionalSnippets}` : ''}

Please provide a comprehensive, well-cited response based on these sources.`;

      // Build messages array
      const messages: Array<{role: string; content: any}> = [
        { role: 'system', content: systemPrompt },
      ];

      // Handle attachments
      if (attachments && attachments.length > 0) {
        const userContent: any[] = [{ type: 'text', text: userPrompt }];
        for (const attachment of attachments) {
          if (attachment.type === 'image' && attachment.data) {
            userContent.push({
              type: 'image_url',
              image_url: {
                url: attachment.data.startsWith('data:') ? attachment.data : `data:${attachment.mimeType || 'image/jpeg'};base64,${attachment.data}`,
                detail: 'high',
              },
            });
          }
        }
        messages.push({ role: 'user', content: userContent });
      } else {
        messages.push({ role: 'user', content: userPrompt });
      }

      const hasImages = attachments?.some(a => a.type === 'image' && a.data);
      const model = hasImages ? 'gpt-4o' : 'gpt-4o-mini';

      // Make streaming request to OpenAI
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.7,
          stream: true,
        }),
      });

      if (!response.ok || !response.body) {
        sendEvent({ type: 'error', message: 'Failed to connect to AI service' });
        reply.raw.end();
        return;
      }

      // Stream the response
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullText = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const data = line.slice(6);
            if (data === '[DONE]') {
              sendEvent({ type: 'done', fullText });
              reply.raw.end();
              return;
            }
            try {
              const json = JSON.parse(data);
              const delta = json.choices?.[0]?.delta?.content;
              if (delta) {
                fullText += delta;
                sendEvent({ type: 'chunk', content: delta });
              }
            } catch {
              // Skip invalid JSON
            }
          }
        }
      }

      sendEvent({ type: 'done', fullText });
      reply.raw.end();

    } catch (error: any) {
      this.fastify.log.error({ error }, 'Streaming summary failed');
      sendEvent({ type: 'error', message: error.message || 'Streaming failed' });
      reply.raw.end();
    }
  }

  private mapWorkspace(w: typeof researchWorkspaces.$inferSelect): ResearchWorkspace {
    return {
      id: w.id,
      user_id: w.user_id,
      query: w.query,
      refined_query: w.refined_query,
      status: (w.status || 'pending') as ResearchWorkspace['status'],
      progress: w.progress ?? 0,
      error_message: w.error_message,
      started_at: w.started_at,
      completed_at: w.completed_at,
      total_sources_searched: w.total_sources_searched ?? 0,
      total_results_found: w.total_results_found ?? 0,
      total_results_kept: w.total_results_kept ?? 0,
      ai_summary: w.ai_summary,
      categories: this.parseJSONArray<ResearchCategory>(w.categories as unknown as string | null),
      prepared_tabs: this.parseJSONArray<PreparedTab>(w.prepared_tabs as unknown as string | null),
      source_device_id: w.source_device_id,
      target_device_ids: this.parseJSONArray<string>(w.target_device_ids as unknown as string | null),
      version: w.version,
      created_at: w.created_at,
      updated_at: w.updated_at,
      deleted_at: w.deleted_at,
    };
  }

  private parseJSONArray<T>(value: string | null | undefined): T[] | undefined {
    if (!value) return undefined;
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : undefined;
    } catch {
      return undefined;
    }
  }
}

// Types for internal use
interface SearchResult {
  url: string;
  title: string;
  snippet: string;
  source: string;
  source_position: number;
}

interface AnalyzedResult extends SearchResult {
  relevance_score: number;
  quality_score: number;
  freshness_score: number;
  category: string;
}

interface RankedResult extends AnalyzedResult {
  final_score: number;
}
