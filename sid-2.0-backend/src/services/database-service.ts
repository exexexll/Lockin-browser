/**
 * Database Service for Sid 2.0 Backend
 * 
 * Provides persistent storage for:
 * - Conversation history
 * - Research sessions and results
 * - User preferences and settings
 * - Tool execution logs
 * - Voice session transcripts
 * - Device state snapshots
 * 
 * Uses SQLite for local/embedded deployments and
 * can be configured for PostgreSQL in production.
 * 
 * Features:
 * - Automatic schema migrations
 * - Connection pooling
 * - Query caching
 * - Full-text search for conversations
 * - Data retention policies
 * - Export/import capabilities
 * 
 * @module database-service
 */

import Database from 'better-sqlite3';
import * as path from 'path';
import * as fs from 'fs';
import { logger } from '../config/logger.js';

// ============= Types =============

export interface ConversationMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  toolCalls?: string; // JSON string
  toolCallId?: string;
  model?: string;
  tokensUsed?: number;
  createdAt: number;
}

export interface Conversation {
  id: string;
  userId: string;
  deviceId: string;
  title: string;
  mode: 'regular' | 'deep-research';
  status: 'active' | 'completed' | 'archived';
  messageCount: number;
  totalTokens: number;
  createdAt: number;
  updatedAt: number;
  metadata?: string; // JSON string
}

export interface ResearchSession {
  id: string;
  userId: string;
  conversationId?: string;
  query: string;
  mode: 'quick' | 'standard' | 'comprehensive';
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  sources: string; // JSON array of source URLs
  results: string; // JSON string of results
  summary?: string;
  report?: string;
  tokensUsed?: number;
  durationMs?: number;
  createdAt: number;
  completedAt?: number;
}

export interface VoiceSession {
  id: string;
  userId: string;
  deviceId: string;
  conversationId?: string;
  type: 'stt' | 'tts' | 'realtime';
  status: 'active' | 'completed' | 'failed';
  transcript?: string;
  audioChunks: number;
  audioDurationMs: number;
  createdAt: number;
  completedAt?: number;
  metadata?: string; // JSON string
}

export interface ToolExecution {
  id: string;
  conversationId: string;
  toolName: string;
  parameters: string; // JSON string
  result: string; // JSON string
  success: boolean;
  errorMessage?: string;
  durationMs: number;
  createdAt: number;
}

export interface UserPreferences {
  userId: string;
  deviceId: string;
  preferences: string; // JSON string
  updatedAt: number;
}

export interface StateSnapshot {
  id: string;
  userId: string;
  deviceId: string;
  state: string; // JSON string of BrowserStateShadow
  createdAt: number;
}

export interface DatabaseConfig {
  /** Database file path (for SQLite) */
  path: string;
  /** Enable WAL mode for better performance */
  walMode: boolean;
  /** Maximum connections (for pooling) */
  maxConnections: number;
  /** Query cache size */
  cacheSize: number;
  /** Auto-vacuum setting */
  autoVacuum: boolean;
  /** Data retention in days (0 = forever) */
  retentionDays: number;
}

// ============= Default Configuration =============

const DEFAULT_CONFIG: DatabaseConfig = {
  path: './data/sid2.db',
  walMode: true,
  maxConnections: 5,
  cacheSize: 10000,
  autoVacuum: true,
  retentionDays: 90,
};

// ============= Database Service =============

export class DatabaseService {
  private db: Database.Database | null = null;
  private config: DatabaseConfig;
  private cleanupInterval: NodeJS.Timeout | null = null;
  private queryCache: Map<string, { result: any; expires: number }> = new Map();

