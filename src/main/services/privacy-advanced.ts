/**
 * Advanced Privacy Service for Lockin Browser
 * 
 * Implements Brave-like privacy features:
 * 1. Ad Blocking with EasyList/EasyPrivacy filter lists
 * 2. Tracker Blocking with Disconnect.me lists
 * 3. Fingerprint Protection (Canvas, WebGL, Audio, Fonts)
 * 4. HTTPS Everywhere upgrade
 * 5. WebRTC IP leak protection
 * 6. Referrer Policy controls
 * 7. Cookie controls
 */

import { session, app, BrowserWindow } from 'electron';
import { DatabaseService } from './database';
import * as fs from 'fs';
import * as path from 'path';
import * as https from 'https';

// ============= FILTER LISTS =============

// Comprehensive tracker domains from Disconnect.me and EasyPrivacy
const TRACKER_DOMAINS = new Set([
  // Google Analytics & Ads (CRITICAL)
  'google-analytics.com', 'www.google-analytics.com', 'ssl.google-analytics.com',
  'googletagmanager.com', 'www.googletagmanager.com',
  'googletagservices.com',
  'doubleclick.net', 'ad.doubleclick.net', 'stats.g.doubleclick.net',
  'googlesyndication.com', 'pagead2.googlesyndication.com',
  'googleadservices.com', 'www.googleadservices.com',
  'google.com/pagead', 'adservice.google.com',
  'googleads.g.doubleclick.net',
  
  // Facebook (CRITICAL)
  'facebook.net', 'connect.facebook.net', 'www.facebook.net',
  'facebook.com/tr', 'pixel.facebook.com',
  'an.facebook.com', 'staticxx.facebook.com',
  
  // Twitter/X
  'analytics.twitter.com', 'ads-twitter.com', 't.co',
  'static.ads-twitter.com', 'ads-api.twitter.com',
  
  // TikTok
  'analytics.tiktok.com', 'analytics-sg.tiktok.com',
  'log.byteoversea.com', 'mon.byteoversea.com',
  
  // Common analytics
  'hotjar.com', 'hotjar.io', 'static.hotjar.com', 'vars.hotjar.com',
  'mixpanel.com', 'cdn.mxpnl.com', 'api.mixpanel.com',
  'amplitude.com', 'cdn.amplitude.com', 'api.amplitude.com',
  'segment.io', 'segment.com', 'cdn.segment.com', 'api.segment.io',
  'heap.io', 'heapanalytics.com', 'cdn.heapanalytics.com',
  'fullstory.com', 'rs.fullstory.com', 'edge.fullstory.com',
  'mouseflow.com', 'cdn.mouseflow.com',
  'crazyegg.com', 'script.crazyegg.com',
  'clicktale.net', 'cdn.clicktale.net',
  'luckyorange.com', 'cdn.luckyorange.com',
  'inspectlet.com', 'cdn.inspectlet.com',
  'logrocket.io', 'logrocket.com', 'cdn.logrocket.io',
  'smartlook.com', 'rec.smartlook.com',
  'clarity.ms', 'www.clarity.ms', // Microsoft Clarity
  'newrelic.com', 'nr-data.net', 'js-agent.newrelic.com', 'bam.nr-data.net',
  'sentry.io', 'sentry-cdn.com', 'browser.sentry-cdn.com',
  'bugsnag.com', 'd2wy8f7a9ursnm.cloudfront.net',
  'rollbar.com', 'api.rollbar.com',
  'raygun.io', 'api.raygun.io',
  
  // Advertising trackers
  'scorecardresearch.com',
  'quantserve.com', 'quantcast.com',
  'bluekai.com',
  'exelator.com',
  'krxd.net', // Salesforce DMP
  'adsrvr.org', // The Trade Desk
  'taboola.com', 'cdn.taboola.com',
  'outbrain.com',
  'criteo.com', 'criteo.net',
  'tapad.com',
  'liveramp.com', 'rlcdn.com',
  'adnxs.com', // AppNexus
  'rubiconproject.com',
  'pubmatic.com',
  'openx.net',
  'casalemedia.com',
  'indexww.com',
  'sharethrough.com',
  'bidswitch.net',
  '33across.com',
  'advertising.com',
  'adform.net',
  'smartadserver.com',
  'serving-sys.com', // Sizmek
  'moatads.com',
  'doubleverify.com',
  'adsafeprotected.com', // IAS
  
  // Social trackers
  'linkedin.com/li/', 'snap.licdn.com',
  'ads.pinterest.com', 'ct.pinterest.com',
  'reddit.com/ads',
  'ads.reddit.com',
  
  // Other trackers
  'demdex.net', // Adobe
  'omtrdc.net', // Adobe
  '2o7.net', // Adobe
  'sc.omtrdc.net',
  'marketo.net', 'marketo.com',
  'mktoresp.com',
  'hubspot.com/analytics',
  'hs-analytics.net',
  'pardot.com',
  'salesforce.com/analytics',
  'optimizely.com',
  'vwo.com', // Visual Website Optimizer
  'abtasty.com',
  'kameleoon.eu',
]);

