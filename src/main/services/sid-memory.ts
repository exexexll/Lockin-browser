/**
 * Sid Memory System
 * Persistent storage for all user interactions, context, and emotional state
 */

import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';

// ============= Types =============

export interface SidInteraction {
  id: string;
  timestamp: number;
  type: 'roast' | 'conversation' | 'dismiss' | 'user_message' | 'sid_response';
  content: string;
  userResponse?: string;
  context: {
    currentUrl?: string;
    sessionGoal?: string;
    distractionDuration?: number;
    emotionalState?: string;
  };
  dismissed: boolean;
}

export interface SidUserProfile {
  totalInteractions: number;
  totalDismissals: number;
  totalConversations: number;
  averageDistractionTime: number;
  commonDistractionSites: Record<string, number>;
  responsePatterns: {
    typicalResponseLength: number;
    commonExcuses: string[];
    moodHistory: Array<{ timestamp: number; mood: string }>;
  };
  relationshipLevel: number; // 0-100, affects how Sid talks
  lastInteraction: number;
  nicknames: string[]; // Names user has called Sid or vice versa
  insideJokes: string[]; // Things to reference
  userPreferences: {
    preferredSassLevel: 'mild' | 'medium' | 'savage';
    respondedWellTo: string[]; // Types of roasts that got engagement
    dislikedTopics: string[];
  };
}

export interface SidBrowsingContext {
  recentUrls: Array<{ url: string; title: string; timestamp: number; duration: number }>;
  recentSearches: Array<{ query: string; timestamp: number }>;
  tabSwitchFrequency: number; // switches per minute
  currentSessionGoal?: string;
  productivityScore: number; // 0-100
  distractionPatterns: Array<{
    site: string;
    averageDuration: number;
    frequency: number;
  }>;
}

export interface SidEmotionalState {
  currentMood: 'supportive' | 'sassy' | 'concerned' | 'playful' | 'annoyed' | 'proud';
  frustrationLevel: number; // 0-100, increases with repeated dismissals
  affectionLevel: number; // 0-100, increases with conversations
  lastMoodChange: number;
  moodReason: string;
}

export interface SidMemoryStore {
  version: string;
  userProfile: SidUserProfile;
  emotionalState: SidEmotionalState;
  browsingContext: SidBrowsingContext;
  interactions: SidInteraction[];
  conversationHistory: Array<{
    id: string;
    startTime: number;
    endTime?: number;
    messages: Array<{ role: 'sid' | 'user'; content: string; timestamp: number }>;
    outcome: 'productive' | 'dismissed' | 'timeout' | 'ongoing';
  }>;
  longTermMemories: Array<{
    id: string;
    timestamp: number;
    memory: string;
    importance: number; // 0-100
    tags: string[];
  }>;
}

// ============= Memory Manager =============

export class SidMemory {
  private storagePath: string;
  private memory: SidMemoryStore;
  private saveDebounceTimer: NodeJS.Timeout | null = null;
  private readonly SAVE_DEBOUNCE_MS = 2000;
  private readonly MAX_INTERACTIONS = 1000;
  private readonly MAX_LONG_TERM_MEMORIES = 500;

  constructor() {
    const userDataPath = app.getPath('userData');
    this.storagePath = path.join(userDataPath, 'sid-memory.json');
    this.memory = this.loadMemory();
  }

  private getDefaultMemory(): SidMemoryStore {
    return {
      version: '1.0.0',
      userProfile: {
        totalInteractions: 0,
        totalDismissals: 0,
        totalConversations: 0,
        averageDistractionTime: 0,
        commonDistractionSites: {},
        responsePatterns: {
          typicalResponseLength: 0,
          commonExcuses: [],
          moodHistory: [],
        },
        relationshipLevel: 50,
        lastInteraction: Date.now(),
        nicknames: [],
        insideJokes: [],
        userPreferences: {
          preferredSassLevel: 'medium',
          respondedWellTo: [],
          dislikedTopics: [],
        },
      },
      emotionalState: {
        currentMood: 'playful',
        frustrationLevel: 0,
        affectionLevel: 50,
        lastMoodChange: Date.now(),
        moodReason: 'Just started fresh!',
      },
      browsingContext: {
        recentUrls: [],
        recentSearches: [],
        tabSwitchFrequency: 0,
        productivityScore: 50,
        distractionPatterns: [],
      },
      interactions: [],
      conversationHistory: [],
      longTermMemories: [],
    };
  }

