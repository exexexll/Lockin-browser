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
  // Authentication
  /\/login/i, /\/signin/i, /\/sign-in/i, /\/auth/i, /\/oauth/i,
  /\/account/i, /\/register/i, /\/signup/i, /\/password/i,
  /accounts\.google\.com/i, /login\.microsoftonline\.com/i,
  // Productivity
  /docs\.google\.com/i, /drive\.google\.com/i, /mail\.google\.com/i,
  /outlook\.(live|office)\.com/i, /calendar\.google\.com/i,
  /notion\.so/i, /figma\.com/i, /canva\.com/i,
  /slack\.com/i, /teams\.microsoft\.com/i, /zoom\.us/i,
  // Development
  /github\.com/i, /gitlab\.com/i, /bitbucket\.org/i,
  /stackoverflow\.com/i, /stackexchange\.com/i,
  /developer\./i, /docs\./i, /api\./i,
  /mdn/i, /w3schools/i, /freecodecamp/i,
  // Education
  /\.edu\//i, /coursera\.com/i, /udemy\.com/i, /edx\.org/i,
  /khanacademy\.org/i, /brilliant\.org/i,
];

export class ContentFilterService {
  private sessionContext: SessionContext | null = null;

  setSessionContext(context: SessionContext | null): void {
    this.sessionContext = context;
  }

