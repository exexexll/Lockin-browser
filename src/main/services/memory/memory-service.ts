/**
 * Sid 2.0 Memory Service
 * 
 * Comprehensive persistent memory system using sql.js (matching main app database)
 * 
 * Features:
 * - Stores ALL conversation history indefinitely
 * - Tracks user preferences and patterns
 * - Indexes memories for semantic retrieval
 * - Integrates with browser data (history, bookmarks, tabs)
 * - Provides context injection for AI conversations
 * 
 * @module memory-service
 */

import initSqlJs, { Database as SqlJsDatabase } from 'sql.js';
import * as path from 'path';
import * as fs from 'fs';
import { app } from 'electron';
import { EventEmitter } from 'events';
import { v4 as uuidv4 } from 'uuid';

// ============= Types =============

export interface ConversationMemory {
  id: string;
  sessionId: string;
  timestamp: number;
  role: 'user' | 'assistant' | 'system';
  content: string;
  topics: string[];
  sentiment: 'positive' | 'negative' | 'neutral';
  importance: number;
  browserContext?: {
    activeUrl?: string;
    activeTitle?: string;
    tabCount?: number;
  };
  tokenCount: number;
  metadata?: Record<string, any>;
}

export interface SemanticMemory {
  id: string;
  category: string;
  fact: string;
  confidence: number;
  sourceIds: string[];
  createdAt: number;
  updatedAt: number;
  confirmations: number;
}

export interface BrowserMemory {
  id: string;
  type: 'history' | 'bookmark' | 'tab_session' | 'download' | 'search';
  url?: string;
  title?: string;
  content?: string;
  timestamp: number;
  visitCount?: number;
  duration?: number;
  metadata?: Record<string, any>;
}

export interface MemorySearchOptions {
  query?: string;
  types?: Array<'conversation' | 'semantic' | 'browser'>;
  timeRange?: { start?: number; end?: number };
  limit?: number;
  minRelevance?: number;
  includeBrowserContext?: boolean;
  topics?: string[];
}

export interface MemoryContext {
  recentMessages: ConversationMemory[];
  relevantPastConversations: ConversationMemory[];
  userFacts: SemanticMemory[];
  browserHistory: BrowserMemory[];
  currentBrowserState?: {
    tabs: Array<{ url: string; title: string; isActive: boolean }>;
    recentSearches: string[];
    frequentSites: Array<{ url: string; visitCount: number }>;
  };
  totalTokens: number;
}

export interface MemoryStats {
  totalConversations: number;
  totalMessages: number;
  totalSemanticFacts: number;
  totalBrowserEntries: number;
  oldestMemory: number | null;
  newestMemory: number | null;
  storageSize: number;
}

// ============= Memory Service =============

export class MemoryService extends EventEmitter {
  private db: SqlJsDatabase | null = null;
  private SQL: any = null;
  private dbPath: string;
  private initialized: boolean = false;
  private saveTimeout: NodeJS.Timeout | null = null;
  
  // In-memory caches
  private recentMessagesCache: ConversationMemory[] = [];
  private semanticCache: Map<string, SemanticMemory> = new Map();
  private topicIndex: Map<string, Set<string>> = new Map();

  constructor() {
    super();
    const userDataPath = app.getPath('userData');
    this.dbPath = path.join(userDataPath, 'sid-memory.db');
  }

  // ============= Initialization =============

  async initialize(): Promise<void> {
    if (this.initialized) return;

    try {
      const dir = path.dirname(this.dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      this.SQL = await initSqlJs();

      // Load existing database or create new
      if (fs.existsSync(this.dbPath)) {
        const buffer = fs.readFileSync(this.dbPath);
        this.db = new this.SQL.Database(buffer);
      } else {
        this.db = new this.SQL.Database();
      }

      this.createSchema();
      await this.loadCaches();

      this.initialized = true;
      console.log('[MemoryService] Initialized with database at:', this.dbPath);
    } catch (error) {
      console.error('[MemoryService] Failed to initialize:', error);
      throw error;
    }
  }

  private createSchema(): void {
    if (!this.db) return;

    // Conversation memories table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS conversation_memories (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        topics TEXT,
        sentiment TEXT DEFAULT 'neutral',
        importance REAL DEFAULT 0.5,
        browser_context TEXT,
        token_count INTEGER DEFAULT 0,
        metadata TEXT,
        created_at INTEGER DEFAULT (strftime('%s', 'now') * 1000)
      )
    `);

    this.db.run(`CREATE INDEX IF NOT EXISTS idx_conv_session ON conversation_memories(session_id)`);
    this.db.run(`CREATE INDEX IF NOT EXISTS idx_conv_timestamp ON conversation_memories(timestamp DESC)`);

    // Semantic memories table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS semantic_memories (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        fact TEXT NOT NULL,
        confidence REAL DEFAULT 0.5,
        source_ids TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        confirmations INTEGER DEFAULT 1
      )
    `);

