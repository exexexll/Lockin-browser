/**
 * Q&A Module - Context-Aware Question Answering
 * 
 * Handles user questions about cleansed content with citation support.
 * Uses streaming for real-time responses.
 * Supports web search via SerpAPI for questions outside article scope.
 */

import OpenAI from 'openai';
import { net } from 'electron';
import { CleanseDocument, QAMessage, Citation, SourceReference } from './types';
import * as fs from 'fs';
import * as path from 'path';

// Read API key from env or .env file
function getApiKey(keyName: string): string {
  if (process.env[keyName]) return process.env[keyName]!;
  
  try {
    const envPath = path.join(process.cwd(), '.env');
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, 'utf-8');
      const regex = new RegExp(`${keyName}=(.+)`);
      const match = content.match(regex);
      if (match) return match[1].trim();
    }
  } catch (e) { /* ignore */ }
  
  return '';
}

const OPENAI_API_KEY = getApiKey('OPENAI_API_KEY');
const SERPAPI_KEY = getApiKey('SERPAPI_API_KEY') || getApiKey('SERPAPI_KEY');

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
  source?: string;
}

export class QAModule {
  private openai: OpenAI | null = null;

  constructor() {
    console.log('[QAModule] Module created');
    this.initOpenAI();
  }

  /**
   * Initialize OpenAI client
   */
  private initOpenAI(): void {
    if (OPENAI_API_KEY) {
      this.openai = new OpenAI({ apiKey: OPENAI_API_KEY });
      console.log('[QAModule] OpenAI client initialized');
    } else {
      console.warn('[QAModule] No OPENAI_API_KEY found, Q&A will be disabled');
    }
  }

  /**
   * Detect if question requires web search (outside article scope)
   */
  private shouldSearchWeb(question: string, _document: CleanseDocument): boolean {
    const q = question.toLowerCase();
    
    // Keywords that definitely need web search
    const webSearchKeywords = [
      'sources', 'source', 'reading', 'further', 'more info', 'more information',
      'recommend', 'similar', 'related articles', 'learn more', 'other articles',
      'news about', 'latest', 'recent', 'updates', 'current', 'today',
      'where can i', 'how can i find', 'links', 'references', 'citations',
      'research', 'studies', 'papers', 'reports', 'statistics', 'data about'
    ];
    
    // Check if question asks for external resources
    for (const keyword of webSearchKeywords) {
      if (q.includes(keyword)) {
        console.log(`[QAModule] Web search triggered by keyword: "${keyword}"`);
        return true;
      }
    }
    
    // Questions asking for multiple things often need web
    if (/\d+\s*(more|sources|articles|links|things|facts)/i.test(question)) {
      console.log(`[QAModule] Web search triggered by quantity request`);
      return true;
    }
    
    return false;
  }

