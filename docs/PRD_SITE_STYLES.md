# PRD: Site Styles (Simplified Website Customization)

**Version:** 1.0  
**Date:** January 2026  
**Status:** Planning  
**Codename:** Site Styles  

---

## Executive Summary

Site Styles is a simplified website customization feature inspired by Arc Boosts but designed with a "one-click" philosophy. Instead of overwhelming users with options, Site Styles provides **instant presets** that solve common problems, with progressive disclosure for users who want more control.

**Core Philosophy:** *"Make the common easy, and the complex possible."*

---

## Problem Statement

### User Pain Points
1. **Websites are hard to read** - Small fonts, poor contrast, bright backgrounds at night
2. **Distracting elements** - Sidebars, ads, "trending" sections, cookie banners
3. **Inconsistent dark modes** - Many sites don't have them, or they're poorly implemented
4. **Existing solutions are too complex** - Arc Boosts requires understanding CSS, most users won't use 80% of features

### Why Arc Boosts Falls Short
| Issue | Arc Boosts | Our Solution |
|-------|-----------|--------------|
| Learning curve | Steep - tabs, sliders, code editors | Zero - one-click presets |
| Time to customize | 2-5 minutes | 2 seconds |
| Remembering settings | Must manually configure each site | Smart defaults + preset library |
| Sharing | Complex export/import | One-click share links |

---

## User Stories

### Tier 1: Instant Value (80% of users)
```
US-1: As a user, I want to turn on "Focus Mode" with one click
      to remove all distracting elements from a news site.

US-2: As a user, I want to enable dark mode on any website
      even if the site doesn't support it.

US-3: As a user, I want to increase font size on sites with tiny text
      without zooming the entire page.

US-4: As a user, I want to hide specific annoying elements
      by simply clicking on them.
```

### Tier 2: Customization (15% of users)
```
US-5: As a user, I want to save my custom style for a website
      so it applies automatically every time.

US-6: As a user, I want to use someone else's style
      by pasting a share link.

US-7: As a user, I want to tweak colors to match my preference
      without writing CSS.
```

### Tier 3: Power Users (5% of users)
```
US-8: As a developer, I want to write custom CSS/JS
      for complete control over a site's appearance.

US-9: As a power user, I want to create multiple styles per site
      and switch between them.
```

---

## Feature Design

### 1. Quick Actions Bar (Always Visible)

When user clicks the Site Styles icon (🎨) in the URL bar, a compact popover appears:

```
┌─────────────────────────────────────────┐
│  Site Styles for google.com       [×]   │
├─────────────────────────────────────────┤
│                                         │
│  ⚡ QUICK STYLES                        │
│  ┌─────┐ ┌─────┐ ┌─────┐ ┌─────┐      │
│  │ 🌙  │ │ 📖  │ │ 🎯  │ │ 🔇  │      │
│  │Dark │ │Read │ │Focus│ │Quiet│      │
│  └─────┘ └─────┘ └─────┘ └─────┘      │
│                                         │
│  👆 ZAP MODE                    [OFF]   │
│  Click any element to hide it           │
│                                         │
│  ─────────────────────────────────      │
│  📏 Text Size      [  ────●───  ]      │
│                                         │
│  🎨 Custom Style...              [▶]   │
│  📥 Import Style...              [▶]   │
└─────────────────────────────────────────┘
```

### 2. Quick Styles (One-Click Presets)

| Style | Icon | What it Does |
|-------|------|--------------|
| **Dark** | 🌙 | Inverts colors + adjusts images to not invert. Works on ANY site. |
| **Read** | 📖 | Increases font size, improves line spacing, removes clutter for reading |
| **Focus** | 🎯 | Hides sidebars, recommendations, comments, social buttons |
| **Quiet** | 🔇 | Blocks autoplaying media, hides video thumbnails, removes animations |

**How Quick Styles Work:**
- **Toggle on/off** with one click
- **Stack-able** - Dark + Focus can be used together
- **Remembers per-site** - If you turn on Dark for twitter.com, it stays on
- **Smart defaults** - Sites known to have issues get recommended styles

