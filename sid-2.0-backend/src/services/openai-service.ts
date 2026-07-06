/**
 * OpenAI Service for Sid 2.0
 * 
 * Handles OpenAI API integration with:
 * - Dynamic model selection based on task complexity
 * - GPT-o1/o3 for Deep Research Mode (complex reasoning)
 * - GPT-4o-mini for Regular Mode (fast responses)
 * - Complete tool calling with 65+ browser control tools
 * - Streaming support for real-time responses
 * - Error handling, retries, and rate limiting
 * - Token usage tracking and optimization
 * 
 * Model Selection Strategy:
 * - Regular Mode: gpt-4o-mini (fast, cheap, good for simple tasks)
 * - Deep Research: o1-preview or o1-mini (advanced reasoning)
 * - Tool Calling: gpt-4o (best function calling support)
 * - Fallback Chain: o1 → gpt-4o → gpt-4o-mini
 * 
 * @module openai-service
 */

import OpenAI from 'openai';
import type { ChatCompletion, ChatCompletionChunk } from 'openai/resources/chat/completions';
import { logger } from '../config/logger.js';
import { BrowserStateShadow } from '../websocket/protocol.js';
import { getAllToolSchemas, getToolSchemasByCategory, getToolSchema } from './tool-schemas.js';

// ============= Types =============

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<string, any>;
      required?: string[];
    };
  };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  name?: string;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: {
      name: string;
      arguments: string;
    };
  }>;
  tool_call_id?: string;
}

export interface ChatCompletionOptions {
  model?: string;
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  tool_choice?: 'auto' | 'none' | 'required' | { type: 'function'; function: { name: string } };
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
  mode?: 'regular' | 'deep-research';
  includeTools?: boolean | 'all' | 'minimal' | string[];
}

export interface ChatCompletionResult {
  content: string | null;
  toolCalls: Array<{
    id: string;
    name: string;
    arguments: Record<string, any>;
  }>;
  model: string;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
  finishReason?: string;
}

export interface StreamChunk {
  content?: string;
  toolCalls?: Array<{
    id: string;
    name: string;
    arguments: Record<string, any>;
  }>;
  done: boolean;
  finishReason?: string;
}

// ============= Model Configuration =============

/**
 * Available models with their capabilities and costs
 */
export const MODELS = {
  // Regular mode - fast and cheap
  REGULAR: 'gpt-4o-mini',
  REGULAR_FALLBACK: 'gpt-3.5-turbo',
  
  // Tool calling - best function calling support
  TOOL_CALLING: 'gpt-4o',
  TOOL_CALLING_MINI: 'gpt-4o-mini',
  
  // Deep research - advanced reasoning
  DEEP_RESEARCH: 'o1-preview',
  DEEP_RESEARCH_MINI: 'o1-mini',
  DEEP_RESEARCH_FALLBACK: 'gpt-4o',
  
  // Vision - for screenshot analysis
  VISION: 'gpt-4o',
  
  // Embeddings
  EMBEDDING: 'text-embedding-3-small',
} as const;

/**
 * Model capabilities and configuration
 */
interface ModelConfig {
  maxTokens: number;
  supportsTools: boolean;
  supportsStreaming: boolean;
  supportsVision: boolean;
  costPer1kPrompt: number;
  costPer1kCompletion: number;
  defaultTemperature: number;
  rateLimitPerMin: number;
}

