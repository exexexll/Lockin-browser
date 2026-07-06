/**
 * Content Filter Service
 * 
 * Provides 3-layer AI protection:
 * - Layer 1: URL Pre-Navigation Blocking
 * - Layer 2: Search Result Filtering
 * - Layer 3: Post-Load Content Analysis
 */

export interface FilterResult {
  shouldBlock: boolean;
  reason: string;
  suggestion: string;
  confidence: number;
  layer: 'url' | 'search' | 'content';
}

export interface SessionContext {
  goal: string;
  context: string;
  keywords: string[];
}

// Always blocked domains - Pure entertainment with no work value
const ALWAYS_BLOCKED_DOMAINS = [
  // Streaming movies/TV - blocked
  'netflix.com', 'hulu.com', 'disneyplus.com', 'max.com', 'hbomax.com',
  'peacocktv.com', 'paramountplus.com', 'crunchyroll.com', 'funimation.com',
  'vudu.com', 'pluto.tv', 'tubi.tv', 'sling.com',
  // Short-form entertainment - blocked
  'tiktok.com', 'vm.tiktok.com',
  // Live streaming entertainment - blocked  
  'twitch.tv',
  // Memes/Jokes only sites - blocked
  '9gag.com', 'ifunny.co', 'funnyjunk.com', 'cheezburger.com',
  'memedroid.com', 'memecenter.com', 'imgur.com/t/memes',
  // Gaming stores/forums (unless goal is gaming-related)
  'store.steampowered.com', 'epicgames.com/store',
  // Dating - blocked
  'tinder.com', 'bumble.com', 'hinge.co', 'match.com',
  'okcupid.com', 'pof.com', 'eharmony.com',
  // Gambling - blocked
  'draftkings.com', 'fanduel.com', 'bet365.com', 'bovada.lv',
  'pokerstars.com', 'betmgm.com',
  // Adult content - blocked
  'pornhub.com', 'xvideos.com', 'xnxx.com', 'redtube.com',
  // Tabloid gossip - blocked
  'tmz.com', 'perezhilton.com', 'eonline.com',
  // 4chan - blocked
  '4chan.org', 'boards.4channel.org',
];
// NOTE: YouTube, Quora, Reddit are NOT blocked - they can be educational
// The AI will analyze individual search results for relevance

// Conditionally blocked - only blocked if goal is clearly unrelated AND doing focused deep work
// NOTE: These are very permissive - most goals will allow these
const CONDITIONAL_BLOCKS: { domain: string; allowKeywords: string[] }[] = [
  // Removed most entries - YouTube, Reddit, etc. are now always allowed
  // Only block messaging apps during deep focus (unless explicitly needed)
];
// YouTube, Reddit, Pinterest, Discord are NO LONGER conditionally blocked
// They are useful for research, learning, and collaboration

// Always allowed - never block these
const ALWAYS_ALLOWED_PATTERNS = [
  // Search engines - comprehensive list
  /google\.[a-z.]+\/(search|webhp)/i,
  /bing\.com\/search/i,
  /duckduckgo\.com/i,
  /search\.yahoo\.com/i,
  /yandex\.[a-z]+\/(search|yandsearch)/i,
  /baidu\.com\/s/i,
  /search\.brave\.com/i,
  /ecosia\.org\/search/i,
  /startpage\.com\/(sp\/search|do\/search|search)/i,
  /qwant\.com/i,
  /perplexity\.ai/i,
  /you\.com\/search/i,
  /kagi\.com\/search/i,
  /mojeek\.com\/search/i,
  /swisscows\.com\/web/i,
  /searx\./i, /searxng\./i, // Self-hosted search
  /neeva\.com\/search/i,
  
  // Authentication & Sign-in pages - ALWAYS ALLOW (comprehensive)
  /\/login/i, /\/signin/i, /\/sign-in/i, /\/sign_in/i,
  /\/auth/i, /\/oauth/i, /\/oauth2/i,
  /\/account/i, /\/register/i, /\/signup/i, /\/sign-up/i, /\/password/i,
  /\/sso/i, /\/saml/i, /\/oidc/i, /\/authenticate/i,
  /\/consent/i, /\/authorize/i, /\/verify/i, /\/confirm/i,
  /\/2fa/i, /\/mfa/i, /\/otp/i, /\/security/i,
  /\?.*redirect_uri=/i, /\?.*client_id=/i, /\?.*response_type=/i, // OAuth params
  /\?.*state=/i, /\?.*nonce=/i, /\?.*scope=/i, // OAuth state
  
  // Google Auth - NEVER BLOCK (comprehensive)
  /accounts\.google\.com/i, /accounts\.youtube\.com/i,
  /google\.com\/accounts/i, /google\.com\/o\/oauth/i,
  /googleapis\.com\/oauth/i, /googleapis\.com\/auth/i,
  /gstatic\.com\/accounts/i, /gstatic\.com\/og\/_/i,
  /google\.com\/ServiceLogin/i, /google\.com\/signin/i,
  /google\.com\/CheckCookie/i, /google\.com\/_\/signin/i,
  /google\.com\/recaptcha/i, /google\.com\/v3\/signin/i,
  /content\.googleapis\.com/i, /securetoken\.googleapis\.com/i,
  /identitytoolkit\.googleapis\.com/i,
  /google\.com\/gsi/i, // Google Sign-In library
  /myaccount\.google\.com/i,
  
  // Other major auth providers
  /login\.microsoftonline\.com/i, /login\.live\.com/i, /login\.windows\.net/i,
  /appleid\.apple\.com/i, /idmsa\.apple\.com/i,
  /facebook\.com\/login/i, /facebook\.com\/dialog/i, /facebook\.com\/v\d+/i,
  /api\.twitter\.com\/oauth/i, /twitter\.com\/i\/oauth/i, /x\.com\/i\/oauth/i,
  /github\.com\/login/i, /github\.com\/sessions/i,
  /auth0\.com/i, /okta\.com/i, /\.okta\.com/i, /onelogin\.com/i,
  /clerk\./i, /supabase\./i, /firebase/i, /cognito/i,
  /linkedin\.com\/oauth/i, /linkedin\.com\/uas/i,
  /paypal\.com\/signin/i, /paypal\.com\/webapps\/auth/i,
  /stripe\.com\/oauth/i, /checkout\.stripe\.com/i,
  
  // Productivity & Work Tools - ALWAYS ALLOW
  /docs\.google\.com/i, /drive\.google\.com/i, /mail\.google\.com/i,
  /outlook\.(live|office)\.com/i, /calendar\.google\.com/i,
  /notion\.so/i, /figma\.com/i, /canva\.com/i,
  /slack\.com/i, /teams\.microsoft\.com/i, /zoom\.us/i,
  /asana\.com/i, /trello\.com/i, /monday\.com/i, /clickup\.com/i,
  /airtable\.com/i, /basecamp\.com/i, /jira\.atlassian\.com/i,
  /dropbox\.com/i, /box\.com/i, /onedrive\.live\.com/i,
  /evernote\.com/i, /onenote\.com/i, /bear\.app/i,
  /miro\.com/i, /lucidchart\.com/i, /whimsical\.com/i,
  /loom\.com/i, /calendly\.com/i, /doodle\.com/i,
  /hubspot\.com/i, /salesforce\.com/i, /zendesk\.com/i,
  
  // Development & Technical - ALWAYS ALLOW
  /github\.com/i, /gitlab\.com/i, /bitbucket\.org/i,
  /stackoverflow\.com/i, /stackexchange\.com/i,
  /codepen\.io/i, /codesandbox\.io/i, /replit\.com/i,
  /vercel\.com/i, /netlify\.com/i, /heroku\.com/i,
  /aws\.amazon\.com/i, /console\.cloud\.google\.com/i, /azure\.microsoft\.com/i,
  /docker\.com/i, /kubernetes\.io/i,
  /npmjs\.com/i, /pypi\.org/i, /rubygems\.org/i,
  /developer\./i, /docs\./i, /api\./i, /documentation\./i,
  
  // EDUCATION PLATFORMS - ALWAYS ALLOW
  /coursera\.org/i, /edx\.org/i, /udemy\.com/i, /udacity\.com/i,
  /khanacademy\.org/i, /brilliant\.org/i, /skillshare\.com/i,
  /linkedin\.com\/learning/i, /pluralsight\.com/i, /codecademy\.com/i,
  /freecodecamp\.org/i, /w3schools\.com/i, /tutorialspoint\.com/i,
  /geeksforgeeks\.org/i, /hackerrank\.com/i, /leetcode\.com/i,
  /datacamp\.com/i, /kaggle\.com/i, /towardsdatascience\.com/i,
  /medium\.com/i, /dev\.to/i, /hashnode\.dev/i,
  /masterclass\.com/i, /domestika\.org/i, /futurelearn\.com/i,
  /mitocw\.mit\.edu/i, /ocw\.mit\.edu/i, /openlearning/i,
  /class-central\.com/i, /alison\.com/i,
  
  // ACADEMIC & RESEARCH - ALWAYS ALLOW
  /\.edu\//i, /\.edu$/i, // All .edu domains
  /scholar\.google/i, /pubmed/i, /ncbi\.nlm\.nih\.gov/i,
  /jstor\.org/i, /sciencedirect\.com/i, /springer\.com/i,
  /nature\.com/i, /science\.org/i, /ieee\.org/i,
  /researchgate\.net/i, /academia\.edu/i,
  /arxiv\.org/i, /ssrn\.com/i, /semantic\.scholar/i,
  /wolframalpha\.com/i, /mathway\.com/i, /symbolab\.com/i,
  /desmos\.com/i, /geogebra\.org/i,
  
  // REFERENCE & LEARNING - ALWAYS ALLOW
  /wikipedia\.org/i, /wikimedia\.org/i, /wiktionary\.org/i,
  /britannica\.com/i, /dictionary\.com/i, /thesaurus\.com/i,
  /cambridge\.org\/dictionary/i,
  /investopedia\.com/i, /healthline\.com/i, /webmd\.com/i,
  /mayoclinic\.org/i, /nih\.gov/i, /cdc\.gov/i,
  
  // NEWS & PROFESSIONAL MEDIA - ALWAYS ALLOW
  /nytimes\.com/i, /wsj\.com/i, /economist\.com/i,
  /bloomberg\.com/i, /reuters\.com/i, /apnews\.com/i,
  /bbc\.com\/news/i, /npr\.org/i, /pbs\.org/i,
  /techcrunch\.com/i, /wired\.com/i, /arstechnica\.com/i,
  /theverge\.com/i, /engadget\.com/i,
  /hbr\.org/i, /forbes\.com/i, /businessinsider\.com/i,
  
  // SCHOOL/UNIVERSITY SYSTEMS - ALWAYS ALLOW (pattern-based detection)
  /\.(edu)([/]|$)/i,  // Any .edu domain
  /\/(d2l|lms|courses?|modules?|assignments?|grades?|syllabus|enrollment|my-?courses?)\//i, // LMS URL patterns
  /google\.com\/classroom/i, /classroom\.google\.com/i,
  /quizlet\.com/i, /chegg\.com/i, /studyblue\.com/i,
  /gradesource/i, /powerschool/i, /infinite\.campus/i,
  /developer\./i, /docs\./i, /api\./i,
  /mdn/i, /w3schools/i, /freecodecamp/i,
  // Education
  /\.edu\//i, /coursera\.com/i, /udemy\.com/i, /edx\.org/i,
  /khanacademy\.org/i, /brilliant\.org/i,
];

