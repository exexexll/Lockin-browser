# Google Search Results Page - Complete DOM & CSS Research

## Executive Summary
Google's search results page (SERP) uses a complex, frequently-changing DOM structure with obfuscated class names. This document provides a comprehensive analysis for implementing Focus Mode styling.

---

## 🏗️ Page Structure Overview

```
html
├── head (meta, styles, scripts)
└── body
    ├── #searchform (sticky header with search box)
    ├── #hdtb (horizontal tabs: All, Images, Videos, etc.)
    ├── #main
    │   ├── #cnt (main content wrapper)
    │   │   ├── #rcnt (results + sidebar container)
    │   │   │   ├── #center_col (main results column)
    │   │   │   │   ├── #taw (top ads wrapper) [HIDE]
    │   │   │   │   ├── #tads (top ads) [HIDE]
    │   │   │   │   ├── #res (results container)
    │   │   │   │   │   └── #rso (results stream/list)
    │   │   │   │   │       ├── .g or .MjjYud (individual results)
    │   │   │   │   │       └── ... more results
    │   │   │   │   └── #bottomads [HIDE]
    │   │   │   └── #rhs (right-hand sidebar - knowledge panel)
    │   │   └── #botstuff (pagination, related searches)
    │   └── #footcnt (footer)
```

---

## 🎯 Key Element Selectors

### Container Elements

| Selector | Purpose | Notes |
|----------|---------|-------|
| `#searchform` | Header with search box | Sticky positioned |
| `#hdtb` | Horizontal tab bar | All, Images, Videos, News, etc. |
| `#main` | Main page container | |
| `#cnt` | Content wrapper | |
| `#rcnt` | Results + sidebar | Flexbox layout |
| `#center_col` | Main results column | Left column |
| `#rhs` | Right sidebar | Knowledge panel |
| `#res` | Results wrapper | |
| `#rso` | Results stream | Direct parent of result cards |
| `#botstuff` | Bottom stuff | Pagination, related searches |

### Individual Result Cards

Google uses multiple wrapper classes that change frequently:

```css
/* Primary result wrappers (can be nested) */
.g                  /* Classic result wrapper */
.MjjYud             /* Modern result wrapper (2023+) */
.hlcw0c             /* Alternative wrapper */
.N54PNb             /* Another wrapper variant */
.Ww4FFb             /* Video result wrapper */

/* Result container patterns */
#rso > .g           /* Direct child results */
#rso > .MjjYud      /* Direct child modern results */
#rso > div > .g     /* Nested results */
.g:not(.g-blk)      /* Organic results only */
```

### Result Components

| Selector | Content | Example |
|----------|---------|---------|
| `.yuRUbf` | Title + URL wrapper | Contains `<a>` and cite |
| `.LC20lb` | Result title text | "Example Domain" |
| `.DKV0Md` | Alternative title class | Same as LC20lb |
| `cite, .VuuXrf` | URL display | "example.com › path" |
| `.NJjxre` | URL breadcrumb | |
| `.tjvcx` | URL text | |
| `.qLRx3b` | URL span | |
| `.VwiC3b` | Snippet/description | Main description text |
| `.lEBKkf` | Snippet wrapper | |
| `.yXK7lf` | Snippet text | |
| `.IsZvec` | Description container | |
| `.aCOpRe` | Snippet span | |
| `.f` | Date/time stamp | "2 days ago" |

### Featured Snippets

```css
.xpdopen            /* Expandable snippet container */
.ifM9O              /* Featured snippet box */
.V3FYCf             /* Featured snippet content */
.IZ6rdc             /* Snippet answer text */
.hgKElc             /* Snippet content wrapper */
.kp-blk             /* Knowledge panel block */
.LGOjhe             /* Large featured result */
```

### Knowledge Panel (Right Sidebar)

```css
.kp-wholepage       /* Full knowledge panel */
.osrp-blk           /* Organic search related panel */
.I6TXqe             /* Knowledge panel section */
.liYKde             /* Knowledge card wrapper */
.kno-kp             /* Knowledge panel */
.kno-rdesc          /* Description section */
.kno-ftr            /* Footer section */
.TzHB6b             /* Info row */
.wDYxhc             /* Content block */
```

### "People Also Ask" (PAA)

```css
.related-question-pair     /* Individual question */
.JolIg                     /* PAA container */
.xpc                       /* Question text wrapper */
.wQiwMc                    /* Question header */
.iDjcJe                    /* Expanded answer */
.g-blk                     /* Generic block (can be PAA) */
```

### Images Section

```css
.islrc              /* Image results container */
.isv-r              /* Individual image result */
.bRMDJf             /* Image grid */
.F0uyec             /* Image wrapper */
.mNsIhb             /* Image container */
```

### Video Results

```css
.dXiKIc             /* Video carousel */
.RzdJxc             /* Video result */
.X5OiLe             /* Video thumbnail */
.QpPSMb             /* Video title */
```

### Shopping Results

```css
.commercial-unit-desktop-top    /* Desktop shopping ads */
.cu-container                   /* Shopping carousel container */
.pla-unit                       /* Product listing ad */
.mnr-c.pla-unit                /* Product card */
.top-pla-group                 /* Top product group */
.pa_carousel                   /* Product carousel */
.pla-hovercard-content-ellip   /* Product hover card */
```

### Ads (Elements to HIDE)

```css
/* Top ads */
#taw                /* Top ads wrapper */
#tads               /* Top ads container */

/* Bottom ads */
#bottomads          /* Bottom ads container */

/* Ad markers */
.uEierd             /* Ad result wrapper */
.Krnil              /* "Ad" label */
[data-text-ad]      /* Text ad attribute */
.ads-ad             /* Generic ad class */

/* Sponsored */
[class*="sponsored"] /* Anything with "sponsored" */
.commercial-unit-mobile-top
.b_ad               /* Bing ad (for compatibility) */
.b_adLastChild
```