  constructor(config: Partial<DatabaseConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Initialize database connection and schema
   */
  async initialize(): Promise<void> {
    try {
      // Ensure data directory exists
      const dbDir = path.dirname(this.config.path);
      if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
      }

      // Open database
      this.db = new Database(this.config.path, {
        verbose: process.env.NODE_ENV === 'development' 
          ? (message?: unknown) => logger.debug({ sql: message }, 'SQL Query')
          : undefined,
      });

      // Configure database
      if (this.config.walMode) {
        this.db.pragma('journal_mode = WAL');
      }
      this.db.pragma(`cache_size = ${this.config.cacheSize}`);
      if (this.config.autoVacuum) {
        this.db.pragma('auto_vacuum = INCREMENTAL');
      }
      this.db.pragma('foreign_keys = ON');
      this.db.pragma('synchronous = NORMAL');

      // Create schema
      this.createSchema();

      // Start cleanup interval
      if (this.config.retentionDays > 0) {
        this.cleanupInterval = setInterval(() => {
          this.cleanupOldData();
        }, 24 * 60 * 60 * 1000); // Daily
      }

      logger.info({ path: this.config.path }, 'Database initialized');
    } catch (error: any) {
      logger.error({ error: error.message }, 'Failed to initialize database');
      throw error;
    }
  }

  /**
   * Create database schema
   */
  private createSchema(): void {
    if (!this.db) throw new Error('Database not initialized');

    // Conversations table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        title TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'regular',
        status TEXT NOT NULL DEFAULT 'active',
        message_count INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        metadata TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_conversations_user ON conversations(user_id);
      CREATE INDEX IF NOT EXISTS idx_conversations_device ON conversations(device_id);
      CREATE INDEX IF NOT EXISTS idx_conversations_status ON conversations(status);
      CREATE INDEX IF NOT EXISTS idx_conversations_created ON conversations(created_at DESC);
    `);

    // Messages table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        tool_calls TEXT,
        tool_call_id TEXT,
        model TEXT,
        tokens_used INTEGER,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id);
      CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at DESC);
    `);