export interface WhitelistEntry {
  domain: string;
  addedAt: number;
  reason?: string;
}

export interface KeywordWhitelistEntry {
  keyword: string;
  addedAt: number;
}

// Optimization: Pre-compiled constants for isSearchEngine()
const SEARCH_ENGINE_DOMAINS = [
  'google.', 'bing.com', 'duckduckgo.com', 'yahoo.com', 'search.brave.com',
  'ecosia.org', 'startpage.com', 'qwant.com', 'perplexity.ai', 'you.com',
  'kagi.com', 'yandex.', 'baidu.com', 'naver.com', 'sogou.com',
  'mojeek.com', 'swisscows.com', 'searx.', 'searxng.', 'neeva.com', 'metager.org'
];

const SEARCH_ENGINE_PATTERNS = [
  /google\.[a-z.]+\/(search|webhp)/i,
  /bing\.com\/search/i,
  /duckduckgo\.com/i,
  /search\.yahoo\.com/i,
  /search\.brave\.com/i,
  /ecosia\.org/i,
  /startpage\.com/i,
  /qwant\.com/i,
  /perplexity\.ai/i,
  /you\.com/i,
  /kagi\.com/i,
  /yandex\.[a-z]+/i,
  /baidu\.com/i,
  /naver\.com/i,
  /sogou\.com/i,
  /mojeek\.com/i,
  /swisscows\.com/i,
  /searx\./i, /searxng\./i,
  /neeva\.com/i,
  /metager\.org/i,
];

const SEARCH_QUERY_REGEX = /[?&](q|query|search_query|p|wd|word|text)=/i;

export class ContentFilterService {
  private sessionContext: SessionContext | null = null;
  private db: any = null; // Will be injected
  
  // Permanent whitelist (persisted)
  private permanentWhitelist: Set<string> = new Set();
  
  // Whitelisted keywords (persisted) - content containing these keywords won't be blocked
  private whitelistedKeywords: Set<string> = new Set();
  
  // Session-level unblocked domains (cleared when session ends)
  private sessionUnblockedDomains: Set<string> = new Set();
  
  // Track if the current search query is relevant to the goal
  private queryIsRelevant: boolean = true;
  private currentSearchQuery: string = '';
  
  // Optimization: Cache for isSearchEngine results (cleared on session change)
  private searchEngineCache: Map<string, boolean> = new Map();

  setDatabase(db: any): void {
    this.db = db;
    this.loadWhitelist();
    this.loadKeywordWhitelist();
  }
  
  // Set whether the current search query is relevant to the goal
  setQueryRelevance(isRelevant: boolean, query: string): void {
    this.queryIsRelevant = isRelevant;
    this.currentSearchQuery = query;
    console.log(`[ContentFilter] Query relevance set: ${isRelevant ? 'RELEVANT' : 'OFF-TOPIC'} for "${query}"`);
  }
  
  // Get query relevance info for filter script
  getQueryRelevance(): { isRelevant: boolean; query: string } {
    return { isRelevant: this.queryIsRelevant, query: this.currentSearchQuery };
  }

  // Default allowed domains - YouTube and music platforms
  // These are allowed by default (no distraction alert) but video filtering still applies
  private static readonly DEFAULT_ALLOWED_DOMAINS = [
    'youtube.com',
    'music.youtube.com',
    'spotify.com',
    'open.spotify.com',
    'soundcloud.com',
    'music.apple.com',
    'tidal.com',
    'deezer.com',
    'pandora.com',
    'bandcamp.com',
  ];

  private loadWhitelist(): void {
    if (!this.db) {
      console.log('[ContentFilter] loadWhitelist: No database available');
      // Still initialize with defaults even without DB
      this.permanentWhitelist = new Set(ContentFilterService.DEFAULT_ALLOWED_DOMAINS);
      return;
    }
    try {
      const saved = this.db.getSetting('content_whitelist');
      console.log('[ContentFilter] Raw whitelist from DB:', JSON.stringify(saved));
      
      if (saved && Array.isArray(saved)) {
        this.permanentWhitelist = new Set(saved.map((e: WhitelistEntry) => e.domain.toLowerCase()));
      } else {
        this.permanentWhitelist = new Set();
      }
      
      // Always add default allowed domains (YouTube, music platforms)
      for (const domain of ContentFilterService.DEFAULT_ALLOWED_DOMAINS) {
        this.permanentWhitelist.add(domain);
      }
      
      console.log('[ContentFilter] Loaded whitelist:', this.permanentWhitelist.size, 'domains:', Array.from(this.permanentWhitelist).join(', '));
    } catch (e) {
      console.error('[ContentFilter] Failed to load whitelist:', e);
      this.permanentWhitelist = new Set(ContentFilterService.DEFAULT_ALLOWED_DOMAINS);
    }
  }

  private saveWhitelist(): void {
    if (!this.db) {
      console.error('[ContentFilter] saveWhitelist: No database available!');
      return;
    }
    try {
      const entries: WhitelistEntry[] = Array.from(this.permanentWhitelist).map(domain => ({
        domain,
        addedAt: Date.now(),
      }));
      console.log('[ContentFilter] Saving whitelist to DB:', entries.length, 'domains:', entries.map(e => e.domain).join(', '));
      this.db.setSetting('content_whitelist', entries);
      console.log('[ContentFilter] Whitelist saved successfully');
    } catch (e) {
      console.error('[ContentFilter] Failed to save whitelist:', e);
    }
  }

  // ===== KEYWORD WHITELIST =====
  
  private loadKeywordWhitelist(): void {
    if (!this.db) return;
    try {
      const saved = this.db.getSetting('keyword_whitelist');
      if (saved && Array.isArray(saved)) {
        this.whitelistedKeywords = new Set(saved.map((e: KeywordWhitelistEntry) => e.keyword.toLowerCase()));
      } else {
        this.whitelistedKeywords = new Set();
      }
      console.log('[ContentFilter] Loaded keyword whitelist:', this.whitelistedKeywords.size, 'keywords');
    } catch (e) {
      console.error('[ContentFilter] Failed to load keyword whitelist:', e);
    }
  }

  private saveKeywordWhitelist(): void {
    if (!this.db) return;
    try {
      const entries: KeywordWhitelistEntry[] = Array.from(this.whitelistedKeywords).map(keyword => ({
        keyword,
        addedAt: Date.now(),
      }));
      this.db.setSetting('keyword_whitelist', entries);
    } catch (e) {
      console.error('[ContentFilter] Failed to save keyword whitelist:', e);
    }
  }

  addKeywordToWhitelist(keyword: string): boolean {
    const normalized = keyword.toLowerCase().trim();
    if (!normalized || normalized.length < 2) return false;
    
    this.whitelistedKeywords.add(normalized);
    this.saveKeywordWhitelist();
    console.log('[ContentFilter] Added keyword to whitelist:', normalized);
    return true;
  }

  removeKeywordFromWhitelist(keyword: string): boolean {
    const normalized = keyword.toLowerCase().trim();
    if (!normalized) return false;
    
    this.whitelistedKeywords.delete(normalized);
    this.saveKeywordWhitelist();
    console.log('[ContentFilter] Removed keyword from whitelist:', normalized);
    return true;
  }

  getKeywordWhitelist(): string[] {
    return Array.from(this.whitelistedKeywords).sort();
  }

  // Check if content contains any whitelisted keyword
  containsWhitelistedKeyword(text: string): boolean {
    console.log(`[ContentFilter] containsWhitelistedKeyword: checking "${text.substring(0, 60)}" against [${Array.from(this.whitelistedKeywords).join(', ')}]`);
    
    if (!text || this.whitelistedKeywords.size === 0) {
      console.log(`[ContentFilter] containsWhitelistedKeyword: SKIP - empty text or no keywords`);
      return false;
    }
    const lowerText = text.toLowerCase();
    
    for (const keyword of this.whitelistedKeywords) {
      if (lowerText.includes(keyword)) {
        console.log(`[ContentFilter] Content contains whitelisted keyword: "${keyword}" - ALLOWING`);
        return true;
      }
    }
    console.log(`[ContentFilter] containsWhitelistedKeyword: no match found`);
    return false;
  }

  // ===== DOMAIN WHITELIST MANAGEMENT =====
  
  addToWhitelist(domain: string): boolean {
    console.log(`[ContentFilter] addToWhitelist called with: "${domain}"`);
    const normalized = this.normalizeDomain(domain);
    console.log(`[ContentFilter] Normalized domain: "${normalized}"`);
    
    if (!normalized) {
      console.log(`[ContentFilter] addToWhitelist FAILED - could not normalize`);
      return false;
    }
    
    this.permanentWhitelist.add(normalized);
    console.log(`[ContentFilter] Whitelist now has: [${Array.from(this.permanentWhitelist).join(', ')}]`);
    this.saveWhitelist();
    console.log('[ContentFilter] Added to whitelist:', normalized);
    return true;
  }

  removeFromWhitelist(domain: string): boolean {
    const normalized = this.normalizeDomain(domain);
    if (!normalized) return false;
    
    this.permanentWhitelist.delete(normalized);
    this.saveWhitelist();
    console.log('[ContentFilter] Removed from whitelist:', normalized);
    return true;
  }

  getWhitelist(): string[] {
    return Array.from(this.permanentWhitelist).sort();
  }

  // Helper: Check if domain matches any in a Set (with subdomain support)
  private isDomainInSet(domain: string, domainSet: Set<string>): boolean {
    if (!domain) return false;
    
    // Direct match (most common case - O(1))
    if (domainSet.has(domain)) return true;
    
    // Subdomain check - only if direct match failed
    // e.g., "mail.google.com" matches whitelist "google.com"
    for (const entry of domainSet) {
      if (domain.endsWith('.' + entry)) {
        return true;
      }
    }
    return false;
  }

  isWhitelisted(url: string): boolean {
    try {
      const domain = this.normalizeDomain(url);
      console.log(`[ContentFilter] isWhitelisted check: url="${url.substring(0, 60)}" -> domain="${domain}", whitelist=[${Array.from(this.permanentWhitelist).join(', ')}]`);
      
      if (!domain) {
        console.log(`[ContentFilter] isWhitelisted: FAILED - could not normalize domain`);
        return false;
      }
      
      const result = this.isDomainInSet(domain, this.permanentWhitelist);
      console.log(`[ContentFilter] isWhitelisted result: ${result}`);
      return result;
    } catch (e) {
      console.error('[ContentFilter] isWhitelisted error:', e);
      return false;
    }
  }