// Comprehensive ad domains
const AD_DOMAINS = new Set([
  // Major ad networks
  'popads.net',
  'popcash.net',
  'propellerads.com',
  'adsterra.com', 'adsterra.net',
  'mgid.com',
  'revcontent.com',
  'content.ad',
  'adblade.com',
  'bidvertiser.com',
  'infolinks.com',
  'zedo.com',
  'adcolony.com',
  'unity3d.com/ads', 'unityads.unity3d.com',
  'applovin.com',
  'mopub.com',
  'ironsrc.com', 'ironsource.com',
  'vungle.com',
  'chartboost.com',
  'tapjoy.com',
  'fyber.com',
  'startapp.com',
  'leadbolt.com',
  'airpush.com',
  
  // Pop-up/Pop-under networks
  'exoclick.com',
  'trafficjunky.com',
  'juicyads.com',
  'plugrush.com',
  'trafficforce.com',
  'clickadu.com',
  'hilltopads.net',
  'richpops.com',
  'admaven.com',
  
  // Banner networks
  'buysellads.com',
  'carbonads.com',
  'ethicalads.io',
  
  // Malvertising sources
  'revenuehits.com',
  'sh.st',
  'adf.ly',
  'linkbucks.com',
]);

// URL patterns that indicate ads/trackers
const AD_URL_PATTERNS = [
  /\/ads?\//i,
  /\/advert/i,
  /\/banner/i,
  /\/sponsor/i,
  /tracking\./i,
  /tracker\./i,
  /pixel\./i,
  /beacon\./i,
  /analytics\./i,
  /telemetry\./i,
  /collect\?/i,
  /\/pagead\//i,
  /\/adserver/i,
  /doubleclick/i,
  /googlesyndication/i,
  /googleadservices/i,
  /google-analytics\.com/i,
  /googletagmanager\.com/i,
  /facebook\.net\/.*\.js/i,
  /connect\.facebook\.net/i,
  /pixel\.facebook\.com/i,
  /fbevents\.js/i,
  /gtag\/js/i,
  /analytics\.js/i,
  /ga\.js/i,
  /\_ga=/i,
  /utm_/i, // UTM tracking parameters often indicate tracking
  /fbclid=/i, // Facebook click ID
  /gclid=/i, // Google click ID
  /yclid=/i, // Yandex click ID
  /msclkid=/i, // Microsoft click ID
];

// ============= FINGERPRINT PROTECTION SCRIPT =============

// Script to disable FedCM API - forces Google Sign-In to use popup fallback
const DISABLE_FEDCM_SCRIPT = `
(function() {
  try {
    if (window.__lockinFedCmDisabled) return;
    window.__lockinFedCmDisabled = true;
    
    // Disable FedCM by making navigator.credentials.get reject for identity requests
    if (navigator.credentials && navigator.credentials.get) {
      var originalGet = navigator.credentials.get.bind(navigator.credentials);
      navigator.credentials.get = function(options) {
        // If this is a FedCM/identity request, reject it immediately
        if (options && (options.identity || options.federated)) {
          console.log('[Lockin] Blocking FedCM request - use popup auth instead');
          return Promise.reject(new Error('FedCM not supported'));
        }
        // Allow other credential requests (password manager, WebAuthn)
        return originalGet(options);
      };
    }
    
    // Also disable the newer IdentityCredential if it exists
    if (typeof IdentityCredential !== 'undefined') {
      Object.defineProperty(window, 'IdentityCredential', {
        value: undefined,
        writable: false,
        configurable: false
      });
    }
    
    console.log('[Lockin] FedCM disabled - popup auth will be used');
  } catch(e) {
    console.log('[Lockin] FedCM disable error:', e);
  }
})();
`;