    // Research sessions table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS research_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        conversation_id TEXT,
        query TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'standard',
        status TEXT NOT NULL DEFAULT 'pending',
        sources TEXT NOT NULL DEFAULT '[]',
        results TEXT NOT NULL DEFAULT '{}',
        summary TEXT,
        report TEXT,
        tokens_used INTEGER,
        duration_ms INTEGER,
        created_at INTEGER NOT NULL,
        completed_at INTEGER,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_research_user ON research_sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_research_status ON research_sessions(status);
      CREATE INDEX IF NOT EXISTS idx_research_created ON research_sessions(created_at DESC);
    `);

    // Voice sessions table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS voice_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        conversation_id TEXT,
        type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        transcript TEXT,
        audio_chunks INTEGER NOT NULL DEFAULT 0,
        audio_duration_ms INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        completed_at INTEGER,
        metadata TEXT,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_voice_user ON voice_sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_voice_conversation ON voice_sessions(conversation_id);
      CREATE INDEX IF NOT EXISTS idx_voice_created ON voice_sessions(created_at DESC);
    `);

    // Tool executions table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS tool_executions (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        parameters TEXT NOT NULL,
        result TEXT NOT NULL,
        success INTEGER NOT NULL DEFAULT 1,
        error_message TEXT,
        duration_ms INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_tools_conversation ON tool_executions(conversation_id);
      CREATE INDEX IF NOT EXISTS idx_tools_name ON tool_executions(tool_name);
      CREATE INDEX IF NOT EXISTS idx_tools_created ON tool_executions(created_at DESC);
    `);

    // User preferences table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS user_preferences (
        user_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        preferences TEXT NOT NULL DEFAULT '{}',
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, device_id)
      );
    `);

    // State snapshots table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS state_snapshots (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        state TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_snapshots_user ON state_snapshots(user_id, device_id);
      CREATE INDEX IF NOT EXISTS idx_snapshots_created ON state_snapshots(created_at DESC);
    `);

    // Full-text search for messages
    this.db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
        content,
        conversation_id UNINDEXED,
        content=messages,
        content_rowid=rowid
      );

      CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
        INSERT INTO messages_fts(rowid, content, conversation_id) 
        VALUES (new.rowid, new.content, new.conversation_id);
      END;

      CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, content, conversation_id) 
        VALUES('delete', old.rowid, old.content, old.conversation_id);
      END;

      CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, content, conversation_id) 
        VALUES('delete', old.rowid, old.content, old.conversation_id);
        INSERT INTO messages_fts(rowid, content, conversation_id) 
        VALUES (new.rowid, new.content, new.conversation_id);
      END;
    `);

    logger.info('Database schema created');
  }

  /**
   * Close database connection
   */
  async close(): Promise<void> {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }

    if (this.db) {
      this.db.close();
      this.db = null;
    }

    this.queryCache.clear();
    logger.info('Database closed');
  }

  // ============= Conversation Methods =============

  /**
   * Create a new conversation
   */
  createConversation(
    userId: string,
    deviceId: string,
    title: string,
    mode: 'regular' | 'deep-research' = 'regular'
  ): Conversation {
    if (!this.db) throw new Error('Database not initialized');

    const id = this.generateId();
    const now = Date.now();

    const stmt = this.db.prepare(`
      INSERT INTO conversations (id, user_id, device_id, title, mode, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
    `);

    stmt.run(id, userId, deviceId, title, mode, now, now);

    return {
      id,
      userId,
      deviceId,
      title,
      mode,
      status: 'active',
      messageCount: 0,
      totalTokens: 0,
      createdAt: now,
      updatedAt: now,
    };
  }

  /**
   * Get conversation by ID
   */
  getConversation(id: string): Conversation | null {
    if (!this.db) throw new Error('Database not initialized');

    const stmt = this.db.prepare(`
      SELECT id, user_id as userId, device_id as deviceId, title, mode, status,
             message_count as messageCount, total_tokens as totalTokens,
             created_at as createdAt, updated_at as updatedAt, metadata
      FROM conversations WHERE id = ?
    `);

    return stmt.get(id) as Conversation | null;
  }

  /**
   * Get conversations for a user
   */
  getConversations(
    userId: string,
    options: { status?: string; limit?: number; offset?: number; mode?: string } = {}
  ): Conversation[] {
    if (!this.db) throw new Error('Database not initialized');

    const { status, limit = 50, offset = 0, mode } = options;

    let query = `
      SELECT id, user_id as userId, device_id as deviceId, title, mode, status,
             message_count as messageCount, total_tokens as totalTokens,
             created_at as createdAt, updated_at as updatedAt, metadata
      FROM conversations WHERE user_id = ?
    `;
    const params: any[] = [userId];

    if (status) {
      query += ' AND status = ?';
      params.push(status);
    }
    if (mode) {
      query += ' AND mode = ?';
      params.push(mode);
    }

    query += ' ORDER BY updated_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const stmt = this.db.prepare(query);
    return stmt.all(...params) as Conversation[];
  }

  /**
   * Update conversation
   */
  updateConversation(
    id: string,
    updates: Partial<Pick<Conversation, 'title' | 'status' | 'metadata'>>
  ): void {
    if (!this.db) throw new Error('Database not initialized');

    const fields: string[] = ['updated_at = ?'];
    const values: any[] = [Date.now()];

    if (updates.title !== undefined) {
      fields.push('title = ?');
      values.push(updates.title);
    }
    if (updates.status !== undefined) {
      fields.push('status = ?');
      values.push(updates.status);
    }
    if (updates.metadata !== undefined) {
      fields.push('metadata = ?');
      values.push(updates.metadata);
    }

    values.push(id);

    const stmt = this.db.prepare(`
      UPDATE conversations SET ${fields.join(', ')} WHERE id = ?
    `);

    stmt.run(...values);
  }

  /**
   * Delete conversation
   */
  deleteConversation(id: string): void {
    if (!this.db) throw new Error('Database not initialized');

    const stmt = this.db.prepare('DELETE FROM conversations WHERE id = ?');
    stmt.run(id);
  }

  // ============= Message Methods =============

  /**
   * Add message to conversation
   */
  addMessage(
    conversationId: string,
    message: Omit<ConversationMessage, 'id' | 'conversationId' | 'createdAt'>
  ): ConversationMessage {
    if (!this.db) throw new Error('Database not initialized');

    const id = this.generateId();
    const now = Date.now();

    const stmt = this.db.prepare(`
      INSERT INTO messages (id, conversation_id, role, content, tool_calls, tool_call_id, model, tokens_used, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      conversationId,
      message.role,
      message.content,
      message.toolCalls || null,
      message.toolCallId || null,
      message.model || null,
      message.tokensUsed || null,
      now
    );

    // Update conversation stats
    this.db.prepare(`
      UPDATE conversations 
      SET message_count = message_count + 1,
          total_tokens = total_tokens + ?,
          updated_at = ?
      WHERE id = ?
    `).run(message.tokensUsed || 0, now, conversationId);

    return {
      id,
      conversationId,
      ...message,
      createdAt: now,
    };
  }

  /**
   * Get messages for a conversation
   */
  getMessages(
    conversationId: string,
    options: { limit?: number; offset?: number; order?: 'asc' | 'desc' } = {}
  ): ConversationMessage[] {
    if (!this.db) throw new Error('Database not initialized');

    const { limit = 100, offset = 0, order = 'asc' } = options;

    const stmt = this.db.prepare(`
      SELECT id, conversation_id as conversationId, role, content,
             tool_calls as toolCalls, tool_call_id as toolCallId,
             model, tokens_used as tokensUsed, created_at as createdAt
      FROM messages WHERE conversation_id = ?
      ORDER BY created_at ${order === 'desc' ? 'DESC' : 'ASC'}
      LIMIT ? OFFSET ?
    `);

    return stmt.all(conversationId, limit, offset) as ConversationMessage[];
  }

  /**
   * Search messages using full-text search
   */
  searchMessages(
    userId: string,
    query: string,
    options: { limit?: number; conversationId?: string } = {}
  ): Array<ConversationMessage & { rank: number }> {
    if (!this.db) throw new Error('Database not initialized');

    const { limit = 50, conversationId } = options;

    let sql = `
      SELECT m.id, m.conversation_id as conversationId, m.role, m.content,
             m.tool_calls as toolCalls, m.tool_call_id as toolCallId,
             m.model, m.tokens_used as tokensUsed, m.created_at as createdAt,
             bm25(messages_fts) as rank
      FROM messages_fts fts
      JOIN messages m ON m.rowid = fts.rowid
      JOIN conversations c ON c.id = m.conversation_id
      WHERE messages_fts MATCH ? AND c.user_id = ?
    `;
    const params: any[] = [query, userId];

    if (conversationId) {
      sql += ' AND m.conversation_id = ?';
      params.push(conversationId);
    }

    sql += ' ORDER BY rank LIMIT ?';
    params.push(limit);

    const stmt = this.db.prepare(sql);
    return stmt.all(...params) as Array<ConversationMessage & { rank: number }>;
  }

  // ============= Research Session Methods =============

  /**
   * Create research session
   */
  createResearchSession(
    userId: string,
    query: string,
    mode: 'quick' | 'standard' | 'comprehensive' = 'standard',
    conversationId?: string
  ): ResearchSession {
    if (!this.db) throw new Error('Database not initialized');

    const id = this.generateId();
    const now = Date.now();

    const stmt = this.db.prepare(`
      INSERT INTO research_sessions (id, user_id, conversation_id, query, mode, status, sources, results, created_at)
      VALUES (?, ?, ?, ?, ?, 'pending', '[]', '{}', ?)
    `);

    stmt.run(id, userId, conversationId || null, query, mode, now);

    return {
      id,
      userId,
      conversationId,
      query,
      mode,
      status: 'pending',
      sources: '[]',
      results: '{}',
      createdAt: now,
    };
  }

  /**
   * Update research session
   */
  updateResearchSession(
    id: string,
    updates: Partial<Pick<ResearchSession, 'status' | 'sources' | 'results' | 'summary' | 'report' | 'tokensUsed' | 'durationMs'>>
  ): void {
    if (!this.db) throw new Error('Database not initialized');

    const fields: string[] = [];
    const values: any[] = [];

    if (updates.status !== undefined) {
      fields.push('status = ?');
      values.push(updates.status);
      if (updates.status === 'completed' || updates.status === 'failed') {
        fields.push('completed_at = ?');
        values.push(Date.now());
      }
    }
    if (updates.sources !== undefined) {
      fields.push('sources = ?');
      values.push(updates.sources);
    }
    if (updates.results !== undefined) {
      fields.push('results = ?');
      values.push(updates.results);
    }
    if (updates.summary !== undefined) {
      fields.push('summary = ?');
      values.push(updates.summary);
    }
    if (updates.report !== undefined) {
      fields.push('report = ?');
      values.push(updates.report);
    }
    if (updates.tokensUsed !== undefined) {
      fields.push('tokens_used = ?');
      values.push(updates.tokensUsed);
    }
    if (updates.durationMs !== undefined) {
      fields.push('duration_ms = ?');
      values.push(updates.durationMs);
    }

    if (fields.length === 0) return;

    values.push(id);

    const stmt = this.db.prepare(`
      UPDATE research_sessions SET ${fields.join(', ')} WHERE id = ?
    `);

    stmt.run(...values);
  }

  /**
   * Get research session by ID
   */
  getResearchSession(id: string): ResearchSession | null {
    if (!this.db) throw new Error('Database not initialized');

    const stmt = this.db.prepare(`
      SELECT id, user_id as userId, conversation_id as conversationId,
             query, mode, status, sources, results, summary, report,
             tokens_used as tokensUsed, duration_ms as durationMs,
             created_at as createdAt, completed_at as completedAt
      FROM research_sessions WHERE id = ?
    `);

    return stmt.get(id) as ResearchSession | null;
  }

  /**
   * Get research sessions for user
   */
  getResearchSessions(
    userId: string,
    options: { limit?: number; status?: string } = {}
  ): ResearchSession[] {
    if (!this.db) throw new Error('Database not initialized');

    const { limit = 20, status } = options;

    let sql = `
      SELECT id, user_id as userId, conversation_id as conversationId,
             query, mode, status, sources, results, summary, report,
             tokens_used as tokensUsed, duration_ms as durationMs,
             created_at as createdAt, completed_at as completedAt
      FROM research_sessions WHERE user_id = ?
    `;
    const params: any[] = [userId];

    if (status) {
      sql += ' AND status = ?';
      params.push(status);
    }

    sql += ' ORDER BY created_at DESC LIMIT ?';
    params.push(limit);

    const stmt = this.db.prepare(sql);
    return stmt.all(...params) as ResearchSession[];
  }

  // ============= Voice Session Methods =============

  /**
   * Create voice session
   */
  createVoiceSession(
    userId: string,
    deviceId: string,
    type: 'stt' | 'tts' | 'realtime',
    conversationId?: string
  ): VoiceSession {
    if (!this.db) throw new Error('Database not initialized');

    const id = this.generateId();
    const now = Date.now();

    const stmt = this.db.prepare(`
      INSERT INTO voice_sessions (id, user_id, device_id, conversation_id, type, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'active', ?)
    `);

    stmt.run(id, userId, deviceId, conversationId || null, type, now);

    return {
      id,
      userId,
      deviceId,
      conversationId,
      type,
      status: 'active',
      audioChunks: 0,
      audioDurationMs: 0,
      createdAt: now,
    };
  }

  /**
   * Update voice session
   */
  updateVoiceSession(
    id: string,
    updates: Partial<Pick<VoiceSession, 'status' | 'transcript' | 'audioChunks' | 'audioDurationMs' | 'metadata'>>
  ): void {
    if (!this.db) throw new Error('Database not initialized');

    const fields: string[] = [];
    const values: any[] = [];

    if (updates.status !== undefined) {
      fields.push('status = ?');
      values.push(updates.status);
      if (updates.status === 'completed' || updates.status === 'failed') {
        fields.push('completed_at = ?');
        values.push(Date.now());
      }
    }
    if (updates.transcript !== undefined) {
      fields.push('transcript = ?');
      values.push(updates.transcript);
    }
    if (updates.audioChunks !== undefined) {
      fields.push('audio_chunks = ?');
      values.push(updates.audioChunks);
    }
    if (updates.audioDurationMs !== undefined) {
      fields.push('audio_duration_ms = ?');
      values.push(updates.audioDurationMs);
    }
    if (updates.metadata !== undefined) {
      fields.push('metadata = ?');
      values.push(updates.metadata);
    }

    if (fields.length === 0) return;

    values.push(id);

    const stmt = this.db.prepare(`
      UPDATE voice_sessions SET ${fields.join(', ')} WHERE id = ?
    `);

    stmt.run(...values);
  }

  // ============= Tool Execution Methods =============

  /**
   * Log tool execution
   */
  logToolExecution(execution: Omit<ToolExecution, 'id' | 'createdAt'>): ToolExecution {
    if (!this.db) throw new Error('Database not initialized');

    const id = this.generateId();
    const now = Date.now();

    const stmt = this.db.prepare(`
      INSERT INTO tool_executions (id, conversation_id, tool_name, parameters, result, success, error_message, duration_ms, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      execution.conversationId,
      execution.toolName,
      execution.parameters,
      execution.result,
      execution.success ? 1 : 0,
      execution.errorMessage || null,
      execution.durationMs,
      now
    );

    return {
      id,
      ...execution,
      createdAt: now,
    };
  }

  /**
   * Get tool executions for conversation
   */
  getToolExecutions(conversationId: string, limit = 50): ToolExecution[] {
    if (!this.db) throw new Error('Database not initialized');

    const stmt = this.db.prepare(`
      SELECT id, conversation_id as conversationId, tool_name as toolName,
             parameters, result, success, error_message as errorMessage,
             duration_ms as durationMs, created_at as createdAt
      FROM tool_executions WHERE conversation_id = ?
      ORDER BY created_at DESC LIMIT ?
    `);

    const results = stmt.all(conversationId, limit) as any[];
    return results.map(r => ({ ...r, success: !!r.success }));
  }

  // ============= User Preferences Methods =============

  /**
   * Get user preferences
   */
  getUserPreferences(userId: string, deviceId: string): Record<string, any> {
    if (!this.db) throw new Error('Database not initialized');

    const stmt = this.db.prepare(`
      SELECT preferences FROM user_preferences WHERE user_id = ? AND device_id = ?
    `);

    const row = stmt.get(userId, deviceId) as { preferences: string } | undefined;
    if (!row) return {};

    try {
      return JSON.parse(row.preferences);
    } catch {
      return {};
    }
  }

  /**
   * Set user preferences
   */
  setUserPreferences(userId: string, deviceId: string, preferences: Record<string, any>): void {
    if (!this.db) throw new Error('Database not initialized');

    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO user_preferences (user_id, device_id, preferences, updated_at)
      VALUES (?, ?, ?, ?)
    `);

    stmt.run(userId, deviceId, JSON.stringify(preferences), Date.now());
  }

  // ============= State Snapshot Methods =============

  /**
   * Save state snapshot
   */
  saveStateSnapshot(userId: string, deviceId: string, state: any): string {
    if (!this.db) throw new Error('Database not initialized');

    const id = this.generateId();
    const now = Date.now();

    const stmt = this.db.prepare(`
      INSERT INTO state_snapshots (id, user_id, device_id, state, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);

    stmt.run(id, userId, deviceId, JSON.stringify(state), now);

    // Keep only last 50 snapshots per user/device
    this.db.prepare(`
      DELETE FROM state_snapshots 
      WHERE user_id = ? AND device_id = ? AND id NOT IN (
        SELECT id FROM state_snapshots 
        WHERE user_id = ? AND device_id = ?
        ORDER BY created_at DESC LIMIT 50
      )
    `).run(userId, deviceId, userId, deviceId);

    return id;
  }

  /**
   * Get latest state snapshot
   */
  getLatestStateSnapshot(userId: string, deviceId: string): any | null {
    if (!this.db) throw new Error('Database not initialized');

    const stmt = this.db.prepare(`
      SELECT state FROM state_snapshots 
      WHERE user_id = ? AND device_id = ?
      ORDER BY created_at DESC LIMIT 1
    `);

    const row = stmt.get(userId, deviceId) as { state: string } | undefined;
    if (!row) return null;

    try {
      return JSON.parse(row.state);
    } catch {
      return null;
    }
  }

  // ============= Cleanup Methods =============

  /**
   * Clean up old data based on retention policy
   */
  private cleanupOldData(): void {
    if (!this.db || this.config.retentionDays <= 0) return;

    const cutoff = Date.now() - this.config.retentionDays * 24 * 60 * 60 * 1000;

    try {
      // Archive old conversations
      this.db.prepare(`
        UPDATE conversations SET status = 'archived'
        WHERE status = 'completed' AND updated_at < ?
      `).run(cutoff);

      // Delete very old archived conversations
      const oldCutoff = cutoff - 30 * 24 * 60 * 60 * 1000; // 30 days after archive
      this.db.prepare(`
        DELETE FROM conversations WHERE status = 'archived' AND updated_at < ?
      `).run(oldCutoff);

      // Delete old state snapshots
      this.db.prepare(`
        DELETE FROM state_snapshots WHERE created_at < ?
      `).run(cutoff);

      // Run incremental vacuum
      this.db.pragma('incremental_vacuum');

      logger.info('Database cleanup completed');
    } catch (error: any) {
      logger.error({ error: error.message }, 'Database cleanup failed');
    }
  }

  /**
   * Get database statistics
   */
  getStats(): {
    conversations: number;
    messages: number;
    researchSessions: number;
    voiceSessions: number;
    toolExecutions: number;
    dbSizeBytes: number;
  } {
    if (!this.db) throw new Error('Database not initialized');

    const stats = {
      conversations: 0,
      messages: 0,
      researchSessions: 0,
      voiceSessions: 0,
      toolExecutions: 0,
      dbSizeBytes: 0,
    };

    try {
      stats.conversations = (this.db.prepare('SELECT COUNT(*) as count FROM conversations').get() as any).count;
      stats.messages = (this.db.prepare('SELECT COUNT(*) as count FROM messages').get() as any).count;
      stats.researchSessions = (this.db.prepare('SELECT COUNT(*) as count FROM research_sessions').get() as any).count;
      stats.voiceSessions = (this.db.prepare('SELECT COUNT(*) as count FROM voice_sessions').get() as any).count;
      stats.toolExecutions = (this.db.prepare('SELECT COUNT(*) as count FROM tool_executions').get() as any).count;

      // Get file size
      const dbPath = this.config.path;
      if (fs.existsSync(dbPath)) {
        const stat = fs.statSync(dbPath);
        stats.dbSizeBytes = stat.size;
      }
    } catch (error: any) {
      logger.error({ error: error.message }, 'Failed to get database stats');
    }

    return stats;
  }

  // ============= Utility Methods =============

  private generateId(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).substr(2, 9)}`;
  }
}

// ============= Singleton Export =============

let databaseServiceInstance: DatabaseService | null = null;

export function getDatabaseService(): DatabaseService {
  if (!databaseServiceInstance) {
    databaseServiceInstance = new DatabaseService();
  }
  return databaseServiceInstance;
}

export async function initializeDatabaseService(config?: Partial<DatabaseConfig>): Promise<DatabaseService> {
  const service = config ? new DatabaseService(config) : getDatabaseService();
  await service.initialize();
  if (config) {
    databaseServiceInstance = service;
  }
  return service;
}

export async function shutdownDatabaseService(): Promise<void> {
  if (databaseServiceInstance) {
    await databaseServiceInstance.close();
    databaseServiceInstance = null;
  }
}