const MODEL_CONFIGS: Record<string, ModelConfig> = {
  'gpt-4o-mini': {
    maxTokens: 16384,
    supportsTools: true,
    supportsStreaming: true,
    supportsVision: true,
    costPer1kPrompt: 0.00015,
    costPer1kCompletion: 0.0006,
    defaultTemperature: 0.7,
    rateLimitPerMin: 500,
  },
  'gpt-4o': {
    maxTokens: 4096,
    supportsTools: true,
    supportsStreaming: true,
    supportsVision: true,
    costPer1kPrompt: 0.005,
    costPer1kCompletion: 0.015,
    defaultTemperature: 0.7,
    rateLimitPerMin: 200,
  },
  'o1-preview': {
    maxTokens: 32768,
    supportsTools: false, // o1 models don't support tools yet
    supportsStreaming: false, // o1 models don't support streaming yet
    supportsVision: true,
    costPer1kPrompt: 0.015,
    costPer1kCompletion: 0.06,
    defaultTemperature: 1, // o1 models only support temperature 1
    rateLimitPerMin: 20,
  },
  'o1-mini': {
    maxTokens: 65536,
    supportsTools: false,
    supportsStreaming: false,
    supportsVision: false,
    costPer1kPrompt: 0.003,
    costPer1kCompletion: 0.012,
    defaultTemperature: 1,
    rateLimitPerMin: 60,
  },
  'gpt-3.5-turbo': {
    maxTokens: 4096,
    supportsTools: true,
    supportsStreaming: true,
    supportsVision: false,
    costPer1kPrompt: 0.0005,
    costPer1kCompletion: 0.0015,
    defaultTemperature: 0.7,
    rateLimitPerMin: 3500,
  },
};

// ============= Rate Limiting =============

interface RateLimitState {
  requests: number;
  resetAt: number;
}

// ============= OpenAI Service =============

export class OpenAIService {
  private openai: OpenAI | null = null;
  private apiKey: string | null = null;
  private rateLimits: Map<string, RateLimitState> = new Map();
  private usageStats = {
    totalPromptTokens: 0,
    totalCompletionTokens: 0,
    totalCost: 0,
    requestCount: 0,
  };

  constructor() {
    this.apiKey = process.env.OPENAI_API_KEY || null;
    if (this.apiKey) {
      this.openai = new OpenAI({ 
        apiKey: this.apiKey,
        maxRetries: 3,
        timeout: 60000,
      });
      logger.info('OpenAI service initialized with dynamic model selection');
    } else {
      logger.warn('OpenAI API key not set - OpenAI features disabled');
    }
  }

  /**
   * Check if service is available
   */
  isAvailable(): boolean {
    return !!this.openai && !!this.apiKey;
  }

  /**
   * Select the optimal model based on mode and requirements
   */
  private selectModel(options: ChatCompletionOptions): string {
    // If explicit model specified, use it
    if (options.model) {
      return options.model;
    }

    const mode = options.mode || 'regular';
    const needsTools = options.tools && options.tools.length > 0;

    // Deep research mode
    if (mode === 'deep-research') {
      // o1 models don't support tools, so if tools needed, use gpt-4o
      if (needsTools) {
        return MODELS.DEEP_RESEARCH_FALLBACK;
      }
      // Check if o1 is available (based on rate limits)
      if (this.isModelAvailable(MODELS.DEEP_RESEARCH)) {
        return MODELS.DEEP_RESEARCH;
      }
      if (this.isModelAvailable(MODELS.DEEP_RESEARCH_MINI)) {
        return MODELS.DEEP_RESEARCH_MINI;
      }
      return MODELS.DEEP_RESEARCH_FALLBACK;
    }

    // Regular mode with tools
    if (needsTools) {
      if (this.isModelAvailable(MODELS.TOOL_CALLING)) {
        return MODELS.TOOL_CALLING;
      }
      return MODELS.TOOL_CALLING_MINI;
    }

    // Regular mode without tools
    return MODELS.REGULAR;
  }

  /**
   * Check if model is available (not rate limited)
   */
  private isModelAvailable(model: string): boolean {
    const state = this.rateLimits.get(model);
    if (!state) return true;
    
    if (Date.now() >= state.resetAt) {
      this.rateLimits.delete(model);
      return true;
    }
    
    const config = MODEL_CONFIGS[model];
    if (!config) return true;
    
    return state.requests < config.rateLimitPerMin;
  }

