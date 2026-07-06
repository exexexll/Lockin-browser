import OpenAI from 'openai';

interface DistractionAnalysis {
  isDistraction: boolean;
  reason: string;
  suggestion: string;
  confidence: number;
}

interface SessionSummary {
  summary: string;
  focusScore: number;
  keyInsights: string[];
  improvements: string[];
}

export class AIService {
  private openai: OpenAI | null = null;
  private apiKey: string = '';
  private cache: Map<string, { result: DistractionAnalysis; timestamp: number }> = new Map();
  private cacheTimeout: number = 5 * 60 * 1000; // 5 minutes
  
  // Domains the user has dismissed (clicked "Continue Anyway") - don't warn again
  private dismissedDomains: Set<string> = new Set();
  private dismissedTimeout: number = 30 * 60 * 1000; // 30 minutes for domains
  private searchDismissedTimeout: number = 10 * 60 * 1000; // 10 minutes for search queries (shorter)
  private dismissedTimestamps: Map<string, number> = new Map();

  constructor() {}

  // Expose OpenAI instance for other services (like file extraction)
  getOpenAI(): OpenAI | null {
    return this.openai;
  }

  // Mark a domain or search query as dismissed (user clicked "Continue Anyway")
  dismissDomain(urlOrQuery: string): void {
    try {
      // Handle search query dismissals (format: "search:query")
      if (urlOrQuery.startsWith('search:')) {
        const query = urlOrQuery.substring(7).toLowerCase().trim();
        this.dismissedDomains.add(`search:${query}`);
        this.dismissedTimestamps.set(`search:${query}`, Date.now());
        console.log(`Dismissed search query: ${query}`);
        return;
      }
      
      const domain = new URL(urlOrQuery).hostname.replace(/^www\./, '');
      this.dismissedDomains.add(domain);
      this.dismissedTimestamps.set(domain, Date.now());
      console.log(`Dismissed domain: ${domain}`);
    } catch {}
  }

  // Check if a search query was dismissed
  isSearchQueryDismissed(query: string): boolean {
    const normalizedQuery = `search:${query.toLowerCase().trim()}`;
    if (this.dismissedDomains.has(normalizedQuery)) {
      const timestamp = this.dismissedTimestamps.get(normalizedQuery) || 0;
      // Use shorter timeout for search queries
      if (Date.now() - timestamp < this.searchDismissedTimeout) {
        return true;
      } else {
        this.dismissedDomains.delete(normalizedQuery);
        this.dismissedTimestamps.delete(normalizedQuery);
      }
    }
    return false;
  }
  
  // Clear all dismissed queries when a new session starts
  clearDismissedSearchQueries(): void {
    const toDelete: string[] = [];
    this.dismissedDomains.forEach(key => {
      if (key.startsWith('search:')) {
        toDelete.push(key);
      }
    });
    toDelete.forEach(key => {
      this.dismissedDomains.delete(key);
      this.dismissedTimestamps.delete(key);
    });
    console.log(`[AI Service] Cleared ${toDelete.length} dismissed search queries`);
  }

  // Check if domain was dismissed
  private isDomainDismissed(url: string): boolean {
    try {
      const domain = new URL(url).hostname.replace(/^www\./, '');
      
      // Check if dismissed and not expired
      if (this.dismissedDomains.has(domain)) {
        const timestamp = this.dismissedTimestamps.get(domain) || 0;
        if (Date.now() - timestamp < this.dismissedTimeout) {
          return true;
        } else {
          // Expired, remove it
          this.dismissedDomains.delete(domain);
          this.dismissedTimestamps.delete(domain);
        }
      }
      
      // Also check parent domain (e.g., if dismissed "example.com", allow "sub.example.com")
      const parts = domain.split('.');
      if (parts.length > 2) {
        const parentDomain = parts.slice(-2).join('.');
        if (this.dismissedDomains.has(parentDomain)) {
          const timestamp = this.dismissedTimestamps.get(parentDomain) || 0;
          if (Date.now() - timestamp < this.dismissedTimeout) {
            return true;
          }
        }
      }
    } catch {}
    return false;
  }

  setApiKey(key: string): void {
    this.apiKey = key;
    if (key) {
      this.openai = new OpenAI({ apiKey: key });
    } else {
      this.openai = null;
    }
  }