  /**
   * Layer 1: URL Pre-Navigation Check
   * Runs BEFORE the page loads
   */
  checkUrlPreNavigation(url: string): FilterResult {
    const lowerUrl = url.toLowerCase();
    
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

    // Check always blocked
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
  generateSearchFilterScript(distractingDomains: string[]): string {
    return `
(function() {
  'use strict';
  
  const BLOCKED_DOMAINS = ${JSON.stringify(distractingDomains)};
  const BLOCKED_KEYWORDS = ${JSON.stringify(this.sessionContext?.keywords || [])};
  const STYLE_ID = 'lockin-search-filter-styles';
  const host = window.location.hostname.toLowerCase();
  
  // Inject styles
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = \`
      .lockin-hidden-result {
        position: relative !important;
        opacity: 0.06 !important;
        filter: blur(8px) grayscale(100%) !important;
        transform: scale(0.98) !important;
        transition: all 0.3s ease !important;
        pointer-events: none !important;
        user-select: none !important;
        max-height: 60px !important;
        overflow: hidden !important;
      }
      
      .lockin-hidden-result::before {
        content: '';
        position: absolute;
        inset: 0;
        background: rgba(0, 0, 0, 0.6);
        z-index: 10;
        pointer-events: none;
      }
      
      .lockin-hidden-result::after {
        content: '🔒 Off-topic';
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);
        color: white;
        padding: 6px 14px;
        border-radius: 16px;
        font-size: 11px;
        font-weight: 600;
        z-index: 20;
        white-space: nowrap;
        box-shadow: 0 4px 12px rgba(99, 102, 241, 0.4);
        pointer-events: none;
      }
      
      .lockin-hidden-result:hover {
        opacity: 0.25 !important;
        filter: blur(3px) grayscale(60%) !important;
        max-height: none !important;
      }
      
      /* Sponsored/Ad specific - more aggressive hide */
      .lockin-hidden-sponsored {
        display: none !important;
      }
      
      /* Product grid items */
      .lockin-hidden-product {
        opacity: 0.08 !important;
        filter: blur(6px) grayscale(100%) !important;
      }
      
      .lockin-filter-banner {
        position: fixed;
        bottom: 20px;
        right: 20px;
        background: linear-gradient(135deg, #1e1e2e 0%, #2d2d3d 100%);
        border: 1px solid rgba(99, 102, 241, 0.3);
        border-radius: 12px;
        padding: 12px 16px;
        display: flex;
        align-items: center;
        gap: 10px;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        font-size: 13px;
        color: #e2e8f0;
        box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
        z-index: 10000;
        animation: lockinSlideIn 0.3s ease;
      }
      
      @keyframes lockinSlideIn {
        from { transform: translateY(20px); opacity: 0; }
        to { transform: translateY(0); opacity: 1; }
      }
      
      .lockin-filter-banner-icon {
        width: 24px;
        height: 24px;
        background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);
        border-radius: 6px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      
      .lockin-filter-details {
        font-size: 10px;
        color: rgba(255,255,255,0.5);
        margin-top: 2px;
      }
    \`;
    document.head.appendChild(style);
  }
  
  let stats = { organic: 0, sponsored: 0, products: 0, videos: 0, other: 0 };
  
  function shouldHide(text, href) {
    const lowerText = (text || '').toLowerCase();
    const lowerHref = (href || '').toLowerCase();
    
    // Check blocked domains
    if (BLOCKED_DOMAINS.some(domain => lowerHref.includes(domain.toLowerCase()))) {
      return true;
    }
    
    // Check if UNRELATED to session keywords (if no keywords match, might be off-topic)
    // But don't block if text is empty
    if (BLOCKED_KEYWORDS.length > 0 && text && text.length > 10) {
      const hasKeyword = BLOCKED_KEYWORDS.some(kw => lowerText.includes(kw.toLowerCase()));
      // Only consider blocking if clearly entertainment-related
      const entertainmentKeywords = ['game', 'gaming', 'movie', 'film', 'music', 'song', 'celebrity', 
        'gossip', 'meme', 'funny', 'viral', 'tiktok', 'instagram', 'snapchat', 'dating'];
      const isEntertainment = entertainmentKeywords.some(ek => lowerText.includes(ek));
      if (!hasKeyword && isEntertainment) {
        return true;
      }
    }
    
    return false;
  }
  
  // Get search engine specific selectors
  function getSelectors() {
    // Google
    if (host.includes('google.')) {
      return {
        ads: '[data-text-ad], .commercial-unit-desktop-top, .ads-ad, .uEierd',
        products: '.sh-dgr__grid-result, .commercial-unit-desktop-rhs .pla-unit, [data-docid], .sh-pr__product-results-grid .sh-dgr__content',
        peopleAlsoAsk: '[data-sgrd], .related-question-pair, [jsname="yEVEwb"]',
        organic: '#search .g, #rso > div > div.g, div.MjjYud, [data-sokoban-container]',
        videos: '[data-vid], .RzdJxc, .mC5x3c',
        related: '.k8XOCe, [data-attrid*="things_to_know"], .AJLUJb a'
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
        related: '.b_rs a, .b_rrsr a'
      };
    }
    // DuckDuckGo
    if (host.includes('duckduckgo.com')) {
      return {
        ads: '.badge--ad, .result--ad',
        products: '.product-sponsored',
        peopleAlsoAsk: '.related-searches',
        organic: 'article[data-testid="result"], .result, .nrn-react-div',
        videos: '.module--carousel',
        related: '.related-searches__item'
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
    // Ecosia
    if (host.includes('ecosia.org')) {
      return {
        ads: '.ad-result, .result--ad',
        products: '',
        peopleAlsoAsk: '',
        organic: '.result, .web-result, article.result__body',
        videos: '.video-result',
        related: '.related-searches a'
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
  
  // Async filter from top to bottom
  async function filterResultsAsync() {
    stats = { organic: 0, sponsored: 0, products: 0, videos: 0, other: 0 };
    
    // 1. SPONSORED ADS (highest priority - filter first)
    if (selectors.ads) {
      document.querySelectorAll(selectors.ads).forEach(el => {
      if (el.classList.contains('lockin-processed')) return;
      el.classList.add('lockin-processed');
      
      const link = el.querySelector('a[href]');
      const text = el.innerText || '';
      if (shouldHide(text, link?.href)) {
        el.classList.add('lockin-hidden-sponsored');
        stats.sponsored++;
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
      if (shouldHide(text, link?.href)) {
        el.classList.add('lockin-hidden-product');
        stats.products++;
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
      if (shouldHide(question, '')) {
        el.classList.add('lockin-hidden-result');
        stats.other++;
      }
    });
    }
    
    await new Promise(r => setTimeout(r, 10));
    
    // 4. ORGANIC RESULTS (process from top to bottom)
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
      
        if (shouldHide(text, href)) {
        result.classList.add('lockin-hidden-result');
        stats.organic++;
      }
      
      // Yield every 5 results
      if (i % 5 === 0) await new Promise(r => setTimeout(r, 5));
      }
    }
    
    await new Promise(r => setTimeout(r, 10));
    
    // 5. VIDEO RESULTS
    if (selectors.videos) {
      document.querySelectorAll(selectors.videos).forEach(el => {
      if (el.classList.contains('lockin-processed')) return;
      el.classList.add('lockin-processed');
      
      const link = el.querySelector('a[href]');
        const title = el.querySelector('[role="heading"], h3, h4, .title')?.innerText || el.innerText || '';
      if (shouldHide(title, link?.href)) {
        el.classList.add('lockin-hidden-result');
        stats.videos++;
      }
    });
    }
    
    // 6. RELATED SEARCHES / THINGS TO KNOW
    if (selectors.related) {
      document.querySelectorAll(selectors.related).forEach(el => {
      if (el.classList.contains('lockin-processed')) return;
      el.classList.add('lockin-processed');
      
      const text = el.innerText || '';
      if (shouldHide(text, '')) {
        el.classList.add('lockin-hidden-result');
        stats.other++;
      }
    });
    }
    
    updateBanner();
  }
  
  function updateBanner() {
    const total = stats.organic + stats.sponsored + stats.products + stats.videos + stats.other;
    let banner = document.getElementById('lockin-filter-banner');
    
    if (total > 0) {
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'lockin-filter-banner';
        banner.className = 'lockin-filter-banner';
        document.body.appendChild(banner);
      }
      
      let details = [];
      if (stats.organic > 0) details.push(stats.organic + ' results');
      if (stats.sponsored > 0) details.push(stats.sponsored + ' ads');
      if (stats.products > 0) details.push(stats.products + ' products');
      if (stats.videos > 0) details.push(stats.videos + ' videos');
      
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
  
  // Watch for dynamic content
  let filterTimeout;
  const observer = new MutationObserver(() => {
    clearTimeout(filterTimeout);
    filterTimeout = setTimeout(filterResultsAsync, 150);
  });
  
  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
  
  // Re-run on scroll (for infinite scroll)
  let scrollTimeout;
  window.addEventListener('scroll', () => {
    clearTimeout(scrollTimeout);
    scrollTimeout = setTimeout(filterResultsAsync, 200);
  });
  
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
  
  // Helper to add result
  function addResult(url, title, snippet, type, priority) {
    if (!url || (!url.startsWith('http') && !url.startsWith('/'))) return;
    // Avoid duplicates
    if (results.some(r => r.url === url)) return;
    results.push({ url, title: (title || '').trim(), snippet: (snippet || '').trim(), type, priority });
  }
  
  // ===== GOOGLE SEARCH =====
  if (host.includes('google.')) {
    // Sponsored/Ad results
  document.querySelectorAll('[data-text-ad], .commercial-unit-desktop-top, .ads-ad, [data-hveid] .uEierd').forEach((el, i) => {
    const link = el.querySelector('a[href]');
    const title = el.querySelector('[role="heading"], h3, .CCgQ5');
      if (link && title) addResult(link.href, title.innerText, 'Sponsored result', 'sponsored', 1);
  });
  
    // Shopping/Product results
  document.querySelectorAll('.sh-dgr__grid-result, .commercial-unit-desktop-rhs .pla-unit, [data-docid], .sh-pr__product-results-grid .sh-dgr__content').forEach((el, i) => {
    const link = el.querySelector('a[href]');
    const title = el.querySelector('.sh-dgr__content h3, .pla-unit-title, [role="heading"]');
    const price = el.querySelector('.sh-dgr__content .a8Pemb, .pla-unit-price');
      if (link && title) addResult(link.href, title.innerText, 'Product: ' + (price?.innerText || ''), 'product', 2);
  });
  
    // "People also ask"
  document.querySelectorAll('[data-sgrd], .related-question-pair, [jsname="yEVEwb"]').forEach((el, i) => {
    const question = el.querySelector('[role="button"], .iDjcJe, [data-q]');
    const link = el.querySelector('a[href]');
      if (question) addResult(link?.href || 'people-ask-' + i, question.innerText || question.getAttribute('data-q') || '', 'People also ask', 'people_ask', 3);
  });
  
    // Organic results
  document.querySelectorAll('#search .g, #rso > div > div.g, .MjjYud > div > div.g, [data-sokoban-container]').forEach((el, i) => {
    const link = el.querySelector('a[href]');
    const title = el.querySelector('h3');
    const snippet = el.querySelector('.VwiC3b, [data-content-feature], .IsZvec, .lEBKkf');
    if (link && title) {
      const href = link.getAttribute('href') || '';
        if (href.startsWith('http')) addResult(href, title.innerText, snippet?.innerText?.substring(0, 200) || '', 'organic', 5 + i);
    }
  });
  
    // Video results
  document.querySelectorAll('[data-vid], .RzdJxc, .mC5x3c').forEach((el, i) => {
    const link = el.querySelector('a[href]');
    const title = el.querySelector('[role="heading"], .fc9yUc, h3');
      if (link && title) addResult(link.href, title.innerText, 'Video result', 'video', 50 + i);
  });
  
    // Related searches
    document.querySelectorAll('.k8XOCe, .AJLUJb a, [data-ved] .s75CSd, .b2Rnsc a').forEach((el, i) => {
      const text = el.innerText || el.textContent;
      if (text && text.length > 2) addResult('related-search-' + i, text, 'Related search', 'related_search', 70 + i);
    });
  }
  
  // ===== BING SEARCH =====
  if (host.includes('bing.com')) {
    // Bing ads
    document.querySelectorAll('.b_ad li, .sb_add').forEach((el, i) => {
      const link = el.querySelector('a[href]');
      const title = el.querySelector('h2, .tilk');
      if (link && title) addResult(link.href, title.innerText, 'Bing Ad', 'sponsored', 1);
    });
    
    // Bing organic results
    document.querySelectorAll('li.b_algo, .b_algo').forEach((el, i) => {
    const link = el.querySelector('a[href]');
      const title = el.querySelector('h2, h3');
      const snippet = el.querySelector('.b_caption p, .b_algoSlug');
      if (link && title) addResult(link.href, title.innerText, snippet?.innerText?.substring(0, 200) || '', 'organic', 5 + i);
  });
  
    // Bing related searches
    document.querySelectorAll('.b_rs a, .b_rrsr a').forEach((el, i) => {
      if (el.innerText) addResult('bing-related-' + i, el.innerText, 'Related search', 'related_search', 70 + i);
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
    // Ecosia organic results
    document.querySelectorAll('.result, .web-result, article.result__body').forEach((el, i) => {
      const link = el.querySelector('a[href]');
      const title = el.querySelector('.result-title, h2, .result__title');
      const snippet = el.querySelector('.result-snippet, .result__snippet');
      if (link && title) addResult(link.href, title.innerText, snippet?.innerText?.substring(0, 200) || '', 'organic', 5 + i);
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
    
    return blocked;
  }

  /**
   * Check if URL is a search engine
   * Supports all major search engines worldwide
   */
  isSearchEngine(url: string): boolean {
    const searchEnginePatterns = [
      // Major Western search engines
      /google\.[a-z.]+\/(search|webhp)/i,
      /bing\.com\/search/i,
      /duckduckgo\.com/i,
      /search\.yahoo\.com/i,
      /search\.brave\.com/i,
      /ecosia\.org\/search/i,
      /startpage\.com\/(sp\/search|do\/search|search)/i,
      /qwant\.com/i,
      // AI-powered search
      /perplexity\.ai/i,
      /you\.com\/search/i,
      /kagi\.com\/search/i,
      // International search engines
      /yandex\.[a-z]+\/(search|yandsearch)/i,
      /baidu\.com\/s/i,
      /naver\.com\/search/i,
      /sogou\.com\/web/i,
      // Privacy-focused search
      /mojeek\.com\/search/i,
      /swisscows\.com\/web/i,
      /searx\./i, /searxng\./i,
      /neeva\.com\/search/i,
      /metager\.org\/meta/i,
    ];
    return searchEnginePatterns.some(pattern => pattern.test(url));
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
   */
  generateDistrationHiderScript(domain: string): string {
    if (!this.sessionContext) return '';
    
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