### 3. Zap Mode (Click to Hide)

```
┌─────────────────────────────────────────────────────────────────────┐
│  ZAP MODE ACTIVE                                    [Done] [Undo]   │
│  Click on any element to hide it. Changes are saved automatically.  │
└─────────────────────────────────────────────────────────────────────┘
```

**How Zap Mode Works:**
1. User clicks "Zap Mode" toggle
2. A floating bar appears at top
3. As user hovers elements, they highlight in red
4. Click = element hidden instantly
5. All zapped elements saved automatically for this domain
6. "Undo" brings back the last hidden element
7. "Done" exits zap mode

**Visual Feedback:**
```
┌──────────────────────────────────────┐
│  Hovering element (red outline)      │
│  ┌────────────────────────────────┐  │
│  │                                │  │
│  │  🔴 TRENDING SECTION          │  │
│  │      Click to hide            │  │
│  │                                │  │
│  └────────────────────────────────┘  │
└──────────────────────────────────────┘
```

### 4. Custom Style Editor (Progressive Disclosure)

Only shown when user clicks "Custom Style...":

```
┌─────────────────────────────────────────────────────────────────┐
│  Custom Style for reddit.com                           [×]      │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  BASICS                                                         │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │  Background    [■■■■■□□□□□] ──────● Light ────────Dark │   │
│  │  Text          [■■■■■■■□□□] ──────────● Auto contrast  │   │
│  │  Links         [  #3B82F6  ] [Pick Color]              │   │
│  │  Font Size     [  ───●────  ] 100%                     │   │
│  │  Line Spacing  [  ────●───  ] 1.6                      │   │
│  └─────────────────────────────────────────────────────────┘   │
│                                                                 │
│  HIDDEN ELEMENTS (3)                              [Edit List]   │
│  • div.sidebar-trending • .promoted-post • #cookie-banner       │
│                                                                 │
│  ▼ ADVANCED (CSS/JS)                                           │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │  /* Custom CSS */                                       │   │
│  │  body { font-family: 'Inter', sans-serif; }            │   │
│  │                                                         │   │
│  └─────────────────────────────────────────────────────────┘   │
│                                                                 │
│  [Save] [Reset] [Share Style...] [Delete]                      │
└─────────────────────────────────────────────────────────────────┘
```

### 5. Style Sharing (Simplified)

**Sharing a Style:**
```
┌─────────────────────────────────────────┐
│  Share Your Style                       │
├─────────────────────────────────────────┤
│                                         │
│  Style: "Clean Reddit"                  │
│  For: reddit.com                        │
│                                         │
│  Share Link:                            │
│  ┌─────────────────────────────────┐   │
│  │ lockin://style/abc123def456    │   │
│  └─────────────────────────────────┘   │
│  [Copy Link]                            │
│                                         │
│  Or share to:                           │
│  [🐦 Twitter] [📋 Clipboard]            │
│                                         │
└─────────────────────────────────────────┘
```

**Importing a Style:**
- Paste any `lockin://style/...` URL into the URL bar
- Popup asks: "Apply 'Clean Reddit' style to reddit.com?" [Yes] [No]
- Style is added to user's collection

### 6. Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Cmd/Ctrl + Shift + S` | Open Site Styles for current site |
| `Cmd/Ctrl + Shift + D` | Toggle Dark mode for current site |
| `Cmd/Ctrl + Shift + Z` | Toggle Zap mode |
| `Escape` | Exit Zap mode / Close popover |

---

## Data Model

```typescript
interface SiteStyle {
  id: string;
  name: string;
  
  // URL matching
  domain: string;              // e.g., "reddit.com"
  pathPattern?: string;        // e.g., "/r/*" (optional)
  
  // Quick styles enabled
  quickStyles: {
    dark: boolean;
    read: boolean;
    focus: boolean;
    quiet: boolean;
  };
  
  // Custom settings
  custom: {
    backgroundColor?: string;  // Hex color or null
    textColor?: string;
    linkColor?: string;
    fontScale: number;         // 0.5 - 2.0
    lineHeight: number;        // 1.0 - 2.5
  };
  
  // Zapped elements (CSS selectors)
  hiddenElements: string[];
  
  // Advanced
  customCSS?: string;
  customJS?: string;
  
  // Metadata
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
  shareId?: string;            // For sharing
  source: 'user' | 'shared' | 'preset';
}

interface QuickStylePreset {
  id: 'dark' | 'read' | 'focus' | 'quiet';
  name: string;
  icon: string;
  description: string;
  css: string;
  // Platform-specific overrides
  platformOverrides: {
    [domain: string]: string;  // Custom CSS per platform
  };
}
```