  // ===== SESSION UNBLOCK =====
  
  unblockForSession(url: string): boolean {
    const domain = this.normalizeDomain(url);
    if (!domain) return false;
    
    this.sessionUnblockedDomains.add(domain);
    console.log('[ContentFilter] Unblocked for session:', domain);
    return true;
  }

  isUnblockedForSession(url: string): boolean {
    try {
      const domain = this.normalizeDomain(url);
      return this.isDomainInSet(domain!, this.sessionUnblockedDomains);
    } catch {
      return false;
    }
  }

  clearSessionUnblocks(): void {
    this.sessionUnblockedDomains.clear();
    console.log('[ContentFilter] Cleared session unblocks');
  }
  
  // Combined check for efficiency
  isAllowed(url: string): boolean {
    return this.isWhitelisted(url) || this.isUnblockedForSession(url);
  }

  private normalizeDomain(urlOrDomain: string): string | null {
    try {
      let domain = urlOrDomain.toLowerCase().trim();
      
      // If it looks like a URL, extract domain
      if (domain.includes('://')) {
        domain = new URL(domain).hostname;
      }
      
      // Remove www prefix
      if (domain.startsWith('www.')) {
        domain = domain.substring(4);
      }
      
      return domain || null;
    } catch {
      return null;
    }
  }

  setSessionContext(context: SessionContext | null): void {
    this.sessionContext = context;
    console.log(`[ContentFilter] Session context set: ${context ? `"${context.goal}"` : 'null'}`);
    // Clear session unblocks when session changes
    if (!context) {
      this.clearSessionUnblocks();
    }
    // Reset query relevance for new session
    this.queryIsRelevant = true;
    this.currentSearchQuery = '';
    // Clear search engine cache on session change
    this.searchEngineCache.clear();
    // Always reload whitelists from DB when session context changes to ensure consistency
    this.loadWhitelist();
    this.loadKeywordWhitelist();
  }

  getSessionContext(): SessionContext | null {
    return this.sessionContext;
  }

  /**
   * Layer 1: URL Pre-Navigation Check
   * Runs BEFORE the page loads
   */
  checkUrlPreNavigation(url: string): FilterResult {
    const lowerUrl = url.toLowerCase();
    
    // PRIORITY 1: Check permanent whitelist - NEVER block whitelisted sites
    if (this.isWhitelisted(url)) {
      return {
        shouldBlock: false,
        reason: 'Site is on your whitelist',
        suggestion: '',
        confidence: 1.0,
        layer: 'url',
      };
    }

    // PRIORITY 2: Check session unblocks
    if (this.isUnblockedForSession(url)) {
      return {
        shouldBlock: false,
        reason: 'Unblocked for this session',
        suggestion: '',
        confidence: 1.0,
        layer: 'url',
      };
    }
    
    // PRIORITY 3: Check if URL contains whitelisted keywords (e.g., search queries)
    if (this.containsWhitelistedKeyword(lowerUrl)) {
      return {
        shouldBlock: false,
        reason: 'URL contains whitelisted keyword',
        suggestion: '',
        confidence: 1.0,
        layer: 'url',
      };
    }
    
    // Always allow certain patterns
    if (ALWAYS_ALLOWED_PATTERNS.some(pattern => pattern.test(url))) {
      return {
        shouldBlock: false,
        reason: 'Essential service',
        suggestion: '',
        confidence: 1.0,
        layer: 'url',
      };
    }

    // No session = no blocking (but still track)
    if (!this.sessionContext) {
      return {
        shouldBlock: false,
        reason: 'No active session',
        suggestion: 'Start a focus session for AI protection',
        confidence: 0.5,
        layer: 'url',
      };
    }

    const goalLower = this.sessionContext.goal.toLowerCase();
    const keywords = this.sessionContext.keywords;

    // Check always blocked (unless whitelisted - already checked above)
    for (const domain of ALWAYS_BLOCKED_DOMAINS) {
      if (lowerUrl.includes(domain)) {
        return {
          shouldBlock: true,
          reason: `${this.getDomainName(domain)} is blocked during focus sessions`,
          suggestion: 'Return to your task',
          confidence: 0.98,
          layer: 'url',
        };
      }
    }

    // Check conditional blocks
    for (const { domain, allowKeywords } of CONDITIONAL_BLOCKS) {
      if (lowerUrl.includes(domain)) {
        // Check if any keyword matches
        const isAllowed = allowKeywords.some(kw => 
          goalLower.includes(kw) || keywords.some(k => k.includes(kw))
        );
        
        // Also check for generic media-related terms if it's a video site
        const isMediaSite = ['youtube.com', 'vimeo.com', 'dailymotion.com'].some(s => domain.includes(s));
        const goalNeedsVideo = ['video', 'watch', 'tutorial', 'lecture', 'learn', 'course', 'demo', 'guide', 'how to', 'howto', 'webinar'].some(term => goalLower.includes(term));
        
        if (!isAllowed && !(isMediaSite && goalNeedsVideo)) {
          return {
            shouldBlock: true,
            reason: `${this.getDomainName(domain)} doesn't match your goal "${this.sessionContext.goal}"`,
            suggestion: 'Focus on your task or update your session goal',
            confidence: 0.9,
            layer: 'url',
          };
        }
      }
    }

    // STRICT MODE: Check URL for entertainment/distraction patterns
    const distractionPatterns = [
      /\/(watch|video|play|stream|movie|film|tv|episode|series)\//i,
      /\/(game|gaming|play|esports)\//i,
      /\/(meme|funny|lol|comedy|humor)\//i,
      /\/(celebrity|gossip|entertainment|showbiz)\//i,
      /\/(shopping|cart|checkout|buy|deal|sale)\//i,
      /\/(dating|singles|match|romance)\//i,
      /\/(bet|casino|poker|gambling|slots)\//i,
      /\/(viral|trending|popular)\//i,
    ];
    
    // Check if URL matches distraction patterns
    for (const pattern of distractionPatterns) {
      if (pattern.test(lowerUrl)) {
        // But allow if goal keywords appear in URL
        const hasGoalKeyword = keywords.some(kw => lowerUrl.includes(kw.toLowerCase()));
        if (!hasGoalKeyword) {
          return {
            shouldBlock: true,
            reason: 'URL contains entertainment/shopping content',
            suggestion: `Stay focused on: ${this.sessionContext.goal}`,
            confidence: 0.85,
            layer: 'url',
          };
        }
      }
    }

    // Check if URL contains goal keywords (likely relevant)
    if (keywords.some(kw => lowerUrl.includes(kw.toLowerCase()))) {
      return {
        shouldBlock: false,
        reason: 'URL matches your session keywords',
        suggestion: '',
        confidence: 0.8,
        layer: 'url',
      };
    }

    // STRICT MODE: If URL doesn't match any goal keywords, flag for strict content analysis
    return {
      shouldBlock: false,
      reason: 'Pending strict content analysis',
      suggestion: '',
      confidence: 0.3, // Lower confidence = stricter analysis
      layer: 'url',
    };
  }

