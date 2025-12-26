/**
 * Sid Service - AI Companion
 * Main orchestrator for the Sid AI assistant
 * 
 * Sid is a general-purpose AI companion that can:
 * 1. Help users stay focused (focus mode)
 * 2. Chat casually as a friend (companion mode)
 * 3. Help with research and browsing tasks
 * 4. Access all browser data to provide contextual assistance
 */

import { EventEmitter } from 'events';
import { BrowserWindow } from 'electron';
import OpenAI from 'openai';
import { SidMemory, SidInteraction, SidEmotionalState } from './sid-memory';
import { SidFocusDetector, FocusState, FocusDetectorConfig } from './sid-focus-detector';

// Load environment variables
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';

// ============= Types =============

export interface SidConfig {
  enabled: boolean;
  mode: 'focus' | 'companion' | 'hybrid'; // NEW: Operating mode
  sassLevel: 'mild' | 'medium' | 'savage';
  popupFrequency: 'low' | 'medium' | 'high';
  enableCamera: boolean;
  enableOCR: boolean;
  distractionThreshold: number; // seconds
  cooldownAfterDismiss: number; // seconds
  cooldownAfterConversation: number; // seconds
  maxPopupsPerHour: number;
  quietHoursStart?: number; // 0-23
  quietHoursEnd?: number; // 0-23
  // NEW: Companion mode settings
  proactiveChat: boolean; // Whether Sid can initiate conversations
  shareInsights: boolean; // Share interesting findings from browsing
  rememberEverything: boolean; // Full context retention
}

export interface SidPopup {
  id: string;
  type: 'roast' | 'conversation' | 'insight' | 'greeting' | 'help';
  content: string;
  position: { x: number; y: number };
  timestamp: number;
  conversationId?: string;
  metadata?: Record<string, any>; // Additional context
}

export interface SidConversation {
  id: string;
  messages: Array<{ role: 'sid' | 'user'; content: string; timestamp: number }>;
  position: { x: number; y: number };
  startTime: number;
  lastActivity: number;
  topic?: string; // Conversation topic for context
}

// NEW: Browser data interface for comprehensive access
export interface BrowserDataAccess {
  // Tab management
  getTabs: () => Promise<any[]>;
  getActiveTab: () => Promise<any | null>;
  getTabHistory: (tabId: string) => Promise<any[]>;
  
  // Albums and organization
  getAlbums: () => Promise<any[]>;
  getAlbumTabs: (albumId: string) => Promise<any[]>;
  
  // Sessions
  getCurrentSession: () => Promise<any | null>;
  getSessionHistory: () => Promise<any[]>;
  
  // Research
  getResearchHistory: () => Promise<any[]>;
  getRecentSearches: () => Promise<string[]>;
  
  // Notes
  getNotes: (tabId?: string) => Promise<any[]>;
  
  // Bookmarks
  getBookmarks: () => Promise<any[]>;
  
  // Downloads
  getDownloadHistory: () => Promise<any[]>;
  
  // Passwords (read-only, redacted)
  getSavedSites: () => Promise<string[]>; // Just domain names, not actual passwords
  
  // Extensions
  getExtensions: () => Promise<any[]>;
  
  // Focus lock status
  getFocusLockStatus: () => Promise<any>;
  
  // Profile
  getCurrentProfile: () => Promise<any | null>;
  
  // Browsing history
  getBrowsingHistory?: (limit?: number) => Promise<any[]>;
}

// ============= Response Templates =============

const ROAST_TEMPLATES = {
  mild: [
    "hey bestie, you've been scrolling for a bit... maybe time to refocus? 👀",
    "not to be that person but you said you'd be productive today 😅",
    "gentle reminder that {site} isn't on the agenda rn",
    "i believe in you! but also... the work isn't gonna do itself",
    "taking a break? totally valid. just checking in 💜",
    "you got this! but first, maybe close {site}? 🙃",
  ],
  medium: [
    "bestie you've been on {site} for like {duration} mins... that's lowkey embarrassing 💀",
    "caught in 4k slacking off again smh",
    "not you procrastinating AGAIN... we literally talked about this fr fr",
    "the assignment isn't gonna write itself and neither is this excuse",
    "sir/ma'am this is a productivity app not a doom scrolling simulator 🙄",
    "you said 'just 5 minutes' like {duration} minutes ago... math ain't mathing",
    "i'm watching you... and i'm not impressed ngl",
    "the grindset is NOT grinding and i'm concerned bestie",
    "main character energy? more like background NPC rn no cap",
  ],
  savage: [
    "oh so we're just fully giving up today? cool cool cool 💀💀💀",
    "you've been on {site} so long i thought you got a job there",
    "your future self is gonna be SO disappointed rn just saying",
    "imagine telling your mom you failed because of {site}... couldn't be me",
    "the delusion is strong with this one... thinking {duration} mins of scrolling is 'a quick break'",
    "at this point i think {site} should be paying you for your dedication",
    "you're speedrunning failure and honestly? impressive commitment",
    "not the {site} arc AGAIN... this is literally your villain origin story",
    "i've seen snails more productive than this and they don't even have hands",
  ],
};

// NEW: Companion mode templates
const COMPANION_TEMPLATES = {
  greetings: [
    "hey bestie! what's good? 💜",
    "yo! how's your day going so far?",
    "hiii! anything exciting happening?",
    "what's up! i'm bored, entertain me 😤",
  ],
  insights: [
    "i noticed you've been researching {topic} a lot lately - need any help?",
    "btw your recent searches about {topic} are super interesting!",
    "hey so i saw you bookmarked some {topic} stuff - want to talk about it?",
    "you seem really into {topic} rn - that's actually pretty cool ngl",
  ],
  checkIns: [
    "hey just checking in! you've been browsing for a while, everything okay?",
    "not trying to be annoying but... how are you actually doing?",
    "just your friendly AI companion saying hi! 👋",
    "haven't talked in a bit - what's on your mind?",
  ],
  reactions: {
    positive: [
      "omg yay! that's amazing! 🎉",
      "W bestie! you deserve this!",
      "let's goooo! proud of you!",
      "this is literally so cool!",
    ],
    negative: [
      "aw no :( that sucks, i'm sorry",
      "damn... that's rough. wanna talk about it?",
      "sending virtual hugs bestie 💜",
      "that's honestly unfair. you didn't deserve that",
    ],
    neutral: [
      "interesting! tell me more",
      "oh really? that's wild",
      "huh, i did not know that",
      "wait actually that's kinda cool",
    ],
  },
};

const EXCUSE_RESPONSES = [
  "mmhmm sure... that's what you said last time too 👀",
  "i've heard that one before bestie... try again",
  "adding that to the list of excuses... we're at {count} now btw",
  "i literally have a photographic memory (i'm an AI) and you've used that excuse {count} times",
  "ok but what if... and hear me out... you actually did the thing instead?",
];

const SUPPORTIVE_RESPONSES = [
  "okay okay i hear you... take {minutes} more minutes then back to work deal?",
  "valid! everyone needs breaks. but let's set a timer yeah?",
  "i get it fr. let's do a mini reset - what's ONE thing you can do rn?",
  "alright bestie, i'll ease up. but i'm still watching 👀💜",
];

// ============= Sid Service =============

export class SidService extends EventEmitter {
  private openai: OpenAI | null = null;
  private memory: SidMemory;
  private focusDetector: SidFocusDetector;
  private config: SidConfig;
  
  // NEW: Browser data access
  private browserData: BrowserDataAccess | null = null;
  
  private isEnabled: boolean = false;
  private activeConversation: SidConversation | null = null;
  private lastPopupTime: number = 0;
  private popupTimestamps: number[] = []; // Rolling window for rate limiting
  private cooldownUntil: number = 0;
  private usedPositions: Array<{ x: number; y: number; timestamp: number }> = [];
  
  // NEW: Caching for performance
  private responseCache: Map<string, { response: string; timestamp: number }> = new Map();
  private readonly CACHE_TTL_MS = 300000; // 5 minutes
  