  async testApiKey(key: string): Promise<{ valid: boolean; error?: string }> {
    try {
      const testClient = new OpenAI({ apiKey: key });
      await testClient.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: 'test' }],
        max_tokens: 1,
      });
      return { valid: true };
    } catch (error: any) {
      return { 
        valid: false, 
        error: error.message || 'Invalid API key' 
      };
    }
  }

  async analyzeContent(
    url: string,
    pageContent: string,
    sessionContext: string,
    sessionGoal: string,
    sessionFiles?: any[]
  ): Promise<DistractionAnalysis> {
    const lowerUrl = url.toLowerCase();

    // Check if user previously dismissed this domain
    if (this.isDomainDismissed(url)) {
      return {
        isDistraction: false,
        reason: 'Previously allowed by user',
        suggestion: '',
        confidence: 1.0,
      };
    }

    // Check cache first
    const cacheKey = `${url}:${sessionGoal}`;
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < this.cacheTimeout) {
      return cached.result;
    }

    // ALWAYS ALLOW: Login/auth pages
    if (/\/(login|signin|sign-in|auth|oauth|account|register)/i.test(lowerUrl)) {
      return {
        isDistraction: false,
        reason: 'Authentication page',
        suggestion: '',
        confidence: 1.0,
      };
    }

    // ALWAYS ALLOW: Search engine result pages
    if (/google\.[a-z]+\/search|bing\.com\/search|duckduckgo\.com/i.test(lowerUrl)) {
      return {
        isDistraction: false,
        reason: 'Search engine',
        suggestion: '',
        confidence: 1.0,
      };
    }

    // YOUTUBE: Special handling for videos and search
    if (lowerUrl.includes('youtube.com')) {
      return this.analyzeYouTubeContent(url, pageContent, sessionGoal);
    }

    // Use smart basic check if no API key
    if (!this.openai) {
      return this.smartBasicCheck(url, sessionGoal);
    }

    // Use AI with smart prompting (pass session files for context)
    return this.analyzeWithAI(url, pageContent, sessionContext, sessionGoal, sessionFiles);
  }

  // YouTube content analysis - check search queries and video relevance
  private async analyzeYouTubeContent(
    url: string,
    pageContent: string,
    sessionGoal: string
  ): Promise<DistractionAnalysis> {
    const lowerUrl = url.toLowerCase();
    const lowerGoal = sessionGoal.toLowerCase();
    
    // Allow YouTube homepage/feed - recommendations will be hidden by CSS injection
    if (lowerUrl.includes('youtube.com/feed') || 
        lowerUrl === 'https://www.youtube.com/' || 
        lowerUrl === 'https://youtube.com/' ||
        lowerUrl.endsWith('youtube.com')) {
      return {
        isDistraction: false,
        reason: 'YouTube allowed - recommendations hidden, use search bar',
        suggestion: '',
        confidence: 0.9,
      };
    }
    
    // Block YouTube Shorts
    if (lowerUrl.includes('youtube.com/shorts')) {
      return {
        isDistraction: true,
        reason: 'YouTube Shorts are blocked - short-form content is distracting',
        suggestion: 'Focus on your goal: ' + sessionGoal,
        confidence: 0.98,
      };
    }
    
    // For YouTube search - extract and check the search query
    if (lowerUrl.includes('youtube.com/results')) {
      const searchParams = new URL(url).searchParams;
      const searchQuery = searchParams.get('search_query') || '';
      
      if (searchQuery) {
        // Check if this YouTube search was already dismissed (user clicked "Continue anyway")
        if (this.isSearchQueryDismissed(`yt:${searchQuery}`)) {
          console.log(`[YouTube] Search "${searchQuery}" was dismissed - allowing`);
          return {
            isDistraction: false,
            reason: 'YouTube search previously allowed by user',
            suggestion: '',
            confidence: 1.0,
          };
        }
        
        const isRelevant = await this.checkYouTubeSearchRelevance(searchQuery, sessionGoal);
        if (!isRelevant.relevant) {
          return {
            isDistraction: true,
            reason: `YouTube search "${searchQuery}" doesn't match your goal`,
            suggestion: isRelevant.suggestion,
            confidence: 0.9,
          };
        }
      }
      
      return {
        isDistraction: false,
        reason: 'YouTube search allowed',
        suggestion: '',
        confidence: 0.8,
      };
    }
    
    // For YouTube videos - analyze the video title/content
    if (lowerUrl.includes('youtube.com/watch')) {
      // pageContent is plain text: "title\nmeta\nh1\nbody..."
      // The title is the FIRST LINE (document.title from tab-manager extraction)
      const lines = pageContent.split('\n');
      let videoTitle = lines[0]?.replace(/\s*-\s*YouTube$/i, '').trim() || '';
      
      // Fallback: try to find title patterns in the content
      if (!videoTitle) {
        const titleMatch = pageContent.match(/<title>(.*?)<\/title>/i) || 
                           pageContent.match(/"title":"([^"]+)"/);
        videoTitle = titleMatch ? titleMatch[1] : '';
      }
      
      console.log('[YouTube Filter] Checking video:', videoTitle);
      
      // If we still have no title, ALLOW the video (don't block without evidence)
      if (!videoTitle || videoTitle.length < 3) {
        console.log('[YouTube Filter] No title extracted - allowing video');
        return {
          isDistraction: false,
          reason: 'YouTube video - title not yet loaded, allowing',
          suggestion: '',
          confidence: 0.5,
        };
      }
      
      // QUICK CHECK: If video title contains goal keywords, allow immediately
      const goalWords = lowerGoal.split(/\s+/).filter(w => w.length >= 3);
      const lowerTitle = videoTitle.toLowerCase();
      for (const word of goalWords) {
        if (lowerTitle.includes(word.toLowerCase())) {
          console.log(`[YouTube Filter] Video title "${videoTitle}" contains goal keyword "${word}" - ALLOWING`);
          return {
            isDistraction: false,
            reason: `Video title contains "${word}" - matches your goal`,
            suggestion: '',
            confidence: 0.95,
          };
        }
      }
      
      const isRelevant = await this.checkYouTubeVideoRelevance(videoTitle, sessionGoal, lowerUrl);
      if (!isRelevant.relevant) {
        return {
          isDistraction: true,
          reason: `This YouTube video doesn't appear relevant to your goal: "${sessionGoal}"`,
          suggestion: isRelevant.suggestion,
          confidence: 0.85,
        };
      }
      
      return {
        isDistraction: false,
        reason: 'YouTube video appears relevant to your goal',
        suggestion: '',
        confidence: 0.8,
      };
    }
    
    // Allow other YouTube pages (channels, playlists when navigating)
    return {
      isDistraction: false,
      reason: 'YouTube navigation allowed',
      suggestion: '',
      confidence: 0.7,
    };
  }

  // Check if YouTube search query is relevant to goal
  private async checkYouTubeSearchRelevance(
    searchQuery: string,
    sessionGoal: string
  ): Promise<{ relevant: boolean; suggestion: string }> {
    const lowerQuery = searchQuery.toLowerCase();
    const lowerGoal = sessionGoal.toLowerCase();
    
    // Extract keywords from goal (include words >= 3 chars like "econ", "bio", etc.)
    const goalWords = lowerGoal.split(/\s+/).filter(w => w.length >= 3);
    
    // Check for direct keyword matches
    for (const word of goalWords) {
      if (lowerQuery.includes(word)) {
        return { relevant: true, suggestion: '' };
      }
    }
    
    // Use AI if available for semantic matching
    if (this.openai) {
      try {
        const response = await this.openai.chat.completions.create({
          model: 'gpt-4o-mini',
          messages: [
            {
              role: 'system',
              content: `Determine if a YouTube search query is relevant to a user's study/work goal.

USER'S GOAL: "${sessionGoal}"
YOUTUBE SEARCH: "${searchQuery}"

Be REASONABLE - if the search could plausibly help with the goal, allow it.
Example: Goal "climate change" → Search "forest ecosystem" = RELEVANT (forests relate to climate)
Example: Goal "math study" → Search "funny cat videos" = NOT RELEVANT

Respond with JSON: { "relevant": true/false, "reason": "brief explanation" }`
            }
          ],
          max_tokens: 100,
          temperature: 0.3,
        });
        
        const content = response.choices[0]?.message?.content || '';
        try {
          const result = JSON.parse(content);
          return {
            relevant: result.relevant === true,
            suggestion: result.relevant ? '' : `Try searching for content related to: ${sessionGoal}`,
          };
        } catch {
          // Default to allowing if parse fails
          return { relevant: true, suggestion: '' };
        }
      } catch (error) {
        console.error('[YouTube] AI check failed:', error);
      }
    }
    
    // Fallback: basic relevance check - be permissive
    const commonRelatedTerms: Record<string, string[]> = {
      'climate': ['environment', 'forest', 'ocean', 'weather', 'carbon', 'pollution', 'ecosystem', 'nature', 'green', 'sustainable'],
      'stock': ['market', 'trading', 'finance', 'invest', 'economy', 'business', 'dow', 'nasdaq', 'money'],
      'math': ['algebra', 'calculus', 'geometry', 'equation', 'formula', 'number', 'statistics'],
      'programming': ['code', 'developer', 'software', 'javascript', 'python', 'web', 'app'],
      'history': ['war', 'ancient', 'civilization', 'empire', 'century', 'historical'],
      'science': ['physics', 'chemistry', 'biology', 'experiment', 'research', 'scientific'],
    };
    
    for (const [topic, related] of Object.entries(commonRelatedTerms)) {
      if (lowerGoal.includes(topic)) {
        for (const term of related) {
          if (lowerQuery.includes(term)) {
            return { relevant: true, suggestion: '' };
          }
        }
      }
    }
    
    // If no obvious match and no AI, be permissive
    return { relevant: true, suggestion: '' };
  }

  // Check if YouTube video is relevant to goal
  private async checkYouTubeVideoRelevance(
    videoTitle: string,
    sessionGoal: string,
    videoUrl: string
  ): Promise<{ relevant: boolean; suggestion: string }> {
    const lowerTitle = videoTitle.toLowerCase();
    const lowerGoal = sessionGoal.toLowerCase();
    
    // FIRST: Check if goal keywords appear in title (case-insensitive)
    // This is the most reliable check - user searched for this topic
    const goalWords = lowerGoal.split(/\s+/).filter(w => w.length >= 3);
    for (const word of goalWords) {
      if (lowerTitle.includes(word)) {
        console.log(`[YouTube Video] Title contains goal keyword "${word}" - ALLOWING`);
        return { relevant: true, suggestion: '' };
      }
    }
    
    // Check for educational indicators - if educational, be MORE lenient
    const educationalPatterns = [
      /tutorial|how to|learn|explained|education|course|lecture|lesson/i,
      /documentary|analysis|review|study|research|crash course/i,
      /beginner|introduction|intro to|basics of|fundamentals/i,
    ];
    
    // If video is clearly educational, allow it even without exact keyword match
    for (const pattern of educationalPatterns) {
      if (pattern.test(lowerTitle)) {
        console.log(`[YouTube Video] Educational video detected: "${videoTitle}" - ALLOWING`);
        return { relevant: true, suggestion: '' };
      }
    }
    
    // Check for obvious entertainment indicators - only block these
    const entertainmentPatterns = [
      /funny|meme|prank|fail|compilation|tiktok|vine|reaction|let'?s\s*play/i,
      /asmr|mukbang|vlog|day in my life|get ready with me|haul/i,
      /top 10 (funniest|craziest|worst)|try not to laugh/i,
    ];
    
    for (const pattern of entertainmentPatterns) {
      if (pattern.test(lowerTitle)) {
        return {
          relevant: false,
          suggestion: `This appears to be entertainment content. Focus on: ${sessionGoal}`,
        };
      }
    }
    
    // Use AI for semantic matching
    if (this.openai) {
      try {
        const response = await this.openai.chat.completions.create({
          model: 'gpt-4o-mini',
          messages: [
            {
              role: 'system',
              content: `Determine if a YouTube video is relevant to a user's goal.

USER'S GOAL: "${sessionGoal}"
VIDEO TITLE: "${videoTitle}"

Be REASONABLE:
- Educational/tutorial videos on the topic = RELEVANT
- Documentaries on related subjects = RELEVANT  
- News/analysis on related topics = RELEVANT
- Pure entertainment (gaming, memes, pranks) = NOT RELEVANT
- Completely unrelated topics = NOT RELEVANT

Respond with JSON: { "relevant": true/false, "reason": "brief explanation" }`
            }
          ],
          max_tokens: 100,
          temperature: 0.3,
        });
        
        const content = response.choices[0]?.message?.content || '';
        try {
          const result = JSON.parse(content);
          return {
            relevant: result.relevant === true,
            suggestion: result.relevant ? '' : `This video doesn't match your goal. Search for: ${sessionGoal}`,
          };
        } catch {
          return { relevant: true, suggestion: '' };
        }
      } catch (error) {
        console.error('[YouTube] AI video check failed:', error);
      }
    }
    
    // Fallback: Be permissive by default for non-entertainment content
    // The goal keyword check already ran at the start, so if we're here
    // the video doesn't match keywords but also isn't obvious entertainment
    console.log(`[YouTube Video] No clear match for "${videoTitle}" - allowing by default`);
    return { relevant: true, suggestion: '' };
  }

  // Smart AI analysis with context-aware prompting
  // Accepts optional sessionFiles for reference file context
  private async analyzeWithAI(
    url: string,
    pageContent: string,
    sessionContext: string,
    sessionGoal: string,
    sessionFiles?: any[]
  ): Promise<DistractionAnalysis> {
    const cacheKey = `${url}:${sessionGoal}`;
    
    if (!this.openai) {
      return this.smartBasicCheck(url, sessionGoal);
    }

    // Build reference files info for AI
    const filesInfo = sessionFiles && sessionFiles.length > 0
      ? `\nREFERENCE FILES: ${sessionFiles.map((f: any) => f.name || f).slice(0, 5).join(', ')}\n(Content related to these files is ALWAYS relevant)`
      : '';
    
    const contextInfo = sessionContext
      ? `\nADDITIONAL CONTEXT: ${sessionContext.slice(0, 200)}`
      : '';

    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: `You determine if a website is relevant to a user's goal. Be PERMISSIVE - only block OBVIOUS distractions.

GOAL: "${sessionGoal}"${contextInfo}${filesInfo}

THINK: What topics relate to "${sessionGoal}"${sessionContext ? ` with context: ${sessionContext.slice(0, 50)}` : ''}?
- Extract ALL related concepts (e.g., "stock market" → stocks, trading, investing, dow jones, nasdaq, finance, economy, business news, market analysis, etc.)
- Consider the additional context and reference files - these topics are ALWAYS relevant

DECISION RULE - DEFAULT TO ALLOW:

✅ ALLOW (don't block) IF:
- Content is RELATED to ANY aspect of the goal
- It's news, articles, or information about the goal topic
- It's a tool, platform, or resource for the goal
- The search query or page title contains goal-related terms
- It COULD reasonably help with the goal
- When in doubt, ALLOW IT

❌ BLOCK ONLY IF:
- PURE entertainment (Netflix, gaming, TikTok videos)
- COMPLETELY unrelated (e.g., cooking videos when goal is math)
- Social media feeds (unless goal involves social media)
- Shopping sites (unless goal involves shopping/e-commerce)

EXAMPLES for goal "stock market and study session":
- "dow jones" search → ALLOW (dow jones IS the stock market!)
- wsj.com → ALLOW (financial news)
- bloomberg.com → ALLOW (financial news)
- any finance/investing site → ALLOW
- Netflix → BLOCK
- Gaming sites → BLOCK

BE PERMISSIVE. Only block things that are CLEARLY distractions.

JSON response:
{
  "isDistraction": boolean,
  "reason": "brief explanation",
  "suggestion": "",
  "confidence": 0.0-1.0
}
Ask yourself: "Is this page OBVIOUSLY unrelated entertainment?" If not sure, ALLOW IT.

Respond ONLY with JSON:
{"isDistraction": boolean, "reason": "brief explanation", "suggestion": "what to do instead", "confidence": 0.0-1.0}`
          },
          {
            role: 'user',
            content: `URL: ${url}\n\nPage content:\n${pageContent.substring(0, 1500)}`
          }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.1,
        max_tokens: 150,
      });

      const result = JSON.parse(response.choices[0].message.content || '{}');
      let analysis: DistractionAnalysis = {
        isDistraction: result.isDistraction || false,
        reason: result.reason || '',
        suggestion: result.suggestion || '',
        confidence: result.confidence || 0.5,
      };

      // REDUNDANCY CHECK: If blocking with low-medium confidence, verify with secondary AI
      // This prevents false positives (blocking legitimate resources like WSJ for stock market)
      if (analysis.isDistraction && analysis.confidence < 0.95) {
        console.log(`Running secondary verification for: ${url}`);
        analysis = await this.verifyWithSecondaryAI(url, sessionGoal, analysis);
      }

      // Cache result
      this.cache.set(cacheKey, { result: analysis, timestamp: Date.now() });
      return analysis;
    } catch (error) {
      console.error('AI analysis error:', error);
      return this.smartBasicCheck(url, sessionGoal);
    }
  }

  // Smart basic check that considers the session goal (used when no API key)
  private smartBasicCheck(url: string, sessionGoal: string): DistractionAnalysis {
    const lowerUrl = url.toLowerCase();
    const lowerGoal = sessionGoal.toLowerCase();
    
    // ALWAYS ALLOW: Login/auth pages
    if (/\/(login|signin|sign-in|auth|oauth|account|register)/i.test(lowerUrl)) {
      return {
        isDistraction: false,
        reason: 'Authentication page',
        suggestion: '',
        confidence: 1.0,
      };
    }
    
    // ALWAYS ALLOW: Search engine result pages
    if (/google\.[a-z]+\/search|bing\.com\/search|duckduckgo\.com/i.test(lowerUrl)) {
      return {
        isDistraction: false,
        reason: 'Search engine',
        suggestion: '',
        confidence: 1.0,
      };
    }

    // SMART CONTEXT CHECK: Infer if site might be relevant to goal
    // This is a heuristic - not as good as AI but better than nothing
    const goalKeywords = lowerGoal.split(/\s+/).filter(w => w.length > 3);
    const urlParts = lowerUrl.replace(/[^a-z]/g, ' ').split(/\s+/).filter(w => w.length > 3);
    
    // Check for keyword overlap between goal and URL
    const hasRelevantKeyword = goalKeywords.some(keyword => 
      urlParts.some(part => part.includes(keyword) || keyword.includes(part))
    );
    
    // Check if it's likely a professional/educational domain
    const isProfessionalDomain = /\.(edu|gov|org|ac\.|mil)($|\/)/i.test(lowerUrl) ||
      /news|journal|research|academic|learn|study|docs|documentation/i.test(lowerUrl);
    
    if (hasRelevantKeyword || isProfessionalDomain) {
      return {
        isDistraction: false,
        reason: 'Potentially relevant to your goal',
        suggestion: '',
        confidence: 0.6, // Lower confidence - ideally use AI
      };
    }
    
    // YouTube - Allow search but block feed/recommendations, AI-check videos
    if (lowerUrl.includes('youtube.com')) {
      // Block YouTube feed/recommendations page
      if (lowerUrl.includes('youtube.com/feed') || lowerUrl === 'https://www.youtube.com/' || lowerUrl === 'https://youtube.com/') {
        return {
          isDistraction: true,
          reason: 'YouTube recommendation feed is blocked - use search instead',
          suggestion: 'Search for content related to: ' + sessionGoal,
          confidence: 0.95,
        };
      }
      
      // Allow YouTube search page - will be filtered by search query check
      if (lowerUrl.includes('youtube.com/results')) {
        return {
          isDistraction: false,
          reason: 'YouTube search allowed - AI will check your search query',
          suggestion: '',
          confidence: 0.7,
        };
      }
      
      // For specific videos - allow for now, will be AI-checked in content analysis
      if (lowerUrl.includes('youtube.com/watch')) {
        // Extract video title from URL or let content analysis handle it
        return {
          isDistraction: false, // Allow initially, content will be checked
          reason: 'YouTube video - content will be analyzed',
          suggestion: '',
          confidence: 0.5, // Low confidence - needs AI verification
        };
      }
      
      // Allow YouTube main navigation
      return {
        isDistraction: false,
        reason: 'YouTube allowed for search',
        suggestion: '',
        confidence: 0.7,
      };
    }
    
    // STRICT: Always-blocked entertainment (regardless of goal)
    const alwaysBlocked = [
      { pattern: 'netflix.com', reason: 'Netflix - streaming blocked' },
      { pattern: 'hulu.com', reason: 'Hulu - streaming blocked' },
      { pattern: 'disneyplus.com', reason: 'Disney+ - streaming blocked' },
      { pattern: 'max.com', reason: 'Max - streaming blocked' },
      { pattern: 'primevideo.com', reason: 'Prime Video - streaming blocked' },
      { pattern: 'tiktok.com', reason: 'TikTok - short videos blocked' },
      { pattern: 'instagram.com', reason: 'Instagram - social media blocked' },
      { pattern: 'twitter.com', reason: 'Twitter/X - social media blocked' },
      { pattern: 'x.com', reason: 'X/Twitter - social media blocked' },
      { pattern: 'reddit.com', reason: 'Reddit - forum blocked' },
      { pattern: 'twitch.tv', reason: 'Twitch - streaming blocked' },
      { pattern: '9gag.com', reason: '9GAG - memes blocked' },
      { pattern: 'facebook.com', reason: 'Facebook - social media blocked' },
      { pattern: 'snapchat.com', reason: 'Snapchat - social media blocked' },
      { pattern: 'discord.com', reason: 'Discord - chat blocked' },
      { pattern: 'spotify.com', reason: 'Spotify - music streaming blocked' },
      { pattern: 'soundcloud.com', reason: 'SoundCloud - music blocked' },
      { pattern: 'amazon.com', reason: 'Amazon - shopping blocked' },
      { pattern: 'ebay.com', reason: 'eBay - shopping blocked' },
      { pattern: 'etsy.com', reason: 'Etsy - shopping blocked' },
      { pattern: 'walmart.com', reason: 'Walmart - shopping blocked' },
      { pattern: 'target.com', reason: 'Target - shopping blocked' },
      { pattern: 'bestbuy.com', reason: 'Best Buy - shopping blocked' },
      { pattern: 'wish.com', reason: 'Wish - shopping blocked' },
      { pattern: 'shein.com', reason: 'Shein - shopping blocked' },
      { pattern: 'temu.com', reason: 'Temu - shopping blocked' },
      { pattern: 'imgur.com', reason: 'Imgur - images blocked' },
      { pattern: 'tumblr.com', reason: 'Tumblr - social blocked' },
      { pattern: 'pinterest.com', reason: 'Pinterest - browsing blocked' },
      { pattern: 'buzzfeed.com', reason: 'BuzzFeed - entertainment blocked' },
      { pattern: 'dailymail.co', reason: 'Daily Mail - tabloid blocked' },
      { pattern: 'tmz.com', reason: 'TMZ - celebrity gossip blocked' },
      { pattern: 'espn.com', reason: 'ESPN - sports blocked' },
      { pattern: 'steampowered.com', reason: 'Steam - gaming blocked' },
      { pattern: 'epicgames.com', reason: 'Epic Games - gaming blocked' },
      { pattern: 'twitch.tv', reason: 'Twitch - gaming streams blocked' },
    ];
    
    const blocked = alwaysBlocked.find(site => lowerUrl.includes(site.pattern));
    if (blocked) {
      return {
        isDistraction: true,
        reason: blocked.reason,
        suggestion: `Focus on: ${sessionGoal}`,
        confidence: 0.98,
      };
    }
    
    // ALLOW: Educational domains
    const educationalDomains = [
      '.edu', 'khanacademy.org', 'coursera.org', 'edx.org', 'udemy.com',
      'brilliant.org', 'mathway.com', 'wolframalpha.com', 'desmos.com',
      'quizlet.com', 'chegg.com', 'wikipedia.org', 'britannica.com',
    ];
    if (educationalDomains.some(edu => lowerUrl.includes(edu))) {
      return {
        isDistraction: false,
        reason: 'Educational resource',
        suggestion: '',
        confidence: 0.85,
      };
    }
    
    // Fall back to basic check for everything else
    return this.basicDistractionCheck(url);
  }

  // Secondary AI verification for edge cases (redundancy check)
  private async verifyWithSecondaryAI(
    url: string,
    sessionGoal: string,
    initialResult: DistractionAnalysis
  ): Promise<DistractionAnalysis> {
    if (!this.openai || initialResult.confidence > 0.9) {
      return initialResult;
    }

    // Only run secondary check for uncertain cases
    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: `You are a SECOND OPINION checker. Review this decision and correct if wrong.

GOAL: "${sessionGoal}"
URL: "${url}"
INITIAL DECISION: ${initialResult.isDistraction ? 'BLOCKED' : 'ALLOWED'}
REASON: "${initialResult.reason}"

VERIFY: Is this decision CORRECT?

KEY CHECK: Is this website a LEGITIMATE RESOURCE for the goal?
- For finance/stock goals: Financial news (WSJ, Bloomberg, CNBC, Reuters) = SHOULD BE ALLOWED
- For coding goals: Dev resources (GitHub, Stack Overflow, docs) = SHOULD BE ALLOWED  
- For research/study: Academic/educational sites = SHOULD BE ALLOWED

If the initial decision seems WRONG (blocking a legitimate resource OR allowing a distraction), CORRECT IT.

Respond JSON only:
{
  "isDistraction": boolean,
  "reason": "explanation",
  "suggestion": "",
  "confidence": 0.0-1.0
}`
          }
        ],
        temperature: 0.1,
        max_tokens: 150,
      });

      const content = response.choices[0]?.message?.content?.trim() || '';
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        return JSON.parse(jsonMatch[0]);
      }
    } catch (error) {
      // Return original if secondary check fails
    }

    return initialResult;
  }

  private basicDistractionCheck(url: string): DistractionAnalysis {
    const lowerUrl = url.toLowerCase();
    
    // Comprehensive list of distracting sites - WILL block without AI
    const distractingSites = [
      // Video streaming (YouTube handled separately above)
      { pattern: 'youtube.com/shorts', reason: 'YouTube Shorts - short videos blocked' },
      { pattern: 'youtube.com/feed', reason: 'YouTube recommendations blocked' },
      { pattern: 'netflix.com', reason: 'Netflix' },
      { pattern: 'hulu.com', reason: 'Hulu' },
      { pattern: 'disneyplus.com', reason: 'Disney+' },
      { pattern: 'primevideo.com', reason: 'Prime Video' },
      { pattern: 'hbomax.com', reason: 'HBO Max' },
      { pattern: 'peacocktv.com', reason: 'Peacock' },
      { pattern: 'twitch.tv', reason: 'Twitch' },
      { pattern: 'crunchyroll.com', reason: 'Crunchyroll' },
      // Social media
      { pattern: 'tiktok.com', reason: 'TikTok' },
      { pattern: 'instagram.com', reason: 'Instagram' },
      { pattern: 'facebook.com', reason: 'Facebook' },
      { pattern: 'twitter.com', reason: 'Twitter/X' },
      { pattern: 'x.com/home', reason: 'Twitter/X feed' },
      { pattern: 'reddit.com', reason: 'Reddit' },
      { pattern: 'tumblr.com', reason: 'Tumblr' },
      { pattern: 'pinterest.com/search', reason: 'Pinterest browsing' },
      { pattern: 'snapchat.com', reason: 'Snapchat' },
      { pattern: 'threads.net', reason: 'Threads' },
      // Entertainment
      { pattern: '9gag.com', reason: '9GAG' },
      { pattern: 'buzzfeed.com', reason: 'BuzzFeed' },
      { pattern: 'imgur.com', reason: 'Imgur' },
      { pattern: 'boredpanda.com', reason: 'Bored Panda' },
      // Gaming
      { pattern: 'twitch.tv', reason: 'Twitch gaming' },
      { pattern: 'steampowered.com/app', reason: 'Steam game page' },
      { pattern: 'epicgames.com/store', reason: 'Epic Games store' },
      { pattern: 'ign.com', reason: 'IGN gaming' },
      { pattern: 'gamespot.com', reason: 'GameSpot' },
      { pattern: 'kotaku.com', reason: 'Kotaku' },
      // Sports entertainment
      { pattern: 'espn.com', reason: 'ESPN sports' },
      { pattern: 'sports.yahoo.com', reason: 'Yahoo Sports' },
      { pattern: 'bleacherreport.com', reason: 'Bleacher Report' },
      // News/Entertainment (can be distracting)
      { pattern: 'dailymail.co.uk', reason: 'Daily Mail' },
      { pattern: 'tmz.com', reason: 'TMZ' },
      // Shopping (during work)
      { pattern: 'amazon.com/s?', reason: 'Amazon shopping' },
      { pattern: 'ebay.com/sch', reason: 'eBay shopping' },
      { pattern: 'etsy.com/search', reason: 'Etsy shopping' },
    ];

    const match = distractingSites.find(site => lowerUrl.includes(site.pattern));

    if (match) {
      return {
        isDistraction: true,
        reason: `${match.reason} - This is a known distraction site`,
        suggestion: 'Go back and focus on your task',
        confidence: 0.95,
      };
    }

    // Check for productive patterns - these are always allowed
    const productivePatterns = [
      'stackoverflow.com', 'github.com', 'gitlab.com', 'bitbucket.org',
      'docs.', 'documentation', 'developer.', 'developers.',
      '.dev/', 'learn.', 'tutorial', 'course',
      'wiki', 'reference', 'api.', '/api/',
      'mdn', 'w3schools', 'geeksforgeeks', 'freecodecamp',
      'medium.com', 'dev.to', 'hashnode',
      'notion.so', 'figma.com', 'canva.com',
      'google.com/search', 'bing.com/search', 'duckduckgo.com',
    ];

    const isProductive = productivePatterns.some(pattern => lowerUrl.includes(pattern));

    return {
      isDistraction: false,
      reason: isProductive ? 'Productive resource' : '',
      suggestion: '',
      confidence: isProductive ? 0.9 : 0.5,
    };
  }

  async generateSessionSummary(session: any, concentrationScore?: number, preCalculatedScore?: number): Promise<SessionSummary> {
    const visits = session.visits || [];
    // session.distractions can be a number (count) or an array - handle both
    const distractionCount = typeof session.distractions === 'number' 
      ? session.distractions 
      : (Array.isArray(session.distractions) ? session.distractions.length : 0);
    const duration = this.calculateDuration(session.startedAt || session.started_at, session.endedAt || session.ended_at);
    
    // Use pre-calculated score if provided (from sessionManager.calculateFocusScore which correctly 
    // distinguishes AI blocks from actual distractions), otherwise calculate a fallback
    const focusedVisits = visits.filter((v: any) => v.is_focused).length;
    const focusRatio = visits.length > 0 ? focusedVisits / visits.length : 1;
    
    let calculatedScore: number;
    if (preCalculatedScore !== undefined && preCalculatedScore >= 0) {
      // Use the accurate pre-calculated score that accounts for AI blocks vs actual distractions
      calculatedScore = preCalculatedScore;
      
      // Optionally incorporate concentration score if available (weighted 20% for pre-calculated)
      if (concentrationScore !== undefined && concentrationScore > 0) {
        calculatedScore = Math.round(preCalculatedScore * 0.8 + concentrationScore * 0.2);
      }
    } else {
      // Fallback: simple calculation based on focused ratio (no heavy distraction penalty)
      // This is only used if preCalculatedScore is not provided
      const baseFocusScore = Math.round(focusRatio * 100);
      if (concentrationScore !== undefined && concentrationScore > 0) {
        calculatedScore = Math.round(baseFocusScore * 0.6 + concentrationScore * 0.4);
      } else {
        calculatedScore = baseFocusScore;
      }
    }

    // Calculate additional metrics for comprehensive analysis
    const totalDurationMs = session.endedAt 
      ? new Date(session.endedAt).getTime() - new Date(session.startedAt || session.started_at).getTime()
      : Date.now() - new Date(session.startedAt || session.started_at).getTime();
    const totalMinutes = Math.round(totalDurationMs / 60000);
    
    // Calculate focused time
    const focusedTime = visits.filter((v: any) => v.is_focused).reduce((sum: number, v: any) => sum + (v.duration || 30), 0);
    const focusedMinutes = Math.round(focusedTime / 60);
    
    // Calculate peak productivity hours
    const hourCounts: Record<number, { focused: number; total: number }> = {};
    for (const visit of visits) {
      const hour = new Date(visit.visited_at || visit.visitedAt).getHours();
      if (!hourCounts[hour]) hourCounts[hour] = { focused: 0, total: 0 };
      hourCounts[hour].total++;
      if (visit.is_focused) hourCounts[hour].focused++;
    }
    const peakHour = Object.entries(hourCounts)
      .filter(([_, data]) => data.total >= 2)
      .sort((a, b) => (b[1].focused / b[1].total) - (a[1].focused / a[1].total))[0];
    const peakHourStr = peakHour ? `${parseInt(peakHour[0])}:00-${(parseInt(peakHour[0]) + 1) % 24}:00` : null;

    // Identify longest focus streak
    let currentStreak = 0;
    let longestStreak = 0;
    for (const visit of visits) {
      if (visit.is_focused) {
        currentStreak++;
        longestStreak = Math.max(longestStreak, currentStreak);
      } else {
        currentStreak = 0;
      }
    }
    
    if (!this.openai) {
      return this.basicSessionSummary(session, calculatedScore);
    }

    try {
      const topDomains = this.extractTopDomains(visits);
      const focusedDomains = this.extractTopDomains(visits.filter((v: any) => v.is_focused));
      
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: `You are a supportive, insightful productivity coach analyzing a focus session. Generate a personalized, comprehensive summary that feels like a helpful friend reviewing their work.

SCORING GUIDE (pre-calculated score: ${calculatedScore}):
- 90-100: Exceptional focus, minimal distractions
- 75-89: Great session with minor lapses  
- 60-74: Good effort but room for improvement
- 40-59: Significant distractions, needs work
- Below 40: Very distracted session

SESSION METRICS:
- Total duration: ${duration} (${totalMinutes} minutes)
- Focused time: ~${focusedMinutes} minutes (${Math.round((focusedMinutes / Math.max(totalMinutes, 1)) * 100)}%)
- Longest focus streak: ${longestStreak} consecutive pages
- Peak productivity window: ${peakHourStr || 'Not enough data'}
- Distractions blocked: ${distractionCount}

Return JSON with a warm, personalized tone:
{
  "summary": "3-4 sentences summarizing what they accomplished in a conversational tone. Reference their specific goal '${session.goal}', the sites they used productively, and give them credit for their effort. End with encouragement or a gentle suggestion.",
  "focusScore": ${calculatedScore},
  "keyInsights": [
    "Specific achievement or pattern you noticed in their work (e.g., 'You maintained a 15-page focus streak on docs.google.com')",
    "Observation about their productivity rhythm (when they were most focused, what sites helped)",
    "Data-driven insight (e.g., '78% of your time was on research sites, showing deep work')"
  ],
  "improvements": [
    "Specific, actionable tip tailored to their session patterns (not generic advice)",
    "A technique that would help based on their distraction patterns"
  ],
  "achievements": [
    "Badge they earned based on actual data (e.g., 'Marathon Focus: ${totalMinutes}+ minutes', 'Zero Distraction Champion', 'Deep Diver: ${longestStreak} page streak')"
  ],
  "productivityPattern": "One sentence about when/how they work best based on this session",
  "nextSessionTip": "Personalized suggestion for their next session based on what worked/didn't work"
}`
          },
          {
            role: 'user',
            content: `SESSION DATA:
Goal: "${session.goal}"
Context: ${session.context || 'General focus session'}
Duration: ${duration}
Total pages visited: ${visits.length}
Pages on-topic: ${focusedVisits} (${Math.round(focusRatio * 100)}%)
Focused time: ~${focusedMinutes} minutes
Longest focus streak: ${longestStreak} consecutive pages
Distractions blocked: ${distractionCount}

FOCUSED SITES (productive):
${focusedDomains.slice(0, 5).join('\n') || 'None recorded'}

ALL SITES VISITED:
${topDomains.slice(0, 8).join('\n') || 'None recorded'}

${distractionCount > 0 ? `DISTRACTIONS BLOCKED: ${distractionCount} distraction${distractionCount > 1 ? 's' : ''} were automatically blocked` : 'No distractions were blocked - excellent focus!'}

HOURLY BREAKDOWN:
${Object.entries(hourCounts).map(([hour, data]) => `${hour}:00 - ${data.focused}/${data.total} focused`).join('\n') || 'Not enough data'}`
          }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.7,
        max_tokens: 800,
      });

      const result = JSON.parse(response.choices[0].message.content || '{}');
      
      // Merge AI insights with additional computed data
      const enhancedInsights = result.keyInsights || [];
      if (result.productivityPattern) {
        enhancedInsights.push(`💡 ${result.productivityPattern}`);
      }
      
      const enhancedImprovements = result.improvements || [];
      if (result.nextSessionTip) {
        enhancedImprovements.push(`🎯 ${result.nextSessionTip}`);
      }
      
      return {
        summary: result.summary || `You completed a ${duration} session working on "${session.goal}".`,
        focusScore: calculatedScore,
        keyInsights: enhancedInsights,
        improvements: enhancedImprovements,
      };
    } catch (error) {
      console.error('Session summary error:', error);
      return this.basicSessionSummary(session, calculatedScore);
    }
  }

  private basicSessionSummary(session: any, preCalculatedScore?: number): SessionSummary {
    const visits = session.visits || [];
    // session.distractions can be a number (count) or an array - handle both
    const distractionCount = typeof session.distractions === 'number' 
      ? session.distractions 
      : (Array.isArray(session.distractions) ? session.distractions.length : 0);
    const focusedVisits = visits.filter((v: any) => v.is_focused).length;
    
    // Use pre-calculated score if available for consistency
    const focusScore = preCalculatedScore ?? (() => {
      if (visits.length === 0) return 100;
      if (distractionCount === 0) return 95;
      const baseScore = Math.round((focusedVisits / visits.length) * 100);
      return Math.max(baseScore - (distractionCount * 3), 20);
    })();

    const duration = this.calculateDuration(session.startedAt || session.started_at, session.endedAt || session.ended_at);
    const focusPercent = visits.length > 0 ? Math.round((focusedVisits / visits.length) * 100) : 100;

    let summary: string;
    if (focusScore >= 90) {
      summary = `Outstanding focus! You dedicated ${duration} to "${session.goal}" with ${focusPercent}% of your browsing on-task. ${visits.length} pages visited productively.`;
    } else if (focusScore >= 75) {
      summary = `Great session on "${session.goal}"! ${duration} of focused work with ${focusedVisits} productive page visits. ${distractionCount > 0 ? `Only ${distractionCount} distraction${distractionCount > 1 ? 's' : ''} blocked.` : 'No distractions!'}`;
    } else if (focusScore >= 60) {
      summary = `Solid effort on "${session.goal}". You worked for ${duration}, with ${focusPercent}% on-task browsing. ${distractionCount} distractions were blocked - try shorter focus blocks next time.`;
    } else {
      summary = `Session completed for "${session.goal}" (${duration}). Focus was challenging with ${distractionCount} distractions. Consider a quieter environment or blocking known distracting sites.`;
    }

    const keyInsights: string[] = [];
    if (focusedVisits > 0) {
      const topDomains = this.extractTopDomains(visits.filter((v: any) => v.is_focused)).slice(0, 2);
      if (topDomains.length > 0) {
        keyInsights.push(`Most productive sites: ${topDomains.join(', ')}`);
      }
      keyInsights.push(`${focusedVisits}/${visits.length} page visits were on-task (${focusPercent}%)`);
    }
    if (distractionCount === 0) {
      keyInsights.push('🎯 Perfect focus - zero distractions blocked!');
    } else if (distractionCount <= 2) {
      keyInsights.push(`Excellent self-control - only ${distractionCount} distraction${distractionCount > 1 ? 's' : ''} blocked`);
    } else {
      keyInsights.push(`${distractionCount} distractions were automatically blocked`);
    }

    const improvements: string[] = [];
    if (distractionCount > 3) {
      improvements.push('Try the Pomodoro technique: 25 min focus, 5 min break');
    }
    if (distractionCount > 0) {
      improvements.push('Consider identifying your distraction triggers before starting');
    }
    if (focusScore < 80) {
      improvements.push('Try the Pomodoro technique: 25 min focus, 5 min break');
    }
    if (improvements.length === 0) {
      improvements.push('Keep up the great work!');
    }

    return {
      summary,
      focusScore,
      keyInsights,
      improvements,
    };
  }

  private calculateDuration(start: string | Date, end: string | Date | null): string {
    const startTime = new Date(start).getTime();
    const endTime = end ? new Date(end).getTime() : Date.now();
    const diffMs = endTime - startTime;
    const diffMins = Math.round(diffMs / 60000);
    
    if (diffMins < 1) {
      return 'less than a minute';
    } else if (diffMins < 60) {
      return `${diffMins} minute${diffMins !== 1 ? 's' : ''}`;
    } else {
      const hours = Math.floor(diffMins / 60);
      const mins = diffMins % 60;
      if (mins === 0) {
        return `${hours} hour${hours !== 1 ? 's' : ''}`;
      }
      return `${hours}h ${mins}m`;
    }
  }

  private extractTopDomains(visits: any[]): string[] {
    const domainCounts: Record<string, number> = {};
    
    for (const visit of visits) {
      try {
        const domain = new URL(visit.url).hostname;
        domainCounts[domain] = (domainCounts[domain] || 0) + 1;
      } catch {}
    }

    return Object.entries(domainCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([domain, count]) => `• ${domain}: ${count} visits`);
  }

  async suggestRelatedContent(goal: string, context: string): Promise<string[]> {
    if (!this.openai) {
      return this.basicSuggestions(goal);
    }

    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: 'Generate 3-5 specific, actionable search queries or resources to help with this task. Return JSON: { "suggestions": ["query1", "query2", ...] }'
          },
          {
            role: 'user',
            content: `Task: ${goal}\nContext: ${context || 'None'}`
          }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.7,
        max_tokens: 200,
      });

      const result = JSON.parse(response.choices[0].message.content || '{}');
      return result.suggestions || [];
    } catch {
      return this.basicSuggestions(goal);
    }
  }

  private basicSuggestions(goal: string): string[] {
    const keywords = goal.toLowerCase().split(' ').filter(w => w.length > 3);
    if (keywords.length === 0) return [];

    return [
      `${goal} tutorial`,
      `${goal} best practices`,
      `${goal} examples`,
    ];
  }

  clearCache(): void {
    this.cache.clear();
  }

  /**
   * Analyze a search query - INTELLIGENT BALANCED MODE
   * Uses AI to understand semantic context and identify distractions
   */
  async analyzeSearchQuery(
    searchQuery: string,
    sessionGoal: string,
    sessionContext?: string,
    sessionFiles?: any[]
  ): Promise<{ isOffTopic: boolean; warning: string; allowResults: boolean; showWarning: boolean }> {
    const queryLower = searchQuery.toLowerCase().trim();
    
    // Check if this search query was previously dismissed
    // Still mark as off-topic for filtering, but don't show warning again
    if (this.isSearchQueryDismissed(searchQuery)) {
      console.log(`[Lockin AI] Query "${searchQuery}" was previously dismissed - still filtering but no warning`);
      return { isOffTopic: true, warning: '', allowResults: true, showWarning: false };
    }
    
    // Only flag obvious gibberish keyboard mashing
    const gibberish = ['asdf', 'qwerty', 'asdfgh', 'zxcvbn', 'aaaaaa'];
    if (gibberish.includes(queryLower)) {
      return {
        isOffTopic: true,
        warning: `Random typing detected`,
        allowResults: true,
        showWarning: true,
      };
    }

    // Without AI, use smart heuristics
    if (!this.openai) {
      console.log(`[Lockin AI] No OpenAI configured, using heuristics for "${searchQuery}"`);
      return this.heuristicSearchAnalysis(searchQuery, sessionGoal);
    }
    
    // Build context string for AI
    const contextPart = sessionContext ? `\nAdditional context: ${sessionContext.slice(0, 150)}` : '';
    const filesPart = sessionFiles && sessionFiles.length > 0 
      ? `\nReference files: ${sessionFiles.map((f: any) => f.name || f).slice(0, 5).join(', ')}`
      : '';
    
    console.log(`[Lockin AI] Calling OpenAI to analyze "${searchQuery}" against goal "${sessionGoal}"`)

    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: `You help students stay focused. User's goal: "${sessionGoal}"${contextPart}${filesPart}

ALWAYS ALLOW (related=true):
- Anything related to the goal OR additional context provided
- Goal keywords (goal "econ" → "economics" = allow)
- Topics mentioned in reference files
- ANY educational platform: Brightspace, Canvas, Blackboard, Moodle, D2L, Schoology, Google Classroom
- University/school portals, student resources, academic tools
- Documentation, tutorials, how-to guides, learning content
- Productivity: docs, email, calendar, notes, Notion, Slack, Teams
- Reference: Wikipedia, news sites, dictionaries, Stack Overflow
- Research: journals, articles, papers, libraries
- Generic searches that COULD be productive

ONLY BLOCK (related=false):
- Random gibberish: "hi", "asdf", "hello", "hey"
- EXPLICIT entertainment: "watch netflix", "tiktok videos", "gaming stream"
- Celebrity gossip, memes, viral videos

DEFAULT: When unsure, ALLOW (related=true). Students often search topics tangentially related to their work.

JSON: {"related": true/false, "reason": "brief"}`
          },
          { role: 'user', content: `Return JSON: Is search "${searchQuery}" related to working on "${sessionGoal}"${sessionContext ? ' with context: ' + sessionContext.slice(0, 50) : ''}? Check for keyword overlap and logical connection.` }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.1,
        max_tokens: 100,
      });

      const result = JSON.parse(response.choices[0].message.content || '{}');
      
      // If AI says related, allow it
      if (result.related === true) {
        return { isOffTopic: false, warning: '', allowResults: true, showWarning: false };
      }
      
      // Only flag if AI explicitly said unrelated
      return {
        isOffTopic: result.related === false,
        warning: result.reason || `Consider focusing on: ${sessionGoal}`,
        allowResults: true, // Always allow results to load
        showWarning: true,
      };
    } catch (error) {
      // On error, use heuristics
      console.log(`[Lockin AI] OpenAI error, using heuristics:`, error);
      return this.heuristicSearchAnalysis(searchQuery, sessionGoal);
    }
  }

  // Heuristic analysis when AI is unavailable - BALANCED MODE
  private heuristicSearchAnalysis(
    searchQuery: string,
    sessionGoal: string
  ): { isOffTopic: boolean; warning: string; allowResults: boolean; showWarning: boolean } {
    const queryLower = searchQuery.toLowerCase().trim();
    const goalLower = sessionGoal.toLowerCase().trim();
    
    // ALWAYS allow work/education content patterns (check first!) - FALLBACK only when AI unavailable
    const workEducationPatterns = [
      // Generic academic/school patterns
      /\b(student|course|class|assignment|homework|exam|quiz|grade|syllabus)\b/i,
      // Documentation/learning
      /\b(docs?|documentation|api|tutorial|guide|how\s*to|learn|reference)\b/i,
      // Research/academic
      /\b(research|paper|article|journal|study|thesis|scholar)\b/i,
      // Work tools
      /\b(project|task|meeting|calendar|schedule|email|workspace)\b/i,
      // University patterns
      /\b(university|college|\.edu)\b/i,
    ];
    
    const isWorkEducation = workEducationPatterns.some(p => p.test(queryLower));
    if (isWorkEducation) {
      return { isOffTopic: false, warning: '', allowResults: true, showWarning: false };
    }
    
    // CHECK: Does the search have ANY relation to the goal?
    // Extract goal keywords (words >= 3 chars)
    const goalWords = goalLower.split(/\s+/).filter(w => w.length >= 3);
    const queryWords = queryLower.split(/\s+/).filter(w => w.length >= 2);
    
    // Check for keyword overlap
    const hasKeywordOverlap = goalWords.some(gw => 
      queryWords.some(qw => gw.includes(qw) || qw.includes(gw))
    );
    
    // If query contains goal keywords, allow it
    if (hasKeywordOverlap) {
      return { isOffTopic: false, warning: '', allowResults: true, showWarning: false };
    }
    
    // Flag OBVIOUS entertainment searches
    const obviousEntertainment = [
      /\b(netflix|hulu|disney\+?|hbomax|watch.*online|stream.*free)\b/i,
      /\b(tiktok|funny.*video|meme|9gag|lmao|lol.*compilation)\b/i,
      /\b(twitch\.tv|gaming.*stream|let'?s play)\b/i,
      /\b(celebrity.*gossip|kardashian|tmz)\b/i,
    ];
    
    const isObviousDistraction = obviousEntertainment.some(p => p.test(queryLower));
    if (isObviousDistraction) {
      return {
        isOffTopic: true,
        warning: `Entertainment search - consider focusing on: ${sessionGoal}`,
        allowResults: true,
        showWarning: true,
      };
    }
    
    // FLAG: Very short queries with no goal relation (like "hi", "hey", "lol")
    // These are likely random/unrelated searches
    if (queryLower.length <= 4 && !hasKeywordOverlap) {
      return {
        isOffTopic: true,
        warning: `Search "${searchQuery}" doesn't seem related to your goal "${sessionGoal}"`,
        allowResults: true,
        showWarning: true,
      };
    }
    
    // FLAG: Single word queries with no relation to goal
    if (queryWords.length === 1 && !hasKeywordOverlap) {
      // Check if it's a common word unrelated to any work context
      const commonUnrelatedWords = ['hi', 'hello', 'hey', 'bye', 'lol', 'ok', 'yes', 'no', 'what', 'why', 'how', 'when', 'where', 'who'];
      if (commonUnrelatedWords.includes(queryLower)) {
        return {
          isOffTopic: true,
          warning: `Search "${searchQuery}" doesn't seem related to your goal "${sessionGoal}"`,
          allowResults: true,
          showWarning: true,
        };
      }
    }
    
    // Everything else is allowed by default
    return { isOffTopic: false, warning: '', allowResults: true, showWarning: false };
  }

  // Analyze multiple search results at once for filtering
  async analyzeSearchResults(
    results: { 
      url: string; 
      title: string; 
      snippet: string; 
      type?: string;
      section?: string; // 'organic' | 'video' | 'short_video' | 'image' | 'news' | 'shopping' | 'ads'
      // Rich metadata from enhanced scraping
      domain?: string;
      siteCategory?: string;
      isEducational?: boolean;
      isProductivity?: boolean;
      isPureEntertainment?: boolean;
      breadcrumb?: string;
      pathHints?: string;
    }[],
    sessionGoal: string,
    sessionContext: string
  ): Promise<{ url: string; isDistraction: boolean; reason: string }[]> {
    // Smart section-aware pre-filtering (no AI needed for obvious cases)
    const preFilteredResults = results.map(r => {
      // Normalize section/type field (extraction uses 'type', we expect 'section')
      const section = (r.section || r.type || '').toLowerCase();
      const url = r.url.toLowerCase();
      const title = (r.title || '').toLowerCase();
      const snippet = (r.snippet || '').toLowerCase();
      const goalLower = sessionGoal.toLowerCase();
      
      // ALWAYS BLOCK: Shopping results (user explicitly requested)
      if (section === 'shopping' || section === 'products' || section === 'ads' || section === 'sponsored') {
        // Exception: If goal explicitly mentions shopping/buying
        if (!goalLower.includes('shop') && !goalLower.includes('buy') && !goalLower.includes('price') && !goalLower.includes('deal')) {
          return { ...r, _preBlock: true, _reason: 'Shopping content blocked' };
        }
      }
      
      // ALWAYS ALLOW: News section - valuable for research
      if (section === 'news' || section === 'top_stories') {
        return { ...r, _preAllow: true };
      }
      
      // ALWAYS ALLOW: Images section - usually reference material
      if (section === 'image' || section === 'images') {
        return { ...r, _preAllow: true };
      }
      
      // SMART VIDEO HANDLING: Allow educational/informative, block pure entertainment
      if (section === 'video' || section === 'videos' || section === 'short_video' || section === 'shorts') {
        // Quick relevance check for videos
        const videoRelevance = this.checkVideoRelevance(title, snippet, goalLower, sessionContext);
        if (videoRelevance.isRelevant) {
          return { ...r, _preAllow: true };
        }
        // Don't pre-block videos - let AI decide if unclear
      }
      
      // Educational markers = allow
      if (r.isEducational || r.isProductivity) {
        return { ...r, _preAllow: true };
      }
      
      // Pure entertainment markers = block
      if (r.isPureEntertainment && !this.contentRelatedToGoal(title + ' ' + snippet, goalLower)) {
        return { ...r, _preBlock: true, _reason: 'Entertainment content' };
      }
      
      return r;
    });
    
    // If no AI available, use smart heuristics
    if (!this.openai || results.length === 0) {
      return preFilteredResults.map(r => {
        const extended = r as any;
        if (extended._preBlock) {
          return { url: r.url, isDistraction: true, reason: extended._reason || 'Blocked' };
        }
        if (extended._preAllow) {
          return { url: r.url, isDistraction: false, reason: '' };
        }
        // Fallback: balanced heuristic check
        const isDistraction = this.isBalancedDistraction(r.url, r.title || '', r.snippet || '', sessionGoal);
        return {
          url: r.url,
          isDistraction,
          reason: isDistraction ? 'Off-topic content' : '',
        };
      });
    }

    // Filter out pre-decided results for AI efficiency
    const needsAiAnalysis = preFilteredResults.filter(r => {
      const extended = r as any;
      return !extended._preBlock && !extended._preAllow;
    });
    
    // If all pre-filtered, return immediately
    if (needsAiAnalysis.length === 0) {
      return preFilteredResults.map(r => {
        const extended = r as any;
        return {
          url: r.url,
          isDistraction: extended._preBlock || false,
          reason: extended._reason || '',
        };
      });
    }

    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: `You analyze search results to determine if they help or distract from the user's goal.
User's goal: "${sessionGoal}"
${sessionContext ? `Context: "${sessionContext.slice(0, 200)}"` : ''}

BALANCED FILTERING PHILOSOPHY:
- Be PERMISSIVE by default - only block CLEAR distractions
- The user is researching/learning, so related content is valuable
- Videos, news, forum posts can all be educational

ALLOW (isDistraction: false):
✓ ANY content that could reasonably relate to the goal (be generous)
✓ Educational/tutorial content on any platform
✓ News, articles, discussions about related topics
✓ Reference material, documentation, guides
✓ Videos/shorts that explain, teach, or inform
✓ Q&A, forums, Reddit threads (valuable for research)
✓ Images for reference

BLOCK (isDistraction: true) - ONLY these:
✗ Pure entertainment with ZERO connection to goal (Netflix shows, gaming streams, celebrity gossip)
✗ Memes/jokes with no informational value
✗ Dating/gambling content
✗ Completely unrelated entertainment vlogs

CRITICAL: When in doubt, ALLOW. False negatives (allowing distractions) are better than false positives (blocking useful content).

Return JSON: { "results": [{ "index": 0, "isDistraction": false }, { "index": 1, "isDistraction": true, "reason": "pure entertainment" }] }`
          },
          {
            role: 'user',
            content: `Analyze these ${needsAiAnalysis.length} results. Be permissive - only block CLEAR distractions:\n\n${needsAiAnalysis.map((r, i) => 
              `[${i}] ${r.title}
URL: ${r.url}
${r.section ? `Section: ${r.section}` : ''}
${r.domain ? `Domain: ${r.domain}` : ''}
${r.siteCategory ? `Category: ${r.siteCategory}` : ''}
${r.snippet ? `Snippet: ${r.snippet.substring(0, 150)}` : ''}`
            ).join('\n\n')}`
          }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.1,
        max_tokens: 800,
      });

      const aiResults = JSON.parse(response.choices[0].message.content || '{}');
      const analyzed = aiResults.results || [];
      
      // Build index map for AI results
      const aiResultMap = new Map<string, { isDistraction: boolean; reason: string }>();
      needsAiAnalysis.forEach((r, i) => {
        const analysis = analyzed.find((a: any) => a.index === i);
        aiResultMap.set(r.url, {
          isDistraction: analysis?.isDistraction || false,
          reason: analysis?.reason || '',
        });
      });

      // Merge pre-filtered and AI results
      return preFilteredResults.map(r => {
        const extended = r as any;
        if (extended._preBlock) {
          return { url: r.url, isDistraction: true, reason: extended._reason || 'Blocked' };
        }
        if (extended._preAllow) {
          return { url: r.url, isDistraction: false, reason: '' };
        }
        const aiResult = aiResultMap.get(r.url);
        return {
          url: r.url,
          isDistraction: aiResult?.isDistraction || false,
          reason: aiResult?.reason || '',
        };
      });
    } catch (error) {
      console.error('Search analysis error:', error);
      // Fallback to balanced heuristics
      return preFilteredResults.map(r => {
        const extended = r as any;
        if (extended._preBlock) {
          return { url: r.url, isDistraction: true, reason: extended._reason || 'Blocked' };
        }
        if (extended._preAllow) {
          return { url: r.url, isDistraction: false, reason: '' };
        }
        const isDistraction = this.isBalancedDistraction(r.url, r.title || '', r.snippet || '', sessionGoal);
        return {
          url: r.url,
          isDistraction,
          reason: isDistraction ? 'Off-topic content' : '',
        };
      });
    }
  }

  // Check if video content is relevant to goal
  private checkVideoRelevance(title: string, snippet: string, goal: string, context: string): { isRelevant: boolean } {
    const content = (title + ' ' + snippet).toLowerCase();
    const goalWords = goal.toLowerCase().split(/\s+/).filter(w => w.length > 2);
    const contextWords = (context || '').toLowerCase().split(/\s+/).filter(w => w.length > 3);
    
    // Check for educational indicators
    const educationalTerms = ['tutorial', 'how to', 'learn', 'guide', 'explained', 'course', 'lesson', 'lecture', 'tips', 'intro', 'beginner', 'advanced', 'masterclass', 'crash course', 'deep dive', 'analysis', 'review', 'breakdown'];
    if (educationalTerms.some(term => content.includes(term))) {
      return { isRelevant: true };
    }
    
    // Check for goal word overlap
    const goalWordMatches = goalWords.filter(w => content.includes(w)).length;
    if (goalWordMatches >= 1) {
      return { isRelevant: true };
    }
    
    // Check context word overlap
    if (contextWords.length > 0) {
      const contextMatches = contextWords.filter(w => content.includes(w)).length;
      if (contextMatches >= 1) {
        return { isRelevant: true };
      }
    }
    
    // No clear relevance found - but don't block, let AI decide
    return { isRelevant: false };
  }
  
  // Check if content text relates to goal
  private contentRelatedToGoal(content: string, goal: string): boolean {
    const contentLower = content.toLowerCase();
    const goalWords = goal.split(/\s+/).filter(w => w.length > 2);
    return goalWords.some(w => contentLower.includes(w.toLowerCase()));
  }
  
  // Balanced distraction check - only block OBVIOUS distractions
  private isBalancedDistraction(url: string, title: string, snippet: string, goal: string): boolean {
    const lowerUrl = url.toLowerCase();
    const lowerTitle = title.toLowerCase();
    const goalLower = goal.toLowerCase();
    
    // First check if content relates to goal - if yes, always allow
    if (this.contentRelatedToGoal(title + ' ' + snippet, goalLower)) {
      return false;
    }
    
    // ONLY block these truly pure entertainment sites with zero work value
    const pureEntertainmentDomains = [
      // Movie/TV streaming (no educational content)
      'netflix.com', 'hulu.com', 'disneyplus.com', 'hbomax.com', 'max.com',
      'peacocktv.com', 'paramountplus.com', 'crunchyroll.com',
      // Meme sites
      '9gag.com', 'ifunny.co', 'funnyjunk.com', 'memedroid.com',
      // Dating
      'tinder.com', 'bumble.com', 'hinge.co',
      // Gambling
      'draftkings.com', 'fanduel.com', 'bet365.com',
    ];
    
    if (pureEntertainmentDomains.some(d => lowerUrl.includes(d))) {
      return true;
    }
    
    // Block gaming entertainment BUT NOT gaming news/reviews/esports if goal relates
    if (lowerUrl.includes('store.steampowered.com') || lowerUrl.includes('epicgames.com/store')) {
      if (!goalLower.includes('game') && !goalLower.includes('gaming')) {
        return true;
      }
    }
    
    // Check title for pure entertainment signals (only if no goal relation)
    const entertainmentSignals = ['unboxing haul', 'prank', 'challenge video', 'react to', 'day in my life', 'get ready with me', 'grwm', 'asmr eating', 'mukbang'];
    if (entertainmentSignals.some(s => lowerTitle.includes(s))) {
      return true;
    }
    
    // Default: Allow - be permissive
    return false;
  }
  // NOTE: YouTube, Reddit, Quora, TikTok shorts, news are allowed - they can be educational

  // Generate content filter script for injection into search pages
  generateSearchFilterScript(distractingUrls: string[]): string {
    return `
(function() {
  const DISTRACTING_URLS = ${JSON.stringify(distractingUrls)};
  const LOCKIN_STYLE_ID = 'lockin-filter-styles';
  
  // Add styles for filtered results
  if (!document.getElementById(LOCKIN_STYLE_ID)) {
    const style = document.createElement('style');
    style.id = LOCKIN_STYLE_ID;
    style.textContent = \`
      .lockin-filtered {
        position: relative;
        opacity: 0.15 !important;
        filter: blur(3px) grayscale(100%) !important;
        transition: all 0.3s ease !important;
        pointer-events: none !important;
      }
      .lockin-filtered::before {
        content: '🔒 Hidden - Off topic';
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        background: rgba(99, 102, 241, 0.9);
        color: white;
        padding: 8px 16px;
        border-radius: 8px;
        font-size: 12px;
        font-weight: 600;
        z-index: 1000;
        pointer-events: auto;
        cursor: pointer;
        opacity: 0;
        transition: opacity 0.2s;
      }
      .lockin-filtered:hover::before {
        opacity: 1;
      }
      .lockin-filtered:hover {
        opacity: 0.4 !important;
        filter: blur(1px) grayscale(50%) !important;
      }
      .lockin-warning-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        background: rgba(239, 68, 68, 0.2);
        color: #f87171;
        font-size: 11px;
        padding: 2px 8px;
        border-radius: 4px;
        margin-left: 8px;
      }
    \`;
    document.head.appendChild(style);
  }

  function filterResults() {
    // Google search results
    const googleResults = document.querySelectorAll('div.g, div[data-sokoban-container]');
    googleResults.forEach(result => {
      const link = result.querySelector('a[href]');
      if (link) {
        const href = link.getAttribute('href') || '';
        if (DISTRACTING_URLS.some(url => href.includes(url))) {
          result.classList.add('lockin-filtered');
        }
      }
    });

    // Bing search results
    const bingResults = document.querySelectorAll('li.b_algo');
    bingResults.forEach(result => {
      const link = result.querySelector('a[href]');
      if (link) {
        const href = link.getAttribute('href') || '';
        if (DISTRACTING_URLS.some(url => href.includes(url))) {
          result.classList.add('lockin-filtered');
        }
      }
    });

    // DuckDuckGo results
    const ddgResults = document.querySelectorAll('article[data-testid="result"]');
    ddgResults.forEach(result => {
      const link = result.querySelector('a[href]');
      if (link) {
        const href = link.getAttribute('href') || '';
        if (DISTRACTING_URLS.some(url => href.includes(url))) {
          result.classList.add('lockin-filtered');
        }
      }
    });
  }

  // Run immediately and on DOM changes
  filterResults();
  
  const observer = new MutationObserver(() => {
    filterResults();
  });
  
  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
  
  console.log('[Lockin] Search filter active - filtering', DISTRACTING_URLS.length, 'distracting URLs');
})();
    `.trim();
  }

  // Process album item with AI
  async processAlbumItem(
    text: string, 
    albumType: string, 
    customPrompt: string
  ): Promise<{ processed: string; metadata: Record<string, any> }> {
    // Calendar items are always processed locally - they come pre-formatted as JSON
    if (albumType === 'calendar') {
      return this.basicAlbumProcessing(text, albumType);
    }
    
    if (!this.openai) {
      // Fallback processing without AI
      return this.basicAlbumProcessing(text, albumType);
    }

    try {
      const systemPrompt = `You are a helpful assistant that processes text for a study/productivity tool. 
The user is adding content to their "${albumType}" album.
${customPrompt}

CRITICAL: You MUST respond with ONLY valid JSON - no markdown, no explanation, no other text.
The JSON must match the exact schema specified in the prompt above.
Do NOT wrap the JSON in code blocks or backticks.`;

      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: text }
        ],
        temperature: 0.3,
        max_tokens: 1000,
      });

      const content = response.choices[0]?.message?.content || '';
      
      try {
        // Remove markdown code block if present
        let cleanContent = content.trim();
        if (cleanContent.startsWith('```json')) {
          cleanContent = cleanContent.replace(/^```json\s*/, '').replace(/\s*```$/, '');
        } else if (cleanContent.startsWith('```')) {
          cleanContent = cleanContent.replace(/^```\s*/, '').replace(/\s*```$/, '');
        }
        
        // Try to parse as JSON
        const jsonMatch = cleanContent.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          // Store the JSON string directly as processed content
          return {
            processed: JSON.stringify(parsed),
            metadata: parsed,
          };
        }
      } catch {
        // If JSON parsing fails, use raw content
      }

      return {
        processed: content,
        metadata: { raw: content },
      };

    } catch (error) {
      console.error('AI album processing error:', error);
      return this.basicAlbumProcessing(text, albumType);
    }
  }

  private basicAlbumProcessing(text: string, albumType: string): { processed: string; metadata: Record<string, any> } {
    const trimmed = text.trim();
    
    switch (albumType) {
      case 'vocab':
        return {
          processed: `**${trimmed}** - [Definition pending]`,
          metadata: { word: trimmed },
        };
      case 'checklist':
        return {
          processed: trimmed,
          metadata: { items: [{ text: trimmed, priority: 'medium' }] },
        };
      case 'questions':
        return {
          processed: `Q: ${trimmed}\nA: [Answer pending]`,
          metadata: { questions: [{ question: trimmed, answer: '' }] },
        };
      case 'calendar':
        // For calendar items, check if it's already JSON or plain text
        try {
          const parsed = JSON.parse(trimmed);
          // Already valid JSON with event data
          if (parsed.title && parsed.date && parsed.startTime) {
            return {
              processed: trimmed,
              metadata: parsed,
            };
          }
        } catch {
          // Not JSON, create new event from text
        }
        
        const today = new Date().toISOString().split('T')[0];
        const eventData = {
          title: trimmed,
          date: today,
          startTime: '09:00',
          duration: 60,
          reminder: 30,
          color: `hsl(${Math.random() * 360}, 70%, 50%)`,
        };
        return {
          processed: JSON.stringify(eventData),
          metadata: eventData,
        };
      default:
        return {
          processed: trimmed,
          metadata: {},
        };
    }
  }

  private formatAlbumContent(data: any, albumType: string): string {
    switch (albumType) {
      case 'vocab':
        if (data.word && data.definition) {
          let content = `**${data.word}**`;
          if (data.partOfSpeech) content += ` _(${data.partOfSpeech})_`;
          content += `\n${data.definition}`;
          if (data.example) content += `\n\n_Example: "${data.example}"_`;
          if (data.synonyms?.length) content += `\n\n**Synonyms:** ${data.synonyms.join(', ')}`;
          return content;
        }
        break;
      case 'checklist':
        if (data.items?.length) {
          return data.items.map((i: any) => `- [ ] ${i.text}`).join('\n');
        }
        break;
      case 'questions':
        if (data.questions?.length) {
          return data.questions.map((q: any, i: number) => {
            let content = `**Q${i + 1}:** ${q.question}`;
            if (q.answer) content += `\n**A:** ${q.answer}`;
            if (q.difficulty) content += ` _(${q.difficulty})_`;
            return content;
          }).join('\n\n');
        }
        break;
      case 'notes':
        if (data.summary) {
          let content = data.summary;
          if (data.keyPoints?.length) {
            content += '\n\n**Key Points:**\n' + data.keyPoints.map((p: string) => `• ${p}`).join('\n');
          }
          if (data.tags?.length) {
            content += '\n\n**Tags:** ' + data.tags.map((t: string) => `#${t}`).join(' ');
          }
          return content;
        }
        break;
    }
    
    return JSON.stringify(data, null, 2);
  }

  // Ghost autocomplete suggestion for Google Docs
  async getGhostSuggestion(context: string): Promise<string> {
    if (!this.openai) {
      return '';
    }

    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: `You are a writing assistant providing ghost text suggestions. 
Based on the document context provided, suggest a SHORT continuation (10-30 words) that naturally flows from the text.
Only provide the continuation text itself, no explanations or quotation marks.
Match the writing style and tone of the existing text.
If the context is too short or unclear, return an empty string.`
          },
          {
            role: 'user',
            content: `Continue this text naturally:\n\n${context}`
          }
        ],
        temperature: 0.7,
        max_tokens: 50,
      });

      return response.choices[0]?.message?.content?.trim() || '';
    } catch (error) {
      console.error('Ghost suggestion error:', error);
      return '';
    }
  }
  
  // Public chat method for general AI queries
  // Includes graceful handling for network changes/failures
  async chat(
    messages: Array<{ role: 'user' | 'system' | 'assistant'; content: string }>,
    temperature: number = 0.3,
    timeoutMs: number = 8000 // 8 second default timeout
  ): Promise<string> {
    if (!this.openai) {
      return '';
    }

    // Helper to create a timeout promise
    const timeoutPromise = new Promise<string>((_, reject) => {
      setTimeout(() => reject(new Error('AI_TIMEOUT')), timeoutMs);
    });

    // Retry logic for transient network errors
    const maxRetries = 2;
    let lastError: any = null;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        const apiPromise = this.openai.chat.completions.create({
          model: 'gpt-4o-mini',
          messages: messages as any,
          temperature,
          max_tokens: 500,
        });

        // Race between API call and timeout
        const response = await Promise.race([apiPromise, timeoutPromise]) as any;
        return response.choices?.[0]?.message?.content?.trim() || '';
        
      } catch (error: any) {
        lastError = error;
        
        // Categorize errors for logging
        const isTimeout = error?.message === 'AI_TIMEOUT';
        const isNetworkError = error?.code === 'ENOTFOUND' || 
                              error?.code === 'ECONNREFUSED' ||
                              error?.code === 'ECONNRESET' ||
                              error?.code === 'ETIMEDOUT' ||
                              error?.message?.includes('network') ||
                              error?.message?.includes('fetch') ||
                              error?.message?.includes('socket');
        const isRateLimit = error?.status === 429;
        
        // Log based on error type (silent for expected network issues)
        if (isTimeout) {
          console.log('[AI] Request timed out - allowing content');
        } else if (isNetworkError) {
          console.log('[AI] Network error - allowing content');
        } else if (isRateLimit) {
          console.log('[AI] Rate limited - allowing content');
        } else {
          console.error('[AI] Unexpected error:', error?.message || error);
        }
        
        // Only retry for transient network errors (not timeouts or rate limits)
        if (isNetworkError && attempt < maxRetries - 1) {
          console.log(`[AI] Retrying (attempt ${attempt + 2}/${maxRetries})...`);
          await new Promise(r => setTimeout(r, 500)); // Brief delay before retry
          continue;
        }
        
        // Don't retry for other errors
        break;
      }
    }

    // All attempts failed - return empty string (allows content by default)
    return '';
  }
}