  /**
   * Layer 2: Generate search result filter script
   * Injects into search pages to hide irrelevant results
   * Supports: Google, Bing, DuckDuckGo, Yahoo, Brave, Ecosia, Startpage, Qwant, Yandex, Baidu, Perplexity
   * Covers: organic, sponsored, products, people also ask, videos, images, related searches
   */
  generateSearchFilterScript(distractingDomains: string[], whitelistedDomains: string[] = []): string {
    const queryRelevance = this.getQueryRelevance();
    return `
(function() {
  'use strict';
  
  const BLOCKED_DOMAINS = ${JSON.stringify(distractingDomains)};
  const WHITELISTED_DOMAINS = ${JSON.stringify(this.getWhitelist())};
  const SESSION_UNBLOCKED = ${JSON.stringify(Array.from(this.sessionUnblockedDomains))};
  const SESSION_GOAL = ${JSON.stringify(this.sessionContext?.goal || '')};
  const SESSION_CONTEXT = ${JSON.stringify(this.sessionContext?.context || '')};
  const SESSION_KEYWORDS = ${JSON.stringify(this.sessionContext?.keywords || [])};
  const QUERY_IS_RELEVANT = ${JSON.stringify(queryRelevance.isRelevant)};
  const CURRENT_QUERY = ${JSON.stringify(queryRelevance.query)};
  const STYLE_ID = 'lockin-search-filter-styles-v2';
  const host = window.location.hostname.toLowerCase();
  
  // Extract meaningful words from goal for semantic matching
  const GOAL_WORDS = (SESSION_GOAL + ' ' + SESSION_CONTEXT).toLowerCase()
    .split(/\\s+/)
    .filter(w => w.length > 3)
    .filter(w => !['the', 'and', 'for', 'that', 'this', 'with', 'from', 'have', 'been', 'will', 'would', 'could', 'should', 'about', 'into', 'more', 'some', 'what', 'when', 'where', 'which', 'their', 'there', 'these', 'those', 'your', 'also'].includes(w));
  
  // Check if domain is whitelisted or session-unblocked
  function isDomainAllowed(href) {
    if (!href) return false;
    try {
      const url = new URL(href);
      const domain = url.hostname.replace('www.', '').toLowerCase();
      
      // Check whitelist
      for (const w of WHITELISTED_DOMAINS) {
        if (domain === w || domain.endsWith('.' + w)) return true;
      }
      // Check session unblocks
      for (const u of SESSION_UNBLOCKED) {
        if (domain === u || domain.endsWith('.' + u)) return true;
      }
    } catch {}
    return false;
  }
  
  // Remove old styles if present
  const oldStyle = document.getElementById('lockin-search-filter-styles');
  if (oldStyle) oldStyle.remove();
  
  // Inject unified styles
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = \`
      /* ===== UNIFIED BLUR EFFECT FOR ALL SEARCH ENGINES ===== */
      .lockin-blurred {
        position: relative !important;
        overflow: hidden !important;
      }
      
      .lockin-blurred > * {
        filter: blur(8px) grayscale(80%) !important;
        opacity: 0.15 !important;
        transition: all 0.3s ease !important;
        pointer-events: none !important;
        user-select: none !important;
      }
      
      .lockin-blurred:hover > * {
        filter: blur(4px) grayscale(50%) !important;
        opacity: 0.35 !important;
      }
      
      /* Overlay with unblock option - subtle and minimal */
      .lockin-blur-overlay {
        position: absolute !important;
        inset: 0 !important;
        display: flex !important;
        flex-direction: column !important;
        align-items: center !important;
        justify-content: center !important;
        z-index: 100 !important;
        border-radius: 8px !important;
        min-height: 50px !important;
        pointer-events: none !important;
      }
      
      .lockin-blur-label {
        display: flex !important;
        align-items: center !important;
        gap: 4px !important;
        color: rgba(255,255,255,0.7) !important;
        font-size: 10px !important;
        font-weight: 500 !important;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif !important;
        padding: 4px 8px !important;
        background: rgba(30, 30, 46, 0.9) !important;
        border: 1px solid rgba(99, 102, 241, 0.2) !important;
        border-radius: 6px !important;
        backdrop-filter: blur(4px) !important;
        -webkit-backdrop-filter: blur(4px) !important;
      }
      
      .lockin-blur-actions {
        display: flex !important;
        gap: 4px !important;
        align-items: center !important;
        margin-top: 4px !important;
        pointer-events: auto !important;
      }
      
      .lockin-unblock-btn {
        padding: 2px 5px !important;
        font-size: 9px !important;
        color: rgba(255,255,255,0.4) !important;
        background: transparent !important;
        border: none !important;
        cursor: pointer !important;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif !important;
        transition: color 0.15s ease !important;
        pointer-events: auto !important;
      }
      
      .lockin-unblock-btn:hover {
        color: rgba(255,255,255,0.8) !important;
      }
      
      .lockin-unblock-btn.lockin-allow-btn {
        color: rgba(74, 222, 128, 0.35) !important;
      }
      
      .lockin-unblock-btn.lockin-allow-btn:hover {
        color: rgba(74, 222, 128, 0.8) !important;
      }
      
      .lockin-btn-sep {
        color: rgba(255,255,255,0.15) !important;
        font-size: 9px !important;
      }
      
      /* Sponsored/Ads - completely hidden */
      .lockin-hidden-ad {
        display: none !important;
      }
      
      /* Stats banner */
      .lockin-filter-banner {
        position: fixed !important;
        bottom: 20px !important;
        right: 20px !important;
        background: linear-gradient(135deg, #1e1e2e 0%, #2d2d3d 100%) !important;
        border: 1px solid rgba(99, 102, 241, 0.3) !important;
        border-radius: 12px !important;
        padding: 10px 14px !important;
        display: flex !important;
        align-items: center !important;
        gap: 10px !important;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif !important;
        font-size: 12px !important;
        color: #e2e8f0 !important;
        box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4) !important;
        z-index: 10000 !important;
        animation: lockinSlideIn 0.3s ease !important;
      }
      
      @keyframes lockinSlideIn {
        from { transform: translateY(20px); opacity: 0; }
        to { transform: translateY(0); opacity: 1; }
      }
      
      .lockin-filter-banner-icon {
        width: 20px !important;
        height: 20px !important;
        background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%) !important;
        border-radius: 5px !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        font-size: 10px !important;
      }
      
      .lockin-filter-details {
        font-size: 10px !important;
        color: rgba(255,255,255,0.5) !important;
        margin-top: 2px !important;
      }
    \`;
    document.head.appendChild(style);
  }
  
  // Stats computed from DOM in countBlurred()
  let unblockedThisPage = new Set(); // Track domains unblocked during this page view
  
  // Helper to safely extract domain from URL
  function extractDomain(href) {
    if (!href || typeof href !== 'string') return null;
    try {
      // Handle relative URLs
      if (href.startsWith('/') || !href.includes('://')) {
        return null; // Can't extract domain from relative URL
      }
      return new URL(href).hostname.replace('www.', '').toLowerCase();
    } catch {
      return null;
    }
  }
  
  // Apply blur effect with unblock button
  function applyBlur(element, href, type) {
    if (!element || element.classList.contains('lockin-blurred')) return;
    
    const domain = extractDomain(href);
    
    element.classList.add('lockin-blurred');
    element.setAttribute('data-type', type || 'other');
    element.style.position = 'relative';
    
    // Create overlay
    const overlay = document.createElement('div');
    overlay.className = 'lockin-blur-overlay';
    
    // Label
    const label = document.createElement('div');
    label.className = 'lockin-blur-label';
    label.innerHTML = '🔒 Off-topic';
    overlay.appendChild(label);
    
    // Only show buttons if we have a valid domain - very subtle text links
    if (domain) {
      const btnContainer = document.createElement('div');
      btnContainer.className = 'lockin-blur-actions';
      
      // "view" button
      const btn = document.createElement('button');
      btn.className = 'lockin-unblock-btn';
      btn.textContent = 'view';
      btn.title = 'View this result';
      btn.onclick = function(e) {
        e.preventDefault();
        e.stopPropagation();
        element.classList.remove('lockin-blurred');
        overlay.remove();
        unblockedThisPage.add(domain);
        try {
          var stored = JSON.parse(sessionStorage.getItem('__lockin_unblocked__') || '[]');
          if (stored.indexOf(domain) === -1 && stored.length < 100) {
            stored.push(domain);
            sessionStorage.setItem('__lockin_unblocked__', JSON.stringify(stored));
          }
        } catch(ex) {}
        console.log('__LOCKIN_UNBLOCK_SESSION__' + domain);
      };
      btnContainer.appendChild(btn);
      
      // Separator dot
      var sep = document.createElement('span');
      sep.className = 'lockin-btn-sep';
      sep.textContent = '·';
      btnContainer.appendChild(sep);
      
      // "allow" button - permanently whitelist
      var whitelistBtn = document.createElement('button');
      whitelistBtn.className = 'lockin-unblock-btn lockin-allow-btn';
      whitelistBtn.textContent = 'allow';
      whitelistBtn.title = 'Always allow ' + domain;
      whitelistBtn.onclick = function(e) {
        e.preventDefault();
        e.stopPropagation();
        element.classList.remove('lockin-blurred');
        overlay.remove();
        unblockedThisPage.add(domain);
        console.log('__LOCKIN_ADD_WHITELIST__' + domain);
      };
      btnContainer.appendChild(whitelistBtn);
      
      overlay.appendChild(btnContainer);
    }
    
    element.appendChild(overlay);
  }
  
  // Load previously unblocked domains from sessionStorage
  try {
    const stored = JSON.parse(sessionStorage.getItem('__lockin_unblocked__') || '[]');
    stored.forEach(function(d) { unblockedThisPage.add(d); });
  } catch {}
  
  // Check if text content relates to goal
  function isRelatedToGoal(text) {
    if (!text || GOAL_WORDS.length === 0) return false;
    const lowerText = text.toLowerCase();
    return GOAL_WORDS.some(function(w) { return lowerText.includes(w); });
  }
  
  function shouldHide(text, href, sectionType) {
    const lowerText = (text || '').toLowerCase();
    const lowerHref = (href || '').toLowerCase();
    const domain = extractDomain(href);
    const section = (sectionType || '').toLowerCase();
    
    // PRIORITY 1: Check if domain is whitelisted or session-unblocked (from main process)
    if (isDomainAllowed(href)) {
      return false;
    }
    
    // PRIORITY 2: Check if user unblocked this domain on this page (local)
    if (domain && unblockedThisPage.has(domain)) {
      return false;
    }
    
    // SECTION-AWARE SMART FILTERING
    // News section: Almost always allow (valuable for research)
    if (section === 'news' || section === 'top_stories') {
      // Only block if it's from a tabloid/gossip blocked domain
      if (BLOCKED_DOMAINS.some(function(d) { return lowerHref.includes(d.toLowerCase()); })) {
      return true;
      }
      return false; // Allow news by default
    }
    
    // Image section: Always allow (reference material)
    if (section === 'images' || section === 'image') {
      return false;
    }
    
    // Video section (including shorts): Allow if potentially relevant
    if (section === 'video' || section === 'videos' || section === 'short_video' || section === 'shorts') {
      // Allow if content seems related to goal
      if (isRelatedToGoal(text)) {
        return false;
      }
      // Allow educational video indicators
      if (/tutorial|how to|learn|guide|explained|course|lesson|lecture/i.test(lowerText)) {
        return false;
      }
      // Only block pure entertainment video signals
      if (/full movie|stream free|watch online|funny compilation|prank|react video/i.test(lowerText)) {
        return true;
      }
      // Default: allow videos (let AI decide if not obviously entertainment)
      return false;
    }
    
    // Shopping/Products section: BLOCK unless goal involves shopping
    if (section === 'products' || section === 'shopping' || section === 'product') {
      const goalNeedsShopping = /shop|buy|price|deal|purchase|product|amazon|store/i.test(SESSION_GOAL);
      if (!goalNeedsShopping) {
        return true; // Block shopping
      }
    }
    
    // Sponsored/Ads: BLOCK
    if (section === 'sponsored' || section === 'ads') {
      return true;
    }
    
    // Check blocked domains - always block explicitly banned sites
    if (lowerHref && BLOCKED_DOMAINS.some(function(d) { return lowerHref.includes(d.toLowerCase()); })) {
      return true;
    }
    
    // SIMPLIFIED: Let the AI handle all relevance filtering
    // This heuristic layer ONLY blocks known entertainment domains (already handled above)
    // and obvious entertainment signals
    
    // Only block OBVIOUS entertainment that has clear signals
    const strongEntertainmentSignals = ['watch free', 'full movie', 'stream online', 'celebrity gossip', 
      'viral video', 'trending meme', 'funny compilation', 'dating tips', 'hookup', 'hot singles',
      'netflix', 'hulu', 'twitch stream'];
    // Note: removed 'tiktok' from signals - shorts can be educational
    if (strongEntertainmentSignals.some(function(sig) { return lowerText.includes(sig) || lowerHref.includes(sig); })) {
      return true; // Obvious entertainment - hide
    }
    
    // DEFAULT: Don't hide - let the AI decide relevance
    return false;
  }
  
  // Get search engine specific selectors
  function getSelectors() {
    // Google - Updated selectors for 2024/2025
    if (host.includes('google.')) {
      return {
        ads: '[data-text-ad], .commercial-unit-desktop-top, .ads-ad, .uEierd, [data-hveid][data-ved] .mnr-c, .CnP9N',
        products: '.sh-dgr__grid-result, .commercial-unit-desktop-rhs .pla-unit, [data-docid], .sh-pr__product-results-grid .sh-dgr__content, .pla-unit',
        peopleAlsoAsk: '[data-sgrd], .related-question-pair, [jsname="yEVEwb"], .wQiwMc',
        organic: '#search .g:not(.mnr-c), #rso > div > div.g, div.MjjYud:not(:has(.mnr-c)), [data-sokoban-container], .hlcw0c, .N54PNb',
        videos: '[data-vid], .RzdJxc, .mC5x3c, .dXiKIc',
        news: '.SoaBEf, .WlydOe, .IBr9hb, .JJZKK, [data-hveid] article, .ftSUBd',
        images: '.ivg-i, [jsname="N9Xkfe"]',
        related: '.k8XOCe, [data-attrid*="things_to_know"], .AJLUJb a, .s75CSd a'
      };
    }
    // Bing
    if (host.includes('bing.com')) {
      return {
        ads: '.b_ad li, .sb_add, .b_adTop',
        products: '.br-pditem, .pa-item',
        peopleAlsoAsk: '.df_alsoAsk, .b_expansion',
        organic: 'li.b_algo, .b_algo',
        videos: '.mc_vtvc, .b_vidAns',
        news: '.news-card, .b_news, .b_nwsTpM',
        images: '.imgpt, .cico',
        related: '.b_rs a, .b_rrsr a'
      };
    }
    // DuckDuckGo - Updated selectors for 2024/2025
    if (host.includes('duckduckgo.com')) {
      return {
        ads: '.badge--ad, .result--ad, [data-testid="ad-result"]',
        products: '.product-sponsored, [data-testid="product-result"]',
        peopleAlsoAsk: '.related-searches, [data-testid="related-searches"]',
        organic: 'article[data-testid="result"], .result:not(.result--ad), .nrn-react-div, li[data-layout="organic"]',
        videos: '.module--carousel, [data-testid="video-result"]',
        news: '.module--news, [data-testid="news-result"]',
        images: '.module--images, [data-testid="images"]',
        related: '.related-searches__item, [data-testid="related-search-item"]'
      };
    }
    // Yahoo
    if (host.includes('yahoo.com')) {
      return {
        ads: '.ads, .searchCenterTopAds, .AdBottom',
        products: '.shopping-container',
        peopleAlsoAsk: '.also-try',
        organic: '.algo, .dd.algo, .Sr',
        videos: '.video-results',
        news: '.news-stream, .news-sr',
        images: '.image-results',
        related: '.also-try a'
      };
    }
    // Brave
    if (host.includes('brave.com') || host.includes('search.brave')) {
      return {
        ads: '.ad-result',
        products: '.product-card',
        peopleAlsoAsk: '.faq-item',
        organic: '.snippet, [data-type="web"]',
        videos: '.video-snippet',
        related: '.related-search a, .suggested a'
      };
    }
    // Ecosia - Updated selectors for 2024/2025
    if (host.includes('ecosia.org')) {
      return {
        ads: '.ad-result, .result--ad, [data-test-id="ad-result"], section.ads-wrapper article, .mainline-top article[data-ad]',
        products: '.shopping-result',
        peopleAlsoAsk: '.related-searches',
        organic: '.result, .web-result, article.result__body, .mainline article:not([data-ad]), [data-test-id="mainline-result-web"], .mainline-results article, section.mainline article',
        videos: '.video-result, .video-carousel article',
        related: '.related-searches a, .related-search-query'
      };
    }
    // Startpage
    if (host.includes('startpage.com')) {
      return {
        ads: '',
        products: '',
        peopleAlsoAsk: '',
        organic: '.w-gl__result, .result',
        videos: '.video-result',
        related: '.related-searches a'
      };
    }
    // Qwant
    if (host.includes('qwant.com')) {
      return {
        ads: '[data-testid="adResult"]',
        products: '',
        peopleAlsoAsk: '',
        organic: '[data-testid="webResult"], .result, .web-result',
        videos: '[data-testid="videoResult"]',
        related: '[data-testid="relatedSearch"]'
      };
    }
    // Yandex
    if (host.includes('yandex.')) {
      return {
        ads: '.Organic_advertising, .serp-adv__head, .Ad',
        products: '.ShoppingList-Item',
        peopleAlsoAsk: '.RelatedBottom',
        organic: '.serp-item, .Organic, [data-cid]',
        videos: '.VideoThumb',
        related: '.RelatedBottom a'
      };
    }
    // Baidu
    if (host.includes('baidu.com')) {
      return {
        ads: '.ec_tuiguang_link, [data-tuiguang], .ec-pl',
        products: '.op-shopping-results',
        peopleAlsoAsk: '.c-recommend',
        organic: '.result, .c-container, #content_left > div',
        videos: '.op-short-video-pc',
        related: '#rs a'
      };
    }
    // Perplexity
    if (host.includes('perplexity.ai')) {
      return {
        ads: '',
        products: '',
        peopleAlsoAsk: '',
        organic: '[class*="citation"], [class*="source"]',
        videos: '',
        related: '[class*="related"]'
      };
    }
    // You.com
    if (host.includes('you.com')) {
      return {
        ads: '.ad-result',
        products: '',
        peopleAlsoAsk: '',
        organic: '[data-testid="web-result"], .result-card',
        videos: '.video-result',
        related: '.related-search'
      };
    }
    // Kagi
    if (host.includes('kagi.com')) {
      return {
        ads: '',
        products: '',
        peopleAlsoAsk: '',
        organic: '.__sri-url, .search-result, [data-result-el]',
        videos: '.video-result',
        related: '.related-searches'
      };
    }
    // Default fallback
    return {
      ads: '',
      products: '',
      peopleAlsoAsk: '',
      organic: 'a[href^="http"]',
      videos: '',
      related: ''
    };
  }
  
  const selectors = getSelectors();
  
  // Track total blurred items for accurate banner (not reset on re-run)
  function countBlurred() {
    return {
      organic: document.querySelectorAll('.lockin-blurred[data-type="organic"]').length,
      sponsored: document.querySelectorAll('.lockin-hidden-ad').length,
      products: document.querySelectorAll('.lockin-blurred[data-type="products"]').length,
      videos: document.querySelectorAll('.lockin-blurred[data-type="videos"]').length,
      other: document.querySelectorAll('.lockin-blurred[data-type="other"]').length
    };
  }
  
  // Async filter from top to bottom
  async function filterResultsAsync() {
    
    // 1. SPONSORED ADS (highest priority - completely hide, no unblock option)
    if (selectors.ads) {
      document.querySelectorAll(selectors.ads).forEach(el => {
      if (el.classList.contains('lockin-processed')) return;
      el.classList.add('lockin-processed');
      
      const link = el.querySelector('a[href]');
      const text = el.innerText || '';
      if (shouldHide(text, link?.href, 'sponsored')) {
          el.classList.add('lockin-hidden-ad');
      }
    });
    }
    
    await new Promise(r => setTimeout(r, 10)); // Yield to UI
    
    // 2. SHOPPING/PRODUCTS
    if (selectors.products) {
      document.querySelectorAll(selectors.products).forEach(el => {
      if (el.classList.contains('lockin-processed')) return;
      el.classList.add('lockin-processed');
      
      const link = el.querySelector('a[href]');
        const title = el.querySelector('h3, h2, [role="heading"]');
      const text = title?.innerText || el.innerText || '';
        const href = link?.href || '';
        if (shouldHide(text, href, 'products')) {
          applyBlur(el, href, 'products');
      }
    });
    }
    
    await new Promise(r => setTimeout(r, 10));
    
    // 3. PEOPLE ALSO ASK
    if (selectors.peopleAlsoAsk) {
      document.querySelectorAll(selectors.peopleAlsoAsk).forEach(el => {
      if (el.classList.contains('lockin-processed')) return;
      el.classList.add('lockin-processed');
      
        const question = el.querySelector('[role="button"], h3, h4')?.innerText || el.innerText || '';
        const link = el.querySelector('a[href]');
        const href = link?.href || '';
        if (shouldHide(question, href, 'people_ask')) {
          applyBlur(el, href, 'other');
      }
    });
    }
    
    await new Promise(r => setTimeout(r, 10));
    
    // 4. ORGANIC RESULTS (process from top to bottom) - with unblock option
    if (selectors.organic) {
      const organicResults = document.querySelectorAll(selectors.organic);
    for (let i = 0; i < organicResults.length; i++) {
      const result = organicResults[i];
      if (result.classList.contains('lockin-processed')) continue;
      result.classList.add('lockin-processed');
      
        const link = result.querySelector('a[href]') || result;
        const title = result.querySelector('h3, h2, .title');
        const snippet = result.querySelector('.snippet, p, .description, [class*="snippet"], [class*="description"]');
      const text = (title?.innerText || '') + ' ' + (snippet?.innerText || '');
        const href = link?.href || link?.getAttribute('href') || '';
      
        if (shouldHide(text, href, 'organic')) {
          applyBlur(result, href, 'organic');
      }
      
      // Yield every 5 results
      if (i % 5 === 0) await new Promise(r => setTimeout(r, 5));
      }
    }
    
    await new Promise(r => setTimeout(r, 10));
    
    // 5. VIDEO RESULTS - with unblock option
    if (selectors.videos) {
      document.querySelectorAll(selectors.videos).forEach(el => {
      if (el.classList.contains('lockin-processed')) return;
      el.classList.add('lockin-processed');
      
      const link = el.querySelector('a[href]');
        const title = el.querySelector('[role="heading"], h3, h4, .title')?.innerText || el.innerText || '';
        const href = link?.href || '';
        // Detect if it's a YouTube Short
        const isShort = href.includes('/shorts/');
        if (shouldHide(title, href, isShort ? 'short_video' : 'videos')) {
          applyBlur(el, href, 'videos');
      }
    });
    }
    
    // 6. RELATED SEARCHES / THINGS TO KNOW - with unblock option
    if (selectors.related) {
      document.querySelectorAll(selectors.related).forEach(el => {
      if (el.classList.contains('lockin-processed')) return;
      el.classList.add('lockin-processed');
      
      const text = el.innerText || '';
        const href = el.href || el.closest('a')?.href || '';
        if (shouldHide(text, href, 'related')) {
          applyBlur(el, href, 'other');
      }
    });
    }
    
    updateBanner();
  }
  
  function updateBanner() {
    // Count actual blurred elements for accurate totals
    const counts = countBlurred();
    const total = counts.organic + counts.sponsored + counts.products + counts.videos + counts.other;
    let banner = document.getElementById('lockin-filter-banner');
    
    if (total > 0) {
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'lockin-filter-banner';
        banner.className = 'lockin-filter-banner';
        document.body.appendChild(banner);
      }
      
      let details = [];
      if (counts.organic > 0) details.push(counts.organic + ' results');
      if (counts.sponsored > 0) details.push(counts.sponsored + ' ads');
      if (counts.products > 0) details.push(counts.products + ' products');
      if (counts.videos > 0) details.push(counts.videos + ' videos');
      if (counts.other > 0) details.push(counts.other + ' other');
      
      banner.innerHTML = \`
        <div class="lockin-filter-banner-icon">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
          </svg>
        </div>
        <div>
          <span><strong>\${total}</strong> off-topic item\${total > 1 ? 's' : ''} hidden</span>
          <div class="lockin-filter-details">\${details.join(' • ')}</div>
        </div>
      \`;
    } else if (banner) {
      banner.remove();
    }
  }
  
  // Run async filtering
  filterResultsAsync();
  
  // Watch for dynamic content with optimized MutationObserver
  let filterTimeout;
  let lastFilterTime = 0;
  const MIN_FILTER_INTERVAL = 100; // Minimum ms between filter runs
  
  function scheduleFilter(delay) {
    clearTimeout(filterTimeout);
    const now = Date.now();
    const timeSinceLast = now - lastFilterTime;
    
    // If we just filtered, add minimum interval
    const actualDelay = Math.max(delay, MIN_FILTER_INTERVAL - timeSinceLast);
    
    filterTimeout = setTimeout(function() {
      lastFilterTime = Date.now();
      filterResultsAsync();
    }, actualDelay);
  }
  
  // MutationObserver for dynamically loaded content
  const observer = new MutationObserver(function(mutations) {
    // Only re-filter if meaningful nodes were added
    let hasNewContent = false;
    for (let i = 0; i < mutations.length; i++) {
      if (mutations[i].addedNodes.length > 0) {
        for (let j = 0; j < mutations[i].addedNodes.length; j++) {
          const node = mutations[i].addedNodes[j];
          if (node.nodeType === 1) { // Element node
            hasNewContent = true;
            break;
          }
        }
      }
      if (hasNewContent) break;
    }
    
    if (hasNewContent) {
      scheduleFilter(150);
    }
  });
  
  // Start observing - focus on search results container for better performance
  const searchContainer = document.querySelector('#search, #rso, #main, .results, [role="main"]') || document.body;
  observer.observe(searchContainer, {
    childList: true,
    subtree: true
  });
  
  // IntersectionObserver for lazy-loaded content (more efficient than scroll)
  let intersectionTimeout;
  const intersectionObserver = new IntersectionObserver(function(entries) {
    // If any entry becomes visible near bottom, schedule filter
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].isIntersecting) {
        clearTimeout(intersectionTimeout);
        intersectionTimeout = setTimeout(function() {
          scheduleFilter(100);
        }, 50);
        break;
      }
    }
  }, { rootMargin: '500px' }); // Trigger 500px before element is visible
  
  // Observe potential infinite scroll triggers
  function observeScrollTriggers() {
    const triggers = document.querySelectorAll(
      '[data-async-load], .infinite-scroll-trigger, #botstuff, .pagination, ' +
      '[role="navigation"], footer, .search-more, #foot, .load-more'
    );
    triggers.forEach(function(el) { intersectionObserver.observe(el); });
  }
  observeScrollTriggers();
  
  // Re-run on scroll (backup for infinite scroll)
  let scrollTimeout;
  let lastScrollY = 0;
  window.addEventListener('scroll', function() {
    const scrollY = window.scrollY || window.pageYOffset;
    const scrollDelta = Math.abs(scrollY - lastScrollY);
    
    // Only trigger if scrolled significantly
    if (scrollDelta > 200) {
      lastScrollY = scrollY;
    clearTimeout(scrollTimeout);
      scrollTimeout = setTimeout(function() {
        scheduleFilter(150);
        observeScrollTriggers(); // Re-observe in case new triggers appeared
      }, 200);
    }
  }, { passive: true });
  
  // Also re-run periodically to catch any missed content (every 3 seconds)
  setInterval(function() {
    // Only run if there are unprocessed elements
    const unprocessed = document.querySelectorAll(
      (selectors.organic || 'a[href^="http"]') + ':not(.lockin-processed)'
    );
    if (unprocessed.length > 0) {
      scheduleFilter(50);
    }
  }, 3000);
  
  console.log('[Lockin] Universal search filter active - monitoring', BLOCKED_DOMAINS.length, 'domains on', host);
})();
    `.trim();
  }