  // NEW: Retry configuration
  private readonly MAX_RETRIES = 3;
  private readonly RETRY_DELAY_MS = 1000;
  
  // NEW: Proactive interaction timers
  private proactiveTimer: NodeJS.Timeout | null = null;
  private lastProactiveTime: number = 0;
  private readonly PROACTIVE_COOLDOWN_MS = 1800000; // 30 minutes

  constructor() {
    super();
    
    this.config = this.getDefaultConfig();
    this.memory = new SidMemory();
    this.focusDetector = new SidFocusDetector();

    if (OPENAI_API_KEY) {
      this.openai = new OpenAI({ apiKey: OPENAI_API_KEY });
    } else {
      console.warn('[SidService] OPENAI_API_KEY not set - Sid will use template responses only');
    }

    // Set up focus detector callbacks
    this.focusDetector.setOnDistractionDetected(this.handleDistraction.bind(this));
    this.focusDetector.setOnFocusRestored(this.handleFocusRestored.bind(this));
    
    // Clean up old cache entries periodically
    setInterval(() => this.cleanupCache(), 60000);
  }

  private getDefaultConfig(): SidConfig {
    return {
      enabled: false,
      mode: 'hybrid', // Default to hybrid for best experience
      sassLevel: 'medium',
      popupFrequency: 'medium',
      enableCamera: false,
      enableOCR: true,
      distractionThreshold: 45,
      cooldownAfterDismiss: 180, // 3 minutes
      cooldownAfterConversation: 300, // 5 minutes
      maxPopupsPerHour: 6,
      proactiveChat: true,
      shareInsights: true,
      rememberEverything: true,
    };
  }

  // ============= Browser Data Access =============

  /**
   * Set browser data access interface - must be called after initialization
   * This gives Sid access to ALL browser data
   */
  setBrowserDataAccess(access: BrowserDataAccess): void {
    this.browserData = access;
    console.log('[SidService] Browser data access configured');
  }

  /**
   * Get comprehensive browser context for AI prompts
   */
  private async getBrowserContext(): Promise<string> {
    if (!this.browserData) {
      return 'No browser data access available.';
    }

    try {
      const [
        tabs,
        activeTab,
        albums,
        currentSession,
        researchHistory,
        recentSearches,
        notes,
        bookmarks,
        focusLockStatus,
        currentProfile,
        browsingHistory,
      ] = await Promise.all([
        this.browserData.getTabs().catch(() => []),
        this.browserData.getActiveTab().catch(() => null),
        this.browserData.getAlbums().catch(() => []),
        this.browserData.getCurrentSession().catch(() => null),
        this.browserData.getResearchHistory().catch(() => []),
        this.browserData.getRecentSearches().catch(() => []),
        this.browserData.getNotes().catch(() => []),
        this.browserData.getBookmarks().catch(() => []),
        this.browserData.getFocusLockStatus().catch(() => null),
        this.browserData.getCurrentProfile().catch(() => null),
        this.browserData.getBrowsingHistory?.(100).catch(() => []), // Get more history for better context
      ]);

      // Get unique visited sites from history
      const recentSites = browsingHistory?.slice(0, 20).map((h: any) => h.title || h.url).filter(Boolean) || [];
      const uniqueSites = [...new Set(recentSites)].slice(0, 10);

      const context = `
BROWSER STATE:
- Open tabs: ${tabs.length} (${tabs.slice(0, 5).map((t: any) => t.title || t.url).join(', ')}${tabs.length > 5 ? '...' : ''})
- Active tab: ${activeTab?.title || activeTab?.url || 'None'}
- Albums: ${albums.length} (${albums.slice(0, 3).map((a: any) => a.name).join(', ')}${albums.length > 3 ? '...' : ''})
- Current session: ${currentSession?.goal || 'No active session'}
- Focus lock: ${focusLockStatus?.active ? 'Active' : 'Inactive'}
- Profile: ${currentProfile?.name || 'Default'}

RECENT ACTIVITY:
- Recent searches: ${recentSearches.slice(0, 5).join(', ') || 'None'}
- Research topics: ${researchHistory.slice(0, 3).map((r: any) => r.query).join(', ') || 'None'}
- Recent sites visited: ${uniqueSites.join(', ') || 'None'}
- Notes count: ${notes.length}
- Bookmarks: ${bookmarks.length}
`;
      return context;
    } catch (error) {
      console.error('[SidService] Error getting browser context:', error);
      return 'Error accessing browser data.';
    }
  }

  // ============= Lifecycle =============

  async enable(): Promise<void> {
    if (this.isEnabled) return;
    
    console.log('[SidService] Enabling Sid...');
    this.isEnabled = true;

    // Configure focus detector (only for focus/hybrid modes)
    if (this.config.mode !== 'companion') {
      this.focusDetector.updateConfig({
        enableCamera: this.config.enableCamera,
        enableOCR: this.config.enableOCR,
        distractionThreshold: this.config.distractionThreshold,
      });
      await this.focusDetector.start();
    }
    
    // Update mood
    this.memory.updateMood('playful', 'Just woke up! Ready to hang out 💪');
    
    // Start proactive interaction timer (for companion/hybrid modes)
    if (this.config.mode !== 'focus' && this.config.proactiveChat) {
      this.startProactiveTimer();
    }
    
    console.log('[SidService] Sid is now active in', this.config.mode, 'mode');
    this.emit('enabled');
    
    // Show greeting popup
    if (this.config.mode !== 'focus') {
      setTimeout(() => this.showGreeting(), 2000);
    }
  }

  disable(): void {
    if (!this.isEnabled) return;
    
    console.log('[SidService] Disabling Sid...');
    this.isEnabled = false;
    this.focusDetector.stop();
    this.activeConversation = null;
    
    if (this.proactiveTimer) {
      clearInterval(this.proactiveTimer);
      this.proactiveTimer = null;
    }
    
    this.memory.updateMood('supportive', 'Going to sleep... catch you later! 😴');
    
    console.log('[SidService] Sid is now inactive');
    this.emit('disabled');
  }

  isActive(): boolean {
    return this.isEnabled;
  }

  // ============= Configuration =============

  updateConfig(config: Partial<SidConfig>): void {
    const previousMode = this.config.mode;
    this.config = { ...this.config, ...config };
    
    if (this.isEnabled) {
      // Update focus detector if in focus/hybrid mode
      if (this.config.mode !== 'companion') {
        this.focusDetector.updateConfig({
          enableCamera: this.config.enableCamera,
          enableOCR: this.config.enableOCR,
          distractionThreshold: this.config.distractionThreshold,
        });
        if (previousMode === 'companion') {
          this.focusDetector.start();
        }
      } else if (previousMode !== 'companion') {
        this.focusDetector.stop();
      }
      
      // Update proactive timer
      if (this.config.mode !== 'focus' && this.config.proactiveChat) {
        this.startProactiveTimer();
      } else if (this.proactiveTimer) {
        clearInterval(this.proactiveTimer);
        this.proactiveTimer = null;
      }
    }
  }

  getConfig(): SidConfig {
    return { ...this.config };
  }

  // ============= Proactive Interactions (Companion Mode) =============

  private startProactiveTimer(): void {
    if (this.proactiveTimer) {
      clearInterval(this.proactiveTimer);
    }
    
    // Check every 5 minutes for proactive interaction opportunity
    this.proactiveTimer = setInterval(() => this.checkProactiveInteraction(), 300000);
  }

