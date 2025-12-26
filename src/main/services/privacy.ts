import { session } from 'electron';
import { DatabaseService } from './database';

interface PrivacySettings {
  blockTrackers: boolean;
  blockAds: boolean;
  doNotTrack: boolean;
  clearOnExit: boolean;
  httpsOnly: boolean;
}

interface ClearDataOptions {
  history: boolean;
  cookies: boolean;
  cache: boolean;
  localStorage: boolean;
  sessionStorage: boolean;
  formData: boolean;
  passwords: boolean;
}

// Only block aggressive third-party trackers, NOT first-party Google/essential services
const TRACKER_DOMAINS = [
  'hotjar.com',
  'mixpanel.com',
  'amplitude.com',
  'segment.io',
  'segment.com',
  'optimizely.com',
  'crazyegg.com',
  'mouseflow.com',
  'fullstory.com',
  'heap.io',
  'heapanalytics.com',
  'tapad.com',
  'liveramp.com',
  'bluekai.com',
  'exelator.com',
  'quantserve.com',
  'scorecardresearch.com',
];

// Only block obvious ad networks, not Google's core services
const AD_DOMAINS = [
  'popads.net',
  'propellerads.com',
  'adsterra.com',
  'mgid.com',
  'revcontent.com',
  'adblade.com',
  'bidvertiser.com',
  'infolinks.com',
  'zedo.com',
];

export class PrivacyService {
  private db: DatabaseService;
  private settings: PrivacySettings = {
    blockTrackers: false, // Disabled by default to avoid breaking sites
    blockAds: false,
    doNotTrack: true,
    clearOnExit: false,
    httpsOnly: false, // Disabled - causes redirect issues
  };
  private isSetup: boolean = false;

  constructor(db: DatabaseService) {
    this.db = db;
    this.loadSettings();
    this.setupRequestInterception();
  }

  private loadSettings(): void {
    const saved = this.db.getSetting('privacy_settings');
    if (saved) {
      this.settings = { ...this.settings, ...saved };
    }
  }

  private setupRequestInterception(): void {
    if (this.isSetup) return;
    this.isSetup = true;

    const ses = session.defaultSession;

    // Single consolidated request handler
    ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
      // Skip for main frame navigation - never block page loads
      if (details.resourceType === 'mainFrame') {
        callback({});
        return;
      }

      const url = details.url.toLowerCase();
      let shouldBlock = false;

      // Only block if settings are enabled
      if (this.settings.blockTrackers) {
        shouldBlock = TRACKER_DOMAINS.some(domain => url.includes(domain));
      }

      if (!shouldBlock && this.settings.blockAds) {
        shouldBlock = AD_DOMAINS.some(domain => url.includes(domain));
      }

      callback({ cancel: shouldBlock });
    });

    // Set Do Not Track header (non-blocking)
    ses.webRequest.onBeforeSendHeaders({ urls: ['*://*/*'] }, (details, callback) => {
      const headers = { ...details.requestHeaders };

      if (this.settings.doNotTrack) {
        headers['DNT'] = '1';
        headers['Sec-GPC'] = '1';
      }

      callback({ requestHeaders: headers });
    });
  }

  getSettings(): PrivacySettings {
    return { ...this.settings };
  }

  updateSettings(newSettings: Partial<PrivacySettings>): PrivacySettings {
    this.settings = { ...this.settings, ...newSettings };
    this.db.setSetting('privacy_settings', this.settings);
    return this.settings;
  }

  async clearBrowsingData(options: ClearDataOptions): Promise<{ success: boolean; cleared: string[] }> {
    const cleared: string[] = [];
    const ses = session.defaultSession;

    try {
      if (options.cache) {
        await ses.clearCache();
        cleared.push('cache');
      }

      if (options.cookies) {
        await ses.clearStorageData({ storages: ['cookies'] });
        cleared.push('cookies');
      }

      if (options.localStorage) {
        await ses.clearStorageData({ storages: ['localstorage'] });
        cleared.push('localStorage');
      }

      if (options.history) {
        this.db.clearHistory();
        cleared.push('history');
      }

      if (options.formData) {
        await ses.clearStorageData({ storages: ['indexdb', 'websql'] });
        cleared.push('formData');
      }

      return { success: true, cleared };
    } catch (error) {
      console.error('Error clearing browsing data:', error);
      return { success: false, cleared };
    }
  }

  async clearAllOnExit(): Promise<void> {
    if (this.settings.clearOnExit) {
      await this.clearBrowsingData({
        history: true,
        cookies: true,
        cache: true,
        localStorage: true,
        sessionStorage: true,
        formData: true,
        passwords: false,
      });
    }
  }
}