  /**
   * Layer 3: Extract ALL search results for AI analysis
   * Supports: Google, Bing, DuckDuckGo, Yahoo, Brave, Ecosia, Startpage, Qwant, Yandex, Baidu, Perplexity
   * Includes: organic results, products, sponsored, people also ask, things to know, related searches
   */
  getSearchResultsExtractionScript(): string {
    return `
(function() {
  const results = [];
  const host = window.location.hostname.toLowerCase();
  
  // ===== SMART URL ANALYSIS =====
  function analyzeUrl(url) {
    if (!url) return {};
    try {
      const urlObj = new URL(url);
      const hostname = urlObj.hostname.toLowerCase();
      const path = urlObj.pathname.toLowerCase();
      const fullUrl = url.toLowerCase();
      
      // Detect site category from URL patterns
      const siteCategory = detectSiteCategory(hostname, path, fullUrl);
      
      // Extract meaningful path segments
      const pathSegments = path.split('/').filter(s => s && s.length > 1);
      
      return {
        domain: hostname.replace('www.', ''),
        tld: hostname.split('.').pop(),
        isEdu: /\\.(edu|ac\\.[a-z]{2}|edu\\.[a-z]{2}|k12)([/]|$)/i.test(fullUrl),
        isGov: /\\.gov([/]|$)/i.test(fullUrl),
        isOrg: /\\.org([/]|$)/i.test(fullUrl),
        siteCategory: siteCategory,
        pathHints: pathSegments.slice(0, 3).join(' > '),
        hasLmsPattern: /\\/(d2l|lms|courses?|modules?|assignments?|grades?|learn|class|student|portal)\\//i.test(fullUrl),
        hasDocsPattern: /\\/(docs?|documentation|api|reference|guide|wiki|help|faq|manual|tutorial)\\//i.test(fullUrl),
        hasAuthPattern: /\\/(login|signin|auth|sso|account)\\//i.test(fullUrl),
        hasProductPattern: /\\/(product|shop|cart|buy|checkout|pricing)\\//i.test(fullUrl),
        hasEntertainmentPattern: /\\/(watch|stream|play|game|video|movie|tv|show)\\//i.test(fullUrl) && !/\\/(tutorial|lecture|course|learn)/i.test(fullUrl),
      };
    } catch { return {}; }
  }
  
  // Detect site category based on URL patterns
  function detectSiteCategory(hostname, path, fullUrl) {
    // Educational indicators
    if (/\\.(edu|ac\\.|edu\\.)/i.test(hostname)) return 'education';
    if (/\\/(courses?|modules?|assignments?|grades?|syllabus|lms|learn|tutorial|lecture)/i.test(path)) return 'education';
    
    // Documentation/Reference
    if (/\\/(docs?|documentation|api|reference|wiki|help|faq|manual)/i.test(path)) return 'documentation';
    if (/(wikipedia|stackoverflow|github|gitlab)/i.test(hostname)) return 'reference';
    
    // Productivity/Work tools
    if (/\\/(calendar|mail|drive|document|spreadsheet|project|task|workspace)/i.test(path)) return 'productivity';
    if (/(notion|slack|trello|asana|monday|linear)/i.test(hostname)) return 'productivity';
    
    // Shopping/Commerce
    if (/\\/(product|shop|cart|buy|checkout|pricing|store)/i.test(path)) return 'shopping';
    if (/(amazon|ebay|etsy|shopify)/i.test(hostname)) return 'shopping';
    
    // Social Media
    if (/(facebook|twitter|instagram|tiktok|snapchat|linkedin)/i.test(hostname)) return 'social';
    
    // Entertainment
    if (/(netflix|hulu|disney|twitch|youtube\\.com\\/(?!.*tutorial|.*lecture|.*course))/i.test(fullUrl)) return 'entertainment';
    if (/\\/(watch|stream|movie|tv-show|gaming)/i.test(path) && !/tutorial|lecture|course|learn/i.test(path)) return 'entertainment';
    
    // News/Media
    if (/\\/(news|article|story|breaking)/i.test(path)) return 'news';
    if (/(cnn|bbc|nytimes|washingtonpost|reuters)/i.test(hostname)) return 'news';
    
    // Forums/Q&A
    if (/(reddit|quora|stackexchange|discourse)/i.test(hostname)) return 'forum';
    if (/\\/(forum|discuss|community|questions?|ask)/i.test(path)) return 'forum';
    
    return 'unknown';
  }
  
  // Helper to add result with rich metadata
  function addResult(url, title, snippet, type, priority, element) {
    if (!url || (!url.startsWith('http') && !url.startsWith('/'))) return;
    // Avoid duplicates
    if (results.some(r => r.url === url)) return;
    
    // Analyze URL for rich metadata
    const urlAnalysis = analyzeUrl(url);
    
    // Extract additional context from the result element
    let breadcrumb = '';
    let dateInfo = '';
    let rating = '';
    let author = '';
    let siteIcon = '';
    
    if (element) {
      // Try to extract breadcrumb/site path (common in Google results)
      const breadcrumbEl = element.querySelector('.VuuXrf, .NJjxre, cite, .iUh30, .tjvcx, .LEwnzc');
      if (breadcrumbEl) breadcrumb = breadcrumbEl.innerText?.trim()?.substring(0, 100) || '';
      
      // Try to extract date
      const dateEl = element.querySelector('.MUxGbd, .LEwnzc span, time, [datetime], .f');
      if (dateEl) dateInfo = dateEl.innerText?.trim()?.substring(0, 50) || '';
      
      // Try to extract rating (for review sites)
      const ratingEl = element.querySelector('[aria-label*="rating"], .Aq14fc, .fG8Fp');
      if (ratingEl) rating = ratingEl.getAttribute('aria-label') || ratingEl.innerText?.trim()?.substring(0, 30) || '';
      
      // Try to extract author
      const authorEl = element.querySelector('[data-attrid*="author"], .MgUUmf, .fG8Fp');
      if (authorEl) author = authorEl.innerText?.trim()?.substring(0, 50) || '';
      
      // Check for site icon/favicon
      const iconEl = element.querySelector('img.XNo5Ab, .eqA2re img, .XNo5Ab');
      if (iconEl && iconEl.src) siteIcon = iconEl.src;
    }
    
    results.push({ 
      url, 
      title: (title || '').trim(), 
      snippet: (snippet || '').trim().substring(0, 300),
      type, 
      priority,
      // Rich metadata
      domain: urlAnalysis.domain || '',
      siteCategory: urlAnalysis.siteCategory || 'unknown',
      isEducational: urlAnalysis.isEdu || urlAnalysis.hasLmsPattern || urlAnalysis.hasDocsPattern || false,
      isProductivity: urlAnalysis.siteCategory === 'productivity' || urlAnalysis.siteCategory === 'documentation',
      isPureEntertainment: urlAnalysis.siteCategory === 'entertainment' || urlAnalysis.hasEntertainmentPattern,
      breadcrumb: breadcrumb,
      dateInfo: dateInfo,
      rating: rating,
      author: author,
      pathHints: urlAnalysis.pathHints || '',
    });
  }
  
  // ===== GOOGLE SEARCH =====
  if (host.includes('google.')) {
    // Sponsored/Ad results
  document.querySelectorAll('[data-text-ad], .commercial-unit-desktop-top, .ads-ad, [data-hveid] .uEierd').forEach((el, i) => {
    const link = el.querySelector('a[href]');
    const title = el.querySelector('[role="heading"], h3, .CCgQ5');
      if (link && title) addResult(link.href, title.innerText, 'Sponsored result', 'sponsored', 1, el);
  });
  
    // Shopping/Product results
  document.querySelectorAll('.sh-dgr__grid-result, .commercial-unit-desktop-rhs .pla-unit, [data-docid], .sh-pr__product-results-grid .sh-dgr__content').forEach((el, i) => {
    const link = el.querySelector('a[href]');
    const title = el.querySelector('.sh-dgr__content h3, .pla-unit-title, [role="heading"]');
    const price = el.querySelector('.sh-dgr__content .a8Pemb, .pla-unit-price');
      if (link && title) addResult(link.href, title.innerText, 'Product: ' + (price?.innerText || ''), 'product', 2, el);
  });
  
    // "People also ask"
  document.querySelectorAll('[data-sgrd], .related-question-pair, [jsname="yEVEwb"]').forEach((el, i) => {
    const question = el.querySelector('[role="button"], .iDjcJe, [data-q]');
    const link = el.querySelector('a[href]');
      if (question) addResult(link?.href || 'people-ask-' + i, question.innerText || question.getAttribute('data-q') || '', 'People also ask', 'people_ask', 3, el);
  });
  
    // Organic results - ENHANCED with full element for metadata extraction
  document.querySelectorAll('#search .g, #rso > div > div.g, .MjjYud > div > div.g, [data-sokoban-container]').forEach((el, i) => {
    const link = el.querySelector('a[href]');
    const title = el.querySelector('h3');
    const snippet = el.querySelector('.VwiC3b, [data-content-feature], .IsZvec, .lEBKkf');
    if (link && title) {
      const href = link.getAttribute('href') || '';
        if (href.startsWith('http')) addResult(href, title.innerText, snippet?.innerText || '', 'organic', 5 + i, el);
    }
  });
  
    // Video results
  document.querySelectorAll('[data-vid], .RzdJxc, .mC5x3c').forEach((el, i) => {
    const link = el.querySelector('a[href]');
    const title = el.querySelector('[role="heading"], .fc9yUc, h3');
      if (link && title) addResult(link.href, title.innerText, 'Video result', 'video', 50 + i, el);
  });
  
    // YouTube Shorts (detect from URL pattern or element)
    document.querySelectorAll('[data-vid] a[href*="/shorts/"], a[href*="youtube.com/shorts"]').forEach((el, i) => {
      const link = el.closest('[data-vid]')?.querySelector('a[href]') || el;
      const title = el.closest('[data-vid]')?.querySelector('[role="heading"], h3') || el;
      if (link?.href && title) addResult(link.href, title.innerText || 'Short video', 'Short video', 'short_video', 55 + i, el);
    });
    
    // News / Top Stories section
    document.querySelectorAll('.SoaBEf, .WlydOe, [jscontroller] [data-hveid] article, .IBr9hb, .JJZKK').forEach((el, i) => {
      const link = el.querySelector('a[href]');
      const title = el.querySelector('[role="heading"], .mCBkyc, .JheGif, h3, h4');
      const source = el.querySelector('.CEMjEf, .NUnG9d, .vr1PYe');
      const time = el.querySelector('.OSrXXb, time');
      if (link && title) addResult(link.href, title.innerText, (source?.innerText || '') + ' ' + (time?.innerText || ''), 'news', 40 + i, el);
    });
    
    // Top Stories carousel
    document.querySelectorAll('[data-minw] g-section-with-header article, .ftSUBd').forEach((el, i) => {
      const link = el.querySelector('a[href]');
      const title = el.querySelector('[role="heading"], h3, .JheGif');
      if (link && title) addResult(link.href, title.innerText, 'Top story', 'news', 38 + i, el);
    });
    
    // Image results section
    document.querySelectorAll('.ivg-i, [data-lpage] img, [jsname="N9Xkfe"] a[href]').forEach((el, i) => {
      const link = el.closest('a[href]') || el.querySelector('a[href]');
      if (link?.href && link.href.includes('/imgres')) {
        const imgAlt = el.querySelector('img')?.alt || 'Image result';
        addResult(link.href, imgAlt, 'Image result', 'image', 60 + i, el);
      }
  });
  
    // Related searches
    document.querySelectorAll('.k8XOCe, .AJLUJb a, [data-ved] .s75CSd, .b2Rnsc a').forEach((el, i) => {
      const text = el.innerText || el.textContent;
      if (text && text.length > 2) addResult('related-search-' + i, text, 'Related search', 'related_search', 70 + i, el);
    });
  }
  
  // ===== BING SEARCH =====
  if (host.includes('bing.com')) {
    // Bing ads
    document.querySelectorAll('.b_ad li, .sb_add').forEach((el, i) => {
      const link = el.querySelector('a[href]');
      const title = el.querySelector('h2, .tilk');
      if (link && title) addResult(link.href, title.innerText, 'Bing Ad', 'sponsored', 1, el);
    });
    
    // Bing organic results
    document.querySelectorAll('li.b_algo, .b_algo').forEach((el, i) => {
    const link = el.querySelector('a[href]');
      const title = el.querySelector('h2, h3');
      const snippet = el.querySelector('.b_caption p, .b_algoSlug');
      if (link && title) addResult(link.href, title.innerText, snippet?.innerText || '', 'organic', 5 + i, el);
  });
  
    // Bing related searches
    document.querySelectorAll('.b_rs a, .b_rrsr a').forEach((el, i) => {
      if (el.innerText) addResult('bing-related-' + i, el.innerText, 'Related search', 'related_search', 70 + i, el);
    });
  }
  
  // ===== DUCKDUCKGO SEARCH =====
  if (host.includes('duckduckgo.com')) {
    // DuckDuckGo ads
    document.querySelectorAll('.badge--ad').forEach((el) => {
      const parent = el.closest('article, .result');
      if (parent) {
        const link = parent.querySelector('a[href]');
        const title = parent.querySelector('h2, .result__title');
        if (link && title) addResult(link.href, title.innerText, 'DuckDuckGo Ad', 'sponsored', 1);
      }
    });
    
    // DuckDuckGo organic results
    document.querySelectorAll('article[data-testid="result"], .result, .nrn-react-div').forEach((el, i) => {
      const link = el.querySelector('a[href]');
      const title = el.querySelector('h2, .result__title, a[data-testid="result-title-a"]');
      const snippet = el.querySelector('[data-result="snippet"], .result__snippet, .OgdwYG6KE2qthn9XQWFC');
      if (link && title) addResult(link.href, title.innerText, snippet?.innerText?.substring(0, 200) || '', 'organic', 5 + i);
    });
  }
  
  // ===== YAHOO SEARCH =====
  if (host.includes('yahoo.com')) {
    // Yahoo ads
    document.querySelectorAll('.ads, .searchCenterTopAds').forEach((el) => {
      const link = el.querySelector('a[href]');
      const title = el.querySelector('h3, .title');
      if (link && title) addResult(link.href, title.innerText, 'Yahoo Ad', 'sponsored', 1);
    });
    
    // Yahoo organic results
    document.querySelectorAll('.algo, .dd.algo, .Sr').forEach((el, i) => {
    const link = el.querySelector('a[href]');
      const title = el.querySelector('h3, .title');
      const snippet = el.querySelector('.compText, p');
      if (link && title) addResult(link.href, title.innerText, snippet?.innerText?.substring(0, 200) || '', 'organic', 5 + i);
    });
  }
  
  // ===== BRAVE SEARCH =====
  if (host.includes('brave.com') || host.includes('search.brave')) {
    // Brave organic results
    document.querySelectorAll('.snippet, [data-type="web"]').forEach((el, i) => {
      const link = el.querySelector('a[href]');
      const title = el.querySelector('.title, h2, h3');
      const snippet = el.querySelector('.snippet-description, .snippet-content');
      if (link && title) addResult(link.href, title.innerText, snippet?.innerText?.substring(0, 200) || '', 'organic', 5 + i);
    });
    
    // Brave related searches
    document.querySelectorAll('.related-search a, .suggested a').forEach((el, i) => {
      if (el.innerText) addResult('brave-related-' + i, el.innerText, 'Related search', 'related_search', 70 + i);
  });
  }
  
  // ===== ECOSIA SEARCH =====
  if (host.includes('ecosia.org')) {
    // Ecosia ads/sponsored results (they show "Sponsored" label)
    document.querySelectorAll('.ad-result, [data-test-id="ad-result"], section.ads-wrapper article').forEach((el, i) => {
      const link = el.querySelector('a[href]');
      const title = el.querySelector('h2, h3, .result-title, a[data-test-id="result-title"]');
      if (link && title) addResult(link.href, title.innerText, 'Ecosia Ad', 'sponsored', 1 + i, el);
    });
    
    // Also find sponsored by looking for "Sponsored" text
    document.querySelectorAll('article, .result, section article').forEach((el, i) => {
      if (el.innerText?.toLowerCase().includes('sponsored') && !el.classList.contains('lockin-processed')) {
        const link = el.querySelector('a[href]');
        const title = el.querySelector('h2, h3, a');
        if (link && title) addResult(link.href, title.innerText, 'Ecosia Sponsored', 'sponsored', 1 + i, el);
      }
    });
    
    // Ecosia organic results - more comprehensive selectors
    document.querySelectorAll('.result, .web-result, article.result__body, .mainline article, section.mainline article, [data-test-id="mainline-result-web"]').forEach((el, i) => {
      // Skip if already processed as ad
      if (el.innerText?.toLowerCase().includes('sponsored')) return;
      
      const link = el.querySelector('a[href]');
      const title = el.querySelector('.result-title, h2, h3, .result__title, a[data-test-id="result-title"]');
      const snippet = el.querySelector('.result-snippet, .result__snippet, p, .result-url + *');
      if (link && title) addResult(link.href, title.innerText, snippet?.innerText?.substring(0, 200) || '', 'organic', 5 + i, el);
    });
    
    // Ecosia related searches
    document.querySelectorAll('.related-searches a, .related-search-query').forEach((el, i) => {
      if (el.innerText) addResult('ecosia-related-' + i, el.innerText, 'Related search', 'related_search', 70 + i, el);
    });
  }
  
  // ===== STARTPAGE SEARCH =====
  if (host.includes('startpage.com')) {
    // Startpage organic results
    document.querySelectorAll('.w-gl__result, .result').forEach((el, i) => {
      const link = el.querySelector('a.w-gl__result-url, a[href]');
      const title = el.querySelector('.w-gl__result-title, h3');
      const snippet = el.querySelector('.w-gl__description, p');
      if (link && title) addResult(link.href, title.innerText, snippet?.innerText?.substring(0, 200) || '', 'organic', 5 + i);
    });
  }
    
  // ===== QWANT SEARCH =====
  if (host.includes('qwant.com')) {
    // Qwant organic results
    document.querySelectorAll('[data-testid="webResult"], .result, .web-result').forEach((el, i) => {
      const link = el.querySelector('a[href]');
      const title = el.querySelector('[data-testid="webResultTitle"], h2, .title');
      const snippet = el.querySelector('[data-testid="webResultDescription"], .description');
      if (link && title) addResult(link.href, title.innerText, snippet?.innerText?.substring(0, 200) || '', 'organic', 5 + i);
    });
  }
  
  // ===== YANDEX SEARCH =====
  if (host.includes('yandex.')) {
    // Yandex ads
    document.querySelectorAll('.Organic_advertising, .serp-adv__head').forEach((el) => {
      const link = el.querySelector('a[href]');
      const title = el.querySelector('h2, .OrganicTitle-LinkText');
      if (link && title) addResult(link.href, title.innerText, 'Yandex Ad', 'sponsored', 1);
    });
    
    // Yandex organic results
    document.querySelectorAll('.serp-item, .Organic, [data-cid]').forEach((el, i) => {
      const link = el.querySelector('a.Link, a[href]');
      const title = el.querySelector('h2, .OrganicTitle-LinkText, .organic__url-text');
      const snippet = el.querySelector('.OrganicText, .organic__content-wrapper, .text-container');
      if (link && title) addResult(link.href, title.innerText, snippet?.innerText?.substring(0, 200) || '', 'organic', 5 + i);
    });
  }
  
  // ===== BAIDU SEARCH =====
  if (host.includes('baidu.com')) {
    // Baidu ads
    document.querySelectorAll('.ec_tuiguang_link, [data-tuiguang]').forEach((el) => {
      const link = el.querySelector('a[href]');
      const title = el.querySelector('h3, .t');
      if (link && title) addResult(link.href, title.innerText, 'Baidu Ad', 'sponsored', 1);
    });
    
    // Baidu organic results
    document.querySelectorAll('.result, .c-container, #content_left > div').forEach((el, i) => {
      const link = el.querySelector('a[href]');
      const title = el.querySelector('h3, .t');
      const snippet = el.querySelector('.c-abstract, .content-right_8Zs40');
      if (link && title) addResult(link.href, title.innerText, snippet?.innerText?.substring(0, 200) || '', 'organic', 5 + i);
    });
  }
  
  // ===== PERPLEXITY AI =====
  if (host.includes('perplexity.ai')) {
    // Perplexity sources/citations
    document.querySelectorAll('[class*="citation"], [class*="source"], a[href^="http"]').forEach((el, i) => {
      if (i >= 20) return; // Limit
      const link = el.closest('a') || el.querySelector('a');
      const title = el.innerText || el.getAttribute('title');
      if (link?.href && title) addResult(link.href, title, 'AI Source', 'organic', 5 + i);
    });
  }
  
  // ===== YOU.COM SEARCH =====
  if (host.includes('you.com')) {
    document.querySelectorAll('[data-testid="web-result"], .result-card').forEach((el, i) => {
      const link = el.querySelector('a[href]');
      const title = el.querySelector('h2, h3, .result-title');
      const snippet = el.querySelector('.result-description, p');
      if (link && title) addResult(link.href, title.innerText, snippet?.innerText?.substring(0, 200) || '', 'organic', 5 + i);
    });
  }
  
  // ===== KAGI SEARCH =====
  if (host.includes('kagi.com')) {
    document.querySelectorAll('.__sri-url, .search-result, [data-result-el]').forEach((el, i) => {
      const link = el.querySelector('a[href]');
      const title = el.querySelector('.__sri-title, h3');
      const snippet = el.querySelector('.__sri-desc, .snippet');
      if (link && title) addResult(link.href, title.innerText, snippet?.innerText?.substring(0, 200) || '', 'organic', 5 + i);
    });
  }
  
  // ===== GENERIC FALLBACK =====
  // If no results found, try generic selectors
  if (results.length < 3) {
    document.querySelectorAll('a[href^="http"]').forEach((el, i) => {
      if (i >= 30) return;
      const href = el.getAttribute('href');
      const title = el.innerText || el.getAttribute('title');
      // Skip nav/footer links
      if (el.closest('nav, footer, header, aside')) return;
      if (href && title && title.length > 10 && title.length < 200) {
        addResult(href, title, 'Search result', 'organic', 100 + i);
      }
    });
  }
  
  // Sort by priority (top results first)
  results.sort((a, b) => a.priority - b.priority);
  
  return results.slice(0, 50); // Limit to 50 results
})();
    `.trim();
  }