  /**
   * Update rate limit tracking
   */
  private updateRateLimit(model: string): void {
    const now = Date.now();
    const state = this.rateLimits.get(model) || {
      requests: 0,
      resetAt: now + 60000,
    };

    if (now >= state.resetAt) {
      state.requests = 1;
      state.resetAt = now + 60000;
    } else {
      state.requests++;
    }

    this.rateLimits.set(model, state);
  }

  /**
   * Get tools to include based on options
   */
  private getToolsForRequest(options: ChatCompletionOptions): ToolDefinition[] | undefined {
    if (options.tools) {
      return options.tools;
    }

    if (!options.includeTools) {
      return undefined;
    }

    if (options.includeTools === 'all' || options.includeTools === true) {
      return getAllToolSchemas();
    }

    if (options.includeTools === 'minimal') {
      // Include only essential tools for common operations
      return [
        ...getToolSchemasByCategory('tab').slice(0, 5),
        ...getToolSchemasByCategory('navigation').slice(0, 3),
        ...getToolSchemasByCategory('research').slice(0, 3),
      ];
    }

    if (Array.isArray(options.includeTools)) {
      return options.includeTools
        .map(name => getToolSchema(name))
        .filter((t): t is ToolDefinition => t !== undefined);
    }

    return undefined;
  }

  /**
   * Create chat completion with automatic model selection
   */
  async createChatCompletion(
    options: ChatCompletionOptions
  ): Promise<ChatCompletionResult> {
    if (!this.openai) {
      throw new Error('OpenAI service not available');
    }

    const model = this.selectModel(options);
    const config = MODEL_CONFIGS[model] || MODEL_CONFIGS['gpt-4o-mini'];
    const tools = this.getToolsForRequest(options);

    logger.info({ 
      model, 
      mode: options.mode, 
      hasTools: !!tools,
      toolCount: tools?.length || 0,
    }, 'Creating chat completion');

    try {
      // Update rate limit
      this.updateRateLimit(model);

      // Build request
      const requestOptions: any = {
        model,
        messages: options.messages as any,
        temperature: model.startsWith('o1') ? 1 : (options.temperature ?? config.defaultTemperature),
        max_tokens: options.max_tokens ?? config.maxTokens,
        stream: false,
      };

      // Add tools if supported and provided
      if (tools && config.supportsTools) {
        requestOptions.tools = tools as any;
        requestOptions.tool_choice = options.tool_choice ?? 'auto';
      }

      const response = await this.openai.chat.completions.create(requestOptions);
      const completion = response as ChatCompletion;

      const message = completion.choices[0]?.message;
      if (!message) {
        throw new Error('No message in completion response');
      }

      // Extract tool calls
      const toolCalls: Array<{
        id: string;
        name: string;
        arguments: Record<string, any>;
      }> = [];

      if (message.tool_calls) {
        for (const toolCall of message.tool_calls) {
          try {
            const args = JSON.parse(toolCall.function.arguments);
            toolCalls.push({
              id: toolCall.id,
              name: toolCall.function.name,
              arguments: args,
            });
          } catch (error: any) {
            logger.error({ error: error.message, toolCall: toolCall.function.name }, 'Failed to parse tool call arguments');
            // Include with empty args instead of failing
            toolCalls.push({
              id: toolCall.id,
              name: toolCall.function.name,
              arguments: {},
            });
          }
        }
      }

      // Track usage
      if (completion.usage) {
        this.trackUsage(model, completion.usage);
      }

      return {
        content: message.content || null,
        toolCalls,
        model: completion.model,
        usage: completion.usage ? {
          prompt_tokens: completion.usage.prompt_tokens,
          completion_tokens: completion.usage.completion_tokens,
          total_tokens: completion.usage.total_tokens,
        } : undefined,
        finishReason: completion.choices[0]?.finish_reason,
      };
    } catch (error: any) {
      logger.error({ error: error.message, model, mode: options.mode }, 'OpenAI API error');
      
      // Retry with fallback model if rate limited or model unavailable
      if (error.status === 429 || error.code === 'model_not_found') {
        return this.retryWithFallback(options, model, error);
      }
      
      throw error;
    }
  }