---

## Implementation Phases

### Phase 1: Core Foundation (3 days)
- [ ] Site Styles service (main process)
- [ ] Database schema for styles
- [ ] CSS injection system (use existing `insertCSS`)
- [ ] URL bar icon + popover UI shell

### Phase 2: Quick Styles (2 days)
- [ ] Dark mode preset (with image inversion fix)
- [ ] Read mode preset
- [ ] Focus mode preset (platform-specific selectors for hiding)
- [ ] Quiet mode preset
- [ ] Toggle persistence per-domain

### Phase 3: Zap Mode (2 days)
- [ ] Element highlighting on hover
- [ ] Click-to-hide functionality
- [ ] Selector generation from clicked element
- [ ] Undo stack
- [ ] Persistence to database

### Phase 4: Custom Editor (2 days)
- [ ] Visual controls (colors, fonts, spacing)
- [ ] Hidden elements list management
- [ ] CSS editor (basic Monaco or textarea)
- [ ] Live preview

### Phase 5: Sharing (1 day)
- [ ] Share ID generation
- [ ] Share link format (`lockin://style/...`)
- [ ] Import handler
- [ ] Style preview before applying

**Total: ~10 days**

---

## UI/UX Principles

### 1. Progressive Disclosure
```
Click icon → See 4 quick buttons (90% of users stop here)
           → Click "Custom" for more options
           → Click "Advanced" for CSS editor
```

### 2. Instant Feedback
- Every toggle shows immediate change
- No "Apply" button for quick styles - they just work
- Zap mode hides elements in real-time

### 3. Non-Destructive
- Everything can be undone
- Reset button restores defaults
- Styles can be disabled without deleting

### 4. Smart Defaults
```
// Example: Twitter dark mode doesn't need manual config
const KNOWN_SITES = {
  'twitter.com': {
    recommendedStyles: ['dark', 'focus'],
    preZappedElements: ['.promoted-tweet', '.who-to-follow']
  },
  'reddit.com': {
    recommendedStyles: ['focus'],
    preZappedElements: ['.promotedlink', '.premium-banner']
  }
};
```

### 5. Invisible When Not Needed
- No UI unless user explicitly opens it
- Styles apply silently in the background
- Only show icon badge when style is active

---

## Quick Style Implementations

### Dark Mode
```css
/* Base dark inversion */
html {
  filter: invert(1) hue-rotate(180deg);
  background: #1a1a1a;
}

/* Don't invert images and videos */
img, video, picture, canvas, svg,
[style*="background-image"] {
  filter: invert(1) hue-rotate(180deg);
}

/* Fix common issues */
iframe { filter: none; }
```

### Read Mode
```css
/* Improved typography */
body {
  max-width: 720px;
  margin: 0 auto;
  padding: 40px;
  font-size: 18px !important;
  line-height: 1.7 !important;
  font-family: 'Georgia', serif !important;
}

/* Hide distractions */
header, footer, aside, nav,
.sidebar, .comments, .related-posts {
  display: none !important;
}
```

### Focus Mode
```css
/* Hide common distractions */
[class*="sidebar"],
[class*="recommend"],
[class*="trending"],
[class*="promoted"],
[class*="advertisement"],
[id*="sidebar"],
.comments,
.social-share,
.newsletter-signup {
  display: none !important;
}
```

### Quiet Mode
```css
/* Stop autoplay */
video { 
  pointer-events: none;
}
video:not([controls]) {
  display: none !important;
}

/* Hide video thumbnails */
[class*="thumbnail"],
[class*="video-preview"] {
  filter: blur(20px);
}

/* Stop animations */
*, *::before, *::after {
  animation: none !important;
  transition: none !important;
}
```