  private loadMemory(): SidMemoryStore {
    try {
      if (fs.existsSync(this.storagePath)) {
        const data = fs.readFileSync(this.storagePath, 'utf-8');
        const parsed = JSON.parse(data);
        // Merge with defaults to handle new fields
        return { ...this.getDefaultMemory(), ...parsed };
      }
    } catch (error) {
      console.error('[SidMemory] Failed to load memory:', error);
    }
    return this.getDefaultMemory();
  }

  private saveMemory(): void {
    if (this.saveDebounceTimer) {
      clearTimeout(this.saveDebounceTimer);
    }
    this.saveDebounceTimer = setTimeout(() => {
      try {
        fs.writeFileSync(this.storagePath, JSON.stringify(this.memory, null, 2));
      } catch (error) {
        console.error('[SidMemory] Failed to save memory:', error);
      }
    }, this.SAVE_DEBOUNCE_MS);
  }

  // ============= Interaction Recording =============

  recordInteraction(interaction: Omit<SidInteraction, 'id'>): SidInteraction {
    const fullInteraction: SidInteraction = {
      ...interaction,
      id: `int_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
    };

    this.memory.interactions.push(fullInteraction);
    this.memory.userProfile.totalInteractions++;
    this.memory.userProfile.lastInteraction = Date.now();

    if (interaction.dismissed) {
      this.memory.userProfile.totalDismissals++;
      this.memory.emotionalState.frustrationLevel = Math.min(
        100,
        this.memory.emotionalState.frustrationLevel + 5
      );
    }

    // Trim old interactions
    if (this.memory.interactions.length > this.MAX_INTERACTIONS) {
      this.memory.interactions = this.memory.interactions.slice(-this.MAX_INTERACTIONS);
    }

    this.saveMemory();
    return fullInteraction;
  }

  recordConversation(
    messages: Array<{ role: 'sid' | 'user'; content: string; timestamp?: number }>,
    outcome: 'productive' | 'dismissed' | 'timeout'
  ): void {
    const conversation = {
      id: `conv_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      startTime: messages[0]?.timestamp || Date.now(),
      endTime: Date.now(),
      messages: messages.map(m => ({ role: m.role, content: m.content, timestamp: m.timestamp || Date.now() })),
      outcome,
    };

    this.memory.conversationHistory.push(conversation);
    this.memory.userProfile.totalConversations++;

    if (outcome === 'productive') {
      this.memory.emotionalState.affectionLevel = Math.min(
        100,
        this.memory.emotionalState.affectionLevel + 10
      );
      this.memory.emotionalState.frustrationLevel = Math.max(
        0,
        this.memory.emotionalState.frustrationLevel - 10
      );
      this.memory.userProfile.relationshipLevel = Math.min(
        100,
        this.memory.userProfile.relationshipLevel + 2
      );
    }

    // Extract patterns from conversation
    this.analyzeConversation(messages);
    this.saveMemory();
  }

  private analyzeConversation(messages: Array<{ role: 'sid' | 'user'; content: string }>): void {
    const userMessages = messages.filter(m => m.role === 'user');
    
    // Update typical response length
    if (userMessages.length > 0) {
      const avgLength = userMessages.reduce((sum, m) => sum + m.content.length, 0) / userMessages.length;
      const currentAvg = this.memory.userProfile.responsePatterns.typicalResponseLength;
      this.memory.userProfile.responsePatterns.typicalResponseLength = 
        currentAvg === 0 ? avgLength : (currentAvg * 0.8 + avgLength * 0.2);
    }

    // Detect excuses
    const excusePatterns = [
      /just (checking|looking|browsing)/i,
      /taking a break/i,
      /needed? a (break|rest)/i,
      /only (a |like )?\d+ (min|minute|sec)/i,
      /be right back/i,
      /almost done/i,
      /one more (minute|thing)/i,
    ];

    for (const msg of userMessages) {
      for (const pattern of excusePatterns) {
        if (pattern.test(msg.content)) {
          const excuse = msg.content.slice(0, 50);
          if (!this.memory.userProfile.responsePatterns.commonExcuses.includes(excuse)) {
            this.memory.userProfile.responsePatterns.commonExcuses.push(excuse);
            if (this.memory.userProfile.responsePatterns.commonExcuses.length > 20) {
              this.memory.userProfile.responsePatterns.commonExcuses.shift();
            }
          }
        }
      }
    }
  }

