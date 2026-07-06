/**
 * Conversation Context Manager
 * 
 * Manages conversation context with:
 * - Token counting and limit enforcement
 * - Automatic context summarization when limits approached
 * - Sliding window with importance-based retention
 * - System prompt injection
 * - Tool call history management
 * - Memory persistence and retrieval
 * 
 * Token Limits by Model:
 * - gpt-4o-mini: 128K context, 16K output
 * - gpt-4o: 128K context, 4K output  
 * - o1-preview: 128K context, 32K output
 * - o1-mini: 128K context, 65K output
 * 
 * @module context-manager
 */

import { logger } from '../config/logger.js';
import { getOpenAIService, ChatMessage } from './openai-service.js';
import { getDatabaseService } from './database-service.js';

// ============= Types =============

export interface ContextMessage {
  id: string;
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  name?: string;
  toolCalls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  toolCallId?: string;
  timestamp: number;
  tokenCount: number;
  importance: number; // 0-1, higher = more important to retain
  metadata?: {
    summarized?: boolean;
    originalMessageIds?: string[];
    toolResults?: any[];
  };
}

export interface ContextWindow {
  conversationId: string;
  messages: ContextMessage[];
  systemPrompt: ContextMessage | null;
  totalTokens: number;
  maxTokens: number;
  reservedForOutput: number;
  summaryThreshold: number; // Percentage at which to start summarizing
  lastSummaryAt: number;
  metadata: {
    createdAt: number;
    updatedAt: number;
    messageCount: number;
    summaryCount: number;
  };
}

export interface ContextManagerConfig {
  /** Maximum context tokens (default: 100000 for gpt-4o) */
  maxContextTokens: number;
  /** Tokens reserved for output (default: 4000) */
  reservedForOutput: number;
  /** Start summarizing at this percentage (default: 0.7) */
  summaryThreshold: number;
  /** Minimum messages before summarizing (default: 10) */
  minMessagesBeforeSummary: number;
  /** Keep last N messages unsummarized (default: 5) */
  preserveRecentMessages: number;
  /** Model for summarization (default: gpt-4o-mini) */
  summarizationModel: string;
  /** Enable automatic persistence */
  autoPersist: boolean;
}

export interface AddMessageOptions {
  importance?: number;
  forceInclude?: boolean;
  metadata?: Record<string, any>;
}

// ============= Token Counter =============

/**
 * Estimate token count for text
 * Uses OpenAI's tiktoken approximation (4 chars ≈ 1 token)
 * More accurate than simple word count
 */
function estimateTokens(text: string): number {
  if (!text) return 0;
  
  // More accurate estimation based on tiktoken patterns
  // Average: 1 token ≈ 4 characters for English text
  // But special tokens, code, etc. can vary
  
  const charCount = text.length;
  const wordCount = text.split(/\s+/).length;
  
  // Blend character and word-based estimates
  const charBasedEstimate = Math.ceil(charCount / 4);
  const wordBasedEstimate = Math.ceil(wordCount * 1.3);
  
  // Use the higher estimate for safety
  return Math.max(charBasedEstimate, wordBasedEstimate);
}

/**
 * Count tokens for a message (including role overhead)
 */
function countMessageTokens(message: { role: string; content: string; name?: string }): number {
  // Each message has ~4 tokens of overhead (role, separators)
  const overhead = 4;
  let tokens = overhead + estimateTokens(message.content);
  
  if (message.name) {
    tokens += estimateTokens(message.name) + 1;
  }
  
  return tokens;
}

// ============= Default Configuration =============

const DEFAULT_CONFIG: ContextManagerConfig = {
  maxContextTokens: 100000, // Safe default for gpt-4o
  reservedForOutput: 4000,
  summaryThreshold: 0.7, // Start summarizing at 70% capacity
  minMessagesBeforeSummary: 10,
  preserveRecentMessages: 5,
  summarizationModel: 'gpt-4o-mini',
  autoPersist: true,
};

// ============= Context Manager =============

export class ContextManager {
  private windows: Map<string, ContextWindow> = new Map();
  private config: ContextManagerConfig;