  /**
   * Retry with a fallback model
   */
  private async retryWithFallback(
    options: ChatCompletionOptions,
    failedModel: string,
    error: Error
  ): Promise<ChatCompletionResult> {
    const fallbackChain: Record<string, string> = {
      'o1-preview': 'o1-mini',
      'o1-mini': 'gpt-4o',
      'gpt-4o': 'gpt-4o-mini',
      'gpt-4o-mini': 'gpt-3.5-turbo',
    };

    const fallback = fallbackChain[failedModel];
    if (!fallback) {
      throw error;
    }

    logger.warn({ failedModel, fallback }, 'Retrying with fallback model');
    
    return this.createChatCompletion({
      ...options,
      model: fallback,
    });
  }

  /**
   * Create chat completion with streaming
   */
  async *createChatCompletionStream(
    options: ChatCompletionOptions
  ): AsyncGenerator<StreamChunk, void, unknown> {
    if (!this.openai) {
      throw new Error('OpenAI service not available');
    }

    const model = this.selectModel(options);
    const config = MODEL_CONFIGS[model] || MODEL_CONFIGS['gpt-4o-mini'];
    const tools = this.getToolsForRequest(options);

    // Check if model supports streaming
    if (!config.supportsStreaming) {
      // Fall back to non-streaming and yield all at once
      const result = await this.createChatCompletion(options);
      if (result.content) {
        yield { content: result.content, done: false };
      }
      if (result.toolCalls.length > 0) {
        yield { toolCalls: result.toolCalls, done: false };
      }
      yield { done: true, finishReason: result.finishReason };
      return;
    }

    logger.info({ model, hasTools: !!tools }, 'Creating streaming chat completion');

    try {
      this.updateRateLimit(model);

      const requestOptions: any = {
        model,
        messages: options.messages as any,
        temperature: options.temperature ?? config.defaultTemperature,
        max_tokens: options.max_tokens ?? config.maxTokens,
        stream: true,
      };

      if (tools && config.supportsTools) {
        requestOptions.tools = tools as any;
        requestOptions.tool_choice = options.tool_choice ?? 'auto';
      }

      const stream = await this.openai.chat.completions.create(requestOptions);

      // Accumulate tool calls from deltas
      const toolCalls: Map<number, {
        id: string;
        name: string;
        arguments: string;
      }> = new Map();

      for await (const chunk of stream as unknown as AsyncIterable<ChatCompletionChunk>) {
        const delta = chunk.choices[0]?.delta;
        if (!delta) continue;

        // Content delta
        if (delta.content) {
          yield { content: delta.content, done: false };
        }

        // Tool call deltas
        if (delta.tool_calls) {
          for (const toolCallDelta of delta.tool_calls) {
            const index = toolCallDelta.index;
            
            if (!toolCalls.has(index)) {
              toolCalls.set(index, {
                id: toolCallDelta.id || '',
                name: toolCallDelta.function?.name || '',
                arguments: '',
              });
            }

            const toolCall = toolCalls.get(index)!;
            
            if (toolCallDelta.id) {
              toolCall.id = toolCallDelta.id;
            }
            if (toolCallDelta.function?.name) {
              toolCall.name = toolCallDelta.function.name;
            }
            if (toolCallDelta.function?.arguments) {
              toolCall.arguments += toolCallDelta.function.arguments;
            }
          }
        }

        // Check for finish
        if (chunk.choices[0]?.finish_reason) {
          // Yield completed tool calls
          if (toolCalls.size > 0) {
            const parsedToolCalls: Array<{
              id: string;
              name: string;
              arguments: Record<string, any>;
            }> = [];

            for (const toolCall of toolCalls.values()) {
              try {
                const args = toolCall.arguments ? JSON.parse(toolCall.arguments) : {};
                parsedToolCalls.push({
                  id: toolCall.id,
                  name: toolCall.name,
                  arguments: args,
                });
              } catch (error: any) {
                logger.error({ error: error.message }, 'Failed to parse streaming tool call');
                parsedToolCalls.push({
                  id: toolCall.id,
                  name: toolCall.name,
                  arguments: {},
                });
              }
            }

            yield { toolCalls: parsedToolCalls, done: false };
          }

          yield { done: true, finishReason: chunk.choices[0].finish_reason };
          return;
        }
      }

      yield { done: true };
    } catch (error: any) {
      logger.error({ error: error.message }, 'OpenAI streaming error');
      throw error;
    }
  }