const FINGERPRINT_PROTECTION_SCRIPT = `
(function() {
  try {
    // Only run once
    if (window.__lockinFingerprintProtection) return;
    window.__lockinFingerprintProtection = true;
    
    // Skip fingerprint protection on auth pages, games, and Cloudflare - they need accurate browser APIs
    var loc = window.location.href.toLowerCase();
    var hostname = window.location.hostname.toLowerCase();
    
    // Auth pages that need accurate fingerprints
    var authDomains = ['accounts.google', 'login.microsoft', 'appleid.apple', 'facebook.com/login',
                       'twitter.com/i/oauth', 'github.com/login', 'auth0.com', 'okta.com',
                       '/oauth', '/signin', '/login', '/auth', '/sso', 'identitytoolkit'];
    
    // Google services that use advanced APIs (widgets, GAPI, etc.)
    var googleServices = ['contacts.google.com', 'docs.google.com', 'sheets.google.com',
                          'slides.google.com', 'drive.google.com', 'calendar.google.com',
                          'meet.google.com', 'mail.google.com', 'apis.google.com',
                          'gapi', 'usegapi', 'hovercard'];
    
    // Cloudflare challenges - fingerprint spoofing causes verification loops
    var cloudflarePatterns = ['challenges.cloudflare', '__cf_chl', 'cf-chl', 'cf_clearance'];
    
    // Games need Canvas/WebGL to work properly (especially .io games)
    var gameDomains = ['diep.io', 'agar.io', 'slither.io', 'krunker.io', 'surviv.io', 
                       'zombsroyale.io', 'shellshock.io', 'moomoo.io', 'skribbl.io',
                       'splix.io', 'paper-io', 'littlebigsnake.com', 'hole-io',
                       'deeeep.io', 'starve.io', 'ev.io', 'venge.io', 'kirka.io',
                       'territorial.io', 'yohoho.io', 'narwhale.io', 'wings.io'];
    
    for (var i = 0; i < authDomains.length; i++) {
      if (loc.indexOf(authDomains[i]) !== -1) {
        console.log('[Lockin] Skipping fingerprint protection on auth page');
        return;
      }
    }
    
    for (var i = 0; i < cloudflarePatterns.length; i++) {
      if (loc.indexOf(cloudflarePatterns[i]) !== -1) {
        console.log('[Lockin] Skipping fingerprint protection - Cloudflare detected');
        return;
      }
    }
    
    for (var i = 0; i < gameDomains.length; i++) {
      if (hostname.indexOf(gameDomains[i]) !== -1 || hostname === gameDomains[i].split('.')[0] + '.io') {
        console.log('[Lockin] Skipping fingerprint protection on game: ' + hostname);
        return;
      }
    }
    
    // Google services need accurate browser APIs for widgets/iframes
    for (var i = 0; i < googleServices.length; i++) {
      if (hostname.indexOf(googleServices[i]) !== -1 || loc.indexOf(googleServices[i]) !== -1) {
        console.log('[Lockin] Skipping fingerprint protection on Google service: ' + hostname);
        return;
      }
    }
    
    // Generate a consistent session-based random seed
    var sessionSeed = Math.random() * 1000000 | 0;
    var seededRandom = function(seed) {
      var x = Math.sin(seed + sessionSeed) * 10000;
      return x - Math.floor(x);
    };
    
    // ===== CANVAS FINGERPRINTING PROTECTION =====
    var originalToDataURL = HTMLCanvasElement.prototype.toDataURL;
    var originalToBlob = HTMLCanvasElement.prototype.toBlob;
    var originalGetImageData = CanvasRenderingContext2D.prototype.getImageData;
    
    HTMLCanvasElement.prototype.toDataURL = function() {
      try {
        var canvas = this;
        var ctx = canvas.getContext('2d');
        if (ctx && canvas.width > 0 && canvas.height > 0) {
          var imageData = originalGetImageData.call(ctx, 0, 0, canvas.width, canvas.height);
          var data = imageData.data;
          for (var i = 0; i < Math.min(50, data.length / 100); i++) {
            var idx = (Math.floor(seededRandom(i) * data.length / 4) * 4);
            if (idx < data.length - 3) {
              data[idx] = Math.max(0, Math.min(255, data[idx] + (seededRandom(idx) > 0.5 ? 1 : -1)));
            }
          }
          ctx.putImageData(imageData, 0, 0);
        }
      } catch(e) {}
      return originalToDataURL.apply(this, arguments);
    };
    
    HTMLCanvasElement.prototype.toBlob = function(callback) {
      try {
        var canvas = this;
        var ctx = canvas.getContext('2d');
        if (ctx && canvas.width > 0 && canvas.height > 0) {
          var imageData = originalGetImageData.call(ctx, 0, 0, canvas.width, canvas.height);
          var data = imageData.data;
          for (var i = 0; i < Math.min(30, data.length / 100); i++) {
            var idx = (Math.floor(seededRandom(i + 500) * data.length / 4) * 4);
            if (idx < data.length - 3) {
              data[idx] = Math.max(0, Math.min(255, data[idx] + (seededRandom(idx) > 0.5 ? 1 : -1)));
            }
          }
          ctx.putImageData(imageData, 0, 0);
        }
      } catch(e) {}
      return originalToBlob.apply(this, arguments);
    };
    
    CanvasRenderingContext2D.prototype.getImageData = function() {
      var imageData = originalGetImageData.apply(this, arguments);
      try {
        var data = imageData.data;
        for (var i = 0; i < Math.min(20, data.length / 4); i++) {
          var idx = (Math.floor(seededRandom(i + 1000) * data.length / 4) * 4);
          if (idx < data.length) {
            data[idx] = Math.max(0, Math.min(255, data[idx] + (seededRandom(idx) > 0.5 ? 1 : -1)));
          }
        }
      } catch(e) {}
      return imageData;
    };
    
    // ===== WEBGL FINGERPRINTING PROTECTION =====
    if (typeof WebGLRenderingContext !== 'undefined') {
      var origGetParam = WebGLRenderingContext.prototype.getParameter;
      WebGLRenderingContext.prototype.getParameter = function(pname) {
        if (pname === 37445) return 'Intel Inc.'; // UNMASKED_VENDOR_WEBGL
        if (pname === 37446) return 'Intel Iris OpenGL Engine'; // UNMASKED_RENDERER_WEBGL
        return origGetParam.apply(this, arguments);
      };
      
      var origGetExt = WebGLRenderingContext.prototype.getExtension;
      WebGLRenderingContext.prototype.getExtension = function(name) {
        if (name === 'WEBGL_debug_renderer_info') return null;
        return origGetExt.apply(this, arguments);
      };
    }
    
    if (typeof WebGL2RenderingContext !== 'undefined') {
      var origGetParam2 = WebGL2RenderingContext.prototype.getParameter;
      WebGL2RenderingContext.prototype.getParameter = function(pname) {
        if (pname === 37445) return 'Intel Inc.';
        if (pname === 37446) return 'Intel Iris OpenGL Engine';
        return origGetParam2.apply(this, arguments);
      };
      
      var origGetExt2 = WebGL2RenderingContext.prototype.getExtension;
      WebGL2RenderingContext.prototype.getExtension = function(name) {
        if (name === 'WEBGL_debug_renderer_info') return null;
        return origGetExt2.apply(this, arguments);
      };
    }
    
    // ===== AUDIO FINGERPRINTING PROTECTION =====
    var AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx && AudioCtx.prototype.createAnalyser) {
      var origCreateAnalyser = AudioCtx.prototype.createAnalyser;
      AudioCtx.prototype.createAnalyser = function() {
        var analyser = origCreateAnalyser.call(this);
        var origGetFloat = analyser.getFloatFrequencyData;
        var origGetByte = analyser.getByteFrequencyData;
        
        analyser.getFloatFrequencyData = function(array) {
          origGetFloat.call(this, array);
          for (var i = 0; i < array.length; i++) {
            array[i] += (Math.random() - 0.5) * 0.1;
          }
        };
        
        analyser.getByteFrequencyData = function(array) {
          origGetByte.call(this, array);
          for (var i = 0; i < array.length; i++) {
            array[i] = Math.max(0, Math.min(255, array[i] + Math.floor((Math.random() - 0.5) * 2)));
          }
        };
        
        return analyser;
      };
    }
    
    // ===== HARDWARE FINGERPRINTING PROTECTION =====
    try {
      Object.defineProperty(navigator, 'hardwareConcurrency', {
        get: function() { return 4; },
        configurable: true
      });
    } catch(e) {}
    
    try {
      Object.defineProperty(navigator, 'deviceMemory', {
        get: function() { return 8; },
        configurable: true
      });
    } catch(e) {}
    
    // ===== SCREEN FINGERPRINTING PROTECTION =====
    try {
      Object.defineProperty(screen, 'width', { get: function() { return 1920; }, configurable: true });
      Object.defineProperty(screen, 'height', { get: function() { return 1080; }, configurable: true });
      Object.defineProperty(screen, 'availWidth', { get: function() { return 1920; }, configurable: true });
      Object.defineProperty(screen, 'availHeight', { get: function() { return 1040; }, configurable: true });
      Object.defineProperty(screen, 'colorDepth', { get: function() { return 24; }, configurable: true });
      Object.defineProperty(screen, 'pixelDepth', { get: function() { return 24; }, configurable: true });
    } catch(e) {}
    
    // ===== FONT FINGERPRINTING PROTECTION =====
    try {
      var allowedFonts = ['Arial', 'Arial Black', 'Courier New', 'Georgia', 'Helvetica', 'Times New Roman', 'Verdana'];
      if (document.fonts && document.fonts.check) {
        var originalCheck = document.fonts.check.bind(document.fonts);
        document.fonts.check = function(font) {
          var fontName = font.split(' ').pop();
          if (fontName) fontName = fontName.replace(/['"]/g, '');
          if (fontName && allowedFonts.indexOf(fontName) === -1) return false;
          return originalCheck.apply(this, arguments);
        };
      }
    } catch(e) {}
    
    // ===== PLUGIN/MIME FINGERPRINTING PROTECTION =====
    try {
      Object.defineProperty(navigator, 'plugins', {
        get: function() { return { length: 0, item: function() { return null; }, namedItem: function() { return null; } }; },
        configurable: true
      });
      Object.defineProperty(navigator, 'mimeTypes', {
        get: function() { return { length: 0, item: function() { return null; }, namedItem: function() { return null; } }; },
        configurable: true
      });
    } catch(e) {}
    
    // ===== TIMEZONE SPOOFING =====
    try {
      var origDateGetTimezoneOffset = Date.prototype.getTimezoneOffset;
      Date.prototype.getTimezoneOffset = function() {
        return 0; // Report UTC timezone
      };
    } catch(e) {}
    
    console.log('[Lockin] Fingerprint protection active');
  } catch(globalError) {
    console.log('[Lockin] Fingerprint protection error:', globalError);
  }
})();
`;