  constructor(config: Partial<ContextManagerConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Create or get a conversation context window
   */
  getOrCreateWindow(
    conversationId: string,
    options: {
      maxTokens?: number;
      systemPrompt?: string;
    } = {}
  ): ContextWindow {
    let window = this.windows.get(conversationId);
    
    if (!window) {
      const maxTokens = options.maxTokens || this.config.maxContextTokens;
      
      window = {
        conversationId,
        messages: [],
        systemPrompt: null,
        totalTokens: 0,
        maxTokens,
        reservedForOutput: this.config.reservedForOutput,
        summaryThreshold: this.config.summaryThreshold,
        lastSummaryAt: 0,
        metadata: {
          createdAt: Date.now(),
          updatedAt: Date.now(),
          messageCount: 0,
          summaryCount: 0,
        },
      };

      // Set system prompt if provided
      if (options.systemPrompt) {
        this.setSystemPrompt(conversationId, options.systemPrompt);
      }

      this.windows.set(conversationId, window);
      logger.info({ conversationId, maxTokens }, 'Created new context window');
    }

    return window;
  }

  /**
   * Set or update system prompt
   */
  setSystemPrompt(conversationId: string, prompt: string): void {
    const window = this.getOrCreateWindow(conversationId);
    
    const tokenCount = countMessageTokens({ role: 'system', content: prompt });
    
    // Remove old system prompt tokens from total
    if (window.systemPrompt) {
      window.totalTokens -= window.systemPrompt.tokenCount;
    }

    window.systemPrompt = {
      id: `system-${Date.now()}`,
      role: 'system',
      content: prompt,
      timestamp: Date.now(),
      tokenCount,
      importance: 1.0, // System prompt is always max importance
    };

    window.totalTokens += tokenCount;
    window.metadata.updatedAt = Date.now();

    logger.debug({ conversationId, tokens: tokenCount }, 'System prompt set');
  }

  /**
   * Add a message to the conversation
   */
  async addMessage(
    conversationId: string,
    message: Omit<ChatMessage, 'tool_calls'> & { tool_calls?: any[] },
    options: AddMessageOptions = {}
  ): Promise<ContextMessage> {
    const window = this.getOrCreateWindow(conversationId);
    
    const tokenCount = countMessageTokens({
      role: message.role,
      content: message.content,
      name: message.name,
    });

    // Calculate importance based on role and options
    const importance = options.importance ?? this.calculateImportance(message);

    const contextMessage: ContextMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      role: message.role,
      content: message.content,
      name: message.name,
      toolCalls: message.tool_calls?.map(tc => ({
        id: tc.id,
        type: 'function' as const,
        function: tc.function,
      })),
      toolCallId: message.tool_call_id,
      timestamp: Date.now(),
      tokenCount,
      importance,
      metadata: options.metadata,
    };

    // Check if we need to make room
    const availableTokens = this.getAvailableTokens(window);
    if (tokenCount > availableTokens && !options.forceInclude) {
      // Need to summarize or prune
      await this.makeRoom(window, tokenCount);
    }

    // Add message
    window.messages.push(contextMessage);
    window.totalTokens += tokenCount;
    window.metadata.messageCount++;
    window.metadata.updatedAt = Date.now();

    // Check if we should trigger summarization
    if (this.shouldSummarize(window)) {
      await this.summarizeOldMessages(window);
    }

    // Persist if enabled
    if (this.config.autoPersist) {
      this.persistMessage(conversationId, contextMessage);
    }

    logger.debug({ 
      conversationId, 
      messageId: contextMessage.id, 
      tokens: tokenCount,
      totalTokens: window.totalTokens,
    }, 'Message added to context');

    return contextMessage;
  }

  /**
   * Add tool result message
   */
  async addToolResult(
    conversationId: string,
    toolCallId: string,
    result: any
  ): Promise<ContextMessage> {
    const resultContent = typeof result === 'string' 
      ? result 
      : JSON.stringify(result, null, 2);

    return this.addMessage(conversationId, {
      role: 'tool',
      content: resultContent,
      tool_call_id: toolCallId,
    }, {
      importance: 0.6, // Tool results are moderately important
      metadata: { toolResult: result },
    });
  }

  /**
   * Get messages formatted for OpenAI API
   */
  getMessagesForAPI(conversationId: string): ChatMessage[] {
    const window = this.windows.get(conversationId);
    if (!window) return [];

    const messages: ChatMessage[] = [];

    // Add system prompt first
    if (window.systemPrompt) {
      messages.push({
        role: 'system',
        content: window.systemPrompt.content,
      });
    }

    // Add conversation messages
    for (const msg of window.messages) {
      const apiMessage: ChatMessage = {
        role: msg.role,
        content: msg.content,
      };

      if (msg.name) apiMessage.name = msg.name;
      if (msg.toolCallId) apiMessage.tool_call_id = msg.toolCallId;
      if (msg.toolCalls) {
        apiMessage.tool_calls = msg.toolCalls.map(tc => ({
          id: tc.id,
          type: tc.type,
          function: tc.function,
        }));
      }

      messages.push(apiMessage);
    }

    return messages;
  }