  /**
   * Web search using SerpAPI
   * Returns relevant search results for questions outside article scope
   */
  private async searchWeb(query: string, document: CleanseDocument): Promise<WebSearchResult[]> {
    if (!SERPAPI_KEY) {
      console.log(`[QAModule] SerpAPI key not configured, skipping web search`);
      return [];
    }
    
    console.log(`[QAModule] Web search via SerpAPI: "${query}"`);
    
    try {
      // Add context from article to improve search relevance
      const contextualQuery = `${query} ${document.topics.slice(0, 2).join(' ')}`.trim();
      
      const params = new URLSearchParams({
        engine: 'google',
        q: contextualQuery,
        api_key: SERPAPI_KEY,
        num: '5',
      });
      
      const url = `https://serpapi.com/search.json?${params.toString()}`;
      
      return new Promise((resolve) => {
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
                console.error(`[QAModule] SerpAPI error:`, data.error);
                resolve([]);
                return;
              }
              
              const results: WebSearchResult[] = [];
              
              // Extract organic results
              if (data.organic_results) {
                for (const result of data.organic_results.slice(0, 5)) {
                  results.push({
                    title: result.title || '',
                    url: result.link || '',
                    snippet: result.snippet || '',
                    source: new URL(result.link || 'https://unknown').hostname,
                  });
                }
              }
              
              console.log(`[QAModule] SerpAPI returned ${results.length} results`);
              resolve(results);
            } catch (e) {
              console.error(`[QAModule] Failed to parse SerpAPI response:`, e);
              resolve([]);
            }
          });
        });
        
        request.on('error', (error) => {
          console.error(`[QAModule] SerpAPI request failed:`, error);
          resolve([]);
        });
        
        request.end();
      });
    } catch (error) {
      console.error(`[QAModule] Web search error:`, error);
      return [];
    }
  }

  /**
   * Ask a question about the document
   * Streams response via callback using OpenAI
   * Supports web search via SerpAPI for questions outside article scope
   */
  async ask(
    question: string,
    document: CleanseDocument,
    history: QAMessage[],
    onChunk: (chunk: string, done: boolean, citations?: Citation[]) => void
  ): Promise<void> {
    if (!this.openai) {
      onChunk('Q&A is not available. Please configure the OPENAI_API_KEY.', true, []);
      return;
    }

    console.log(`[QAModule] Processing question: "${question.slice(0, 80)}..."`);

    // Check if question is about the article or needs web search
    const needsWebSearch = this.shouldSearchWeb(question, document);
    console.log(`[QAModule] Web search needed: ${needsWebSearch}, SERPAPI_KEY: ${SERPAPI_KEY ? 'SET' : 'NOT SET'}`);
    
    // Build context from document
    const context = this.buildContext(document);
    console.log(`[QAModule] Article context length: ${context.length} chars`);
    
    // Perform web search if needed
    let webSearchResults: WebSearchResult[] = [];
    let webSearchContext = '';
    
    if (needsWebSearch) {
      if (SERPAPI_KEY) {
        console.log(`[QAModule] Performing web search...`);
        webSearchResults = await this.searchWeb(question, document);
        console.log(`[QAModule] Web search returned ${webSearchResults.length} results`);
        if (webSearchResults.length > 0) {
          webSearchContext = '\n\nWEB SEARCH RESULTS:\n' + webSearchResults.map((r, i) => 
            `[Source ${i + 1}] ${r.title}\nURL: ${r.url}\n${r.snippet}\n`
          ).join('\n');
        }
      } else {
        console.warn(`[QAModule] Web search needed but SERPAPI_KEY not configured!`);
      }
    }

    // Build conversation messages for OpenAI format
    const messages = this.buildOpenAIMessages(question, document, history, context + webSearchContext, needsWebSearch);

    try {
      // Stream the response using OpenAI
      let fullResponse = '';
      
      const systemPrompt = needsWebSearch && webSearchResults.length > 0
        ? this.getWebSearchSystemPrompt(document, webSearchResults)
        : this.getSystemPrompt(document);
      
      const stream = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        max_tokens: 2048,
        stream: true,
        messages: [
          { role: 'system', content: systemPrompt },
          ...messages,
        ],
      });

      for await (const chunk of stream) {
        const content = chunk.choices[0]?.delta?.content;
        if (content) {
          fullResponse += content;
          onChunk(content, false);
        }
      }

      // Extract citations from the full response (both article and web)
      const citations = this.extractCitations(fullResponse, document.sourceMap, document.metadata.url, webSearchResults);

      // Send final callback with complete response and citations
      onChunk(fullResponse, true, citations);

      console.log(`[QAModule] Response complete: ${fullResponse.length} chars, ${citations.length} citations`);

    } catch (error: any) {
      console.error('[QAModule] Error streaming response:', error);
      onChunk(`Error: ${error.message || 'Failed to generate response'}`, true, []);
    }
  }

  /**
   * Build context string from document
   */
  private buildContext(document: CleanseDocument): string {
    let context = `ARTICLE TITLE: ${document.title}\n`;
    context += `SUMMARY: ${document.summary}\n`;
    context += `TOPICS: ${document.topics.join(', ')}\n`;
    context += `SOURCE URL: ${document.metadata.url}\n\n`;
    context += `CONTENT:\n`;

    for (const block of document.content) {
      if (typeof block.content === 'string') {
        const prefix = block.type === 'heading' ? `## ` : '';
        context += `[${block.sourceRef}] ${prefix}${block.content}\n\n`;
      } else if (block.type === 'image') {
        context += `[${block.sourceRef}] [Image: ${block.content.alt || block.content.caption || 'No description'}]\n\n`;
      }
    }

    // Truncate if too long
    if (context.length > 12000) {
      context = context.slice(0, 12000) + '\n...[content truncated]';
    }

    return context;
  }

  /**
   * Build messages for OpenAI API call
   */
  private buildOpenAIMessages(
    question: string,
    document: CleanseDocument,
    history: QAMessage[],
    context: string,
    _needsWebSearch: boolean = false
  ): Array<{ role: 'user' | 'assistant'; content: string }> {
    const messages: Array<{ role: 'user' | 'assistant'; content: string }> = [];

    // Add context as first user message
    messages.push({
      role: 'user',
      content: `Here is the article content I want to ask about:\n\n${context}`,
    });

    messages.push({
      role: 'assistant',
      content: 'I\'ve read the article. What would you like to know about it?',
    });

    // Add conversation history (last 10 messages to stay within context)
    const recentHistory = history.slice(-10);
    for (const msg of recentHistory) {
      messages.push({
        role: msg.role,
        content: msg.content,
      });
    }

    // Add current question
    messages.push({
      role: 'user',
      content: question,
    });

    return messages;
  }

  /**
   * Get system prompt for Q&A (article-focused)
   */
  private getSystemPrompt(document: CleanseDocument): string {
    return `You are a helpful assistant discussing an article the user is reading.

ARTICLE INFO:
- Title: "${document.title}"
- Source: ${document.metadata.domain}
- Topics: ${document.topics.join(', ')}
- Summary: ${document.summary}

YOUR ROLE:
1. Answer questions about the article content helpfully and thoroughly
2. When asked "what is this about", provide a clear summary of the article's main points
3. If asked about topics NOT in the article, say you can help with general information but that specific detail isn't in this article
4. Be conversational and helpful, not robotic
5. When referencing specific parts, use [block-X] citations
6. For questions about related topics/sources, suggest the user ask for "more sources" or "further reading"

IMPORTANT: The user HAS read the article summary. Don't just repeat the summary - add value by explaining, clarifying, or providing additional context from the article content.`;
  }

  /**
   * Get system prompt for questions that need web search results
   */
  private getWebSearchSystemPrompt(document: CleanseDocument, webResults: WebSearchResult[] = []): string {
    const sourcesInfo = webResults.length > 0 
      ? `\n\nWEB SEARCH RESULTS:\n${webResults.map((r, i) => 
          `[Source ${i + 1}]: ${r.title}\nURL: ${r.url}\nSummary: ${r.snippet}\n`
        ).join('\n')}`
      : '';
    
    return `You are a helpful research assistant. The user is reading an article and wants related information or sources.

CURRENT ARTICLE:
- Title: "${document.title}"
- Source: ${document.metadata.domain}
- Topics: ${document.topics.join(', ')}
- Summary: ${document.summary}
${sourcesInfo}

YOUR TASK:
1. If the user asks for sources/further reading, recommend the web search results provided
2. Format source recommendations as a numbered list with clickable links: [Source Title](URL)
3. Briefly explain why each source is relevant to their interest
4. If web results are provided, USE THEM - don't say you can't provide sources
5. Be helpful and informative

EXAMPLE FORMAT for source recommendations:
Here are 5 sources for further reading:

1. **[Article Title](url)** - Brief explanation of relevance
2. **[Another Article](url)** - Why this is useful
...`;
  }

  /**
   * Extract citations from response
   * Supports article citations [block-X], web source refs [Source X], and markdown links
   */
  private extractCitations(
    response: string, 
    sourceMap: SourceReference[], 
    articleUrl: string,
    webResults: WebSearchResult[] = []
  ): Citation[] {
    const citations: Citation[] = [];
    const seenRefs = new Set<string>();
    
    // Find article reference citations [block-X] or [media-X]
    const articleCiteRegex = /\[(block-\d+|media-\d+|ref-\d+)\]/gi;
    const articleMatches = response.matchAll(articleCiteRegex);

    for (const match of articleMatches) {
      const refId = match[1].toLowerCase();
      
      if (seenRefs.has(refId)) continue;
      seenRefs.add(refId);

      // Find the source reference
      const source = sourceMap.find(s => s.id.toLowerCase() === refId);
      if (source) {
        citations.push({
          refId: source.id,
          quote: source.originalText.slice(0, 100),
          relevance: 0.95,
          url: articleUrl, // Link back to article
        });
      }
    }
    
    // Find web source references [Source X](URL) or just [Source X]
    const webSourceRegex = /\[Source\s*(\d+)\](?:\(([^)]+)\))?/gi;
    const webSourceMatches = response.matchAll(webSourceRegex);
    
    for (const match of webSourceMatches) {
      const sourceNum = parseInt(match[1]) - 1; // Convert to 0-indexed
      const explicitUrl = match[2];
      
      if (sourceNum >= 0 && sourceNum < webResults.length) {
        const webResult = webResults[sourceNum];
        const refId = `web-${sourceNum}`;
        
        if (!seenRefs.has(refId)) {
          seenRefs.add(refId);
          citations.push({
            refId: refId,
            quote: webResult.title,
            relevance: 0.85,
            url: explicitUrl || webResult.url,
          });
        }
      }
    }

    // Find markdown-style links [text](url)
    const linkRegex = /\[([^\]]+)\]\((https?:\/\/[^\)]+)\)/gi;
    const linkMatches = response.matchAll(linkRegex);

    for (const match of linkMatches) {
      const linkText = match[1];
      const url = match[2];
      
      // Skip if it's a Source reference (already handled)
      if (linkText.toLowerCase().startsWith('source')) continue;
      
      if (!seenRefs.has(url)) {
        seenRefs.add(url);
        citations.push({
          refId: `link-${citations.length}`,
          quote: linkText,
          relevance: 0.75,
          url: url,
        });
      }
    }

    return citations;
  }

  /**
   * Generate suggested follow-up questions using OpenAI
   */
  async suggestFollowups(document: CleanseDocument): Promise<string[]> {
    if (!this.openai) {
      return this.getDefaultFollowups(document);
    }

    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        max_tokens: 256,
        messages: [{
          role: 'user',
          content: `Given an article titled "${document.title}" about ${document.topics.join(', ')}, suggest 3 follow-up questions a reader might ask. 
          
Return ONLY a JSON array of strings, like: ["Question 1?", "Question 2?", "Question 3?"]`,
        }],
      });

      const text = response.choices[0]?.message?.content || '';
      const jsonMatch = text.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        return JSON.parse(jsonMatch[0]);
      }
    } catch (error) {
      console.error('[QAModule] Failed to generate followups:', error);
    }

    return this.getDefaultFollowups(document);
  }

  /**
   * Get default follow-up questions
   */
  private getDefaultFollowups(document: CleanseDocument): string[] {
    return [
      'What are the main points of this article?',
      'Can you summarize this in 3 bullet points?',
      `What does this article say about ${document.topics[0] || 'the topic'}?`,
    ];
  }
}

