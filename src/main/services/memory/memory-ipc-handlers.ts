/**
 * Memory IPC Handlers
 * 
 * Exposes memory service functionality to the renderer process:
 * - Store and retrieve conversation memories
 * - Access user facts and preferences
 * - Query browser history and patterns
 * - Build AI context with memory injection
 * - Memory management (clear, export)
 * 
 * @module memory-ipc-handlers
 */

import { ipcMain, BrowserWindow } from 'electron';
import { 
  getMemoryService, 
  initializeMemoryService,
  ConversationMemory,
  SemanticMemory,
  BrowserMemory,
  MemoryContext,
  MemoryStats,
} from './memory-service';
import { getBrowserDataAggregator, BrowserState } from './browser-data-aggregator';
import { getFactExtractor } from './fact-extractor';

// ============= Types =============

export interface MemoryIPCRequest {
  type: string;
  data?: any;
}

export interface MemoryIPCResponse {
  success: boolean;
  data?: any;
  error?: string;
}

// ============= Handler Registration =============

export function registerMemoryIPCHandlers(): void {
  console.log('[MemoryIPC] Registering handlers...');

  // ============= Initialization =============

  ipcMain.handle('memory:initialize', async (): Promise<MemoryIPCResponse> => {
    try {
      await initializeMemoryService();
      return { success: true };
    } catch (error: any) {
      console.error('[MemoryIPC] Initialize error:', error);
      return { success: false, error: error.message };
    }
  });

  // ============= Conversation Memory =============

  /**
   * Store a conversation message
   */
  ipcMain.handle('memory:store-message', async (
    _event,
    message: Omit<ConversationMemory, 'id'>
  ): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      const factExtractor = getFactExtractor();

      // Extract topics and sentiment
      const topics = factExtractor.extractTopics(message.content);
      const sentiment = factExtractor.analyzeSentiment(message.content);

      // Store message with enriched data
      const id = await memoryService.storeMessage({
        ...message,
        topics: topics.length > 0 ? topics : message.topics || [],
        sentiment: sentiment || message.sentiment,
      });

      // Queue for fact extraction if user message
      if (message.role === 'user') {
        factExtractor.queueForExtraction({
          id,
          ...message,
          topics,
          sentiment,
        });
      }

      return { success: true, data: { id } };
    } catch (error: any) {
      console.error('[MemoryIPC] Store message error:', error);
      return { success: false, error: error.message };
    }
  });

  /**
   * Get session history
   */
  ipcMain.handle('memory:get-session-history', async (
    _event,
    sessionId: string,
    limit?: number
  ): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      const messages = memoryService.getSessionHistory(sessionId, limit);
      return { success: true, data: messages };
    } catch (error: any) {
      console.error('[MemoryIPC] Get session history error:', error);
      return { success: false, error: error.message };
    }
  });

  /**
   * Get recent messages across all sessions
   */
  ipcMain.handle('memory:get-recent-messages', async (
    _event,
    limit?: number
  ): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      const messages = memoryService.getRecentMessages(limit);
      return { success: true, data: messages };
    } catch (error: any) {
      console.error('[MemoryIPC] Get recent messages error:', error);
      return { success: false, error: error.message };
    }
  });

  /**
   * Search conversation memories
   */
  ipcMain.handle('memory:search-conversations', async (
    _event,
    query: string,
    options?: { limit?: number; timeRange?: { start?: number; end?: number } }
  ): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      const results = memoryService.searchConversations(query, options);
      return { success: true, data: results };
    } catch (error: any) {
      console.error('[MemoryIPC] Search conversations error:', error);
      return { success: false, error: error.message };
    }
  });

  /**
   * Get messages by topic
   */
  ipcMain.handle('memory:get-by-topic', async (
    _event,
    topic: string,
    limit?: number
  ): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      const messages = memoryService.getMessagesByTopic(topic, limit);
      return { success: true, data: messages };
    } catch (error: any) {
      console.error('[MemoryIPC] Get by topic error:', error);
      return { success: false, error: error.message };
    }
  });

  // ============= Semantic Memory (User Facts) =============

  /**
   * Store a user fact
   */
  ipcMain.handle('memory:store-fact', async (
    _event,
    fact: { category: string; fact: string; confidence: number; sourceIds: string[] }
  ): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      const id = await memoryService.storeFact(fact);
      return { success: true, data: { id } };
    } catch (error: any) {
      console.error('[MemoryIPC] Store fact error:', error);
      return { success: false, error: error.message };
    }
  });

  /**
   * Get facts by category
   */
  ipcMain.handle('memory:get-facts-by-category', async (
    _event,
    category: string
  ): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      const facts = memoryService.getFactsByCategory(category);
      return { success: true, data: facts };
    } catch (error: any) {
      console.error('[MemoryIPC] Get facts error:', error);
      return { success: false, error: error.message };
    }
  });

  /**
   * Get all high-confidence facts
   */
  ipcMain.handle('memory:get-all-facts', async (
    _event,
    minConfidence?: number
  ): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      const facts = memoryService.getHighConfidenceFacts(minConfidence);
      return { success: true, data: facts };
    } catch (error: any) {
      console.error('[MemoryIPC] Get all facts error:', error);
      return { success: false, error: error.message };
    }
  });

  // ============= Browser Memory =============

  /**
   * Store browser activity
   */
  ipcMain.handle('memory:store-browser-activity', async (
    _event,
    activity: Omit<BrowserMemory, 'id'>
  ): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      const id = await memoryService.storeBrowserActivity(activity);
      return { success: true, data: { id } };
    } catch (error: any) {
      console.error('[MemoryIPC] Store browser activity error:', error);
      return { success: false, error: error.message };
    }
  });

  /**
   * Get recent browser history
   */
  ipcMain.handle('memory:get-browser-history', async (
    _event,
    limit?: number
  ): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      const history = memoryService.getRecentBrowserHistory(limit);
      return { success: true, data: history };
    } catch (error: any) {
      console.error('[MemoryIPC] Get browser history error:', error);
      return { success: false, error: error.message };
    }
  });

  /**
   * Get frequently visited sites
   */
  ipcMain.handle('memory:get-frequent-sites', async (
    _event,
    limit?: number
  ): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      const sites = memoryService.getFrequentSites(limit);
      return { success: true, data: sites };
    } catch (error: any) {
      console.error('[MemoryIPC] Get frequent sites error:', error);
      return { success: false, error: error.message };
    }
  });

  /**
   * Search browser history
   */
  ipcMain.handle('memory:search-browser-history', async (
    _event,
    query: string,
    limit?: number
  ): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      const results = memoryService.searchBrowserHistory(query, limit);
      return { success: true, data: results };
    } catch (error: any) {
      console.error('[MemoryIPC] Search browser history error:', error);
      return { success: false, error: error.message };
    }
  });

  /**
   * Store a search query
   */
  ipcMain.handle('memory:store-search-query', async (
    _event,
    query: string
  ): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      await memoryService.storeSearchQuery(query);
      return { success: true };
    } catch (error: any) {
      console.error('[MemoryIPC] Store search query error:', error);
      return { success: false, error: error.message };
    }
  });

  /**
   * Get recent searches
   */
  ipcMain.handle('memory:get-recent-searches', async (
    _event,
    limit?: number
  ): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      const searches = memoryService.getRecentSearches(limit);
      return { success: true, data: searches };
    } catch (error: any) {
      console.error('[MemoryIPC] Get recent searches error:', error);
      return { success: false, error: error.message };
    }
  });

  // ============= Context Building =============

  /**
   * Build comprehensive memory context for AI
   */
  ipcMain.handle('memory:build-context', async (
    _event,
    options?: {
      currentQuery?: string;
      sessionId?: string;
      maxTokens?: number;
      includeUserFacts?: boolean;
      includeBrowserHistory?: boolean;
    }
  ): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      const aggregator = getBrowserDataAggregator();

      // Build memory context
      const context = await memoryService.buildMemoryContext(options);

      // Add current browser state
      const browserState = await aggregator.getCurrentState();
      context.currentBrowserState = {
        tabs: browserState.tabs.map(t => ({
          url: t.url,
          title: t.title,
          isActive: t.isActive,
        })),
        recentSearches: memoryService.getRecentSearches(5),
        frequentSites: browserState.patterns.topDomains.map(d => ({
          url: d.domain,
          visitCount: d.visits,
        })),
      };

      return { success: true, data: context };
    } catch (error: any) {
      console.error('[MemoryIPC] Build context error:', error);
      return { success: false, error: error.message };
    }
  });

  /**
   * Get formatted context string for AI prompt
   */
  ipcMain.handle('memory:get-context-prompt', async (
    _event,
    options?: {
      currentQuery?: string;
      sessionId?: string;
      maxTokens?: number;
    }
  ): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      const aggregator = getBrowserDataAggregator();

      // Build context
      const context = await memoryService.buildMemoryContext(options);

      // Format for prompt
      const memoryPrompt = memoryService.formatContextForPrompt(context);
      const browserPrompt = await aggregator.getContextForAI();

      const fullPrompt = `${memoryPrompt}\n${browserPrompt}`;

      return { success: true, data: { prompt: fullPrompt, tokens: context.totalTokens } };
    } catch (error: any) {
      console.error('[MemoryIPC] Get context prompt error:', error);
      return { success: false, error: error.message };
    }
  });

  /**
   * Get current browser state
   */
  ipcMain.handle('memory:get-browser-state', async (): Promise<MemoryIPCResponse> => {
    try {
      const aggregator = getBrowserDataAggregator();
      const state = await aggregator.getCurrentState();
      return { success: true, data: state };
    } catch (error: any) {
      console.error('[MemoryIPC] Get browser state error:', error);
      return { success: false, error: error.message };
    }
  });

  // ============= Memory Management =============

  /**
   * Get memory statistics
   */
  ipcMain.handle('memory:get-stats', async (): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      const stats = memoryService.getStats();
      return { success: true, data: stats };
    } catch (error: any) {
      console.error('[MemoryIPC] Get stats error:', error);
      return { success: false, error: error.message };
    }
  });

  /**
   * Clear all memories
   */
  ipcMain.handle('memory:clear-all', async (): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      await memoryService.clearAllMemories();
      return { success: true };
    } catch (error: any) {
      console.error('[MemoryIPC] Clear all error:', error);
      return { success: false, error: error.message };
    }
  });

  /**
   * Clear only conversation memories
   */
  ipcMain.handle('memory:clear-conversations', async (): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      await memoryService.clearConversationMemories();
      return { success: true };
    } catch (error: any) {
      console.error('[MemoryIPC] Clear conversations error:', error);
      return { success: false, error: error.message };
    }
  });

  /**
   * Clear only browser memories
   */
  ipcMain.handle('memory:clear-browser', async (): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      await memoryService.clearBrowserMemories();
      return { success: true };
    } catch (error: any) {
      console.error('[MemoryIPC] Clear browser error:', error);
      return { success: false, error: error.message };
    }
  });

  /**
   * Export all memories
   */
  ipcMain.handle('memory:export', async (): Promise<MemoryIPCResponse> => {
    try {
      const memoryService = getMemoryService();
      const exportData = memoryService.exportMemories();
      return { success: true, data: exportData };
    } catch (error: any) {
      console.error('[MemoryIPC] Export error:', error);
      return { success: false, error: error.message };
    }
  });

  console.log('[MemoryIPC] Handlers registered successfully');
}

// ============= Broadcast Helpers =============

/**
 * Broadcast memory event to all windows
 */
export function broadcastMemoryEvent(
  eventName: string,
  data: any
): void {
  const windows = BrowserWindow.getAllWindows();
  for (const window of windows) {
    if (!window.isDestroyed()) {
      window.webContents.send(`memory:${eventName}`, data);
    }
  }
}