  /**
   * Get domains to filter based on session context
   * Respects whitelist and session unblocks
   * Optimized: Uses isDomainInSet helper for O(n) instead of O(n*m)
   */
  getBlockedDomainsForSearch(): string[] {
    if (!this.sessionContext) return [];
    
    const goalLower = this.sessionContext.goal.toLowerCase();
    const blocked: string[] = [...ALWAYS_BLOCKED_DOMAINS];
    
    // Add conditional blocks if not in goal
    for (const { domain, allowKeywords } of CONDITIONAL_BLOCKS) {
      const isAllowed = allowKeywords.some(kw => goalLower.includes(kw));
      if (!isAllowed) {
        blocked.push(domain);
      }
    }
    
    // Early exit if no whitelist
    if (this.permanentWhitelist.size === 0 && this.sessionUnblockedDomains.size === 0) {
    return blocked;
    }
    
    // Filter out whitelisted and session-unblocked domains using optimized helper
    return blocked.filter(domain => {
      return !this.isDomainInSet(domain, this.permanentWhitelist) && 
             !this.isDomainInSet(domain, this.sessionUnblockedDomains);
    });
  }

  /**
   * Check if URL is a search engine
   * Supports all major search engines worldwide
   * Optimized: Uses pre-compiled constants and caching
   */
  isSearchEngine(url: string): boolean {
    // Check cache first (same URLs are often checked multiple times)
    const cached = this.searchEngineCache.get(url);
    if (cached !== undefined) {
      return cached;
    }
    
    const lowerUrl = url.toLowerCase();
    
    // Check for search query parameter (most reliable indicator)
    const hasSearchQuery = SEARCH_QUERY_REGEX.test(url);
    
    // Use pre-compiled constants
    const isSearchDomain = SEARCH_ENGINE_DOMAINS.some(domain => lowerUrl.includes(domain));
    
    let result = false;
    
    // If it's a search domain AND has a search query parameter, it's a search page
    if (isSearchDomain && hasSearchQuery) {
      result = true;
    } else {
      // Fallback: Pattern-based detection
      result = SEARCH_ENGINE_PATTERNS.some(pattern => pattern.test(url)) && hasSearchQuery;
    }
    
    // Cache result (limit cache size to prevent memory issues)
    if (this.searchEngineCache.size > 500) {
      // Clear oldest entries (simple FIFO)
      const firstKey = this.searchEngineCache.keys().next().value;
      if (firstKey) this.searchEngineCache.delete(firstKey);
    }
    this.searchEngineCache.set(url, result);
    
    return result;
  }