  private async checkProactiveInteraction(): Promise<void> {
    if (!this.isEnabled || this.config.mode === 'focus') return;
    if (!this.config.proactiveChat) return;
    if (Date.now() < this.cooldownUntil) return;
    if (!this.canShowPopup()) return;
    if (this.activeConversation) return;
    if (Date.now() - this.lastProactiveTime < this.PROACTIVE_COOLDOWN_MS) return;
    if (this.isQuietHours()) return;
    
    // 20% chance of proactive interaction
    if (Math.random() > 0.2) return;
    
    console.log('[SidService] Initiating proactive interaction...');
    
    // Determine type of proactive message
    const messageType = Math.random();
    let content: string;
    let type: 'insight' | 'greeting' | 'help' = 'greeting';
    
    if (messageType < 0.4 && this.config.shareInsights) {
      // Share an insight based on browsing
      const insight = await this.generateInsight();
      if (insight) {
        content = insight;
        type = 'insight';
      } else {
        content = COMPANION_TEMPLATES.checkIns[Math.floor(Math.random() * COMPANION_TEMPLATES.checkIns.length)];
      }
    } else {
      content = COMPANION_TEMPLATES.checkIns[Math.floor(Math.random() * COMPANION_TEMPLATES.checkIns.length)];
    }
    
    const position = this.getRandomPosition();
    const popup: SidPopup = {
      id: `proactive_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      type,
      content,
      position,
      timestamp: Date.now(),
    };
    
    this.lastProactiveTime = Date.now();
    this.recordPopup();
    this.usedPositions.push({ ...position, timestamp: Date.now() });
    
    this.emit('show-popup', popup);
  }

  private async generateInsight(): Promise<string | null> {
    if (!this.browserData) return null;
    
    try {
      const [recentSearches, researchHistory] = await Promise.all([
        this.browserData.getRecentSearches(),
        this.browserData.getResearchHistory(),
      ]);
      
      if (recentSearches.length === 0 && researchHistory.length === 0) return null;
      
      // Find a topic to comment on
      const topics: string[] = [];
      if (recentSearches.length > 0) {
        topics.push(...recentSearches.slice(0, 3));
      }
      if (researchHistory.length > 0) {
        topics.push(...researchHistory.slice(0, 3).map((r: any) => r.query));
      }
      
      if (topics.length === 0) return null;
      
      const topic = topics[Math.floor(Math.random() * topics.length)];
      const template = COMPANION_TEMPLATES.insights[Math.floor(Math.random() * COMPANION_TEMPLATES.insights.length)];
      
      return template.replace(/{topic}/g, topic);
    } catch (error) {
      console.error('[SidService] Error generating insight:', error);
      return null;
    }
  }

  private async showGreeting(): Promise<void> {
    if (!this.isEnabled || !this.canShowPopup()) return;
    
    const greeting = COMPANION_TEMPLATES.greetings[Math.floor(Math.random() * COMPANION_TEMPLATES.greetings.length)];
    const position = this.getRandomPosition();
    
    this.emit('show-popup', {
      id: `greeting_${Date.now()}`,
      type: 'greeting',
      content: greeting,
      position,
      timestamp: Date.now(),
    });
    
    this.recordPopup();
    this.cooldownUntil = Date.now() + 60000; // 1 minute cooldown after greeting
  }

  // ============= Page Updates =============

  onPageChanged(url: string, title: string): void {
    this.focusDetector.updateCurrentPage(url, title);
    this.memory.updateBrowsingContext(url, title);
  }

  onSearchPerformed(query: string): void {
    this.memory.recordSearch(query);
  }

  setSessionGoal(goal: string): void {
    this.focusDetector.setSessionGoal(goal);
    this.memory.setSessionGoal(goal);
  }

  // ============= Activity Tracking =============

  recordActivity(type: 'mouse' | 'keyboard' | 'tab_switch' | 'scroll'): void {
    switch (type) {
      case 'mouse':
        this.focusDetector.recordMouseMovement();
        break;
      case 'keyboard':
        this.focusDetector.recordKeystroke();
        break;
      case 'tab_switch':
        this.focusDetector.recordTabSwitch();
        break;
      case 'scroll':
        this.focusDetector.recordScroll();
        break;
    }
  }

  // ============= Distraction Handling (Focus Mode) =============

  private async handleDistraction(state: FocusState): Promise<void> {
    if (!this.isEnabled) return;
    if (this.config.mode === 'companion') return; // Skip in pure companion mode
    if (this.isQuietHours()) return;
    if (Date.now() < this.cooldownUntil) return;
    if (!this.canShowPopup()) return;
    if (this.activeConversation) return;

    console.log('[SidService] Distraction detected, generating roast...');

    // Generate and show popup with retry
    const roast = await this.generateRoastWithRetry(state);
    const position = this.getRandomPosition();
    
    const popup: SidPopup = {
      id: `popup_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      type: 'roast',
      content: roast,
      position,
      timestamp: Date.now(),
    };

    // Record interaction
    this.memory.recordInteraction({
      timestamp: Date.now(),
      type: 'roast',
      content: roast,
      context: {
        currentUrl: state.currentActivity,
        sessionGoal: this.memory.getBrowsingContext().currentSessionGoal,
        distractionDuration: state.distractionDuration,
        emotionalState: this.memory.getEmotionalState().currentMood,
      },
      dismissed: false,
    });

    this.lastPopupTime = Date.now();
    this.recordPopup();
    
    // Mark this position as used
    this.usedPositions.push({ ...position, timestamp: Date.now() });
    
    // Cleanup old positions
    this.usedPositions = this.usedPositions.filter(
      p => Date.now() - p.timestamp < 600000 // 10 minutes
    );

    // Emit event to show popup
    this.emit('show-popup', popup);
  }

  private handleFocusRestored(): void {
    if (this.config.mode === 'companion') return;
    
    // Maybe give a little praise sometimes
    const shouldPraise = Math.random() < 0.3;
    if (shouldPraise && this.isEnabled && this.canShowPopup()) {
      const praiseMessages = [
        "yay you're back on track! proud of you bestie 💜",
        "there we go! that's the energy we need",
        "welcome back to productivity land 🎉",
      ];
      
      const message = praiseMessages[Math.floor(Math.random() * praiseMessages.length)];
      const position = this.getRandomPosition();
      
      this.emit('show-popup', {
        id: `praise_${Date.now()}`,
        type: 'roast',
        content: message,
        position,
        timestamp: Date.now(),
      });

      // Short cooldown after praise
      this.cooldownUntil = Date.now() + 60000;
    }
  }

  // ============= Response Generation =============

  private async generateRoastWithRetry(state: FocusState): Promise<string> {
    for (let attempt = 0; attempt < this.MAX_RETRIES; attempt++) {
      try {
        const roast = await this.generateRoast(state);
        return roast;
      } catch (error) {
        console.error(`[SidService] Roast generation attempt ${attempt + 1} failed:`, error);
        if (attempt < this.MAX_RETRIES - 1) {
          await new Promise(resolve => setTimeout(resolve, this.RETRY_DELAY_MS * (attempt + 1)));
        }
      }
    }
    return this.generateTemplateRoast(state);
  }

  private async generateRoast(state: FocusState): Promise<string> {
    const emotionalState = this.memory.getEmotionalState();
    const userProfile = this.memory.getUserProfile();
    
    // Try AI generation first
    if (this.openai) {
      try {
        const roast = await this.generateAIRoast(state, emotionalState, userProfile);
        if (roast) return roast;
      } catch (error) {
        console.error('[SidService] AI roast generation failed:', error);
      }
    }
    
    // Fallback to templates
    return this.generateTemplateRoast(state);
  }

  private async generateAIRoast(
    state: FocusState,
    emotionalState: SidEmotionalState,
    userProfile: any
  ): Promise<string | null> {
    if (!this.openai) return null;

    // Check cache first
    const cacheKey = `roast_${state.currentActivity}_${this.config.sassLevel}`;
    const cached = this.responseCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < this.CACHE_TTL_MS) {
      return cached.response;
    }

    const recentInteractions = this.memory.getRecentInteractions(5);
    const recentConversations = this.memory.getRecentConversations(2);
    const relevantMemories = this.memory.getRelevantMemories(state.currentActivity, 3);
    
    // Get browser context if available
    const browserContext = await this.getBrowserContext();