  // ============= Long-term Memory =============

  addLongTermMemory(memory: string, importance: number, tags: string[]): void {
    this.memory.longTermMemories.push({
      id: `mem_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      timestamp: Date.now(),
      memory,
      importance,
      tags,
    });

    // Sort by importance and trim
    this.memory.longTermMemories.sort((a, b) => b.importance - a.importance);
    if (this.memory.longTermMemories.length > this.MAX_LONG_TERM_MEMORIES) {
      this.memory.longTermMemories = this.memory.longTermMemories.slice(0, this.MAX_LONG_TERM_MEMORIES);
    }

    this.saveMemory();
  }

  getRelevantMemories(context: string, limit: number = 5): Array<{ memory: string; importance: number }> {
    const contextLower = context.toLowerCase();
    const words = contextLower.split(/\s+/);

    return this.memory.longTermMemories
      .filter(m => {
        const memLower = m.memory.toLowerCase();
        return words.some(w => memLower.includes(w)) || 
               m.tags.some(t => contextLower.includes(t.toLowerCase()));
      })
      .slice(0, limit)
      .map(m => ({ memory: m.memory, importance: m.importance }));
  }
  
  getLongTermMemories(limit: number = 10): Array<{ memory: string; importance: number; tags: string[] }> {
    return this.memory.longTermMemories
      .slice(0, limit)
      .map(m => ({ memory: m.memory, importance: m.importance, tags: m.tags }));
  }

  // ============= Browsing Context =============

  updateBrowsingContext(url: string, title: string): void {
    const now = Date.now();
    
    // Update duration of previous URL
    if (this.memory.browsingContext.recentUrls.length > 0) {
      const last = this.memory.browsingContext.recentUrls[this.memory.browsingContext.recentUrls.length - 1];
      last.duration = now - last.timestamp;
    }

    this.memory.browsingContext.recentUrls.push({
      url,
      title,
      timestamp: now,
      duration: 0,
    });

    // Keep last 100 URLs
    if (this.memory.browsingContext.recentUrls.length > 100) {
      this.memory.browsingContext.recentUrls.shift();
    }

    // Update distraction patterns
    this.updateDistractionPatterns(url);
    this.saveMemory();
  }

  private updateDistractionPatterns(url: string): void {
    const distractionSites = [
      'twitter.com', 'x.com', 'facebook.com', 'instagram.com', 'tiktok.com',
      'reddit.com', 'youtube.com', 'netflix.com', 'twitch.tv', 'discord.com',
    ];

    try {
      const hostname = new URL(url).hostname.replace('www.', '');
      const isDistraction = distractionSites.some(site => hostname.includes(site));

      if (isDistraction) {
        this.memory.userProfile.commonDistractionSites[hostname] = 
          (this.memory.userProfile.commonDistractionSites[hostname] || 0) + 1;
      }
    } catch {
      // Invalid URL
    }
  }

  recordSearch(query: string): void {
    this.memory.browsingContext.recentSearches.push({
      query,
      timestamp: Date.now(),
    });

    // Keep last 50 searches
    if (this.memory.browsingContext.recentSearches.length > 50) {
      this.memory.browsingContext.recentSearches.shift();
    }

    this.saveMemory();
  }

  setSessionGoal(goal: string): void {
    this.memory.browsingContext.currentSessionGoal = goal;
    this.saveMemory();
  }

  // ============= Emotional State =============

  updateMood(mood: SidEmotionalState['currentMood'], reason: string): void {
    this.memory.emotionalState.currentMood = mood;
    this.memory.emotionalState.moodReason = reason;
    this.memory.emotionalState.lastMoodChange = Date.now();

    this.memory.userProfile.responsePatterns.moodHistory.push({
      timestamp: Date.now(),
      mood,
    });

    // Keep last 100 mood changes
    if (this.memory.userProfile.responsePatterns.moodHistory.length > 100) {
      this.memory.userProfile.responsePatterns.moodHistory.shift();
    }

    this.saveMemory();
  }

  adjustFrustration(delta: number): void {
    this.memory.emotionalState.frustrationLevel = Math.max(
      0,
      Math.min(100, this.memory.emotionalState.frustrationLevel + delta)
    );
    this.saveMemory();
  }

  adjustAffection(delta: number): void {
    this.memory.emotionalState.affectionLevel = Math.max(
      0,
      Math.min(100, this.memory.emotionalState.affectionLevel + delta)
    );
    this.saveMemory();
  }

  // ============= Getters =============

  getFullContext(): SidMemoryStore {
    return this.memory;
  }

  getUserProfile(): SidUserProfile {
    return this.memory.userProfile;
  }

  getEmotionalState(): SidEmotionalState {
    return this.memory.emotionalState;
  }

  getBrowsingContext(): SidBrowsingContext {
    return this.memory.browsingContext;
  }

  getRecentInteractions(limit: number = 10): SidInteraction[] {
    return this.memory.interactions.slice(-limit);
  }

  getRecentConversations(limit: number = 5) {
    return this.memory.conversationHistory.slice(-limit);
  }

  // Get ALL conversation history for full context
  getAllConversations() {
    return this.memory.conversationHistory;
  }

  // Get all messages ever exchanged with the user
  getAllMessages(): Array<{ role: 'sid' | 'user'; content: string; timestamp: number; conversationId: string }> {
    const allMessages: Array<{ role: 'sid' | 'user'; content: string; timestamp: number; conversationId: string }> = [];
    
    for (const conv of this.memory.conversationHistory) {
      for (const msg of conv.messages) {
        allMessages.push({
          ...msg,
          conversationId: conv.id,
        });
      }
    }
    
    return allMessages.sort((a, b) => a.timestamp - b.timestamp);
  }

  // Search through all memories and conversations
  searchMemory(query: string): {
    conversations: Array<{ id: string; messages: Array<{ role: 'sid' | 'user'; content: string }>; timestamp: number }>;
    memories: Array<{ memory: string; importance: number; timestamp: number }>;
    interactions: Array<{ type: string; content: string; timestamp: number }>;
    relevantChats: Array<{ role: 'user' | 'sid'; content: string; timestamp: number }>;
  } {
    const queryLower = query.toLowerCase();
    const queryWords = queryLower.split(/\s+/).filter(w => w.length > 2);
    
    // Search conversations
    const matchingConversations = this.memory.conversationHistory
      .filter(conv => conv.messages.some(m => 
        queryWords.some(w => m.content.toLowerCase().includes(w))
      ))
      .map(conv => ({
        id: conv.id,
        messages: conv.messages.filter(m => 
          queryWords.some(w => m.content.toLowerCase().includes(w))
        ),
        timestamp: conv.startTime,
      }));

    // Search long-term memories
    const matchingMemories = this.memory.longTermMemories
      .filter(m => queryWords.some(w => m.memory.toLowerCase().includes(w)))
      .map(m => ({ memory: m.memory, importance: m.importance, timestamp: m.timestamp }));

    // Search interactions (this is where all messages are stored!)
    const matchingInteractions = this.memory.interactions
      .filter(i => queryWords.some(w => i.content.toLowerCase().includes(w)))
      .map(i => ({ type: i.type, content: i.content, timestamp: i.timestamp }));

    // Build relevant chats from interactions (user messages + sid responses)
    const relevantChats = this.memory.interactions
      .filter(i => (i.type === 'user_message' || i.type === 'sid_response') && 
                   queryWords.some(w => i.content.toLowerCase().includes(w)))
      .map(i => ({
        role: i.type === 'user_message' ? 'user' as const : 'sid' as const,
        content: i.content,
        timestamp: i.timestamp,
      }))
      .sort((a, b) => a.timestamp - b.timestamp);

    return {
      conversations: matchingConversations,
      memories: matchingMemories,
      interactions: matchingInteractions,
      relevantChats,
    };
  }
  
  // Get recent chat messages from interactions (always available)
  getRecentChatMessages(limit: number = 20): Array<{ role: 'user' | 'sid'; content: string; timestamp: number }> {
    const userMsgs = this.memory.interactions
      .filter(i => i.type === 'user_message')
      .map(i => ({ role: 'user' as const, content: i.content, timestamp: i.timestamp }));
    
    const sidMsgs = this.memory.interactions
      .filter(i => i.type === 'sid_response')
      .map(i => ({ role: 'sid' as const, content: i.content, timestamp: i.timestamp }));
    
    return [...userMsgs, ...sidMsgs]
      .sort((a, b) => a.timestamp - b.timestamp)
      .slice(-limit);
  }

  // Get comprehensive context for AI prompts
  getFullMemoryContext(): string {
    const profile = this.memory.userProfile;
    const emotional = this.memory.emotionalState;
    const conversations = this.memory.conversationHistory;
    const memories = this.memory.longTermMemories;
    const interactions = this.memory.interactions;
    
    // Build conversation summary from BOTH conversationHistory AND interactions
    // This ensures we capture chats even if they weren't formally "ended"
    let recentConvSummary = '';
    
    // First try conversationHistory
    if (conversations.length > 0) {
      recentConvSummary = conversations.slice(-10).map(c => {
        const userMsgs = c.messages.filter(m => m.role === 'user').map(m => m.content.slice(0, 80));
        const sidMsgs = c.messages.filter(m => m.role === 'sid').map(m => m.content.slice(0, 80));
        return `[${new Date(c.startTime).toLocaleDateString()}] User: ${userMsgs.join(' | ')} → Sid: ${sidMsgs.join(' | ')}`;
      }).join('\n');
    }
    
    // Also get recent interactions (these are ALWAYS saved)
    const recentUserMsgs = interactions
      .filter(i => i.type === 'user_message')
      .slice(-20)
      .map(i => ({ content: i.content, timestamp: i.timestamp }));
    
    const recentSidMsgs = interactions
      .filter(i => i.type === 'sid_response')
      .slice(-20)
      .map(i => ({ content: i.content, timestamp: i.timestamp }));
    
    // Merge and sort by timestamp to get recent chat flow
    const recentChat = [...recentUserMsgs.map(m => ({ ...m, role: 'user' })), 
                        ...recentSidMsgs.map(m => ({ ...m, role: 'sid' }))]
      .sort((a, b) => a.timestamp - b.timestamp)
      .slice(-30);
    
    // Format recent chat exchanges
    const recentChatFormatted = recentChat.length > 0 
      ? recentChat.map(m => `${m.role === 'user' ? 'Them' : 'You'}: ${m.content.slice(0, 100)}${m.content.length > 100 ? '...' : ''}`).join('\n')
      : '';

    // Get key memories
    const keyMemories = memories.slice(0, 15).map(m => `- ${m.memory}`).join('\n');

    // User patterns
    const excuses = profile.responsePatterns.commonExcuses.slice(-5).join(', ');
    const topSites = Object.entries(profile.commonDistractionSites)
      .sort(([,a], [,b]) => b - a)
      .slice(0, 5)
      .map(([site]) => site)
      .join(', ');

    // Count actual message exchanges
    const totalMsgExchanges = Math.min(recentUserMsgs.length, recentSidMsgs.length);

    return `
USER RELATIONSHIP:
- Total chats: ${totalMsgExchanges} message exchanges
- Relationship level: ${profile.relationshipLevel}/100
- They've dismissed me: ${profile.totalDismissals} times
- Nicknames: ${profile.nicknames.join(', ') || 'none yet'}
- Inside jokes: ${profile.insideJokes.join(', ') || 'none yet'}

EMOTIONAL STATE:
- Current mood: ${emotional.currentMood}
- Frustration: ${emotional.frustrationLevel}/100
- Affection: ${emotional.affectionLevel}/100
- Reason: ${emotional.moodReason}

WHAT I KNOW ABOUT THEM:
${keyMemories || 'Still getting to know them'}

RECENT CHAT HISTORY (what we actually said):
${recentChatFormatted || 'No chats yet'}

${recentConvSummary ? `\nOLDER CONVERSATIONS:\n${recentConvSummary}` : ''}

PATTERNS:
- Common excuses: ${excuses || 'none detected yet'}
- Frequent sites: ${topSites || 'no patterns yet'}
- Avg message length: ${Math.round(profile.responsePatterns.typicalResponseLength)} chars
`;
  }

  getStats() {
    const profile = this.memory.userProfile;
    return {
      totalInteractions: profile.totalInteractions,
      totalConversations: profile.totalConversations,
      dismissRate: profile.totalInteractions > 0 
        ? (profile.totalDismissals / profile.totalInteractions * 100).toFixed(1) + '%'
        : '0%',
      relationshipLevel: profile.relationshipLevel,
      currentMood: this.memory.emotionalState.currentMood,
      topDistractionSites: Object.entries(profile.commonDistractionSites)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 5)
        .map(([site, count]) => ({ site, count })),
    };
  }

  // ============= Reset =============

  reset(): void {
    this.memory = this.getDefaultMemory();
    this.saveMemory();
  }
}