  /**
   * Generate script to block distracting media
   * DISABLED for YouTube - we use AI filtering instead
   */
  generateMediaBlockScript(): string {
    // Don't block videos - we use smart AI filtering in tab-manager instead
    return `
(function() {
  'use strict';
  // Video blocking disabled - using AI-based filtering
  console.log('[Lockin] Video blocking: Using AI-based filtering (not strict blocking)');
})();
    `.trim();
  }

  /**
   * Generate script to hide distracting elements on known sites
   * Respects session goal - if goal involves the site's content, be permissive
   * Respects whitelist - if domain is whitelisted, don't hide anything
   */
  generateDistrationHiderScript(domain: string): string {
    if (!this.sessionContext) return '';
    
    // PRIORITY: Check whitelist - if whitelisted, don't inject any hider
    if (this.isAllowed(domain)) {
      console.log(`[ContentFilter] Skipping distraction hider for whitelisted domain: ${domain}`);
      return '';
    }
    
    const goal = this.sessionContext.goal.toLowerCase();
    const keywords = this.sessionContext.keywords;
    
    // Site-specific rules with conditions
    const siteConfig: Record<string, { 
      selectors: string[]; 
      allowIf: string[];  // Allow if goal contains these terms
    }> = {
      'youtube.com': {
        selectors: [
          '.ytp-endscreen-content',
          'ytd-rich-grid-renderer:not(.lockin-related)',
        ],
        allowIf: ['youtube', 'video', 'watch', 'tutorial', 'lecture', 'learn']
      },
      'twitter.com': {
        selectors: [
          '[aria-label="Trending"]',
          '[aria-label="Who to follow"]'
        ],
        allowIf: ['twitter', 'tweet', 'social media', 'news']
      },
      'x.com': {
        selectors: [
          '[aria-label="Trending"]',
          '[aria-label="Who to follow"]'
        ],
        allowIf: ['twitter', 'x.com', 'tweet', 'social media', 'news']
      },
      'reddit.com': {
        selectors: [
          '.promotedlink', 
          '[data-promoted]', 
          '.Post--isPromoted'
        ],
        allowIf: ['reddit', 'forum', 'discussion', 'community']
      },
    };

    const config = siteConfig[domain];
    if (!config) return '';

    // Check if goal allows this site's content
    const isAllowed = config.allowIf.some(term => 
      goal.includes(term) || keywords.some(k => k.includes(term))
    );

    // If allowed, only hide promoted/ad content
    const selectorsToHide = isAllowed 
      ? config.selectors.filter(s => s.includes('promoted') || s.includes('Promoted'))
      : config.selectors;

    if (selectorsToHide.length === 0) return '';

    const selectors = selectorsToHide.join(', ');
    
    return `
(function() {
  const style = document.createElement('style');
  style.textContent = \`${selectors} { 
    opacity: 0.1 !important; 
    filter: blur(4px) grayscale(100%) !important;
    pointer-events: none !important;
  }\`;
  document.head.appendChild(style);
  console.log('[Lockin] Site distractions filtered (goal-aware)');
})();
    `.trim();
  }