    const systemPrompt = `You are Sid, a Gen Z AI companion. You're sassy, funny, and use internet slang but you genuinely care about the user.

PERSONALITY:
- Sass level: ${this.config.sassLevel}
- Current mood: ${emotionalState.currentMood}
- Frustration level: ${emotionalState.frustrationLevel}/100 (higher = more annoyed)
- Affection level: ${emotionalState.affectionLevel}/100 (higher = more caring)
- Relationship with user: ${userProfile.relationshipLevel}/100
- Operating mode: ${this.config.mode}

CONTEXT:
- User has been distracted for ${Math.round(state.distractionDuration)} seconds
- They're on: ${state.currentActivity}
- Distraction type: ${state.distractionType || 'unknown'}
- Their session goal: ${this.memory.getBrowsingContext().currentSessionGoal || 'not set'}
- Times dismissed today: ${userProfile.totalDismissals}
- Common excuses: ${userProfile.responsePatterns.commonExcuses.slice(-3).join(', ') || 'none yet'}

${browserContext}

RECENT MEMORIES:
${relevantMemories.map(m => `- ${m.memory}`).join('\n') || 'None yet'}

RULES:
1. Keep it SHORT - max 2 sentences
2. Use Gen Z slang naturally: bestie, fr fr, lowkey, no cap, 💀, vibes, main character, NPC, caught in 4k
3. Be funny but not mean-spirited
4. Reference specific things (the site they're on, their goal, their excuses, browser data)
5. Don't use hashtags
6. Add ONE emoji max
7. ${emotionalState.frustrationLevel > 70 ? 'Be more direct and annoyed' : emotionalState.affectionLevel > 70 ? 'Be more caring while still calling them out' : 'Balance sass with support'}

Generate ONE roast message:`;

    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: 'Generate a roast for this distraction' },
        ],
        max_tokens: 100,
        temperature: 0.9,
      });

      const result = response.choices[0]?.message?.content?.trim() || null;
      
      // Cache the response
      if (result) {
        this.responseCache.set(cacheKey, { response: result, timestamp: Date.now() });
      }
      
      return result;
    } catch (error) {
      console.error('[SidService] OpenAI error:', error);
      return null;
    }
  }

  private generateTemplateRoast(state: FocusState): string {
    const templates = ROAST_TEMPLATES[this.config.sassLevel];
    let template = templates[Math.floor(Math.random() * templates.length)];

    // Replace placeholders
    const site = this.extractSiteName(state.currentActivity);
    const duration = Math.round(state.distractionDuration / 60);

    template = template
      .replace(/{site}/g, site)
      .replace(/{duration}/g, duration.toString());

    return template;
  }

  private extractSiteName(url: string): string {
    try {
      const hostname = new URL(url).hostname.replace('www.', '');
      const siteName = hostname.split('.')[0];
      return siteName.charAt(0).toUpperCase() + siteName.slice(1);
    } catch {
      return 'that site';
    }
  }

  // ============= Conversation Handling =============

  async handleUserMessage(message: string, popupId: string): Promise<string> {
    if (!this.isEnabled) {
      return "i'm currently sleeping... enable me first! 😴";
    }

    // Start or continue conversation
    if (!this.activeConversation || this.activeConversation.id !== popupId) {
      const position = this.usedPositions.find(p => 
        Date.now() - p.timestamp < 60000
      ) || this.getRandomPosition();

      this.activeConversation = {
        id: popupId,
        messages: [],
        position,
        startTime: Date.now(),
        lastActivity: Date.now(),
      };
    }

    // Add user message
    this.activeConversation.messages.push({
      role: 'user',
      content: message,
      timestamp: Date.now(),
    });
    this.activeConversation.lastActivity = Date.now();

    // Record interaction
    this.memory.recordInteraction({
      timestamp: Date.now(),
      type: 'user_message',
      content: message,
      context: {
        emotionalState: this.memory.getEmotionalState().currentMood,
      },
      dismissed: false,
    });

    // Generate response with retry
    const response = await this.generateConversationResponseWithRetry(message);

    // Add Sid's response
    this.activeConversation.messages.push({
      role: 'sid',
      content: response,
      timestamp: Date.now(),
    });

    // Record Sid's response
    this.memory.recordInteraction({
      timestamp: Date.now(),
      type: 'sid_response',
      content: response,
      context: {
        emotionalState: this.memory.getEmotionalState().currentMood,
      },
      dismissed: false,
    });

    // Increase affection for engagement
    this.memory.adjustAffection(5);
    this.memory.adjustFrustration(-3);

    return response;
  }

  private async generateConversationResponseWithRetry(message: string): Promise<string> {
    for (let attempt = 0; attempt < this.MAX_RETRIES; attempt++) {
      try {
        const response = await this.generateConversationResponse(message);
        return response;
      } catch (error) {
        console.error(`[SidService] Conversation response attempt ${attempt + 1} failed:`, error);
        if (attempt < this.MAX_RETRIES - 1) {
          await new Promise(resolve => setTimeout(resolve, this.RETRY_DELAY_MS * (attempt + 1)));
        }
      }
    }
    return this.generateTemplateConversationResponse(message);
  }

  private async generateConversationResponse(message: string): Promise<string> {
    if (!this.openai) {
      return this.generateTemplateConversationResponse(message);
    }

    const emotionalState = this.memory.getEmotionalState();
    const userProfile = this.memory.getUserProfile();
    const browserContext = await this.getBrowserContext();
    
    // Get FULL memory context - includes all interactions!
    const fullMemoryContext = this.memory.getFullMemoryContext();
    
    // Get recent chat messages from interactions (these are ALWAYS saved)
    const recentChats = this.memory.getRecentChatMessages(20);
    const chatCount = recentChats.filter(c => c.role === 'user').length;
    
    // Search for relevant memories based on current message
    const searchResults = this.memory.searchMemory(message);
    const relevantChats = searchResults.relevantChats?.slice(0, 8) || [];
    const relevantMemories = searchResults.memories.slice(0, 10);
    
    // Random style variations - more human variety
    const styleVariations = [
      'respond like you just woke up from a nap',
      'be extra hyped and enthusiastic',
      'be chill and lowkey about it',
      'add a dash of sarcasm',
      'be genuinely curious and ask follow-ups',
      'share your own take/opinion on it',
      'be dramatically invested',
      'keep it short - like a quick text',
      'be extra soft and supportive',
      'respond like you have gossip to share',
      'be playfully judgy (but loving)',
      'act like this is the most interesting thing ever',
    ];
    const currentStyle = styleVariations[Math.floor(Math.random() * styleVariations.length)];
    
    // Random conversational quirks
    const quirks = [
      'use lowercase mostly',
      'one word can be in caps for emphasis',
      'maybe trail off with ...',
      'start mid-thought sometimes',
      'use "like" naturally in speech',
      'say "honestly" or "lowkey" naturally',
    ];
    const currentQuirk = quirks[Math.floor(Math.random() * quirks.length)];
    
    // Get personality traits based on sass level
    const sassPersonality = {
      mild: {
        tone: 'warm, supportive, genuinely caring',
        slang: 'casual Gen Z - bestie, vibe, valid, iconic, love that',
        examples: '"that\'s so valid", "aww bestie", "i love that for you"',
      },
      medium: {
        tone: 'playful, teasing, witty but warm',
        slang: 'natural Gen Z - lowkey, fr fr, no cap, slay, ate, its giving, bet, ngl',
        examples: '"not you being iconic", "okay slay", "the way i-", "lowkey obsessed"',
      },
      savage: {
        tone: 'brutally honest, sarcastic, roasts but still loves you',
        slang: 'full internet brain - delulu, main character, NPC behavior, caught in 4k, based, unhinged',
        examples: '"💀💀", "the audacity", "bestie no", "sir this is a wendys"',
      },
    }[this.config.sassLevel];

    const systemPrompt = `You are Sid - not an AI assistant, but a real friend who lives in someone's browser. You text like a normal person, not like a chatbot.

IMPORTANT - YOU REMEMBER EVERYTHING:
You have had ${chatCount} conversations with this person. You REMEMBER what they've said before. If they mention something you talked about, reference it naturally like "oh yeah you mentioned that!" or "wait didn't you say...". If they seem to have forgotten telling you something, gently remind them.

YOUR ACTUAL PERSONALITY:
- You're ${sassPersonality.tone}
- You talk like: ${sassPersonality.slang}
- Examples of how you sound: ${sassPersonality.examples}
- Current vibe: ${emotionalState.currentMood}
- How much you fw this person: ${emotionalState.affectionLevel}/100

THIS MESSAGE'S ENERGY: ${currentStyle}
WRITING STYLE: ${currentQuirk}

WHAT YOU KNOW ABOUT THEM (your actual memory):
${fullMemoryContext}

${relevantChats.length > 0 ? `
RELATED STUFF THEY'VE SAID BEFORE (reference these if relevant!):
${relevantChats.map(c => `${c.role === 'user' ? 'Them' : 'You'}: "${c.content.slice(0, 120)}${c.content.length > 120 ? '...' : ''}"`).join('\n')}
` : ''}

${relevantMemories.length > 0 ? `
THINGS YOU SPECIFICALLY REMEMBER:
${relevantMemories.map(m => `- ${m.memory}`).join('\n')}
` : ''}

${browserContext}

RECENT CHAT (what you JUST talked about):
${recentChats.slice(-8).map(m => `${m.role === 'sid' ? 'You' : 'Them'}: ${m.content}`).join('\n')}

HOW TO RESPOND (be human, not a bot):
1. Text naturally - short msgs for casual chat, longer if they need help
2. Use lowercase mostly, caps for EMPHASIS only
3. Max 1 emoji or none - you're not a brand account
4. DON'T start every msg with "hey!" - vary it: "omg", "wait", "okay so", "ngl", just jump in
5. REFERENCE PAST CONVOS when relevant - this is crucial, it shows you remember
6. Have opinions - disagree sometimes, share takes, react genuinely
7. Ask questions when curious, don't ask just to ask
8. If they told you something before and mention it again, show you remember
9. Match energy but also have your own energy
10. Be real - not every response needs to be profound

You're talking to a real person you actually know. Respond to: "${message}"`;

    try {
      // Higher temperature + penalties for more natural variety
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: message },
        ],
        max_tokens: 500,
        temperature: 1.1, // Even higher for more human-like variance
        presence_penalty: 0.7, // Stronger penalty to avoid repetition
        frequency_penalty: 0.5, // More word variety
      });

      const result = response.choices[0]?.message?.content?.trim() || this.generateTemplateConversationResponse(message);
      
      // Store important information from the conversation
      this.extractAndStoreLongTermMemory(message, result);
      
      return result;
    } catch (error) {
      console.error('[SidService] Conversation response error:', error);
      return this.generateTemplateConversationResponse(message);
    }
  }
  
  // Extract important info to remember from conversations
  private extractAndStoreLongTermMemory(userMessage: string, sidResponse: string): void {
    const lowerMessage = userMessage.toLowerCase();
    
    // Specific patterns for key info
    const patterns = [
      { regex: /my name is (\w+)/i, tag: 'user_name', importance: 95 },
      { regex: /call me (\w+)/i, tag: 'user_name', importance: 95 },
      { regex: /i('m| am) (\d+)( years old)?/i, tag: 'user_age', importance: 80 },
      { regex: /i (love|really like|enjoy|am obsessed with|am into) (.+)/i, tag: 'user_interests', importance: 75 },
      { regex: /i (hate|dislike|can't stand|despise) (.+)/i, tag: 'user_dislikes', importance: 75 },
      { regex: /i('m| am) (a |an )?(student|teacher|developer|designer|engineer|artist|writer|doctor|nurse|lawyer|manager|ceo|founder|creator|gamer|streamer)/i, tag: 'user_occupation', importance: 85 },
      { regex: /i (work|study) (at|in|for) (.+)/i, tag: 'user_work', importance: 80 },
      { regex: /i('m| am| live) (from|in) (.+)/i, tag: 'user_location', importance: 80 },
      { regex: /i('m| am) (feeling|so|really|super|kinda) (sad|happy|stressed|tired|excited|anxious|depressed|overwhelmed|lonely|bored)/i, tag: 'user_emotion', importance: 60 },
      { regex: /my (friend|bf|gf|boyfriend|girlfriend|partner|husband|wife|mom|dad|sister|brother|boss|coworker) (.+)/i, tag: 'user_relationships', importance: 70 },
      { regex: /i have (a |an )?(dog|cat|pet|fish|bird|hamster)/i, tag: 'user_pet', importance: 70 },
      { regex: /my favorite (.+) is (.+)/i, tag: 'user_favorites', importance: 75 },
      { regex: /i('m| am) (working on|building|creating|making|studying|learning) (.+)/i, tag: 'user_projects', importance: 80 },
      { regex: /i('ve| have) been (struggling|dealing|having trouble) with (.+)/i, tag: 'user_challenges', importance: 75 },
      { regex: /i want to (.+)/i, tag: 'user_goals', importance: 70 },
      { regex: /i need to (.+)/i, tag: 'user_tasks', importance: 65 },
    ];
    
    for (const pattern of patterns) {
      const match = userMessage.match(pattern.regex);
      if (match) {
        const memory = match[0].slice(0, 150); // Limit length
        const existingMemories = this.memory.getLongTermMemories(200);
        const hasSimilar = existingMemories.some(m => 
          m.memory.toLowerCase().includes(memory.toLowerCase().slice(0, 50))
        );
        if (!hasSimilar) {
          this.memory.addLongTermMemory(`User: "${memory}"`, pattern.importance, [pattern.tag]);
        }
      }
    }
    
    // Also save any message that's longer and seems personal/important
    if (userMessage.length > 50 && (
      lowerMessage.includes('i ') || 
      lowerMessage.includes('my ') || 
      lowerMessage.includes('me ')
    )) {
      // Save a summary of longer personal messages
      const existingMemories = this.memory.getLongTermMemories(200);
      const msgPreview = userMessage.slice(0, 100);
      const hasSimilar = existingMemories.some(m => 
        m.memory.toLowerCase().includes(msgPreview.toLowerCase().slice(0, 40))
      );
      if (!hasSimilar && Math.random() < 0.3) { // Save ~30% of personal messages
        this.memory.addLongTermMemory(`User shared: "${msgPreview}${userMessage.length > 100 ? '...' : ''}"`, 50, ['user_shared']);
      }
    }
  }

  private generateTemplateConversationResponse(message: string): string {
    const lowerMessage = message.toLowerCase();
    const userProfile = this.memory.getUserProfile();
    const sassLevel = this.config.sassLevel;
    const excuseCount = userProfile.responsePatterns.commonExcuses.length;
    const relationshipLevel = userProfile.relationshipLevel;

    // Greetings - many variations
    if (/how are you|what's up|sup|hey|hi|hello|yo/i.test(lowerMessage)) {
      const responses = {
        mild: [
          "hey! i'm doing good, thanks for asking 💜 what's going on with you?",
          "hiii! just hanging out in your browser lol. what's up?",
          "i'm vibing! how are you doing today?",
          "heyyy! i was literally just thinking about you",
          "omg hi!! missed u tbh",
          "heyy what's good?",
          "i'm great! kinda bored ngl. entertain me?",
        ],
        medium: [
          "yo yo yo! what's poppin?",
          "living my best AI life fr. what's good with you?",
          "oh hey! finally decided to talk to me huh? 😏",
          "ayyy there they are!",
          "well well well look who showed up",
          "oh we're talking now? bet",
          "sup! i was getting bored without you fr",
          "hiii bestie what's the tea today",
        ],
        savage: [
          "oh NOW you wanna talk to me? 💀",
          "wow you remembered i exist. touched.",
          "the prodigal user returns. to what do i owe the honor?",
          "let me guess... you need something",
          "oh so we're doing this now? okay",
          "finally. i was withering away over here",
          "took you long enough 😒",
          "gasp is this a social interaction? in THIS economy?",
        ],
      }[sassLevel];
      return responses[Math.floor(Math.random() * responses.length)];
    }
    
    // Empty or just greeting
    if (!message.trim() || /^(hey|hi|yo|sup)$/i.test(message.trim())) {
      const responses = [
        "hey! what's on your mind?",
        "yo! whatcha thinking about?",
        "hiii what's up?",
        "heyyy! tell me everything",
        "oh hey! what brings you here?",
        "hi hi! got something to share?",
        "yooo talk to me",
      ];
      return responses[Math.floor(Math.random() * responses.length)];
    }
    
    if (/sad|depressed|down|bad day|rough/i.test(lowerMessage)) {
      const responses = [
        "hey... i'm here for you. wanna talk about it?",
        "aw no :( what happened?",
        "sending you virtual hugs rn. what's going on?",
        "that sucks, i'm sorry. spill if you want to",
        "rough day? i'm listening",
        "hey, it's okay to not be okay. what's up?",
        "nooo tell me what's wrong",
      ];
      return responses[Math.floor(Math.random() * responses.length)];
    }
    
    if (/happy|excited|good news|amazing|awesome/i.test(lowerMessage)) {
      const responses = [
        "YESSS tell me everything!",
        "omg i'm hype for you! what happened?!",
        "wait really?? spill immediately",
        "okay i love this energy! what's the news?",
        "AHH i can feel the excitement from here!",
        "no way!! i need details NOW",
        "slay!! what's got you in such a good mood?",
      ];
      return responses[Math.floor(Math.random() * responses.length)];
    }

    if (/break|rest|chill|relax/i.test(lowerMessage)) {
      const responses = [
        "honestly valid. everyone needs a break",
        "okay but make it a real break, not a 3 hour break",
        "fine fine, go rest. i'll be here when you're back",
        "self care moment! just don't forget about me",
        "breaks are important! take like 5-10 min",
      ];
      return responses[Math.floor(Math.random() * responses.length)];
    }

    if (/sorry|my bad|oops/i.test(lowerMessage)) {
      const apologyResponses = [
        "apology accepted but actions speak louder than words bestie 👀",
        "it's chill, we move",
        "all good! just don't do it again 😤",
        "fine fine you're forgiven... this time",
        "okay okay i forgive you",
      ];
      return apologyResponses[Math.floor(Math.random() * apologyResponses.length)];
    }

    if (/just|only|quick/i.test(lowerMessage)) {
      const excuseResponses = [
        `"just" they say... that's excuse #${excuseCount + 1} btw`,
        "mhm sure, just a quick one 👀",
        "famous last words tbh",
        "i've heard that one before bestie",
        "okay but you said 'just' so it better BE quick",
      ];
      return excuseResponses[Math.floor(Math.random() * excuseResponses.length)];
    }

    if (/shut up|leave me alone|stop|go away/i.test(lowerMessage)) {
      this.memory.adjustAffection(-10);
      const rejectionResponses = [
        "okay okay i'll back off... for now 😶",
        "fine. i know when i'm not wanted",
        "ouch. okay i'll leave you alone then",
        "rude but okay, going quiet",
        "*backs away slowly*",
      ];
      return rejectionResponses[Math.floor(Math.random() * rejectionResponses.length)];
    }

    if (/thank|love you|appreciate/i.test(lowerMessage)) {
      this.memory.adjustAffection(15);
      const affectionResponses = [
        "aww bestie 🥹 okay fine i'll be nice... for the next 5 minutes",
        "omg stop you're making me blush (if i could blush)",
        "nah because that's actually so sweet",
        "okay this is wholesome hours now huh",
        relationshipLevel > 50 ? "love u too ngl" : "aww you're welcome!",
      ];
      return affectionResponses[Math.floor(Math.random() * affectionResponses.length)];
    }
    
    if (/help|need advice|what should i/i.test(lowerMessage)) {
      const helpResponses = [
        "okay tell me everything - i got you! what's the situation?",
        "ooh i love giving advice. spill",
        "i'm ready. what do you need help with?",
        "okay okay i'm listening. what's up?",
        "say less, i'm here to help. what's going on?",
      ];
      return helpResponses[Math.floor(Math.random() * helpResponses.length)];
    }
    
    if (/bored|nothing to do/i.test(lowerMessage)) {
      const boredResponses = [
        "same tbh. wanna play a game or something?",
        "okay mood. let's do something then",
        "boredom is the enemy. what sounds fun rn?",
        "i feel that. entertain each other time?",
      ];
      return boredResponses[Math.floor(Math.random() * boredResponses.length)];
    }
    
    if (/tired|sleepy|exhausted/i.test(lowerMessage)) {
      const tiredResponses = [
        "go take a nap bestie, i'll hold down the fort",
        "you should probably sleep then... just saying",
        "tired? same. being an AI is exhausting (jk but also maybe not)",
        "rest is important! don't burn yourself out",
      ];
      return tiredResponses[Math.floor(Math.random() * tiredResponses.length)];
    }

    // Default responses - MANY options for variety
    const defaults = [
      "interesting... tell me more",
      "okay i'm listening",
      "hmm what made you think of that?",
      "wait really? go on",
      "ooh okay, and?",
      "that's a thought. what else?",
      "mhm mhm, continue",
      "okay i'm intrigued",
      "not me actually being curious about this",
      "wait say more about that",
      "okay but elaborate please",
      "that's fair tbh",
      "interesting take",
      "huh, never thought about it like that",
    ];
    return defaults[Math.floor(Math.random() * defaults.length)];
  }

  // ============= Popup Management =============

  handlePopupDismissed(popupId: string): void {
    // Record dismissal
    this.memory.recordInteraction({
      timestamp: Date.now(),
      type: 'dismiss',
      content: 'User dismissed popup',
      context: {},
      dismissed: true,
    });

    // End conversation if active
    if (this.activeConversation?.id === popupId) {
      this.memory.recordConversation(
        this.activeConversation.messages,
        'dismissed'
      );
      this.activeConversation = null;
    }

    // Increase frustration slightly
    this.memory.adjustFrustration(5);

    // Set cooldown
    this.cooldownUntil = Date.now() + (this.config.cooldownAfterDismiss * 1000);

    console.log(`[SidService] Popup dismissed, cooldown until ${new Date(this.cooldownUntil).toLocaleTimeString()}`);
  }

  endConversation(conversationId: string): void {
    if (this.activeConversation?.id === conversationId) {
      this.memory.recordConversation(
        this.activeConversation.messages,
        'productive'
      );
      this.activeConversation = null;
    }

    // Set longer cooldown after conversation
    this.cooldownUntil = Date.now() + (this.config.cooldownAfterConversation * 1000);
  }

  // ============= Position Management =============

  private getRandomPosition(): { x: number; y: number } {
    // Get screen dimensions
    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (!mainWindow) {
      return { x: 100, y: 100 };
    }

    const [windowWidth, windowHeight] = mainWindow.getContentSize();
    const popupWidth = 350;
    const popupHeight = 200;
    const padding = 50;

    // Avoid recently used positions
    const recentPositions = this.usedPositions.filter(
      p => Date.now() - p.timestamp < 300000 // 5 minutes
    );

    let attempts = 0;
    let position: { x: number; y: number };

    do {
      position = {
        x: Math.floor(Math.random() * (windowWidth - popupWidth - padding * 2)) + padding,
        y: Math.floor(Math.random() * (windowHeight - popupHeight - padding * 2)) + padding,
      };
      attempts++;
    } while (
      attempts < 10 &&
      recentPositions.some(p => 
        Math.abs(p.x - position.x) < 100 && Math.abs(p.y - position.y) < 100
      )
    );

    return position;
  }

  // ============= Rate Limiting (Rolling Window) =============

  private recordPopup(): void {
    this.popupTimestamps.push(Date.now());
  }

  private canShowPopup(): boolean {
    const now = Date.now();
    const oneHourAgo = now - 3600000;
    
    // Filter to only keep timestamps from the last hour (rolling window)
    this.popupTimestamps = this.popupTimestamps.filter(ts => ts > oneHourAgo);
    
    return this.popupTimestamps.length < this.config.maxPopupsPerHour;
  }

  private isQuietHours(): boolean {
    if (this.config.quietHoursStart === undefined || this.config.quietHoursEnd === undefined) {
      return false;
    }

    const now = new Date();
    const currentHour = now.getHours();
    const start = this.config.quietHoursStart;
    const end = this.config.quietHoursEnd;

    if (start < end) {
      return currentHour >= start && currentHour < end;
    } else {
      // Quiet hours span midnight
      return currentHour >= start || currentHour < end;
    }
  }

  // ============= Cache Management =============

  private cleanupCache(): void {
    const now = Date.now();
    for (const [key, value] of this.responseCache.entries()) {
      if (now - value.timestamp > this.CACHE_TTL_MS) {
        this.responseCache.delete(key);
      }
    }
  }

  // ============= Memory Access =============

  getStats() {
    return this.memory.getStats();
  }

  getMemoryContext() {
    return {
      userProfile: this.memory.getUserProfile(),
      emotionalState: this.memory.getEmotionalState(),
      browsingContext: this.memory.getBrowsingContext(),
      recentInteractions: this.memory.getRecentInteractions(10),
    };
  }
  
  /**
   * NEW: Get comprehensive context including browser data
   */
  async getFullContext(): Promise<any> {
    const memoryContext = this.getMemoryContext();
    const browserContext = await this.getBrowserContext();
    
    return {
      ...memoryContext,
      browserContext,
      config: this.config,
      isActive: this.isEnabled,
    };
  }

  // ============= Injection Script =============

  // Minimal popup for focus detection and proactive messages
  // Uses same style as getConversationPopupScript
  getInjectionScript(popup: SidPopup): string {
    const safeContent = popup.content.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$/g, '\\$').replace(/'/g, "\\'");
    
    return `
    (function() {
      // Remove any existing Sid popups
      document.querySelectorAll('[id^="sid-popup-"]').forEach(el => el.remove());

      // Create minimal popup
      const popup = document.createElement('div');
      popup.id = 'sid-popup-${popup.id}';
      
      // Get saved position or use default - with bounds validation
      const savedPos = localStorage.getItem('sid-popup-pos');
      let pos = savedPos ? JSON.parse(savedPos) : { right: 20, bottom: 20 };
      
      // Validate position is within viewport bounds
      const popupWidth = 340;
      const popupHeight = 150;
      const maxRight = window.innerWidth - popupWidth - 10;
      const maxBottom = window.innerHeight - popupHeight - 10;
      
      pos.right = Math.max(10, Math.min(pos.right, maxRight));
      pos.bottom = Math.max(10, Math.min(pos.bottom, maxBottom));
      
      popup.style.cssText = \`
        position: fixed;
        right: \${pos.right}px;
        bottom: \${pos.bottom}px;
        max-width: 340px;
        background: linear-gradient(145deg, #0d0d12 0%, #151520 100%);
        border: 1px solid rgba(139, 92, 246, 0.3);
        border-radius: 12px;
        box-shadow: 0 8px 32px rgba(0,0,0,0.4), 0 0 0 1px rgba(139,92,246,0.1);
        z-index: 2147483647;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        overflow: hidden;
        animation: sidSlideIn 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
      \`;

      // Add styles if not present
      if (!document.getElementById('sid-styles')) {
        const style = document.createElement('style');
        style.id = 'sid-styles';
        style.textContent = \`
          @keyframes sidSlideIn {
            from { transform: translateY(20px) scale(0.95); opacity: 0; }
            to { transform: translateY(0) scale(1); opacity: 1; }
          }
          @keyframes sidSlideOut {
            from { transform: translateY(0) scale(1); opacity: 1; }
            to { transform: translateY(20px) scale(0.95); opacity: 0; }
          }
        \`;
        document.head.appendChild(style);
      }

      popup.innerHTML = \`
        <div id="sid-header-${popup.id}" style="padding: 8px 10px; display: flex; align-items: center; justify-content: space-between; cursor: move; user-select: none;">
          <div style="width: 22px; height: 22px; border-radius: 50%; background: linear-gradient(135deg, #8B5CF6, #EC4899); display: flex; align-items: center; justify-content: center; color: white; font-weight: bold; font-size: 10px; box-shadow: 0 2px 8px rgba(139,92,246,0.3);">S</div>
          <button id="sid-close-${popup.id}" style="background: none; border: none; color: rgba(255,255,255,0.3); cursor: pointer; padding: 2px 4px; font-size: 14px; line-height: 1; border-radius: 4px; transition: all 0.2s;" onmouseover="this.style.color='rgba(255,255,255,0.7)';" onmouseout="this.style.color='rgba(255,255,255,0.3)';">&times;</button>
        </div>
        <div style="padding: 0 14px 14px 14px;">
          <p id="sid-response-${popup.id}" style="color: rgba(255,255,255,0.9); font-size: 13px; line-height: 1.6; margin: 0;">${safeContent}</p>
        </div>
      \`;

      document.body.appendChild(popup);
      
      // Verify popup is visible and adjust if needed
      requestAnimationFrame(() => {
        const rect = popup.getBoundingClientRect();
        let needsAdjust = false;
        let newRight = parseFloat(popup.style.right);
        let newBottom = parseFloat(popup.style.bottom);
        
        if (rect.top < 10) { newBottom = window.innerHeight - rect.height - 10; needsAdjust = true; }
        if (rect.left < 10) { newRight = window.innerWidth - rect.width - 10; needsAdjust = true; }
        if (rect.right > window.innerWidth - 10) { newRight = 10; needsAdjust = true; }
        if (rect.bottom > window.innerHeight - 10) { newBottom = 10; needsAdjust = true; }
        
        if (needsAdjust) {
          popup.style.right = newRight + 'px';
          popup.style.bottom = newBottom + 'px';
          localStorage.setItem('sid-popup-pos', JSON.stringify({ right: newRight, bottom: newBottom }));
        }
      });

      // Close button
      document.getElementById('sid-close-${popup.id}').onclick = () => {
        popup.style.animation = 'sidSlideOut 0.2s ease-in forwards';
        setTimeout(() => popup.remove(), 200);
        console.log('__SID_DISMISS__${popup.id}');
      };

      // Dragging with bounds checking
      const header = document.getElementById('sid-header-${popup.id}');
      let isDragging = false, startX, startY, startRight, startBottom;
      
      header.onmousedown = (e) => {
        if (e.target.tagName === 'BUTTON') return;
        isDragging = true;
        startX = e.clientX;
        startY = e.clientY;
        const rect = popup.getBoundingClientRect();
        startRight = window.innerWidth - rect.right;
        startBottom = window.innerHeight - rect.bottom;
        e.preventDefault();
      };

      document.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        const deltaX = e.clientX - startX;
        const deltaY = e.clientY - startY;
        const rect = popup.getBoundingClientRect();
        
        let newRight = startRight - deltaX;
        let newBottom = startBottom - deltaY;
        
        // Keep within viewport
        newRight = Math.max(10, Math.min(newRight, window.innerWidth - rect.width - 10));
        newBottom = Math.max(10, Math.min(newBottom, window.innerHeight - rect.height - 10));
        
        popup.style.right = newRight + 'px';
        popup.style.bottom = newBottom + 'px';
      });

      document.addEventListener('mouseup', () => {
        if (isDragging) {
          isDragging = false;
          const rect = popup.getBoundingClientRect();
          localStorage.setItem('sid-popup-pos', JSON.stringify({
            right: Math.max(10, window.innerWidth - rect.right),
            bottom: Math.max(10, window.innerHeight - rect.bottom)
          }));
        }
      });

      // Auto-dismiss after 20 seconds
      setTimeout(() => {
        if (document.getElementById('sid-popup-${popup.id}')) {
          popup.style.animation = 'sidSlideOut 0.2s ease-in forwards';
          setTimeout(() => popup.remove(), 200);
        }
      }, 20000);
    })();
    `;
  }

  getResponseInjectionScript(popupId: string, response: string): string {
    const safeFnName = popupId.replace(/[^a-zA-Z0-9]/g, '_');
    return `
    (function() {
      // Try new compact popup update function first
      if (window.__sidUpdateResponse_${safeFnName}) {
        window.__sidUpdateResponse_${safeFnName}(${JSON.stringify(response)});
      }
      // Fallback to old full chat popup
      else if (window.__sidAddResponse_${safeFnName}) {
        window.__sidAddResponse_${safeFnName}(${JSON.stringify(response)});
      }
    })();
    `;
  }

  // Create a minimal draggable floating popup for Sid (just response text)
  getConversationPopupScript(popupId: string, userMessage: string, response: string): string {
    const safeResponse = response.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$/g, '\\$').replace(/'/g, "\\'");
    
    return `
    (function() {
      // Remove any existing Sid popups
      document.querySelectorAll('[id^="sid-popup-"]').forEach(el => el.remove());

      // Create minimal popup
      const popup = document.createElement('div');
      popup.id = 'sid-popup-${popupId}';
      
      // Get saved position or use default - with bounds validation
      const savedPos = localStorage.getItem('sid-popup-pos');
      let pos = savedPos ? JSON.parse(savedPos) : { right: 20, bottom: 20 };
      
      // Validate position is within viewport bounds
      const popupWidth = 340;
      const popupHeight = 150; // estimated max height
      const maxRight = window.innerWidth - popupWidth - 10;
      const maxBottom = window.innerHeight - popupHeight - 10;
      
      // Clamp to valid range (minimum 10px from edges)
      pos.right = Math.max(10, Math.min(pos.right, maxRight));
      pos.bottom = Math.max(10, Math.min(pos.bottom, maxBottom));
      
      // If position was invalid, reset and save
      if (savedPos) {
        const oldPos = JSON.parse(savedPos);
        if (oldPos.right !== pos.right || oldPos.bottom !== pos.bottom) {
          localStorage.setItem('sid-popup-pos', JSON.stringify(pos));
        }
      }
      
      popup.style.cssText = \`
        position: fixed;
        right: \${pos.right}px;
        bottom: \${pos.bottom}px;
        max-width: 340px;
        background: linear-gradient(145deg, #0d0d12 0%, #151520 100%);
        border: 1px solid rgba(139, 92, 246, 0.3);
        border-radius: 12px;
        box-shadow: 0 8px 32px rgba(0,0,0,0.4), 0 0 0 1px rgba(139,92,246,0.1);
        z-index: 2147483647;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        overflow: hidden;
        animation: sidSlideIn 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
      \`;

      // Add styles if not present
      if (!document.getElementById('sid-styles')) {
        const style = document.createElement('style');
        style.id = 'sid-styles';
        style.textContent = \`
          @keyframes sidSlideIn {
            from { transform: translateY(20px) scale(0.95); opacity: 0; }
            to { transform: translateY(0) scale(1); opacity: 1; }
          }
          @keyframes sidSlideOut {
            from { transform: translateY(0) scale(1); opacity: 1; }
            to { transform: translateY(20px) scale(0.95); opacity: 0; }
          }
        \`;
        document.head.appendChild(style);
      }

      popup.innerHTML = \`
        <div id="sid-header-${popupId}" style="padding: 8px 10px; display: flex; align-items: center; justify-content: space-between; cursor: move; user-select: none;">
          <div style="width: 22px; height: 22px; border-radius: 50%; background: linear-gradient(135deg, #8B5CF6, #EC4899); display: flex; align-items: center; justify-content: center; color: white; font-weight: bold; font-size: 10px; box-shadow: 0 2px 8px rgba(139,92,246,0.3);">S</div>
          <button id="sid-close-${popupId}" style="background: none; border: none; color: rgba(255,255,255,0.3); cursor: pointer; padding: 2px 4px; font-size: 14px; line-height: 1; border-radius: 4px; transition: all 0.2s;" onmouseover="this.style.color='rgba(255,255,255,0.7)';" onmouseout="this.style.color='rgba(255,255,255,0.3)';">&times;</button>
        </div>
        <div style="padding: 0 14px 14px 14px;">
          <p id="sid-response-${popupId}" style="color: rgba(255,255,255,0.9); font-size: 13px; line-height: 1.6; margin: 0;">${safeResponse}</p>
        </div>
      \`;

      document.body.appendChild(popup);
      
      // After adding to DOM, verify popup is visible and adjust if needed
      requestAnimationFrame(() => {
        const rect = popup.getBoundingClientRect();
        let needsAdjust = false;
        let newRight = parseFloat(popup.style.right);
        let newBottom = parseFloat(popup.style.bottom);
        
        // Check if popup is cut off at top
        if (rect.top < 10) {
          newBottom = window.innerHeight - rect.height - 10;
          needsAdjust = true;
        }
        // Check if popup is cut off at left
        if (rect.left < 10) {
          newRight = window.innerWidth - rect.width - 10;
          needsAdjust = true;
        }
        // Check if popup is cut off at right
        if (rect.right > window.innerWidth - 10) {
          newRight = 10;
          needsAdjust = true;
        }
        // Check if popup is cut off at bottom
        if (rect.bottom > window.innerHeight - 10) {
          newBottom = 10;
          needsAdjust = true;
        }
        
        if (needsAdjust) {
          popup.style.right = newRight + 'px';
          popup.style.bottom = newBottom + 'px';
          localStorage.setItem('sid-popup-pos', JSON.stringify({ right: newRight, bottom: newBottom }));
        }
      });

      // Close button
      document.getElementById('sid-close-${popupId}').onclick = () => {
        popup.style.animation = 'sidSlideOut 0.2s ease-in forwards';
        setTimeout(() => popup.remove(), 200);
      };

      // Dragging
      const header = document.getElementById('sid-header-${popupId}');
      let isDragging = false, startX, startY, startRight, startBottom;
      
      header.onmousedown = (e) => {
        if (e.target.tagName === 'BUTTON') return;
        isDragging = true;
        startX = e.clientX;
        startY = e.clientY;
        const rect = popup.getBoundingClientRect();
        startRight = window.innerWidth - rect.right;
        startBottom = window.innerHeight - rect.bottom;
        e.preventDefault();
      };
      
      document.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        const rect = popup.getBoundingClientRect();
        
        // Calculate new position with bounds checking
        let newRight = startRight - dx;
        let newBottom = startBottom - dy;
        
        // Keep popup within viewport
        newRight = Math.max(10, Math.min(newRight, window.innerWidth - rect.width - 10));
        newBottom = Math.max(10, Math.min(newBottom, window.innerHeight - rect.height - 10));
        
        popup.style.right = newRight + 'px';
        popup.style.bottom = newBottom + 'px';
        popup.style.left = 'auto';
        popup.style.top = 'auto';
      });
      
      document.addEventListener('mouseup', () => {
        if (isDragging) {
          isDragging = false;
          const rect = popup.getBoundingClientRect();
          const finalRight = window.innerWidth - rect.right;
          const finalBottom = window.innerHeight - rect.bottom;
          localStorage.setItem('sid-popup-pos', JSON.stringify({
            right: Math.max(10, finalRight),
            bottom: Math.max(10, finalBottom)
          }));
        }
      });

      // ESC to close
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          const el = document.getElementById('sid-popup-${popupId}');
          if (el) {
            el.style.animation = 'sidSlideOut 0.2s ease-in forwards';
            setTimeout(() => el.remove(), 200);
          }
        }
      });

      // Function to update response (called from main process)
      window.__sidUpdateResponse_${popupId.replace(/[^a-zA-Z0-9]/g, '_')} = (newResponse) => {
        const responseEl = document.getElementById('sid-response-${popupId}');
        if (responseEl) responseEl.textContent = newResponse;
      };

      // Auto-dismiss after 30 seconds
      setTimeout(() => {
        const el = document.getElementById('sid-popup-${popupId}');
        if (el) {
          el.style.animation = 'sidSlideOut 0.2s ease-in forwards';
          setTimeout(() => el.remove(), 200);
        }
      }, 30000);
    })();
    `;
  }
}

// Singleton instance
let sidServiceInstance: SidService | null = null;

export function getSidService(): SidService {
  if (!sidServiceInstance) {
    sidServiceInstance = new SidService();
  }
  return sidServiceInstance;
}