---

## Platform-Specific Presets

### YouTube Focus Mode
```css
/* Hide recommendations */
#secondary,
#related,
ytd-watch-next-secondary-results-renderer,
.ytp-endscreen-content,
.ytp-ce-element {
  display: none !important;
}

/* Expand video */
#primary {
  max-width: 100%;
}
```

### Twitter/X Focus Mode
```css
/* Hide distractions */
[data-testid="sidebarColumn"],
[aria-label="Timeline: Trending now"],
[aria-label="Who to follow"],
.r-1ila09b /* Promoted tweets */ {
  display: none !important;
}
```

### Reddit Focus Mode
```css
/* Clean feed */
.promotedlink,
.premium-banner,
#eu-cookie-policy,
.listingsidebar {
  display: none !important;
}
```

---

## Edge Cases

| Scenario | Handling |
|----------|----------|
| Site with existing dark mode | Detect via `prefers-color-scheme` media query, warn user |
| Zapped element reappears after navigation | Re-apply hidden selectors on `pushState`/`popState` |
| Custom CSS breaks site | "Reset" button + safe mode option |
| Shared style has malicious JS | Sanitize JS, block dangerous APIs, show warning |
| Multiple styles for same domain | Allow naming styles, let user switch |
| Style conflicts with extensions | Site Styles CSS has highest priority (`!important`) |

---

## Success Metrics

| Metric | Target |
|--------|--------|
| Time to enable dark mode | < 2 seconds |
| Users who use quick styles | > 60% |
| Users who customize beyond quick styles | < 20% |
| Styles shared per user | > 1 |
| Style application latency | < 50ms |

---

## Comparison: Arc Boosts vs Site Styles

| Feature | Arc Boosts | Site Styles |
|---------|-----------|-------------|
| Dark mode | 5+ clicks | 1 click |
| Element removal | Zap tool (complex) | Zap mode (simpler) |
| Custom colors | Slider per color | Gradient slider |
| CSS editor | Always visible | Hidden by default |
| Learning curve | Medium-High | Near zero |
| First-time setup | 2-5 min | 2 seconds |
| Mobile support | No | Future |

---

## Future Enhancements (v2+)

1. **Style Gallery** - Browse popular community styles
2. **AI Suggestions** - "This site would look better with..." 
3. **Sync Across Devices** - Styles sync with account
4. **Schedule Styles** - Dark mode 8pm-8am automatically
5. **Per-Page Styles** - Different styles for /r/programming vs /r/funny
6. **Style Templates** - "Apply my Reddit style to Hacker News"

---

## Open Questions

1. Should we show a badge on the URL bar icon when a style is active?
2. Should Zap mode work on dynamic content (SPA navigation)?
3. Should we pre-populate popular site styles out of the box?
4. Should dark mode detect system preference automatically?

---

## Appendix: Technical Notes

### CSS Injection Priority
```
1. Browser default styles
2. Website styles
3. User stylesheets
4. Site Styles CSS (!important)
5. Extension CSS (!important)
```

### Selector Generation for Zap Mode
```javascript
function generateSelector(element) {
  // Prefer ID
  if (element.id) return `#${element.id}`;
  
  // Then class combination
  if (element.className) {
    const classes = element.className.split(' ').slice(0, 2);
    return `.${classes.join('.')}`;
  }
  
  // Then tag + nth-child
  const parent = element.parentElement;
  const index = Array.from(parent.children).indexOf(element);
  return `${element.tagName.toLowerCase()}:nth-child(${index + 1})`;
}
```

### Performance Considerations
- CSS injection happens at `did-start-loading` (before page renders)
- Use `insertCSS()` API (native, fast) not `executeJavaScript()`
- Cache compiled CSS per domain
- Batch multiple styles into single CSS string

---

*This PRD prioritizes simplicity over features. The goal is to make 80% of users successful in under 5 seconds, while still providing an escape hatch to advanced customization for power users.*