    // Browser memories table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS browser_memories (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        url TEXT,
        title TEXT,
        content TEXT,
        timestamp INTEGER NOT NULL,
        visit_count INTEGER DEFAULT 1,
        duration INTEGER,
        metadata TEXT,
        created_at INTEGER DEFAULT (strftime('%s', 'now') * 1000)
      )
    `);

    // Sessions table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        started_at INTEGER NOT NULL,
        ended_at INTEGER,
        message_count INTEGER DEFAULT 0,
        summary TEXT,
        topics TEXT,
        metadata TEXT
      )
    `);

    this.scheduleSave();
  }

  private async loadCaches(): Promise<void> {
    if (!this.db) return;

    // Load recent messages
    const recentStmt = this.db.prepare(`
      SELECT * FROM conversation_memories 
      ORDER BY timestamp DESC 
      LIMIT 100
    `);
    
    while (recentStmt.step()) {
      const row = recentStmt.getAsObject();
      this.recentMessagesCache.push(this.rowToConversationMemory(row));
    }
    recentStmt.free();

    // Load semantic memories
    const semanticStmt = this.db.prepare(`
      SELECT * FROM semantic_memories 
      ORDER BY confidence DESC
    `);
    
    while (semanticStmt.step()) {
      const row = semanticStmt.getAsObject();
      const memory = this.rowToSemanticMemory(row);
      this.semanticCache.set(memory.id, memory);
    }
    semanticStmt.free();

    // Build topic index
    for (const msg of this.recentMessagesCache) {
      for (const topic of msg.topics) {
        if (!this.topicIndex.has(topic)) {
          this.topicIndex.set(topic, new Set());
        }
        this.topicIndex.get(topic)!.add(msg.id);
      }
    }

    console.log(`[MemoryService] Loaded ${this.recentMessagesCache.length} messages, ${this.semanticCache.size} facts`);
  }

  private scheduleSave(): void {
    if (this.saveTimeout) clearTimeout(this.saveTimeout);
    this.saveTimeout = setTimeout(() => this.saveToFile(), 5000);
  }

  private saveToFile(): void {
    if (!this.db) return;
    try {
      const data = this.db.export();
      const buffer = Buffer.from(data);
      fs.writeFileSync(this.dbPath, buffer);
    } catch (error) {
      console.error('[MemoryService] Failed to save:', error);
    }
  }

  // ============= Conversation Memory Operations =============

  async storeMessage(message: Omit<ConversationMemory, 'id'>): Promise<string> {
    if (!this.db) throw new Error('Database not initialized');

    const id = `msg-${Date.now()}-${uuidv4().slice(0, 8)}`;

    this.db.run(`
      INSERT INTO conversation_memories 
      (id, session_id, timestamp, role, content, topics, sentiment, importance, browser_context, token_count, metadata)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      id,
      message.sessionId,
      message.timestamp,
      message.role,
      message.content,
      JSON.stringify(message.topics || []),
      message.sentiment || 'neutral',
      message.importance || 0.5,
      message.browserContext ? JSON.stringify(message.browserContext) : null,
      message.tokenCount || 0,
      message.metadata ? JSON.stringify(message.metadata) : null
    ]);

    // Update cache
    const fullMessage: ConversationMemory = { id, ...message };
    this.recentMessagesCache.unshift(fullMessage);
    if (this.recentMessagesCache.length > 100) {
      this.recentMessagesCache.pop();
    }

    // Update topic index
    for (const topic of message.topics || []) {
      if (!this.topicIndex.has(topic)) {
        this.topicIndex.set(topic, new Set());
      }
      this.topicIndex.get(topic)!.add(id);
    }

    this.scheduleSave();
    this.emit('messageStored', fullMessage);
    return id;
  }

  getSessionHistory(sessionId: string, limit: number = 50): ConversationMemory[] {
    if (!this.db) return [];

    const results: ConversationMemory[] = [];
    const stmt = this.db.prepare(`
      SELECT * FROM conversation_memories 
      WHERE session_id = ? 
      ORDER BY timestamp ASC 
      LIMIT ?
    `);
    stmt.bind([sessionId, limit]);

    while (stmt.step()) {
      results.push(this.rowToConversationMemory(stmt.getAsObject()));
    }
    stmt.free();

    return results;
  }

  getRecentMessages(limit: number = 20): ConversationMemory[] {
    return this.recentMessagesCache.slice(0, limit);
  }

  searchConversations(query: string, options: MemorySearchOptions = {}): ConversationMemory[] {
    if (!this.db) return [];
    const limit = options.limit || 20;

    // Use LIKE search since sql.js doesn't have FTS5 built-in
    const results: ConversationMemory[] = [];
    const stmt = this.db.prepare(`
      SELECT * FROM conversation_memories 
      WHERE content LIKE ?
      ORDER BY timestamp DESC
      LIMIT ?
    `);
    stmt.bind([`%${query}%`, limit]);

    while (stmt.step()) {
      results.push(this.rowToConversationMemory(stmt.getAsObject()));
    }
    stmt.free();

    return results;
  }

  getMessagesByTopic(topic: string, limit: number = 20): ConversationMemory[] {
    const messageIds = this.topicIndex.get(topic.toLowerCase());
    if (!messageIds || messageIds.size === 0) return [];

    return this.recentMessagesCache
      .filter(m => messageIds.has(m.id))
      .slice(0, limit);
  }

  // ============= Semantic Memory Operations =============

  async storeFact(fact: Omit<SemanticMemory, 'id' | 'createdAt' | 'updatedAt' | 'confirmations'>): Promise<string> {
    if (!this.db) throw new Error('Database not initialized');

    // Check for existing similar fact
    const existing = this.findSimilarFact(fact.category, fact.fact);
    
    if (existing) {
      // Update existing
      const newConfidence = Math.min(1.0, existing.confidence + 0.1);
      const sourceIds = [...new Set([...existing.sourceIds, ...fact.sourceIds])].slice(-10);
      
      this.db.run(`
        UPDATE semantic_memories 
        SET confidence = ?, updated_at = ?, confirmations = confirmations + 1, source_ids = ?
        WHERE id = ?
      `, [newConfidence, Date.now(), JSON.stringify(sourceIds), existing.id]);

      existing.confidence = newConfidence;
      existing.updatedAt = Date.now();
      existing.confirmations++;
      existing.sourceIds = sourceIds;
      
      this.scheduleSave();
      return existing.id;
    }

    // Create new fact
    const id = `fact-${Date.now()}-${uuidv4().slice(0, 8)}`;
    const now = Date.now();

    this.db.run(`
      INSERT INTO semantic_memories 
      (id, category, fact, confidence, source_ids, created_at, updated_at, confirmations)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    `, [
      id,
      fact.category,
      fact.fact,
      fact.confidence,
      JSON.stringify(fact.sourceIds),
      now,
      now
    ]);

    const fullFact: SemanticMemory = {
      id,
      ...fact,
      createdAt: now,
      updatedAt: now,
      confirmations: 1,
    };
    this.semanticCache.set(id, fullFact);

    this.scheduleSave();
    this.emit('factStored', fullFact);
    return id;
  }

  getFactsByCategory(category: string): SemanticMemory[] {
    return Array.from(this.semanticCache.values())
      .filter(f => f.category === category)
      .sort((a, b) => b.confidence - a.confidence);
  }

  getHighConfidenceFacts(minConfidence: number = 0.7): SemanticMemory[] {
    return Array.from(this.semanticCache.values())
      .filter(f => f.confidence >= minConfidence)
      .sort((a, b) => b.confidence - a.confidence);
  }

  private findSimilarFact(category: string, fact: string): SemanticMemory | null {
    const normalized = fact.toLowerCase().trim();
    
    for (const existing of this.semanticCache.values()) {
      if (existing.category === category) {
        const existingNorm = existing.fact.toLowerCase().trim();
        if (existingNorm === normalized || this.calculateSimilarity(existingNorm, normalized) > 0.8) {
          return existing;
        }
      }
    }
    return null;
  }

  private calculateSimilarity(a: string, b: string): number {
    const wordsA = new Set(a.split(/\s+/));
    const wordsB = new Set(b.split(/\s+/));
    const intersection = new Set([...wordsA].filter(x => wordsB.has(x)));
    const union = new Set([...wordsA, ...wordsB]);
    return intersection.size / union.size;
  }

  // ============= Browser Memory Operations =============

  async storeBrowserActivity(activity: Omit<BrowserMemory, 'id'>): Promise<string> {
    if (!this.db) throw new Error('Database not initialized');

    const id = `browser-${Date.now()}-${uuidv4().slice(0, 8)}`;

    this.db.run(`
      INSERT INTO browser_memories 
      (id, type, url, title, content, timestamp, visit_count, duration, metadata)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      id,
      activity.type,
      activity.url || null,
      activity.title || null,
      activity.content || null,
      activity.timestamp,
      activity.visitCount || 1,
      activity.duration || null,
      activity.metadata ? JSON.stringify(activity.metadata) : null
    ]);

    this.scheduleSave();
    return id;
  }

  getRecentBrowserHistory(limit: number = 50): BrowserMemory[] {
    if (!this.db) return [];

    const results: BrowserMemory[] = [];
    const stmt = this.db.prepare(`
      SELECT * FROM browser_memories 
      WHERE type = 'history'
      ORDER BY timestamp DESC 
      LIMIT ?
    `);
    stmt.bind([limit]);

    while (stmt.step()) {
      results.push(this.rowToBrowserMemory(stmt.getAsObject()));
    }
    stmt.free();

    return results;
  }

  getFrequentSites(limit: number = 20): BrowserMemory[] {
    if (!this.db) return [];

    const results: BrowserMemory[] = [];
    const stmt = this.db.prepare(`
      SELECT url, title, SUM(visit_count) as total_visits, MAX(timestamp) as last_visit
      FROM browser_memories 
      WHERE type = 'history' AND url IS NOT NULL
      GROUP BY url
      ORDER BY total_visits DESC 
      LIMIT ?
    `);
    stmt.bind([limit]);

    while (stmt.step()) {
      const row = stmt.getAsObject() as any;
      results.push({
        id: row.url,
        type: 'history',
        url: row.url,
        title: row.title,
        timestamp: row.last_visit,
        visitCount: row.total_visits,
      });
    }
    stmt.free();

    return results;
  }

  searchBrowserHistory(query: string, limit: number = 20): BrowserMemory[] {
    if (!this.db) return [];

    const results: BrowserMemory[] = [];
    const stmt = this.db.prepare(`
      SELECT * FROM browser_memories 
      WHERE (title LIKE ? OR url LIKE ? OR content LIKE ?)
      ORDER BY timestamp DESC
      LIMIT ?
    `);
    const likeQuery = `%${query}%`;
    stmt.bind([likeQuery, likeQuery, likeQuery, limit]);

    while (stmt.step()) {
      results.push(this.rowToBrowserMemory(stmt.getAsObject()));
    }
    stmt.free();

    return results;
  }

  async storeSearchQuery(query: string): Promise<void> {
    await this.storeBrowserActivity({
      type: 'search',
      content: query,
      timestamp: Date.now(),
    });
  }

  getRecentSearches(limit: number = 20): string[] {
    if (!this.db) return [];

    const results: string[] = [];
    const stmt = this.db.prepare(`
      SELECT DISTINCT content FROM browser_memories 
      WHERE type = 'search'
      ORDER BY timestamp DESC 
      LIMIT ?
    `);
    stmt.bind([limit]);

    while (stmt.step()) {
      const row = stmt.getAsObject() as any;
      if (row.content) results.push(row.content);
    }
    stmt.free();

    return results;
  }

  // ============= Context Building =============

  async buildMemoryContext(options: {
    currentQuery?: string;
    sessionId?: string;
    maxTokens?: number;
    includeUserFacts?: boolean;
    includeBrowserHistory?: boolean;
    includeRecentSearches?: boolean;
  } = {}): Promise<MemoryContext> {
    const maxTokens = options.maxTokens || 4000;
    let usedTokens = 0;

    const context: MemoryContext = {
      recentMessages: [],
      relevantPastConversations: [],
      userFacts: [],
      browserHistory: [],
      totalTokens: 0,
    };

    // Get recent messages from current session
    if (options.sessionId) {
      const sessionMessages = this.getSessionHistory(options.sessionId, 20);
      for (const msg of sessionMessages) {
        if (usedTokens + msg.tokenCount > maxTokens * 0.4) break;
        context.recentMessages.push(msg);
        usedTokens += msg.tokenCount;
      }
    }

    // Get user facts
    if (options.includeUserFacts !== false) {
      const facts = this.getHighConfidenceFacts(0.6);
      const factTokens = facts.reduce((sum, f) => sum + this.estimateTokens(f.fact), 0);
      if (usedTokens + factTokens < maxTokens * 0.6) {
        context.userFacts = facts;
        usedTokens += factTokens;
      }
    }

    // Search for relevant past conversations
    if (options.currentQuery) {
      const relevantMessages = this.searchConversations(options.currentQuery, { limit: 10 });
      
      for (const msg of relevantMessages) {
        if (context.recentMessages.some(m => m.id === msg.id)) continue;
        if (usedTokens + msg.tokenCount > maxTokens * 0.8) break;
        context.relevantPastConversations.push(msg);
        usedTokens += msg.tokenCount;
      }
    }

    // Include browser context
    if (options.includeBrowserHistory !== false) {
      const recentHistory = this.getRecentBrowserHistory(10);
      const historyTokens = recentHistory.reduce((sum, h) => 
        sum + this.estimateTokens(`${h.title} ${h.url}`), 0);
      
      if (usedTokens + historyTokens < maxTokens) {
        context.browserHistory = recentHistory;
        usedTokens += historyTokens;
      }

      context.currentBrowserState = {
        tabs: [],
        recentSearches: options.includeRecentSearches !== false 
          ? this.getRecentSearches(5) 
          : [],
        frequentSites: this.getFrequentSites(5).map(s => ({
          url: s.url!,
          visitCount: s.visitCount || 1,
        })),
      };
    }

    context.totalTokens = usedTokens;
    return context;
  }

  formatContextForPrompt(context: MemoryContext): string {
    const parts: string[] = [];

    if (context.userFacts.length > 0) {
      parts.push('## What I Know About You');
      for (const fact of context.userFacts) {
        parts.push(`- ${fact.fact} (confidence: ${Math.round(fact.confidence * 100)}%)`);
      }
      parts.push('');
    }

    if (context.browserHistory.length > 0) {
      parts.push('## Your Recent Browser Activity');
      for (const item of context.browserHistory.slice(0, 5)) {
        const time = new Date(item.timestamp).toLocaleString();
        parts.push(`- [${time}] ${item.title || 'Untitled'} (${item.url})`);
      }
      parts.push('');
    }

    if (context.currentBrowserState?.recentSearches.length) {
      parts.push('## Your Recent Searches');
      parts.push(context.currentBrowserState.recentSearches.join(', '));
      parts.push('');
    }

    if (context.relevantPastConversations.length > 0) {
      parts.push('## Relevant Past Conversations');
      for (const msg of context.relevantPastConversations.slice(0, 5)) {
        const time = new Date(msg.timestamp).toLocaleString();
        const preview = msg.content.length > 200 ? msg.content.slice(0, 200) + '...' : msg.content;
        parts.push(`[${time}] ${msg.role}: ${preview}`);
      }
      parts.push('');
    }

    return parts.join('\n');
  }

  // ============= Memory Management =============

  async clearAllMemories(): Promise<void> {
    if (!this.db) return;

    this.db.run(`DELETE FROM conversation_memories`);
    this.db.run(`DELETE FROM semantic_memories`);
    this.db.run(`DELETE FROM browser_memories`);
    this.db.run(`DELETE FROM sessions`);

    this.recentMessagesCache = [];
    this.semanticCache.clear();
    this.topicIndex.clear();

    this.scheduleSave();
    this.emit('memoriesCleared');
    console.log('[MemoryService] All memories cleared');
  }

  async clearConversationMemories(): Promise<void> {
    if (!this.db) return;

    this.db.run(`DELETE FROM conversation_memories`);
    this.db.run(`DELETE FROM sessions`);

    this.recentMessagesCache = [];
    this.topicIndex.clear();

    this.scheduleSave();
    this.emit('conversationsCleared');
  }

  async clearBrowserMemories(): Promise<void> {
    if (!this.db) return;

    this.db.run(`DELETE FROM browser_memories`);
    this.scheduleSave();
    this.emit('browserMemoriesCleared');
  }

  getStats(): MemoryStats {
    if (!this.db) {
      return {
        totalConversations: 0,
        totalMessages: 0,
        totalSemanticFacts: 0,
        totalBrowserEntries: 0,
        oldestMemory: null,
        newestMemory: null,
        storageSize: 0,
      };
    }

    const getCount = (sql: string): number => {
      const stmt = this.db!.prepare(sql);
      stmt.step();
      const result = stmt.getAsObject() as any;
      stmt.free();
      return result.count || 0;
    };

    const getValue = (sql: string, key: string): number | null => {
      const stmt = this.db!.prepare(sql);
      stmt.step();
      const result = stmt.getAsObject() as any;
      stmt.free();
      return result[key] || null;
    };

    let storageSize = 0;
    try {
      if (fs.existsSync(this.dbPath)) {
        storageSize = fs.statSync(this.dbPath).size;
      }
    } catch {}

    return {
      totalConversations: getCount(`SELECT COUNT(DISTINCT session_id) as count FROM conversation_memories`),
      totalMessages: getCount(`SELECT COUNT(*) as count FROM conversation_memories`),
      totalSemanticFacts: getCount(`SELECT COUNT(*) as count FROM semantic_memories`),
      totalBrowserEntries: getCount(`SELECT COUNT(*) as count FROM browser_memories`),
      oldestMemory: getValue(`SELECT MIN(timestamp) as ts FROM conversation_memories`, 'ts'),
      newestMemory: getValue(`SELECT MAX(timestamp) as ts FROM conversation_memories`, 'ts'),
      storageSize,
    };
  }

  exportMemories(): {
    conversations: ConversationMemory[];
    facts: SemanticMemory[];
    browser: BrowserMemory[];
    exportedAt: number;
  } {
    if (!this.db) {
      return { conversations: [], facts: [], browser: [], exportedAt: Date.now() };
    }

    const conversations: ConversationMemory[] = [];
    const facts: SemanticMemory[] = [];
    const browser: BrowserMemory[] = [];

    // Export conversations
    const convStmt = this.db.prepare(`SELECT * FROM conversation_memories ORDER BY timestamp`);
    while (convStmt.step()) {
      conversations.push(this.rowToConversationMemory(convStmt.getAsObject()));
    }
    convStmt.free();

    // Export facts
    const factStmt = this.db.prepare(`SELECT * FROM semantic_memories`);
    while (factStmt.step()) {
      facts.push(this.rowToSemanticMemory(factStmt.getAsObject()));
    }
    factStmt.free();

    // Export browser
    const browserStmt = this.db.prepare(`SELECT * FROM browser_memories ORDER BY timestamp`);
    while (browserStmt.step()) {
      browser.push(this.rowToBrowserMemory(browserStmt.getAsObject()));
    }
    browserStmt.free();

    return { conversations, facts, browser, exportedAt: Date.now() };
  }

  // ============= Utility Methods =============

  private rowToConversationMemory(row: any): ConversationMemory {
    return {
      id: row.id,
      sessionId: row.session_id,
      timestamp: row.timestamp,
      role: row.role,
      content: row.content,
      topics: row.topics ? JSON.parse(row.topics) : [],
      sentiment: row.sentiment || 'neutral',
      importance: row.importance || 0.5,
      browserContext: row.browser_context ? JSON.parse(row.browser_context) : undefined,
      tokenCount: row.token_count || 0,
      metadata: row.metadata ? JSON.parse(row.metadata) : undefined,
    };
  }

  private rowToSemanticMemory(row: any): SemanticMemory {
    return {
      id: row.id,
      category: row.category,
      fact: row.fact,
      confidence: row.confidence,
      sourceIds: row.source_ids ? JSON.parse(row.source_ids) : [],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      confirmations: row.confirmations || 1,
    };
  }

  private rowToBrowserMemory(row: any): BrowserMemory {
    return {
      id: row.id,
      type: row.type,
      url: row.url,
      title: row.title,
      content: row.content,
      timestamp: row.timestamp,
      visitCount: row.visit_count,
      duration: row.duration,
      metadata: row.metadata ? JSON.parse(row.metadata) : undefined,
    };
  }

  private estimateTokens(text: string): number {
    if (!text) return 0;
    return Math.ceil(text.length / 4);
  }

  // ============= Cleanup =============

  async shutdown(): Promise<void> {
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
    }
    this.saveToFile();
    if (this.db) {
      this.db.close();
      this.db = null;
    }
    this.initialized = false;
    console.log('[MemoryService] Shutdown complete');
  }
}

// ============= Singleton Export =============

let memoryServiceInstance: MemoryService | null = null;

export function getMemoryService(): MemoryService {
  if (!memoryServiceInstance) {
    memoryServiceInstance = new MemoryService();
  }
  return memoryServiceInstance;
}

export async function initializeMemoryService(): Promise<MemoryService> {
  const service = getMemoryService();
  await service.initialize();
  return service;
}

export async function shutdownMemoryService(): Promise<void> {
  if (memoryServiceInstance) {
    await memoryServiceInstance.shutdown();
    memoryServiceInstance = null;
  }
}