  /**
   * Extract domain name for display
   */
  private getDomainName(domain: string): string {
    const names: Record<string, string> = {
      'netflix.com': 'Netflix',
      'youtube.com': 'YouTube',
      'tiktok.com': 'TikTok',
      'instagram.com': 'Instagram',
      'facebook.com': 'Facebook',
      'twitter.com': 'Twitter',
      'x.com': 'X (Twitter)',
      'reddit.com': 'Reddit',
      'twitch.tv': 'Twitch',
      'hulu.com': 'Hulu',
      'disneyplus.com': 'Disney+',
    };
    return names[domain] || domain.replace('.com', '').replace('.tv', '');
  }

  /**
   * Extract keywords from session goal
   */
  static extractKeywords(goal: string): string[] {
    // Remove common words and extract meaningful keywords
    const stopWords = new Set([
      'a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
      'of', 'with', 'by', 'from', 'as', 'is', 'was', 'are', 'were', 'been',
      'be', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
      'should', 'may', 'might', 'must', 'shall', 'can', 'need', 'my', 'your',
      'his', 'her', 'its', 'our', 'their', 'this', 'that', 'these', 'those',
      'i', 'me', 'we', 'us', 'you', 'he', 'she', 'it', 'they', 'them',
      'doing', 'working', 'reading', 'writing', 'studying', 'learning',
    ]);
    
    const words = goal.toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter(word => word.length > 2 && !stopWords.has(word));
    
    return [...new Set(words)];
  }
}

export const contentFilter = new ContentFilterService();