  /**
   * Get context statistics
   */
  getStats(conversationId: string): {
    totalTokens: number;
    maxTokens: number;
    availableTokens: number;
    usagePercentage: number;
    messageCount: number;
    summaryCount: number;
  } | null {
    const window = this.windows.get(conversationId);
    if (!window) return null;

    const available = this.getAvailableTokens(window);
    const usable = window.maxTokens - window.reservedForOutput;

    return {
      totalTokens: window.totalTokens,
      maxTokens: window.maxTokens,
      availableTokens: available,
      usagePercentage: Math.round((window.totalTokens / usable) * 100),
      messageCount: window.metadata.messageCount,
      summaryCount: window.metadata.summaryCount,
    };
  }

  /**
   * Clear conversation context
   */
  clear(conversationId: string): void {
    this.windows.delete(conversationId);
    logger.info({ conversationId }, 'Context window cleared');
  }

  /**
   * Clear all context windows
   */
  clearAll(): void {
    this.windows.clear();
    logger.info('All context windows cleared');
  }

  // ============= Private Methods =============

  private getAvailableTokens(window: ContextWindow): number {
    return window.maxTokens - window.reservedForOutput - window.totalTokens;
  }

  private shouldSummarize(window: ContextWindow): boolean {
    if (window.messages.length < this.config.minMessagesBeforeSummary) {
      return false;
    }

    const usable = window.maxTokens - window.reservedForOutput;
    const usageRatio = window.totalTokens / usable;

    return usageRatio >= window.summaryThreshold;
  }

  private calculateImportance(message: { role: string; content: string }): number {
    // Base importance by role
    let importance = 0.5;

    switch (message.role) {
      case 'system':
        importance = 1.0;
        break;
      case 'user':
        importance = 0.8;
        break;
      case 'assistant':
        importance = 0.7;
        break;
      case 'tool':
        importance = 0.6;
        break;
    }

    // Boost importance for longer messages (likely more substantive)
    const contentLength = message.content.length;
    if (contentLength > 500) importance += 0.1;
    if (contentLength > 1000) importance += 0.1;

    // Boost for questions (likely important context)
    if (message.content.includes('?')) importance += 0.1;

    // Boost for code blocks
    if (message.content.includes('```')) importance += 0.15;

    return Math.min(1.0, importance);
  }

  private async makeRoom(window: ContextWindow, neededTokens: number): Promise<void> {
    const targetTokens = window.totalTokens - neededTokens - 1000; // Buffer

    // First, try summarizing old messages
    if (window.messages.length >= this.config.minMessagesBeforeSummary) {
      await this.summarizeOldMessages(window);
    }

    // If still not enough room, prune low-importance messages
    if (window.totalTokens > targetTokens) {
      this.pruneByImportance(window, targetTokens);
    }
  }

  private async summarizeOldMessages(window: ContextWindow): Promise<void> {
    const preserveCount = this.config.preserveRecentMessages;
    const messagesToSummarize = window.messages.slice(0, -preserveCount);

    if (messagesToSummarize.length < 3) return; // Not enough to summarize

    // Skip already summarized messages
    const unsummarized = messagesToSummarize.filter(m => !m.metadata?.summarized);
    if (unsummarized.length < 3) return;

    logger.info({ 
      conversationId: window.conversationId, 
      messageCount: unsummarized.length 
    }, 'Summarizing old messages');

    try {
      const openai = getOpenAIService();
      if (!openai.isAvailable()) {
        logger.warn('OpenAI not available for summarization, pruning instead');
        this.pruneOldMessages(window, preserveCount);
        return;
      }

      // Create summary prompt
      const conversationText = unsummarized
        .map(m => `${m.role.toUpperCase()}: ${m.content.slice(0, 500)}`)
        .join('\n\n');

      const summaryPrompt = `Summarize the following conversation segment, preserving key information, decisions, and context that would be important for continuing the conversation:

${conversationText}

Provide a concise summary (200-300 words) that captures:
1. Main topics discussed
2. Key decisions or conclusions
3. Important context or constraints mentioned
4. Any pending items or questions`;

      const result = await openai.createChatCompletion({
        model: this.config.summarizationModel,
        messages: [
          { role: 'system', content: 'You are a conversation summarizer. Create concise, information-dense summaries.' },
          { role: 'user', content: summaryPrompt },
        ],
        temperature: 0.3,
        max_tokens: 500,
      });

      if (result.content) {
        // Calculate tokens saved
        const originalTokens = unsummarized.reduce((sum, m) => sum + m.tokenCount, 0);
        const summaryTokens = countMessageTokens({ role: 'assistant', content: result.content });

        // Create summary message
        const summaryMessage: ContextMessage = {
          id: `summary-${Date.now()}`,
          role: 'assistant',
          content: `[CONVERSATION SUMMARY]\n${result.content}`,
          timestamp: Date.now(),
          tokenCount: summaryTokens,
          importance: 0.9, // Summaries are important
          metadata: {
            summarized: true,
            originalMessageIds: unsummarized.map(m => m.id),
          },
        };

        // Remove old messages and add summary
        window.messages = [summaryMessage, ...window.messages.slice(-preserveCount)];
        window.totalTokens = window.totalTokens - originalTokens + summaryTokens;
        window.lastSummaryAt = Date.now();
        window.metadata.summaryCount++;

        logger.info({
          conversationId: window.conversationId,
          tokensSaved: originalTokens - summaryTokens,
          newTotalTokens: window.totalTokens,
        }, 'Messages summarized');
      }
    } catch (error: any) {
      logger.error({ error: error.message }, 'Failed to summarize messages');
      // Fallback to simple pruning
      this.pruneOldMessages(window, preserveCount);
    }
  }