---

## 🎨 Styling Properties

### Default Google Colors

```css
/* Text colors */
--google-title: #1a0dab;           /* Blue link */
--google-title-visited: #681da8;   /* Purple visited */
--google-url: #006621;             /* Green URL (legacy) */
--google-url-new: #4d5156;         /* Gray URL (current) */
--google-snippet: #4d5156;         /* Snippet text */
--google-snippet-bold: #5f6368;    /* Bold in snippet */

/* Background */
--google-bg: #ffffff;              /* Page background */
--google-card-bg: #ffffff;         /* Result card */

/* Borders */
--google-border: #dadce0;          /* Divider lines */
--google-border-light: #eeeeee;    /* Subtle dividers */
```

### Typography

```css
/* Font stack */
font-family: arial, sans-serif;

/* Title */
.LC20lb {
  font-size: 20px;
  line-height: 1.3;
  font-weight: normal; /* Actually appears medium */
}

/* URL */
cite {
  font-size: 14px;
  line-height: 1.3;
}

/* Snippet */
.VwiC3b {
  font-size: 14px;
  line-height: 1.58;
  color: #4d5156;
}
```

### Spacing

```css
/* Result cards */
.g {
  margin-bottom: 28px;
  padding: 0;
}

/* Title to URL spacing */
.yuRUbf {
  margin-bottom: 4px;
}

/* Content area */
#center_col {
  width: 652px;
  margin-left: 164px;
}
```

---

## 📱 Responsive Breakpoints

```css
/* Desktop */
@media (min-width: 1024px) {
  #center_col { width: 652px; }
  #rhs { width: 364px; }
}

/* Tablet */
@media (max-width: 1023px) {
  #rhs { display: none; }
  #center_col { width: 100%; }
}

/* Mobile */
@media (max-width: 767px) {
  .g { margin-bottom: 16px; }
  .LC20lb { font-size: 18px; }
}
```

---

## 🔄 Pagination & Navigation

### Pagination Elements

```css
/* Pagination container */
#botstuff .AaVjTc   /* Table of page links */
.SJajHc             /* Individual page number */
.fl                 /* Page link */

/* Next/Previous */
#pnnext             /* "Next" link */
#pnprev             /* "Previous" link */
[aria-label="Page navigation"]

/* Page numbers */
td.YyVfkd           /* Current page cell */
.YyVfkd             /* Current page number */
```

### URL Parameters

```
?q=search+query      # Query string
&start=10            # Results offset (page 2)
&start=20            # Results offset (page 3)
&num=100             # Results per page (max 100)
&hl=en               # Language
&gl=us               # Geolocation
&tbm=isch            # Image search
&tbm=vid             # Video search
&tbm=nws             # News search
&tbs=qdr:h           # Past hour
&tbs=qdr:d           # Past day
&tbs=qdr:w           # Past week
```

---

## 🎭 Dynamic Loading Behavior

### Infinite Scroll (Mobile/Some Desktop)

Google sometimes uses infinite scroll on mobile:

```javascript
// Scroll trigger selector
.gws-plugins-horizon-carousel__card-list

// Loading indicator
.ksB8Te  // "Loading more results"

// New results appended to
#rso
```

### SPA Navigation

Google uses soft navigation (History API):

```javascript
// URL changes without full reload
// Listen for:
window.addEventListener('popstate', ...)
```

---

## ⚠️ Important Notes

1. **Class names are obfuscated** - They appear random (e.g., `MjjYud`, `VwiC3b`) and can change

2. **A/B testing** - Google constantly tests different layouts, so structure varies

3. **Regional differences** - Different countries may see different layouts

4. **Personalization** - Logged-in users may see different elements

5. **CAPTCHA risk** - Automated access triggers bot detection

6. **Dynamic loading** - Some content loads via JavaScript after initial page load

---

## 🛠️ Recommended Selectors (Stable)

For styling, use these more stable patterns:

```css
/* Results */
#rso > *                     /* All direct result children */
.g:not([class*="commercial"]) /* Organic results */
.g:not(.ads-ad)              /* Non-ad results */

/* Titles */
h3                           /* Most titles use h3 */
a[href] > h3                 /* Linked titles */

/* URLs */
cite                         /* URL element */
a[data-ved]                  /* Tracked links */

/* Snippets */
[data-content-feature="1"]   /* Content snippets */
span[style]                  /* Often snippets */

/* Hide ads (comprehensive) */
#tads, #taw, #bottomads,
[data-text-ad],
[data-ad-slot],
.uEierd,
div[aria-label="Ads"]
```

---

## 📋 Summary for Focus Mode Implementation

### Must HIDE:
- `#tads, #taw, #bottomads` - All ad containers
- `.commercial-unit-*` - Shopping results
- `.pla-unit, .pa_carousel` - Product listings
- `[data-text-ad], .uEierd` - Text ads

### Should STYLE:
- `#rso > .g, #rso > .MjjYud` - Result cards
- `.LC20lb, .DKV0Md` - Titles
- `cite, .VuuXrf` - URLs
- `.VwiC3b` - Snippets

### Optional to simplify:
- `.kp-wholepage` - Knowledge panel
- `.related-question-pair` - People Also Ask
- `#botstuff .AaVjTc` - Pagination (hide if using infinite scroll)

---

*Last updated: January 2026*
*Note: Google frequently updates their DOM structure. Verify selectors before production use.*

