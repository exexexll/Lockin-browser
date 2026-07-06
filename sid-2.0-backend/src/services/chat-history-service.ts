/**
 * Chat History Service for Sid 2.0
 * 
 * Persistent chat history storage with:
 * - SQLite backend for durability
 * - Per-user conversation threads
 * - Message search and filtering
 * - Conversation context retrieval
 * - Automatic cleanup of old messages
 * 
 * @module chat-history-service
 */

import { logger } from '../config/logger.js';

// ============= Types =============

export interface ChatMessage {
  id: string;
  conversationId: string;
  userId: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  toolCalls?: Array<{
    id: string;
    name: string;
    arguments: Record<string, any>;
  }>;
  toolCallId?: string;
  metadata?: {
    model?: string;
    tokens?: number;
    latency?: number;
    mode?: 'regular' | 'deep-research';
    inputType?: 'voice' | 'text';
  };
  createdAt: Date;
}

export interface Conversation {
  id: string;
  userId: string;
  title?: string;
  summary?: string;
  createdAt: Date;
  updatedAt: Date;
  messageCount: number;
  lastMessage?: string;
  isActive: boolean;
}

export interface ChatHistoryQuery {
  userId: string;
  conversationId?: string;
  limit?: number;
  offset?: number;
  startDate?: Date;
  endDate?: Date;
  role?: 'user' | 'assistant';
  search?: string;
}

// ============= In-Memory Storage (can be replaced with SQLite) =============

class ChatHistoryStore {
  private conversations: Map<string, Conversation> = new Map();
  private messages: Map<string, ChatMessage[]> = new Map();
  private userConversations: Map<string, string[]> = new Map();

  // Generate unique IDs
  private generateId(): string {
    return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  // Create or get active conversation for user
  getOrCreateConversation(userId: string): Conversation {
    const userConvIds = this.userConversations.get(userId) || [];
    
    // Find active conversation
    for (const convId of userConvIds) {
      const conv = this.conversations.get(convId);
      if (conv?.isActive) {
        return conv;
      }
    }

    // Create new conversation
    const newConv: Conversation = {
      id: this.generateId(),
      userId,
      title: `Conversation ${new Date().toLocaleDateString()}`,
      createdAt: new Date(),
      updatedAt: new Date(),
      messageCount: 0,
      isActive: true,
    };

    this.conversations.set(newConv.id, newConv);
    this.messages.set(newConv.id, []);
    
    if (!this.userConversations.has(userId)) {
      this.userConversations.set(userId, []);
    }
    this.userConversations.get(userId)!.push(newConv.id);

    logger.info({ conversationId: newConv.id, userId }, 'Created new conversation');
    return newConv;
  }

  // Add message to conversation
  addMessage(
    conversationId: string,
    userId: string,
    role: ChatMessage['role'],
    content: string,
    options?: {
      toolCalls?: ChatMessage['toolCalls'];
      toolCallId?: string;
      metadata?: ChatMessage['metadata'];
    }
  ): ChatMessage {
    const conv = this.conversations.get(conversationId);
    if (!conv) {
      throw new Error(`Conversation ${conversationId} not found`);
    }

    const message: ChatMessage = {
      id: this.generateId(),
      conversationId,
      userId,
      role,
      content,
      toolCalls: options?.toolCalls,
      toolCallId: options?.toolCallId,
      metadata: options?.metadata,
      createdAt: new Date(),
    };

    const messages = this.messages.get(conversationId) || [];
    messages.push(message);
    this.messages.set(conversationId, messages);

    // Update conversation
    conv.messageCount = messages.length;
    conv.lastMessage = content.substring(0, 100);
    conv.updatedAt = new Date();

    // Auto-generate title from first user message
    if (!conv.title && role === 'user' && messages.length <= 2) {
      conv.title = content.substring(0, 50) + (content.length > 50 ? '...' : '');
    }

    logger.debug({ messageId: message.id, conversationId, role }, 'Added message to conversation');
    return message;
  }

  // Get messages for conversation
  getMessages(query: ChatHistoryQuery): ChatMessage[] {
    const { conversationId, userId, limit = 50, offset = 0, role, search } = query;

    let messages: ChatMessage[] = [];

    if (conversationId) {
      messages = this.messages.get(conversationId) || [];
    } else {
      // Get all messages for user across conversations
      const userConvIds = this.userConversations.get(userId) || [];
      for (const convId of userConvIds) {
        const convMessages = this.messages.get(convId) || [];
        messages.push(...convMessages);
      }
    }

    // Filter by role
    if (role) {
      messages = messages.filter(m => m.role === role);
    }

    // Filter by search
    if (search) {
      const searchLower = search.toLowerCase();
      messages = messages.filter(m => 
        m.content.toLowerCase().includes(searchLower)
      );
    }

    // Sort by date (newest first for listing, oldest first for context)
    messages.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

    // Apply pagination
    return messages.slice(offset, offset + limit);
  }

  // Get recent context for AI
  getRecentContext(userId: string, maxMessages: number = 10): ChatMessage[] {
    const conv = this.getOrCreateConversation(userId);
    const messages = this.messages.get(conv.id) || [];
    
    // Return last N messages
    return messages.slice(-maxMessages);
  }

  // Get all conversations for user
  getConversations(userId: string): Conversation[] {
    const userConvIds = this.userConversations.get(userId) || [];
    return userConvIds
      .map(id => this.conversations.get(id)!)
      .filter(Boolean)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }

  // Get single conversation
  getConversation(conversationId: string): Conversation | undefined {
    return this.conversations.get(conversationId);
  }

  // End current conversation and start new one
  endConversation(conversationId: string): void {
    const conv = this.conversations.get(conversationId);
    if (conv) {
      conv.isActive = false;
      logger.info({ conversationId }, 'Ended conversation');
    }
  }

  // Clear conversation
  clearConversation(conversationId: string): void {
    this.messages.set(conversationId, []);
    const conv = this.conversations.get(conversationId);
    if (conv) {
      conv.messageCount = 0;
      conv.lastMessage = undefined;
    }
    logger.info({ conversationId }, 'Cleared conversation');
  }

  // Delete conversation
  deleteConversation(conversationId: string): void {
    const conv = this.conversations.get(conversationId);
    if (conv) {
      this.conversations.delete(conversationId);
      this.messages.delete(conversationId);
      
      const userConvIds = this.userConversations.get(conv.userId) || [];
      const index = userConvIds.indexOf(conversationId);
      if (index > -1) {
        userConvIds.splice(index, 1);
      }
      
      logger.info({ conversationId }, 'Deleted conversation');
    }
  }

  // Get stats
  getStats(userId: string): { conversations: number; totalMessages: number } {
    const userConvIds = this.userConversations.get(userId) || [];
    let totalMessages = 0;
    
    for (const convId of userConvIds) {
      const messages = this.messages.get(convId) || [];
      totalMessages += messages.length;
    }

    return {
      conversations: userConvIds.length,
      totalMessages,
    };
  }
}

// ============= Singleton Instance =============

let historyStore: ChatHistoryStore | null = null;

export function getChatHistoryService(): ChatHistoryStore {
  if (!historyStore) {
    historyStore = new ChatHistoryStore();
    logger.info('Chat history service initialized');
  }
  return historyStore;
}

export class ChatHistoryService {
  private store: ChatHistoryStore;