  private pruneOldMessages(window: ContextWindow, preserveCount: number): void {
    const removed = window.messages.splice(0, window.messages.length - preserveCount);
    const removedTokens = removed.reduce((sum, m) => sum + m.tokenCount, 0);
    window.totalTokens -= removedTokens;

    logger.info({
      conversationId: window.conversationId,
      removedCount: removed.length,
      removedTokens,
    }, 'Pruned old messages');
  }

  private pruneByImportance(window: ContextWindow, targetTokens: number): void {
    // Sort by importance (keep higher importance)
    const sorted = [...window.messages].sort((a, b) => b.importance - a.importance);
    
    let currentTokens = window.systemPrompt?.tokenCount || 0;
    const keepMessages: ContextMessage[] = [];

    for (const msg of sorted) {
      if (currentTokens + msg.tokenCount <= targetTokens) {
        keepMessages.push(msg);
        currentTokens += msg.tokenCount;
      }
    }

    // Restore chronological order
    keepMessages.sort((a, b) => a.timestamp - b.timestamp);

    window.messages = keepMessages;
    window.totalTokens = currentTokens + (window.systemPrompt?.tokenCount || 0);

    logger.info({
      conversationId: window.conversationId,
      keptCount: keepMessages.length,
      totalTokens: window.totalTokens,
    }, 'Pruned by importance');
  }

  private async persistMessage(
    conversationId: string,
    message: ContextMessage
  ): Promise<void> {
    try {
      const db = getDatabaseService();
      await db.addMessage(conversationId, {
        role: message.role,
        content: message.content,
        toolCalls: message.toolCalls ? JSON.stringify(message.toolCalls) : undefined,
        toolCallId: message.toolCallId,
        tokensUsed: message.tokenCount,
      });
    } catch (error: any) {
      logger.warn({ error: error.message }, 'Failed to persist message');
    }
  }

  /**
   * Load conversation from database
   */
  async loadFromDatabase(conversationId: string): Promise<ContextWindow | null> {
    try {
      const db = getDatabaseService();
      const messages = db.getMessages(conversationId, { limit: 100, order: 'asc' });

      if (messages.length === 0) return null;

      const window = this.getOrCreateWindow(conversationId);

      for (const msg of messages) {
        const tokenCount = countMessageTokens({
          role: msg.role,
          content: msg.content,
        });

        window.messages.push({
          id: msg.id,
          role: msg.role as any,
          content: msg.content,
          toolCalls: msg.toolCalls ? JSON.parse(msg.toolCalls) : undefined,
          toolCallId: msg.toolCallId,
          timestamp: msg.createdAt,
          tokenCount,
          importance: this.calculateImportance({ role: msg.role, content: msg.content }),
        });

        window.totalTokens += tokenCount;
      }

      window.metadata.messageCount = messages.length;
      
      logger.info({ conversationId, messageCount: messages.length }, 'Loaded conversation from database');
      return window;
    } catch (error: any) {
      logger.error({ error: error.message }, 'Failed to load conversation from database');
      return null;
    }
  }
}

// ============= Singleton Export =============

let contextManagerInstance: ContextManager | null = null;

export function getContextManager(): ContextManager {
  if (!contextManagerInstance) {
    contextManagerInstance = new ContextManager();
  }
  return contextManagerInstance;
}

export function resetContextManager(): void {
  if (contextManagerInstance) {
    contextManagerInstance.clearAll();
  }
  contextManagerInstance = null;
}
