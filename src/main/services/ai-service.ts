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
  private dismissedTimeout: number = 60 * 60 * 1000; // 1 hour
  private dismissedTimestamps: Map<string, number> = new Map();

  constructor() {}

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
      if (Date.now() - timestamp < this.dismissedTimeout) {
        return true;
      } else {
        this.dismissedDomains.delete(normalizedQuery);
        this.dismissedTimestamps.delete(normalizedQuery);
      }
    }
    return false;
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
    sessionGoal: string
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

    // Use AI with smart prompting
    return this.analyzeWithAI(url, pageContent, sessionContext, sessionGoal);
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
      // Extract video title from page content
      const titleMatch = pageContent.match(/<title>(.*?)<\/title>/i) || 
                         pageContent.match(/"title":"([^"]+)"/);
      const videoTitle = titleMatch ? titleMatch[1] : '';
      
      // Also try to extract from og:title or other metadata
      const ogTitleMatch = pageContent.match(/property="og:title"\s+content="([^"]+)"/i);
      const finalTitle = videoTitle || (ogTitleMatch ? ogTitleMatch[1] : '');
      
      console.log('[YouTube Filter] Checking video:', finalTitle);
      
      const isRelevant = await this.checkYouTubeVideoRelevance(finalTitle, sessionGoal, lowerUrl);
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
    
    // Extract keywords from goal
    const goalWords = lowerGoal.split(/\s+/).filter(w => w.length > 3);
    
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
    
    // Check for obvious entertainment indicators
    const entertainmentPatterns = [
      /funny|meme|prank|fail|compilation|tiktok|vine|reaction|gameplay|gaming|let'?s\s*play/i,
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
    
    // Check for educational indicators
    const educationalPatterns = [
      /tutorial|how to|learn|explained|education|course|lecture|lesson/i,
      /documentary|analysis|review|study|research/i,
    ];
    
    // If educational and goal matches somewhat, allow
    for (const pattern of educationalPatterns) {
      if (pattern.test(lowerTitle)) {
        const goalWords = lowerGoal.split(/\s+/).filter(w => w.length > 3);
        for (const word of goalWords) {
          if (lowerTitle.includes(word)) {
            return { relevant: true, suggestion: '' };
          }
        }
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
    
    // Fallback: check keyword overlap
    const goalWords = lowerGoal.split(/\s+/).filter(w => w.length > 3);
    for (const word of goalWords) {
      if (lowerTitle.includes(word)) {
        return { relevant: true, suggestion: '' };
      }
    }
    
    // Be permissive by default
    return { relevant: true, suggestion: '' };
  }

  // Smart AI analysis with context-aware prompting
  private async analyzeWithAI(
    url: string,
    pageContent: string,
    sessionContext: string,
    sessionGoal: string
  ): Promise<DistractionAnalysis> {
    const cacheKey = `${url}:${sessionGoal}`;
    
    if (!this.openai) {
      return this.smartBasicCheck(url, sessionGoal);
    }

    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: `You determine if a website is relevant to a user's goal. Be PERMISSIVE - only block OBVIOUS distractions.

GOAL: "${sessionGoal}"

THINK: What topics relate to "${sessionGoal}"?
- Extract ALL related concepts (e.g., "stock market" → stocks, trading, investing, dow jones, nasdaq, finance, economy, business news, market analysis, etc.)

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

  async generateSessionSummary(session: any, concentrationScore?: number): Promise<SessionSummary> {
    const visits = session.visits || [];
    const distractions = session.distractions || [];
    const duration = this.calculateDuration(session.startedAt || session.started_at, session.endedAt || session.ended_at);
    
    // Calculate accurate focus score with concentration data if available
    const focusedVisits = visits.filter((v: any) => v.is_focused).length;
    const focusRatio = visits.length > 0 ? focusedVisits / visits.length : 1;
    const distractionPenalty = Math.min(distractions.length * 3, 30);
    
    // Incorporate concentration score if available (weighted 40%)
    let calculatedScore: number;
    if (concentrationScore !== undefined && concentrationScore > 0) {
      const baseScore = Math.round(Math.max(0, Math.min(100, focusRatio * 100 - distractionPenalty)));
      calculatedScore = Math.round(baseScore * 0.6 + concentrationScore * 0.4);
    } else {
      calculatedScore = Math.round(Math.max(0, Math.min(100, focusRatio * 100 - distractionPenalty)));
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
- Distraction recovery count: ${distractions.length}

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
Distractions blocked: ${distractions.length}

FOCUSED SITES (productive):
${focusedDomains.slice(0, 5).join('\n') || 'None recorded'}

ALL SITES VISITED:
${topDomains.slice(0, 8).join('\n') || 'None recorded'}

${distractions.length > 0 ? `DISTRACTIONS BLOCKED:\n${distractions.slice(0, 5).map((d: any) => `- ${d.url} (${d.reason || 'Off-topic'})`).join('\n')}` : 'No distractions were blocked - excellent focus!'}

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
    const distractions = session.distractions || [];
    const focusedVisits = visits.filter((v: any) => v.is_focused).length;
    
    // Use pre-calculated score if available for consistency
    const focusScore = preCalculatedScore ?? (() => {
      if (visits.length === 0) return 100;
      if (distractions.length === 0) return 95;
      const baseScore = Math.round((focusedVisits / visits.length) * 100);
      return Math.max(baseScore - (distractions.length * 3), 20);
    })();

    const duration = this.calculateDuration(session.startedAt || session.started_at, session.endedAt || session.ended_at);
    const focusPercent = visits.length > 0 ? Math.round((focusedVisits / visits.length) * 100) : 100;

    let summary: string;
    if (focusScore >= 90) {
      summary = `Outstanding focus! You dedicated ${duration} to "${session.goal}" with ${focusPercent}% of your browsing on-task. ${visits.length} pages visited productively.`;
    } else if (focusScore >= 75) {
      summary = `Great session on "${session.goal}"! ${duration} of focused work with ${focusedVisits} productive page visits. ${distractions.length > 0 ? `Only ${distractions.length} distraction${distractions.length > 1 ? 's' : ''} blocked.` : 'No distractions!'}`;
    } else if (focusScore >= 60) {
      summary = `Solid effort on "${session.goal}". You worked for ${duration}, with ${focusPercent}% on-task browsing. ${distractions.length} distractions were blocked - try shorter focus blocks next time.`;
    } else {
      summary = `Session completed for "${session.goal}" (${duration}). Focus was challenging with ${distractions.length} distractions. Consider a quieter environment or blocking known distracting sites.`;
    }

    const keyInsights: string[] = [];
    if (focusedVisits > 0) {
      const topDomains = this.extractTopDomains(visits.filter((v: any) => v.is_focused)).slice(0, 2);
      if (topDomains.length > 0) {
        keyInsights.push(`Most productive sites: ${topDomains.join(', ')}`);
      }
      keyInsights.push(`${focusedVisits}/${visits.length} page visits were on-task (${focusPercent}%)`);
    }
    if (distractions.length === 0) {
      keyInsights.push('🎯 Perfect focus - zero distractions blocked!');
    } else if (distractions.length <= 2) {
      keyInsights.push(`Excellent self-control - only ${distractions.length} distraction${distractions.length > 1 ? 's' : ''} blocked`);
    } else {
      keyInsights.push(`${distractions.length} distractions were automatically blocked`);
    }

    const improvements: string[] = [];
    if (distractions.length > 3) {
      improvements.push('Try the Pomodoro technique: 25 min focus, 5 min break');
    }
    if (distractions.length > 0) {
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
    sessionGoal: string
  ): Promise<{ isOffTopic: boolean; warning: string; allowResults: boolean }> {
    const queryLower = searchQuery.toLowerCase().trim();
    
    // Check if this search query was previously dismissed
    if (this.isSearchQueryDismissed(searchQuery)) {
      console.log(`[Lockin AI] Query "${searchQuery}" was previously dismissed`);
      return { isOffTopic: false, warning: '', allowResults: true };
    }
    
    // Flag very short/random queries as potentially off-topic
    if (queryLower.length <= 3) {
      // Short queries like "hi", "yo", "pig" are likely off-topic unless they match the goal
      const goalLower = sessionGoal.toLowerCase();
      if (!goalLower.includes(queryLower)) {
        console.log(`[Lockin AI] Short query "${searchQuery}" flagged as potentially off-topic`);
        return {
          isOffTopic: true,
          warning: `Short/random search "${searchQuery}" - stay focused on: ${sessionGoal}`,
          allowResults: true,
        };
      }
    }

    // Flag obvious gibberish
    const gibberish = ['asdf', 'qwerty', 'aaa', 'bbb', 'xxx', 'zzz', 'jjj', 'test', 'testing'];
    if (gibberish.includes(queryLower)) {
      return {
        isOffTopic: true,
        warning: `Random search - focus on: ${sessionGoal}`,
        allowResults: true,
      };
    }

    // Without AI, use smart heuristics
    if (!this.openai) {
      console.log(`[Lockin AI] No OpenAI configured, using heuristics for "${searchQuery}"`);
      return this.heuristicSearchAnalysis(searchQuery, sessionGoal);
    }
    
    console.log(`[Lockin AI] Calling OpenAI to analyze "${searchQuery}" against goal "${sessionGoal}"`)

    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: `You are a focus assistant. Analyze if a search query is RELEVANT to the user's work goal.

USER'S GOAL: "${sessionGoal}"
SEARCH QUERY: "${searchQuery}"

ANALYSIS APPROACH:
1. What is the user trying to accomplish with their goal?
2. Could this search reasonably help with that goal?
3. Is there a logical connection, even indirect?

✅ MARK AS RELATED if:
- Search is about the same topic/field as the goal
- Search is for tools/resources that help the goal (ChatGPT, calculators, references)
- Search is for background knowledge related to the goal
- Search could reasonably be part of research for the goal

❌ MARK AS UNRELATED if:
- Search is clearly entertainment (movies, games, memes, funny videos)
- Search is completely different topic with NO connection
- Search is social media browsing (not research)
- Search is shopping/food unrelated to goal
- Search is procrastination (celebrity gossip, sports scores when not sports-related goal)

EXAMPLES for goal "political science research":
- "chatgpt" → RELATED (AI tool for research)
- "democracy definition" → RELATED (political science topic)
- "US elections" → RELATED (political topic)
- "pig" → UNRELATED (no connection to political science)
- "hi" → UNRELATED (random/social)
- "funny cat videos" → UNRELATED (entertainment)
- "wikipedia" → RELATED (research tool)

EXAMPLES for goal "math homework":
- "calculator" → RELATED
- "quadratic formula" → RELATED  
- "pig facts" → UNRELATED
- "netflix" → UNRELATED

Be fair but firm. If there's a reasonable connection, allow it. If it's clearly off-topic, flag it.

Respond with JSON:
{"related": true/false, "reason": "one sentence explanation"}`
          },
          { role: 'user', content: `Is "${searchQuery}" related to the goal "${sessionGoal}"?` }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.2,
        max_tokens: 100,
      });

      const result = JSON.parse(response.choices[0].message.content || '{}');
      
      // If AI says related, allow it
      if (result.related === true) {
        return { isOffTopic: false, warning: '', allowResults: true };
      }
      
      // Only flag if AI explicitly said unrelated
      return {
        isOffTopic: result.related === false,
        warning: result.reason || `Consider focusing on: ${sessionGoal}`,
        allowResults: true, // Always allow results to load
      };
    } catch (error) {
      // On error, use heuristics
      console.log(`[Lockin AI] OpenAI error, using heuristics:`, error);
      return this.heuristicSearchAnalysis(searchQuery, sessionGoal);
    }
  }

  // Heuristic analysis when AI is unavailable
  private heuristicSearchAnalysis(
    searchQuery: string,
    sessionGoal: string
  ): { isOffTopic: boolean; warning: string; allowResults: boolean } {
    const queryLower = searchQuery.toLowerCase();
    const goalLower = sessionGoal.toLowerCase();
    
    // Extract goal keywords
    const goalWords = goalLower.split(/\s+/).filter(w => w.length > 3);
    
    // Check if query contains any goal words
    const hasGoalWord = goalWords.some(word => queryLower.includes(word));
    if (hasGoalWord) {
      return { isOffTopic: false, warning: '', allowResults: true };
    }
    
    // Check for obvious distractions
    const distractionPatterns = [
      /\b(netflix|hulu|disney|streaming)\b/i,
      /\b(tiktok|instagram|snapchat)\b/i,
      /\b(fortnite|minecraft|gaming|game)\b/i,
      /\b(funny|meme|lol|lmao)\b/i,
      /\b(celebrity|kardashian|gossip)\b/i,
      /\b(watch online|free movies)\b/i,
    ];
    
    const isDistraction = distractionPatterns.some(p => p.test(queryLower));
    if (isDistraction) {
      return {
        isOffTopic: true,
        warning: `"${searchQuery}" seems unrelated to: ${sessionGoal}`,
        allowResults: true,
      };
    }
    
    // Check for productivity tools (always allowed)
    const productivePatterns = [
      /\b(chatgpt|claude|ai|gpt)\b/i,
      /\b(calculator|converter|translator)\b/i,
      /\b(how to|tutorial|guide|learn)\b/i,
      /\b(definition|meaning|what is)\b/i,
      /\b(wikipedia|research|study)\b/i,
    ];
    
    const isProductive = productivePatterns.some(p => p.test(queryLower));
    if (isProductive) {
      return { isOffTopic: false, warning: '', allowResults: true };
    }
    
    // For other queries, flag as potentially off-topic
    return {
      isOffTopic: true,
      warning: `"${searchQuery}" may not be related to: ${sessionGoal}`,
      allowResults: true,
    };
  }

  // Analyze multiple search results at once for filtering
  async analyzeSearchResults(
    results: { url: string; title: string; snippet: string; type?: string }[],
    sessionGoal: string,
    _sessionContext: string
  ): Promise<{ url: string; isDistraction: boolean; reason: string }[]> {
    if (!this.openai || results.length === 0) {
      // Without AI, only block OBVIOUS entertainment domains
      return results.map(r => ({
        url: r.url,
        isDistraction: this.isObviousDistraction(r.url),
        reason: this.isObviousDistraction(r.url) ? 'Entertainment site' : '',
      }));
    }

    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: `SEARCH RESULT FILTER - Intelligent, balanced filtering.

User's goal: "${sessionGoal}"

Analyze each search result and determine if it's RELEVANT or a DISTRACTION.

✅ ALLOW (isDistraction: false):
- Results directly about the goal topic
- Educational/informational content related to goal
- Tools that help with the goal (ChatGPT, calculators, references)
- Wikipedia, .edu, .gov sites
- News/articles about the goal topic
- Q&A sites with relevant answers
- YouTube videos if educational/tutorial related to goal

❌ BLOCK (isDistraction: true):
- Pure entertainment streaming (Netflix, Hulu, Disney+)
- Gaming content (Twitch, game reviews, gaming forums)
- Social media feeds (not informational)
- Meme/joke sites
- Results completely unrelated to the goal
- Celebrity gossip, tabloids
- Shopping (unless goal involves shopping)

ANALYSIS APPROACH:
1. Read the title and snippet
2. Ask: "Would someone working on '${sessionGoal}' benefit from this?"
3. If yes → isDistraction: false
4. If clearly entertainment/unrelated → isDistraction: true
5. If uncertain → lean toward allowing (isDistraction: false)

Return JSON:
{
  "results": [
    { "index": 0, "isDistraction": boolean, "reason": "brief reason if blocked" },
    ...
  ]
}`
          },
          {
            role: 'user',
            content: results.map((r, i) => 
              `[${i}] ${r.type ? `(${r.type}) ` : ''}${r.title}\nURL: ${r.url}\n${r.snippet}`
            ).join('\n\n')
          }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.2,
        max_tokens: 800,
      });

      const aiResults = JSON.parse(response.choices[0].message.content || '{}');
      const analyzed = aiResults.results || [];

      return results.map((r, i) => {
        const analysis = analyzed.find((a: any) => a.index === i);
        return {
          url: r.url,
          isDistraction: analysis?.isDistraction || false,
          reason: analysis?.reason || '',
        };
      });
    } catch (error) {
      console.error('Search analysis error:', error);
      return results.map(r => ({
        url: r.url,
        isDistraction: this.isObviousDistraction(r.url),
        reason: this.isObviousDistraction(r.url) ? 'Entertainment site' : '',
      }));
    }
  }

  // Flag obvious entertainment sites - balanced approach
  private isObviousDistraction(url: string): boolean {
    const lowerUrl = url.toLowerCase();
    // Block pure entertainment with no educational value
    const pureEntertainment = [
      // Streaming services
      'netflix.com', 'hulu.com', 'disneyplus.com', 'hbomax.com', 'max.com',
      'peacocktv.com', 'paramountplus.com', 'crunchyroll.com',
      // Live streaming entertainment
      'twitch.tv',
      // Short-form entertainment
      'tiktok.com',
      // Meme sites
      '9gag.com', 'ifunny.co', 'funnyjunk.com',
      // Gaming stores/sites
      'store.steampowered.com', 'epicgames.com/store',
    ];
    return pureEntertainment.some(d => lowerUrl.includes(d));
  }
  // NOTE: YouTube, Reddit, Quora are allowed as they can be educational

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
  async chat(
    messages: Array<{ role: 'user' | 'system' | 'assistant'; content: string }>,
    temperature: number = 0.3
  ): Promise<string> {
    if (!this.openai) {
      return '';
    }

    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: messages as any,
        temperature,
        max_tokens: 500,
      });

      return response.choices[0]?.message?.content?.trim() || '';
    } catch (error) {
      console.error('AI chat error:', error);
      return '';
    }
  }
}