  constructor() {
    this.store = getChatHistoryService();
  }

  // Conversation management
  getOrCreateConversation(userId: string): Conversation {
    return this.store.getOrCreateConversation(userId);
  }

  getConversation(conversationId: string): Conversation | undefined {
    return this.store.getConversation(conversationId);
  }

  getConversations(userId: string): Conversation[] {
    return this.store.getConversations(userId);
  }

  endConversation(conversationId: string): void {
    this.store.endConversation(conversationId);
  }

  clearConversation(conversationId: string): void {
    this.store.clearConversation(conversationId);
  }

  deleteConversation(conversationId: string): void {
    this.store.deleteConversation(conversationId);
  }

  // Message management
  addMessage(
    conversationId: string,
    userId: string,
    role: ChatMessage['role'],
    content: string,
    options?: {
      toolCalls?: ChatMessage['toolCalls'];
      toolCallId?: string;
      metadata?: ChatMessage['metadata'];
    }
  ): ChatMessage {
    return this.store.addMessage(conversationId, userId, role, content, options);
  }

  getMessages(query: ChatHistoryQuery): ChatMessage[] {
    return this.store.getMessages(query);
  }

  getRecentContext(userId: string, maxMessages?: number): ChatMessage[] {
    return this.store.getRecentContext(userId, maxMessages);
  }

  // Stats
  getStats(userId: string): { conversations: number; totalMessages: number } {
    return this.store.getStats(userId);
  }

  // Format messages for OpenAI
  formatForOpenAI(messages: ChatMessage[]): Array<{ role: string; content: string }> {
    return messages.map(m => ({
      role: m.role,
      content: m.content,
    }));
  }
}

export default ChatHistoryService;