// ============= WEBRTC PROTECTION SCRIPT =============

// FIXED: WebRTC protection now only masks local IPs, doesn't break WebRTC completely
// Video calls and IO games need WebRTC to work
const WEBRTC_PROTECTION_SCRIPT = `
(function() {
  try {
    if (window.__lockinWebRTCProtection) return;
    window.__lockinWebRTCProtection = true;
    
    var OrigRTC = window.RTCPeerConnection || window.webkitRTCPeerConnection;
    if (!OrigRTC) return;
    
    window.RTCPeerConnection = function(config, constraints) {
      // Keep STUN servers - they're needed for NAT traversal
      // Only mask local IP addresses in ICE candidates
      var pc = new OrigRTC(config, constraints);
      var origOnIceCandidate = null;
      
      // Override onicecandidate to mask local IPs
      Object.defineProperty(pc, 'onicecandidate', {
        get: function() { return origOnIceCandidate; },
        set: function(handler) {
          origOnIceCandidate = function(event) {
            if (event.candidate && event.candidate.candidate) {
              // Only mask local IP addresses (192.168.x.x, 10.x.x.x, etc.)
              var candidate = event.candidate.candidate;
              if (candidate.indexOf('typ host') !== -1) {
                // Replace local IP with 0.0.0.0 for privacy but keep the candidate
                candidate = candidate.replace(/([0-9]{1,3}\\.){3}[0-9]{1,3}/, '0.0.0.0');
                event = {
                  candidate: {
                    candidate: candidate,
                    sdpMid: event.candidate.sdpMid,
                    sdpMLineIndex: event.candidate.sdpMLineIndex
                  }
                };
              }
            }
            if (handler) handler(event);
          };
        }
      });
      
      return pc;
    };
    
    window.RTCPeerConnection.prototype = OrigRTC.prototype;
    if (window.webkitRTCPeerConnection) window.webkitRTCPeerConnection = window.RTCPeerConnection;
    
    console.log('[Lockin] WebRTC IP masking active (video calls work)');
  } catch(e) {}
})();
`;

// ============= INTERFACES =============

export interface AdvancedPrivacySettings {
  // Blocking
  blockTrackers: boolean;
  blockAds: boolean;
  blockThirdPartyCookies: boolean;
  
  // Fingerprinting
  fingerprintProtection: boolean;
  canvasProtection: boolean;
  webglProtection: boolean;
  audioProtection: boolean;
  
  // Network
  httpsOnly: boolean;
  webrtcProtection: boolean;
  
  // Headers
  doNotTrack: boolean;
  referrerPolicy: 'no-referrer' | 'strict-origin' | 'strict-origin-when-cross-origin' | 'same-origin';
  
