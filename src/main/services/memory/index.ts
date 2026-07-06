/**
 * Memory Module Index
 * 
 * Central export for all memory-related services and types.
 * 
 * @module memory
 */

// Memory Service
export { 
  MemoryService,
  getMemoryService,
  initializeMemoryService,
  shutdownMemoryService,
} from './memory-service';
export type {
  ConversationMemory,
  SemanticMemory,
  BrowserMemory,
  MemorySearchOptions,
  MemoryContext,
  MemoryStats,
} from './memory-service';

// Browser Data Aggregator
export {
  BrowserDataAggregator,
  getBrowserDataAggregator,
  shutdownBrowserDataAggregator,
} from './browser-data-aggregator';
export type {
  TabInfo,
  SessionInfo,
  BookmarkInfo,
  DownloadInfo,
  BrowsingPattern,
  BrowserState,
  AggregatorConfig,
} from './browser-data-aggregator';

// Fact Extractor
export {
  FactExtractor,
  getFactExtractor,
} from './fact-extractor';
export type {
  ExtractedFact,
  FactCategory,
} from './fact-extractor';

// IPC Handlers
export {
  registerMemoryIPCHandlers,
  broadcastMemoryEvent,
} from './memory-ipc-handlers';