  /**
   * Track usage statistics
   */
  private trackUsage(
    model: string,
    usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number }
  ): void {
    this.usageStats.totalPromptTokens += usage.prompt_tokens;
    this.usageStats.totalCompletionTokens += usage.completion_tokens;
    this.usageStats.requestCount++;

    const config = MODEL_CONFIGS[model];
    if (config) {
      const cost = 
        (usage.prompt_tokens / 1000) * config.costPer1kPrompt +
        (usage.completion_tokens / 1000) * config.costPer1kCompletion;
      this.usageStats.totalCost += cost;
    }
  }

  /**
   * Get usage statistics
   */
  getUsageStats(): typeof this.usageStats & { avgTokensPerRequest: number } {
    return {
      ...this.usageStats,
      avgTokensPerRequest: this.usageStats.requestCount > 0
        ? Math.round((this.usageStats.totalPromptTokens + this.usageStats.totalCompletionTokens) / this.usageStats.requestCount)
        : 0,
    };
  }

  /**
   * Reset usage statistics
   */
  resetUsageStats(): void {
    this.usageStats = {
      totalPromptTokens: 0,
      totalCompletionTokens: 0,
      totalCost: 0,
      requestCount: 0,
    };
  }

  /**
   * Build system prompt with browser state context
   */
  buildSystemPrompt(
    stateShadow: BrowserStateShadow | null,
    mode: 'regular' | 'deep-research'
  ): string {
    const modelInfo = mode === 'deep-research' 
      ? 'Deep Research Mode (o1 reasoning model - comprehensive analysis)'
      : 'Regular Mode (GPT-4o-mini - fast responses)';

    let prompt = `You are Sid, an advanced AI assistant integrated into the Lockin Browser. You help users navigate the web, conduct research, manage tabs, and stay focused.

Current Mode: ${modelInfo}

Your Capabilities:
- Tab Management: Create, close, switch, group, and organize browser tabs
- Navigation: Navigate to URLs, go back/forward, scroll, click elements
- Research: Perform web searches, deep research, analyze content
- Browser Features: Cleanse mode, Boost themes, Focus sessions, Focus lock
- Bookmarks: Create, organize, and manage bookmarks
- Extensions: Enable, disable, and configure browser extensions
- Productivity: Set reminders, track focus sessions, provide summaries

Guidelines:
1. Always confirm before performing destructive actions (closing multiple tabs, deleting bookmarks)
2. Provide clear, concise responses
3. Use tools proactively to help users accomplish their goals
4. In Deep Research mode, provide comprehensive analysis with sources
5. Respect user privacy - never access sensitive data without permission

`;

    if (stateShadow) {
      prompt += `\n--- Current Browser State ---
Active Tabs: ${stateShadow.tabs?.length || 0}
Active Session: ${stateShadow.activeSession ? `"${stateShadow.activeSession.goal}"` : 'None'}
Bookmarks: ${stateShadow.bookmarks?.length || 0}
Tab Albums: ${stateShadow.albums?.length || 0}
Recent History: ${stateShadow.recentHistory?.length || 0} entries
Focus Lock: ${stateShadow.focusLock?.isLocked ? 'Active' : 'Inactive'}

`;

      if (stateShadow.tabs && stateShadow.tabs.length > 0) {
        const activeTab = stateShadow.tabs.find(t => t.isActive);
        if (activeTab) {
          prompt += `Current Active Tab:
- Title: ${activeTab.title || 'Untitled'}
- URL: ${activeTab.url}

`;
        }

        // List first few tabs for context
        const tabList = stateShadow.tabs.slice(0, 5).map((t, i) => 
          `${i + 1}. ${t.title || 'Untitled'} (${new URL(t.url).hostname})`
        ).join('\n');
        
        prompt += `Open Tabs (first 5):
${tabList}
${stateShadow.tabs.length > 5 ? `... and ${stateShadow.tabs.length - 5} more` : ''}

`;
      }

      if (stateShadow.activeSession) {
        prompt += `Active Focus Session:
- Goal: "${stateShadow.activeSession.goal}"
- Started: ${new Date(stateShadow.activeSession.startedAt).toLocaleTimeString()}

`;
      }
    }

    prompt += `---

Use the available tools to help the user. When in doubt, ask for clarification.`;

    return prompt;
  }

  /**
   * Create embeddings for text
   */
  async createEmbeddings(texts: string[]): Promise<number[][]> {
    if (!this.openai) {
      throw new Error('OpenAI service not available');
    }

    try {
      const response = await this.openai.embeddings.create({
        model: MODELS.EMBEDDING,
        input: texts,
      });

      return response.data.map(item => item.embedding);
    } catch (error: any) {
      logger.error({ error: error.message }, 'Embedding generation error');
      throw error;
    }
  }

  /**
   * Analyze an image (for screenshot analysis)
   */
  async analyzeImage(
    imageBase64: string,
    prompt: string = 'Describe what you see in this screenshot.'
  ): Promise<string> {
    if (!this.openai) {
      throw new Error('OpenAI service not available');
    }

    try {
      const response = await this.openai.chat.completions.create({
        model: MODELS.VISION,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              {
                type: 'image_url',
                image_url: {
                  url: `data:image/jpeg;base64,${imageBase64}`,
                  detail: 'auto',
                },
              },
            ],
          },
        ],
        max_tokens: 1000,
      });

      return response.choices[0]?.message?.content || '';
    } catch (error: any) {
      logger.error({ error: error.message }, 'Image analysis error');
      throw error;
    }
  }

  /**
   * Get available models info
   */
  getAvailableModels(): Array<{
    id: string;
    name: string;
    description: string;
    supportsTools: boolean;
    supportsStreaming: boolean;
    isAvailable: boolean;
  }> {
    return [
      {
        id: 'gpt-4o-mini',
        name: 'GPT-4o Mini',
        description: 'Fast and efficient for regular tasks',
        supportsTools: true,
        supportsStreaming: true,
        isAvailable: this.isModelAvailable('gpt-4o-mini'),
      },
      {
        id: 'gpt-4o',
        name: 'GPT-4o',
        description: 'Best for complex tool calling',
        supportsTools: true,
        supportsStreaming: true,
        isAvailable: this.isModelAvailable('gpt-4o'),
      },
      {
        id: 'o1-preview',
        name: 'O1 Preview',
        description: 'Advanced reasoning for deep research',
        supportsTools: false,
        supportsStreaming: false,
        isAvailable: this.isModelAvailable('o1-preview'),
      },
      {
        id: 'o1-mini',
        name: 'O1 Mini',
        description: 'Efficient reasoning model',
        supportsTools: false,
        supportsStreaming: false,
        isAvailable: this.isModelAvailable('o1-mini'),
      },
    ];
  }
}

// ============= Singleton Instance =============

let openaiServiceInstance: OpenAIService | null = null;

export function getOpenAIService(): OpenAIService {
  if (!openaiServiceInstance) {
    openaiServiceInstance = new OpenAIService();
  }
  return openaiServiceInstance;
}

export function resetOpenAIService(): void {
  openaiServiceInstance = null;
}

// Re-export tool schema functions
export { getAllToolSchemas, getToolSchemasByCategory, getToolSchema };