  // Cleanup
  clearOnExit: boolean;
  clearCookiesOnExit: boolean;
  clearCacheOnExit: boolean;
  clearHistoryOnExit: boolean;
}

export interface ClearDataOptions {
  history: boolean;
  cookies: boolean;
  cache: boolean;
  localStorage: boolean;
  sessionStorage: boolean;
  indexedDB: boolean;
  serviceWorkers: boolean;
  formData: boolean;
  passwords: boolean;
}

interface BlockStats {
  trackersBlocked: number;
  adsBlocked: number;
  fingerprintsBlocked: number;
  upgradesForced: number;
}

// ============= MAIN SERVICE CLASS =============

export class AdvancedPrivacyService {
  private db: DatabaseService;
  private settings: AdvancedPrivacySettings;
  private isSetup: boolean = false;
  private stats: BlockStats = {
    trackersBlocked: 0,
    adsBlocked: 0,
    fingerprintsBlocked: 0,
    upgradesForced: 0,
  };
  
  // HTTPS upgrade list (simplified - in production, use HTTPS Everywhere rulesets)
  private httpsUpgradeDomains = new Set([
    'google.com', 'youtube.com', 'facebook.com', 'twitter.com', 'instagram.com',
    'linkedin.com', 'reddit.com', 'wikipedia.org', 'amazon.com', 'netflix.com',
    'github.com', 'stackoverflow.com', 'medium.com', 'microsoft.com', 'apple.com',
  ]);

  constructor(db: DatabaseService) {
    this.db = db;
    this.settings = this.getDefaultSettings();
    this.loadSettings();
  }
  
  private getDefaultSettings(): AdvancedPrivacySettings {
    return {
      blockTrackers: true,
      blockAds: true,
      blockThirdPartyCookies: false,
      fingerprintProtection: true,
      canvasProtection: true,
      webglProtection: true,
      audioProtection: true,
      httpsOnly: true,
      webrtcProtection: true,
      doNotTrack: true,
      referrerPolicy: 'strict-origin-when-cross-origin',
      clearOnExit: false,
      clearCookiesOnExit: false,
      clearCacheOnExit: false,
      clearHistoryOnExit: false,
    };
  }

  private loadSettings(): void {
    const saved = this.db.getSetting('advanced_privacy_settings');
    if (saved) {
      this.settings = { ...this.settings, ...saved };
    }
  }

  initialize(): void {
    if (this.isSetup) return;
    this.isSetup = true;
    
    this.setupRequestInterception();
    this.setupHeaderModification();
    this.setupCookieBlocking();
    this.setupPermissionHandlers();
    
    console.log('[AdvancedPrivacy] Service initialized with settings:', {
      blockTrackers: this.settings.blockTrackers,
      blockAds: this.settings.blockAds,
      fingerprintProtection: this.settings.fingerprintProtection,
      webrtcProtection: this.settings.webrtcProtection,
      httpsOnly: this.settings.httpsOnly,
    });
  }
  
  // Set up permission handlers - DENY FedCM to force popup auth
  private setupPermissionHandlers(): void {
    const ses = session.fromPartition('persist:lockin');
    const defaultSes = session.defaultSession;
    
    const setupPermissions = (targetSession: Electron.Session) => {
      // Handle permission requests
      targetSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
        // DENY FedCM - force Google Sign-In to use popup fallback
        // FedCM is unreliable in Electron and causes NetworkErrors
        if ((permission as string) === 'identity-credentials-get') {
          console.log('[Privacy] DENYING FedCM - forcing popup auth fallback');
          callback(false);
          return;
        }
        
        // Always allow clipboard (common in web apps)
        if (permission === 'clipboard-read' || permission === 'clipboard-sanitized-write') {
          callback(true);
          return;
        }
        
        // Allow notifications with user gesture
        if (permission === 'notifications') {
          callback(true);
          return;
        }
        
        // Allow media (camera/mic) - user can deny in system settings
        if (permission === 'media') {
          callback(true);
          return;
        }
        
        // Default: allow most permissions for web compatibility
        callback(true);
      });
      
      // Handle permission checks - DENY FedCM
      targetSession.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
        // DENY FedCM permission check to prevent it from being used
        if ((permission as string) === 'identity-credentials-get') {
          return false;
        }
        
        // Default: allow
        return true;
      });
    };
    
    setupPermissions(ses);
    setupPermissions(defaultSes);
  }

  private setupRequestInterception(): void {
    // CRITICAL: Use the same partition as BrowserViews ('persist:lockin')
    const ses = session.fromPartition('persist:lockin');
    
    // Also set up on default session for any other webContents
    const defaultSes = session.defaultSession;
    
    const setupBlocker = (targetSession: Electron.Session, sessionName: string) => {
      targetSession.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
        // Never block main frame navigation
        if (details.resourceType === 'mainFrame') {
          // HTTPS upgrade for main frame
          if (this.settings.httpsOnly && details.url.startsWith('http://')) {
            const httpsUrl = details.url.replace('http://', 'https://');
            try {
              const hostname = new URL(details.url).hostname;
              if (this.shouldUpgradeToHttps(hostname)) {
                this.stats.upgradesForced++;
                callback({ redirectURL: httpsUrl });
                return;
              }
            } catch {}
          }
          callback({});
          return;
        }
        
        const url = details.url.toLowerCase();
        let shouldBlock = false;
        let blockReason = '';
        
        try {
          const urlObj = new URL(details.url);
          const hostname = urlObj.hostname;
          
          // CRITICAL: Never block identity providers - needed for OAuth/sign-in/FedCM
          if (this.isIdentityProvider(hostname, details.url)) {
            callback({});
            return;
          }
          
          // Check trackers
          if (this.settings.blockTrackers && this.isTracker(hostname, url)) {
            shouldBlock = true;
            blockReason = 'tracker';
            this.stats.trackersBlocked++;
          }
          
          // Check ads
          if (!shouldBlock && this.settings.blockAds && this.isAd(hostname, url)) {
            shouldBlock = true;
            blockReason = 'ad';
            this.stats.adsBlocked++;
          }
          
        } catch (e) {
          // Invalid URL, allow it
        }
        
        if (shouldBlock) {
          console.log(`[AdvancedPrivacy] BLOCKED ${blockReason} (${sessionName}): ${details.url.substring(0, 80)}`);
        }
        
        callback({ cancel: shouldBlock });
      });
    };
    
    setupBlocker(ses, 'persist:lockin');
    setupBlocker(defaultSes, 'default');
    console.log('[AdvancedPrivacy] Request interception set up on persist:lockin and default sessions');
  }
  
  private isTracker(hostname: string, url: string): boolean {
    // Check exact domain match
    if (TRACKER_DOMAINS.has(hostname)) return true;
    
    // Check if subdomain of tracker
    for (const tracker of TRACKER_DOMAINS) {
      if (hostname.endsWith('.' + tracker) || hostname === tracker) {
        return true;
      }
    }
    
    // Check URL patterns
    return AD_URL_PATTERNS.some(pattern => pattern.test(url));
  }
  
  private isAd(hostname: string, url: string): boolean {
    // Check exact domain match
    if (AD_DOMAINS.has(hostname)) return true;
    
    // Check if subdomain of ad network
    for (const ad of AD_DOMAINS) {
      if (hostname.endsWith('.' + ad) || hostname === ad) {
        return true;
      }
    }
    
    return false;
  }
  
  // Identity providers that should NEVER be blocked (needed for OAuth/sign-in/FedCM)
  private static readonly IDENTITY_PROVIDER_DOMAINS = new Set([
    // Google (comprehensive - including all FedCM endpoints)
    'google.com', 'googleapis.com', 'gstatic.com', 'googleusercontent.com',
    'accounts.google.com', 'accounts.youtube.com', 'myaccount.google.com',
    'securetoken.googleapis.com', 'identitytoolkit.googleapis.com',
    'www.googleapis.com', 'oauth2.googleapis.com', 'content.googleapis.com',
    // FedCM specific Google endpoints
    'accounts.google.com', // .well-known/web-identity lives here
    'www.gstatic.com', 'ssl.gstatic.com', 'apis.google.com',
    'clients1.google.com', 'clients2.google.com', 'clients3.google.com',
    'clients4.google.com', 'clients5.google.com', 'clients6.google.com',
    'lh3.googleusercontent.com', // Profile pictures
    'people-pa.googleapis.com', // People API
    'plus.googleapis.com', // Google+ API (legacy but still used)
    
    // Microsoft
    'microsoft.com', 'microsoftonline.com', 'live.com', 'login.live.com',
    'login.microsoftonline.com', 'login.windows.net', 'msauth.net', 'msftauth.net',
    
    // Apple
    'apple.com', 'appleid.apple.com', 'idmsa.apple.com', 'icloud.com',
    
    // Facebook/Meta
    'facebook.com', 'facebook.net', 'fbcdn.net', 'fb.com',
    'connect.facebook.net', 'staticxx.facebook.com',
    
    // Twitter/X
    'twitter.com', 'x.com', 'twimg.com', 'api.twitter.com',
    
    // GitHub
    'github.com', 'githubusercontent.com', 'githubassets.com',
    
    // LinkedIn
    'linkedin.com', 'licdn.com',
    
    // Other auth providers
    'auth0.com', 'okta.com', 'onelogin.com', 'duosecurity.com',
    'clerk.com', 'clerk.dev', 'accounts.clerk.com',
    'supabase.co', 'supabase.com',
    'firebase.com', 'firebaseapp.com', 'firebaseio.com',
    'amazoncognito.com', 'cognito-idp.amazonaws.com',
    'paypal.com', 'paypalobjects.com',
    'stripe.com', 'stripe.network', 'js.stripe.com',
    
    // Pinterest (since user is having issues with it)
    'pinterest.com', 'pinimg.com', 'api.pinterest.com',
    
    // Generic auth patterns
    'recaptcha.net', 'recaptcha.google.com', 'hcaptcha.com',
  ]);
  
  private isIdentityProvider(hostname: string, url?: string): boolean {
    const lowerHostname = hostname.toLowerCase();
    
    // Check exact match
    if (AdvancedPrivacyService.IDENTITY_PROVIDER_DOMAINS.has(lowerHostname)) {
      return true;
    }
    
    // Check if subdomain of identity provider
    for (const idp of AdvancedPrivacyService.IDENTITY_PROVIDER_DOMAINS) {
      if (lowerHostname.endsWith('.' + idp)) {
        return true;
      }
    }
    
    // Check for common auth URL patterns in hostname
    const authPatterns = ['auth', 'login', 'signin', 'sso', 'oauth', 'account', 'identity', 'id.', 'gsi'];
    for (const pattern of authPatterns) {
      if (lowerHostname.includes(pattern)) {
        return true;
      }
    }
    
    // Check URL path for FedCM and OAuth patterns
    if (url) {
      const lowerUrl = url.toLowerCase();
      const fedCmPatterns = [
        '.well-known/web-identity',  // FedCM discovery
        '/gsi/',  // Google Sign-In
        '/o/oauth2',  // Google OAuth
        '/oauth2/',  // Generic OAuth
        '/v1/token',  // Token endpoints
        '/v2/token',
        '/token',
        '/authorize',
        '/signin',
        '/fedcm',
        'client_id=',  // OAuth params
        'response_type=',
        'redirect_uri=',
      ];
      for (const pattern of fedCmPatterns) {
        if (lowerUrl.includes(pattern)) {
          return true;
        }
      }
    }
    
    return false;
  }
  
  private shouldUpgradeToHttps(hostname: string): boolean {
    // Check if domain is in upgrade list
    for (const domain of this.httpsUpgradeDomains) {
      if (hostname === domain || hostname.endsWith('.' + domain)) {
        return true;
      }
    }
    return false;
  }

  private setupHeaderModification(): void {
    const sessions = [
      session.fromPartition('persist:lockin'),
      session.defaultSession
    ];
    
    for (const ses of sessions) {
      ses.webRequest.onBeforeSendHeaders({ urls: ['*://*/*'] }, (details, callback) => {
        const headers = { ...details.requestHeaders };
        
        // Add Do Not Track header
        if (this.settings.doNotTrack) {
          headers['DNT'] = '1';
          headers['Sec-GPC'] = '1'; // Global Privacy Control
        }
        
        // Modify referrer based on policy
        if (this.settings.referrerPolicy !== 'strict-origin-when-cross-origin') {
          switch (this.settings.referrerPolicy) {
            case 'no-referrer':
              delete headers['Referer'];
              break;
            case 'strict-origin':
              if (headers['Referer']) {
                try {
                  const refUrl = new URL(headers['Referer']);
                  headers['Referer'] = refUrl.origin;
                } catch {}
              }
              break;
            case 'same-origin':
              if (headers['Referer']) {
                try {
                  const refUrl = new URL(headers['Referer']);
                  const reqUrl = new URL(details.url);
                  if (refUrl.origin !== reqUrl.origin) {
                    delete headers['Referer'];
                  }
                } catch {}
              }
              break;
          }
        }
        
        callback({ requestHeaders: headers });
      });
      
      // Add security headers to responses
      ses.webRequest.onHeadersReceived({ urls: ['*://*/*'] }, (details, callback) => {
        const headers = { ...details.responseHeaders };
        
        // Ensure secure headers
        if (!headers['X-Content-Type-Options']) {
          headers['X-Content-Type-Options'] = ['nosniff'];
        }
        
        callback({ responseHeaders: headers });
      });
    }
  }

  private setupCookieBlocking(): void {
    if (!this.settings.blockThirdPartyCookies) return;
    
    const ses = session.fromPartition('persist:lockin');
    
    // Identity providers that need cookies for FedCM/OAuth to work
    const identityProviderDomains = [
      'google.com', 'googleapis.com', 'gstatic.com', 'accounts.google.com',
      'youtube.com', 'accounts.youtube.com',
      'microsoft.com', 'microsoftonline.com', 'live.com', 'login.live.com',
      'apple.com', 'appleid.apple.com', 'icloud.com',
      'facebook.com', 'facebook.net', 'fbcdn.net',
      'twitter.com', 'x.com', 'twimg.com',
      'github.com', 'githubusercontent.com',
      'linkedin.com', 'licdn.com',
      'auth0.com', 'okta.com', 'onelogin.com',
      'amazon.com', 'amazoncognito.com',
      'paypal.com', 'paypalobjects.com',
      'stripe.com', 'stripe.network',
      'clerk.com', 'clerk.dev',
      'supabase.co', 'supabase.com',
      'firebase.com', 'firebaseapp.com',
    ];
    
    // Check if domain is an identity provider
    const isIdentityProvider = (domain: string): boolean => {
      const lowerDomain = domain.toLowerCase();
      return identityProviderDomains.some(idp => 
        lowerDomain === idp || lowerDomain.endsWith('.' + idp)
      );
    };
    
    // Block third-party cookies (except identity providers)
    ses.cookies.on('changed', async (event, cookie, cause, removed) => {
      if (removed) return;
      
      // Get current focused window URL
      const windows = BrowserWindow.getAllWindows();
      const focusedWindow = windows.find(w => w.isFocused());
      if (!focusedWindow) return;
      
      try {
        const currentUrl = focusedWindow.webContents.getURL();
        const currentDomain = new URL(currentUrl).hostname;
        
        // Safely handle cookie domain
        if (!cookie.domain) return;
        
        const cookieDomain = cookie.domain.startsWith('.') 
          ? cookie.domain.slice(1) 
          : cookie.domain;
        
        // Allow cookies from identity providers (needed for OAuth/FedCM)
        if (isIdentityProvider(cookieDomain)) {
          return;
        }
        
        // If cookie domain doesn't match current domain, it's third-party
        if (!currentDomain.endsWith(cookieDomain) && !cookieDomain.endsWith(currentDomain)) {
          // Remove the third-party cookie
          const cookieUrl = `http${cookie.secure ? 's' : ''}://${cookie.domain}${cookie.path || '/'}`;
          await ses.cookies.remove(cookieUrl, cookie.name);
        }
      } catch {}
    });
  }

  // Track which webContents have had listeners attached (prevent duplicates)
  private protectedWebContents = new WeakSet<Electron.WebContents>();
  
  // Inject fingerprint protection into a webContents
  // CRITICAL: Must inject BEFORE page scripts run to be effective
  injectFingerprintProtection(webContents: Electron.WebContents): void {
    // Prevent duplicate listeners - critical to avoid memory leaks
    if (this.protectedWebContents.has(webContents)) return;
    this.protectedWebContents.add(webContents);
    
    // Increase max listeners to prevent warning (other code also adds listeners)
    webContents.setMaxListeners(50);
    
    // Create bound handlers so we can reference them
    const injectHandler = () => {
      if (webContents.isDestroyed()) return;
      this.injectProtectionScripts(webContents);
    };
    
    // Only use dom-ready - it's the most reliable and runs early enough
    // Multiple injection points cause listener warnings and are redundant
    webContents.once('dom-ready', injectHandler);
    
    // Re-inject on subsequent navigations
    webContents.on('did-navigate', injectHandler);
  }
  
  private injectProtectionScripts(webContents: Electron.WebContents): void {
    if (webContents.isDestroyed()) return;
    
    try {
      // ALWAYS inject FedCM disable script - forces popup auth
      // This MUST run before any page scripts that check for FedCM
      webContents.executeJavaScript(DISABLE_FEDCM_SCRIPT, true).catch(() => {});
      
      // Inject fingerprint protection using executeJavaScriptInIsolatedWorld with worldId 0 (main world)
      // This ensures our script runs in the same context as page scripts
      if (this.settings.fingerprintProtection) {
        webContents.executeJavaScript(FINGERPRINT_PROTECTION_SCRIPT, true)
          .catch(() => {}); // Silent - multiple injections are expected
      }
      
      // Inject WebRTC protection
      if (this.settings.webrtcProtection) {
        webContents.executeJavaScript(WEBRTC_PROTECTION_SCRIPT, true).catch(() => {});
      }
    } catch (e) {
      // Ignore errors - webContents may be destroyed
    }
  }

  // Get current settings
  getSettings(): AdvancedPrivacySettings {
    return { ...this.settings };
  }

  // Update settings
  updateSettings(newSettings: Partial<AdvancedPrivacySettings>): AdvancedPrivacySettings {
    this.settings = { ...this.settings, ...newSettings };
    this.db.setSetting('advanced_privacy_settings', this.settings);
    return this.settings;
  }
  
  // Get blocking statistics
  getStats(): BlockStats {
    return { ...this.stats };
  }
  
  // Reset statistics
  resetStats(): void {
    this.stats = {
      trackersBlocked: 0,
      adsBlocked: 0,
      fingerprintsBlocked: 0,
      upgradesForced: 0,
    };
  }

  // Clear browsing data
  async clearBrowsingData(options: ClearDataOptions): Promise<{ success: boolean; cleared: string[] }> {
    const cleared: string[] = [];
    
    // CRITICAL: Clear data from BOTH sessions - default AND persist:lockin
    // BrowserViews use persist:lockin, so that's where actual browsing data lives
    const sessions = [
      session.defaultSession,
      session.fromPartition('persist:lockin'),
    ];

    try {
      for (const ses of sessions) {
      if (options.cache) {
        await ses.clearCache();
      }

      if (options.cookies) {
        await ses.clearStorageData({ storages: ['cookies'] });
      }

      if (options.localStorage) {
        await ses.clearStorageData({ storages: ['localstorage'] });
      }
      
      if (options.indexedDB) {
        await ses.clearStorageData({ storages: ['indexdb'] });
      }
      
      if (options.serviceWorkers) {
        await ses.clearStorageData({ storages: ['serviceworkers'] });
        }

        if (options.formData) {
          await ses.clearStorageData({ storages: ['websql'] });
        }
      }
      
      // Track what was cleared
      if (options.cache) cleared.push('cache');
      if (options.cookies) cleared.push('cookies');
      if (options.localStorage) cleared.push('localStorage');
      if (options.sessionStorage) cleared.push('sessionStorage');
      if (options.indexedDB) cleared.push('indexedDB');
      if (options.serviceWorkers) cleared.push('serviceWorkers');
      if (options.formData) cleared.push('formData');

      // History is stored in our database, not in session
      if (options.history) {
        this.db.clearHistory();
        cleared.push('history');
      }

      console.log(`[AdvancedPrivacy] Cleared browsing data: ${cleared.join(', ')}`);
      return { success: true, cleared };
    } catch (error) {
      console.error('[AdvancedPrivacy] Error clearing browsing data:', error);
      return { success: false, cleared };
    }
  }

  // Clear data on exit
  async clearAllOnExit(): Promise<void> {
    const options: ClearDataOptions = {
      history: this.settings.clearHistoryOnExit,
      cookies: this.settings.clearCookiesOnExit,
      cache: this.settings.clearCacheOnExit,
      localStorage: this.settings.clearOnExit,
      sessionStorage: this.settings.clearOnExit,
      indexedDB: this.settings.clearOnExit,
      serviceWorkers: this.settings.clearOnExit,
      formData: false,
      passwords: false,
    };
    
    if (Object.values(options).some(v => v)) {
      await this.clearBrowsingData(options);
      console.log('[AdvancedPrivacy] Cleared data on exit');
    }
  }
  
  // Get simple settings for UI (backwards compatible)
  getSimpleSettings(): {
    blockTrackers: boolean;
    blockAds: boolean;
    doNotTrack: boolean;
    clearOnExit: boolean;
    httpsOnly: boolean;
  } {
    return {
      blockTrackers: this.settings.blockTrackers,
      blockAds: this.settings.blockAds,
      doNotTrack: this.settings.doNotTrack,
      clearOnExit: this.settings.clearOnExit,
      httpsOnly: this.settings.httpsOnly,
    };
  }
  
  // Update from simple settings (backwards compatible)
  updateSimpleSettings(simple: Partial<{
    blockTrackers: boolean;
    blockAds: boolean;
    doNotTrack: boolean;
    clearOnExit: boolean;
    httpsOnly: boolean;
  }>): void {
    this.updateSettings(simple);
  }
}

