import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as crypto from 'crypto';
import { execSync } from 'child_process';
import initSqlJs from 'sql.js';
import { v4 as uuidv4 } from 'uuid';
import { safeStorage, dialog } from 'electron';
import { DatabaseService } from './database';

/**
 * CSV Password Import Format (Chrome/Brave/Firefox standard):
 * name,url,username,password
 * or
 * name,url,username,password,note
 */
interface CSVPasswordEntry {
  name: string;
  url: string;
  username: string;
  password: string;
  note?: string;
}

interface BrowserInfo {
  name: string;
  id: string;
  icon: string;
  available: boolean;
  paths: {
    history?: string;
    bookmarks?: string;
    cookies?: string;
    passwords?: string;
  };
}

interface ImportOptions {
  history: boolean;
  bookmarks: boolean;
  passwords: boolean;
  cookies: boolean;
}

interface ImportResult {
  success: boolean;
  imported: {
    history: number;
    bookmarks: number;
    passwords: number;
    cookies: number;
  };
  errors: string[];
}

export class BrowserImportService {
  private platform: string;
  private homeDir: string;
  private SQL: any = null;
  private encryptionKeyCache: Map<string, Buffer | null> = new Map();

  constructor() {
    this.platform = process.platform;
    this.homeDir = os.homedir();
  }

  private async initSQL(): Promise<void> {
    if (!this.SQL) {
      this.SQL = await initSqlJs();
    }
  }

  /**
   * Get all Chrome profiles on this machine
   */
  getAllChromeProfiles(): { name: string; path: string }[] {
    const profiles: { name: string; path: string }[] = [];
    let chromeUserDataPath = '';

    if (this.platform === 'darwin') {
      chromeUserDataPath = path.join(this.homeDir, 'Library/Application Support/Google/Chrome');
    } else if (this.platform === 'win32') {
      chromeUserDataPath = path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/User Data');
    }

    if (!chromeUserDataPath || !fs.existsSync(chromeUserDataPath)) {
      return profiles;
    }

    try {
      const entries = fs.readdirSync(chromeUserDataPath, { withFileTypes: true });
      
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        
        // Check if it's a profile directory (Default, Profile 1, Profile 2, etc.)
        if (entry.name === 'Default' || entry.name.startsWith('Profile ')) {
          const profilePath = path.join(chromeUserDataPath, entry.name);
          const loginDataPath = path.join(profilePath, 'Login Data');
          
          // Get profile name from Preferences file
          let profileName = entry.name;
          try {
            const prefsPath = path.join(profilePath, 'Preferences');
            if (fs.existsSync(prefsPath)) {
              const prefs = JSON.parse(fs.readFileSync(prefsPath, 'utf-8'));
              profileName = prefs.profile?.name || prefs.account_info?.[0]?.full_name || entry.name;
            }
          } catch {}
          
          if (fs.existsSync(loginDataPath)) {
            profiles.push({
              name: profileName,
              path: profilePath,
            });
          }
        }
      }
    } catch (error) {
      console.error('Error scanning Chrome profiles:', error);
    }

    return profiles;
  }

  /**
   * One-click import ALL data from ALL Chrome profiles
   */
  async importAllChromeProfiles(db: DatabaseService): Promise<{
    success: boolean;
    profiles: { name: string; passwords: number; cookies: number; history: number; bookmarks: number }[];
    totalPasswords: number;
    totalCookies: number;
    errors: string[];
  }> {
    const result = {
      success: true,
      profiles: [] as { name: string; passwords: number; cookies: number; history: number; bookmarks: number }[],
      totalPasswords: 0,
      totalCookies: 0,
      errors: [] as string[],
    };

    await this.initSQL();

    // Get encryption key ONCE at the start
    console.log('Attempting to get Chrome encryption key...');
    const encryptionKey = await this.getChromeEncryptionKey('chrome');
    
    if (!encryptionKey) {
      console.log('Failed to get encryption key');
      result.errors.push('Could not access Chrome encryption key. Please allow Keychain access and ensure Chrome is installed.');
      // Continue without password import - we can still import history and bookmarks
    } else {
      console.log('Got encryption key, length:', encryptionKey.length);
      // Cache the key to avoid repeated Keychain prompts
      this.encryptionKeyCache.set('chrome', encryptionKey);
    }

    const profiles = this.getAllChromeProfiles();
    
    if (profiles.length === 0) {
      result.errors.push('No Chrome profiles found');
      result.success = false;
      return result;
    }

    for (const profile of profiles) {
      const profileResult = {
        name: profile.name,
        passwords: 0,
        cookies: 0,
        history: 0,
        bookmarks: 0,
      };

      try {
        // Import passwords (only if we have the encryption key)
        if (encryptionKey) {
          const loginDataPath = path.join(profile.path, 'Login Data');
          if (fs.existsSync(loginDataPath)) {
            console.log('Importing passwords from:', loginDataPath);
            try {
              const passwords = await this.importPasswordsFromPath(loginDataPath, encryptionKey);
              console.log('Found', passwords.length, 'passwords to import');
              for (const entry of passwords) {
                try {
                  db.run(`
                    INSERT OR REPLACE INTO saved_passwords (id, domain, username, password_encrypted, created_at)
                    VALUES (?, ?, ?, ?, ?)
                  `, [uuidv4(), entry.domain, entry.username, entry.passwordEncrypted, entry.createdAt]);
                  profileResult.passwords++;
                } catch {}
              }
            } catch (err: any) {
              console.log('Password import error:', err.message);
            }
          }
        }

        // Import cookies (only if we have the encryption key)
        if (encryptionKey) {
          const cookiesPath = path.join(profile.path, 'Cookies');
          const networkCookiesPath = path.join(profile.path, 'Network', 'Cookies');
          const actualCookiesPath = fs.existsSync(networkCookiesPath) ? networkCookiesPath : cookiesPath;
          
          if (fs.existsSync(actualCookiesPath)) {
            const cookies = await this.importCookiesFromPath(actualCookiesPath, encryptionKey);
          
            // Ensure table exists
            db.run(`
              CREATE TABLE IF NOT EXISTS imported_cookies (
                id TEXT PRIMARY KEY,
                domain TEXT NOT NULL,
                name TEXT NOT NULL,
                value_encrypted TEXT,
                path TEXT DEFAULT '/',
                expires_at TEXT,
                secure INTEGER DEFAULT 0,
                http_only INTEGER DEFAULT 0,
                imported_at TEXT DEFAULT CURRENT_TIMESTAMP
              )
            `);
            
            for (const cookie of cookies) {
              try {
                db.run(`
                  INSERT OR REPLACE INTO imported_cookies (id, domain, name, value_encrypted, path, expires_at, secure, http_only)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                `, [uuidv4(), cookie.domain, cookie.name, cookie.valueEncrypted, cookie.path, cookie.expiresAt, cookie.secure ? 1 : 0, cookie.httpOnly ? 1 : 0]);
                profileResult.cookies++;
              } catch {}
            }
          }
        }

        // Import history
        const historyPath = path.join(profile.path, 'History');
        if (fs.existsSync(historyPath)) {
          try {
            const historyEntries = await this.importHistory('chrome', historyPath);
            if (historyEntries.length > 0) {
              db.bulkInsertHistory(historyEntries, null);
              profileResult.history = historyEntries.length;
            }
          } catch {}
        }

        // Import bookmarks
        const bookmarksPath = path.join(profile.path, 'Bookmarks');
        if (fs.existsSync(bookmarksPath)) {
          try {
            const bookmarkEntries = await this.importBookmarks('chrome', bookmarksPath);
            if (bookmarkEntries.length > 0) {
              db.bulkInsertBookmarks(bookmarkEntries, null);
              profileResult.bookmarks = bookmarkEntries.length;
            }
          } catch {}
        }

        result.profiles.push(profileResult);
        result.totalPasswords += profileResult.passwords;
        result.totalCookies += profileResult.cookies;

      } catch (error: any) {
        result.errors.push(`Error importing profile "${profile.name}": ${error.message}`);
      }
    }

    result.success = result.totalPasswords > 0 || result.totalCookies > 0 || result.profiles.some(p => p.history > 0 || p.bookmarks > 0);
    return result;
  }

  private async importPasswordsFromPath(loginDataPath: string, encryptionKey: Buffer): Promise<any[]> {
    const tempPath = path.join(os.tmpdir(), `lockin_passwords_${Date.now()}_${Math.random().toString(36).slice(2)}.db`);
    fs.copyFileSync(loginDataPath, tempPath);

    try {
      const buffer = fs.readFileSync(tempPath);
      const db = new this.SQL.Database(buffer);
      const entries: any[] = [];
      let successCount = 0;
      let failCount = 0;

      // Use exec to get raw results including blobs
      const results = db.exec(`
        SELECT origin_url, username_value, password_value, date_created
        FROM logins
        WHERE username_value != '' AND password_value IS NOT NULL
        ORDER BY date_created DESC
      `);

      if (results.length > 0) {
        const rows = results[0].values;
        const columns = results[0].columns;
        
        for (const row of rows) {
          const origin_url = row[0] as string;
          const username = row[1] as string;
          const passwordBlob = row[2];
          const date_created = row[3] as number;
          
          if (!username || !passwordBlob) continue;
          
          try {
            // Handle the password blob - could be Uint8Array or Buffer
            let passwordBuffer: Buffer;
            if (passwordBlob instanceof Uint8Array) {
              passwordBuffer = Buffer.from(passwordBlob);
            } else if (Buffer.isBuffer(passwordBlob)) {
              passwordBuffer = passwordBlob;
            } else if (typeof passwordBlob === 'string') {
              // Some versions store as hex string
              passwordBuffer = Buffer.from(passwordBlob, 'binary');
            } else {
              continue;
            }
            
            if (passwordBuffer.length < 4) continue;
            
            const decryptedPassword = await this.decryptChromePassword(passwordBuffer, encryptionKey);
            
            if (decryptedPassword && decryptedPassword.length > 0) {
              const reEncrypted = this.encryptForStorage(decryptedPassword);
              const chromeEpoch = 11644473600000000;
              const timestamp = date_created 
                ? (Number(date_created) - chromeEpoch) / 1000
                : Date.now();

              entries.push({
                domain: this.getDomainFromUrl(origin_url),
                username: username,
                passwordEncrypted: reEncrypted,
                createdAt: new Date(timestamp).toISOString(),
              });
              successCount++;
            }
          } catch (err) {
            failCount++;
            // Silent fail for individual passwords
          }
        }
      }
      
      console.log(`Password import: ${successCount} succeeded, ${failCount} failed`);
      db.close();
      fs.unlinkSync(tempPath);

      return entries;
    } catch (error) {
      try { fs.unlinkSync(tempPath); } catch {}
      throw error;
    }
  }

  private async importCookiesFromPath(cookiesPath: string, encryptionKey: Buffer): Promise<any[]> {
    const tempPath = path.join(os.tmpdir(), `lockin_cookies_${Date.now()}_${Math.random().toString(36).slice(2)}.db`);
    fs.copyFileSync(cookiesPath, tempPath);

    try {
      const buffer = fs.readFileSync(tempPath);
      const db = new this.SQL.Database(buffer);
      const entries: any[] = [];

      let stmt;
      try {
        stmt = db.prepare(`
          SELECT host_key, name, encrypted_value, path, expires_utc, is_secure, is_httponly
          FROM cookies
          ORDER BY last_access_utc DESC
          LIMIT 2000
        `);
      } catch {
        stmt = db.prepare(`
          SELECT host_key, name, value, path, expires_utc, secure, httponly
          FROM cookies
          LIMIT 2000
        `);
      }

      while (stmt.step()) {
        const row = stmt.getAsObject();
        
        try {
          let decryptedValue = '';
          const encryptedValue = row.encrypted_value as Uint8Array;
          
          if (encryptedValue && encryptedValue.length > 0) {
            try {
              decryptedValue = await this.decryptChromePassword(encryptedValue, encryptionKey);
            } catch {}
          }

          const reEncrypted = decryptedValue ? this.encryptForStorage(decryptedValue) : '';
          const chromeEpoch = 11644473600000000;
          const expiresAt = row.expires_utc 
            ? new Date((Number(row.expires_utc) - chromeEpoch) / 1000).toISOString()
            : null;

          entries.push({
            domain: row.host_key,
            name: row.name,
            valueEncrypted: reEncrypted,
            path: row.path || '/',
            expiresAt,
            secure: row.is_secure === 1 || row.secure === 1,
            httpOnly: row.is_httponly === 1 || row.httponly === 1,
          });
        } catch {}
      }
      stmt.free();
      db.close();
      fs.unlinkSync(tempPath);

      return entries;
    } catch (error) {
      try { fs.unlinkSync(tempPath); } catch {}
      throw error;
    }
  }

  private getBrowserPaths(): Record<string, BrowserInfo> {
    const browsers: Record<string, BrowserInfo> = {};

    if (this.platform === 'darwin') {
      browsers.chrome = {
        name: 'Google Chrome',
        id: 'chrome',
        icon: 'chrome',
        available: false,
        paths: {
          history: path.join(this.homeDir, 'Library/Application Support/Google/Chrome/Default/History'),
          bookmarks: path.join(this.homeDir, 'Library/Application Support/Google/Chrome/Default/Bookmarks'),
          cookies: path.join(this.homeDir, 'Library/Application Support/Google/Chrome/Default/Cookies'),
          passwords: path.join(this.homeDir, 'Library/Application Support/Google/Chrome/Default/Login Data'),
        },
      };

      browsers.firefox = {
        name: 'Firefox',
        id: 'firefox',
        icon: 'firefox',
        available: false,
        paths: {
          history: this.findFirefoxProfile('darwin'),
          bookmarks: this.findFirefoxProfile('darwin'),
        },
      };

      browsers.safari = {
        name: 'Safari',
        id: 'safari',
        icon: 'safari',
        available: false,
        paths: {
          history: path.join(this.homeDir, 'Library/Safari/History.db'),
          bookmarks: path.join(this.homeDir, 'Library/Safari/Bookmarks.plist'),
          cookies: path.join(this.homeDir, 'Library/Cookies/Cookies.binarycookies'),
          // Safari passwords are in Keychain - requires special access
        },
      };

      browsers.edge = {
        name: 'Microsoft Edge',
        id: 'edge',
        icon: 'edge',
        available: false,
        paths: {
          history: path.join(this.homeDir, 'Library/Application Support/Microsoft Edge/Default/History'),
          bookmarks: path.join(this.homeDir, 'Library/Application Support/Microsoft Edge/Default/Bookmarks'),
          cookies: path.join(this.homeDir, 'Library/Application Support/Microsoft Edge/Default/Cookies'),
          passwords: path.join(this.homeDir, 'Library/Application Support/Microsoft Edge/Default/Login Data'),
        },
      };

      browsers.brave = {
        name: 'Brave',
        id: 'brave',
        icon: 'brave',
        available: false,
        paths: {
          history: path.join(this.homeDir, 'Library/Application Support/BraveSoftware/Brave-Browser/Default/History'),
          bookmarks: path.join(this.homeDir, 'Library/Application Support/BraveSoftware/Brave-Browser/Default/Bookmarks'),
        },
      };

      browsers.arc = {
        name: 'Arc',
        id: 'arc',
        icon: 'arc',
        available: false,
        paths: {
          history: path.join(this.homeDir, 'Library/Application Support/Arc/User Data/Default/History'),
          bookmarks: path.join(this.homeDir, 'Library/Application Support/Arc/User Data/Default/Bookmarks'),
        },
      };

      browsers.opera = {
        name: 'Opera',
        id: 'opera',
        icon: 'opera',
        available: false,
        paths: {
          history: path.join(this.homeDir, 'Library/Application Support/com.operasoftware.Opera/History'),
          bookmarks: path.join(this.homeDir, 'Library/Application Support/com.operasoftware.Opera/Bookmarks'),
        },
      };

      browsers.vivaldi = {
        name: 'Vivaldi',
        id: 'vivaldi',
        icon: 'vivaldi',
        available: false,
        paths: {
          history: path.join(this.homeDir, 'Library/Application Support/Vivaldi/Default/History'),
          bookmarks: path.join(this.homeDir, 'Library/Application Support/Vivaldi/Default/Bookmarks'),
        },
      };
    } else if (this.platform === 'win32') {
      const localAppData = process.env.LOCALAPPDATA || path.join(this.homeDir, 'AppData/Local');
      const appData = process.env.APPDATA || path.join(this.homeDir, 'AppData/Roaming');

      browsers.chrome = {
        name: 'Google Chrome',
        id: 'chrome',
        icon: 'chrome',
        available: false,
        paths: {
          history: path.join(localAppData, 'Google/Chrome/User Data/Default/History'),
          bookmarks: path.join(localAppData, 'Google/Chrome/User Data/Default/Bookmarks'),
          cookies: path.join(localAppData, 'Google/Chrome/User Data/Default/Network/Cookies'),
          passwords: path.join(localAppData, 'Google/Chrome/User Data/Default/Login Data'),
        },
      };

      browsers.firefox = {
        name: 'Firefox',
        id: 'firefox',
        icon: 'firefox',
        available: false,
        paths: {
          history: this.findFirefoxProfile('win32'),
          bookmarks: this.findFirefoxProfile('win32'),
        },
      };

      browsers.edge = {
        name: 'Microsoft Edge',
        id: 'edge',
        icon: 'edge',
        available: false,
        paths: {
          history: path.join(localAppData, 'Microsoft/Edge/User Data/Default/History'),
          bookmarks: path.join(localAppData, 'Microsoft/Edge/User Data/Default/Bookmarks'),
          cookies: path.join(localAppData, 'Microsoft/Edge/User Data/Default/Network/Cookies'),
          passwords: path.join(localAppData, 'Microsoft/Edge/User Data/Default/Login Data'),
        },
      };

      browsers.brave = {
        name: 'Brave',
        id: 'brave',
        icon: 'brave',
        available: false,
        paths: {
          history: path.join(localAppData, 'BraveSoftware/Brave-Browser/User Data/Default/History'),
          bookmarks: path.join(localAppData, 'BraveSoftware/Brave-Browser/User Data/Default/Bookmarks'),
        },
      };

      browsers.opera = {
        name: 'Opera',
        id: 'opera',
        icon: 'opera',
        available: false,
        paths: {
          history: path.join(appData, 'Opera Software/Opera Stable/History'),
          bookmarks: path.join(appData, 'Opera Software/Opera Stable/Bookmarks'),
        },
      };

      browsers.vivaldi = {
        name: 'Vivaldi',
        id: 'vivaldi',
        icon: 'vivaldi',
        available: false,
        paths: {
          history: path.join(localAppData, 'Vivaldi/User Data/Default/History'),
          bookmarks: path.join(localAppData, 'Vivaldi/User Data/Default/Bookmarks'),
        },
      };
    }

    // Check availability
    for (const browser of Object.values(browsers)) {
      browser.available = this.checkBrowserAvailability(browser);
    }

    return browsers;
  }

  private findFirefoxProfile(platform: string): string | undefined {
    let profilesPath: string;
    
    if (platform === 'darwin') {
      profilesPath = path.join(this.homeDir, 'Library/Application Support/Firefox/Profiles');
    } else if (platform === 'win32') {
      profilesPath = path.join(process.env.APPDATA || '', 'Mozilla/Firefox/Profiles');
    } else {
      profilesPath = path.join(this.homeDir, '.mozilla/firefox');
    }

    try {
      if (fs.existsSync(profilesPath)) {
        const profiles = fs.readdirSync(profilesPath);
        const defaultProfile = profiles.find(p => 
          p.endsWith('.default') || 
          p.endsWith('.default-release') ||
          p.includes('default')
        );
        if (defaultProfile) {
          return path.join(profilesPath, defaultProfile, 'places.sqlite');
        }
      }
    } catch {}

    return undefined;
  }

  private checkBrowserAvailability(browser: BrowserInfo): boolean {
    for (const filePath of Object.values(browser.paths)) {
      if (filePath && fs.existsSync(filePath)) {
        return true;
      }
    }
    return false;
  }

  getAvailableBrowsers(): BrowserInfo[] {
    const browsers = this.getBrowserPaths();
    return Object.values(browsers).filter(b => b.available);
  }

  /**
   * Import passwords from a CSV file (industry standard method used by Brave, Firefox, etc.)
   * Chrome CSV format: name,url,username,password
   */
  async importPasswordsFromCSV(db: DatabaseService): Promise<{
    success: boolean;
    count: number;
    errors: string[];
  }> {
    const result = {
      success: false,
      count: 0,
      errors: [] as string[],
    };

    try {
      // Open file dialog
      const dialogResult = await dialog.showOpenDialog({
        title: 'Import Passwords from CSV',
        filters: [
          { name: 'CSV Files', extensions: ['csv'] },
          { name: 'All Files', extensions: ['*'] },
        ],
        properties: ['openFile'],
        message: 'Select a password CSV file exported from Chrome, Brave, Firefox, or another browser',
      });

      if (dialogResult.canceled || !dialogResult.filePaths[0]) {
        result.errors.push('Import cancelled');
        return result;
      }

      const csvPath = dialogResult.filePaths[0];
      const csvContent = fs.readFileSync(csvPath, 'utf-8');
      
      // Parse CSV
      const entries = this.parsePasswordCSV(csvContent);
      
      if (entries.length === 0) {
        result.errors.push('No valid password entries found in CSV file');
        return result;
      }

      // Ensure table exists
      db.run(`
        CREATE TABLE IF NOT EXISTS saved_passwords (
          id TEXT PRIMARY KEY,
          domain TEXT NOT NULL,
          username TEXT NOT NULL,
          password_encrypted TEXT NOT NULL,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
      `);

      // Import each password
      for (const entry of entries) {
        try {
          const domain = this.getDomainFromUrl(entry.url);
          const encryptedPassword = this.encryptForStorage(entry.password);
          
          db.run(`
            INSERT OR REPLACE INTO saved_passwords (id, domain, username, password_encrypted, created_at)
            VALUES (?, ?, ?, ?, ?)
          `, [uuidv4(), domain, entry.username, encryptedPassword, new Date().toISOString()]);
          
          result.count++;
        } catch (err) {
          // Skip individual failures
        }
      }

      result.success = result.count > 0;
      
      // Security: Suggest deleting the CSV file
      if (result.success) {
        console.log(`Successfully imported ${result.count} passwords`);
      }

    } catch (error: any) {
      result.errors.push(`Import failed: ${error.message}`);
    }

    return result;
  }

  /**
   * Parse Chrome/Brave/Firefox password CSV format
   */
  private parsePasswordCSV(csvContent: string): CSVPasswordEntry[] {
    const entries: CSVPasswordEntry[] = [];
    const lines = csvContent.split('\n');
    
    if (lines.length < 2) return entries;

    // Parse header to determine column order
    const header = this.parseCSVLine(lines[0].trim().toLowerCase());
    const nameIdx = header.findIndex(h => h === 'name' || h === 'title');
    const urlIdx = header.findIndex(h => h === 'url' || h === 'login_uri' || h === 'origin_url');
    const usernameIdx = header.findIndex(h => h === 'username' || h === 'login_username' || h === 'username_value');
    const passwordIdx = header.findIndex(h => h === 'password' || h === 'login_password' || h === 'password_value');
    const noteIdx = header.findIndex(h => h === 'note' || h === 'notes');

    // Skip header, parse data rows
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      const values = this.parseCSVLine(line);
      
      if (values.length < 4) continue;

      const url = urlIdx >= 0 ? values[urlIdx] : values[1];
      const username = usernameIdx >= 0 ? values[usernameIdx] : values[2];
      const password = passwordIdx >= 0 ? values[passwordIdx] : values[3];

      // Skip if essential fields are empty
      if (!url || !username || !password) continue;

      entries.push({
        name: nameIdx >= 0 ? values[nameIdx] : '',
        url,
        username,
        password,
        note: noteIdx >= 0 ? values[noteIdx] : undefined,
      });
    }

    return entries;
  }

  /**
   * Parse a single CSV line, handling quoted fields
   */
  private parseCSVLine(line: string): string[] {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;
    
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      const nextChar = line[i + 1];
      
      if (char === '"') {
        if (inQuotes && nextChar === '"') {
          // Escaped quote
          current += '"';
          i++;
        } else {
          // Toggle quote mode
          inQuotes = !inQuotes;
        }
      } else if (char === ',' && !inQuotes) {
        result.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    
    result.push(current.trim());
    return result;
  }

  /**
   * Open browser to Chrome password export page
   */
  getChromePasswordExportInstructions(): string {
    return `To export your Chrome passwords:

1. Open Chrome
2. Go to: chrome://settings/passwords
3. Click the ⋮ menu next to "Saved Passwords"
4. Click "Export passwords"
5. Enter your Mac password when prompted
6. Save the CSV file
7. Come back here and click "Import from CSV"

Note: Delete the CSV file after import for security.`;
  }

  async importData(
    browserId: string, 
    options: ImportOptions, 
    profileId: string | null,
    db: DatabaseService
  ): Promise<ImportResult> {
    const browsers = this.getBrowserPaths();
    const browser = browsers[browserId];

    if (!browser || !browser.available) {
      return {
        success: false,
        imported: { history: 0, bookmarks: 0, passwords: 0, cookies: 0 },
        errors: ['Browser not found or not available'],
      };
    }

    const result: ImportResult = {
      success: true,
      imported: { history: 0, bookmarks: 0, passwords: 0, cookies: 0 },
      errors: [],
    };

    try {
      await this.initSQL();

      if (options.history && browser.paths.history) {
        try {
          const historyEntries = await this.importHistory(browserId, browser.paths.history);
          if (historyEntries.length > 0) {
            db.bulkInsertHistory(historyEntries, profileId);
            result.imported.history = historyEntries.length;
          }
        } catch (error) {
          result.errors.push(`History import failed: ${error}`);
        }
      }

      if (options.bookmarks && browser.paths.bookmarks) {
        try {
          const bookmarkEntries = await this.importBookmarks(browserId, browser.paths.bookmarks);
          if (bookmarkEntries.length > 0) {
            db.bulkInsertBookmarks(bookmarkEntries, profileId);
            result.imported.bookmarks = bookmarkEntries.length;
          }
        } catch (error) {
          result.errors.push(`Bookmarks import failed: ${error}`);
        }
      }

      if (options.passwords && browser.paths.passwords) {
        try {
          const passwordEntries = await this.importPasswords(browserId, browser.paths.passwords);
          if (passwordEntries.length > 0) {
            // Save passwords to our database
            for (const entry of passwordEntries) {
              db.run(`
                INSERT OR REPLACE INTO saved_passwords (id, domain, username, password_encrypted, created_at)
                VALUES (?, ?, ?, ?, ?)
              `, [uuidv4(), entry.domain, entry.username, entry.passwordEncrypted, entry.createdAt]);
            }
            result.imported.passwords = passwordEntries.length;
          }
        } catch (error: any) {
          result.errors.push(`Password import failed: ${error.message || error}`);
        }
      }

      if (options.cookies && browser.paths.cookies) {
        try {
          const cookieEntries = await this.importCookies(browserId, browser.paths.cookies);
          if (cookieEntries.length > 0) {
            // Save cookies to our database
            db.run(`
              CREATE TABLE IF NOT EXISTS imported_cookies (
                id TEXT PRIMARY KEY,
                domain TEXT NOT NULL,
                name TEXT NOT NULL,
                value_encrypted TEXT,
                path TEXT DEFAULT '/',
                expires_at TEXT,
                secure INTEGER DEFAULT 0,
                http_only INTEGER DEFAULT 0,
                imported_at TEXT DEFAULT CURRENT_TIMESTAMP
              )
            `);
            
            for (const cookie of cookieEntries) {
              db.run(`
                INSERT OR REPLACE INTO imported_cookies (id, domain, name, value_encrypted, path, expires_at, secure, http_only)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              `, [uuidv4(), cookie.domain, cookie.name, cookie.valueEncrypted, cookie.path, cookie.expiresAt, cookie.secure ? 1 : 0, cookie.httpOnly ? 1 : 0]);
            }
            result.imported.cookies = cookieEntries.length;
          }
        } catch (error: any) {
          result.errors.push(`Cookie import failed: ${error.message || error}`);
        }
      }

      result.success = result.errors.length === 0 || 
        (result.imported.history > 0 || result.imported.bookmarks > 0);

    } catch (error) {
      result.success = false;
      result.errors.push(`Import failed: ${error}`);
    }

    return result;
  }

  private async importHistory(browserId: string, historyPath: string): Promise<any[]> {
    if (!fs.existsSync(historyPath)) {
      throw new Error('History file not found');
    }

    // Copy the database file to avoid lock issues
    const tempPath = path.join(os.tmpdir(), `lockin_history_${Date.now()}.db`);
    fs.copyFileSync(historyPath, tempPath);

    try {
      const buffer = fs.readFileSync(tempPath);
      const db = new this.SQL.Database(buffer);
      const entries: any[] = [];

      if (['chrome', 'edge', 'brave', 'arc', 'opera', 'vivaldi'].includes(browserId)) {
        // Chromium-based browsers
        const stmt = db.prepare(`
          SELECT url, title, last_visit_time, visit_count
          FROM urls
          WHERE url LIKE 'http%'
          ORDER BY last_visit_time DESC
          LIMIT 10000
        `);

        while (stmt.step()) {
          const row = stmt.getAsObject();
          // Chrome timestamp: microseconds since 1601-01-01
          const chromeEpoch = 11644473600000000;
          const timestamp = (Number(row.last_visit_time) - chromeEpoch) / 1000;
          
          entries.push({
            url: row.url,
            title: row.title || this.getDomainFromUrl(row.url as string),
            visited_at: new Date(timestamp).toISOString(),
            visit_count: row.visit_count || 1,
          });
        }
        stmt.free();
      } else if (browserId === 'firefox') {
        const stmt = db.prepare(`
          SELECT url, title, last_visit_date, visit_count
          FROM moz_places
          WHERE url LIKE 'http%'
          ORDER BY last_visit_date DESC
          LIMIT 10000
        `);

        while (stmt.step()) {
          const row = stmt.getAsObject();
          // Firefox timestamp: microseconds since Unix epoch
          const timestamp = Number(row.last_visit_date) / 1000;
          
          entries.push({
            url: row.url,
            title: row.title || this.getDomainFromUrl(row.url as string),
            visited_at: new Date(timestamp).toISOString(),
            visit_count: row.visit_count || 1,
          });
        }
        stmt.free();
      } else if (browserId === 'safari') {
        try {
          const stmt = db.prepare(`
            SELECT 
              hi.url,
              hv.title,
              hv.visit_time
            FROM history_items hi
            JOIN history_visits hv ON hi.id = hv.history_item
            WHERE hi.url LIKE 'http%'
            ORDER BY hv.visit_time DESC
            LIMIT 10000
          `);

          while (stmt.step()) {
            const row = stmt.getAsObject();
            // Safari timestamp: seconds since 2001-01-01 (Mac epoch)
            const macEpoch = 978307200;
            const timestamp = (Number(row.visit_time) + macEpoch) * 1000;
            
            entries.push({
              url: row.url,
              title: row.title || this.getDomainFromUrl(row.url as string),
              visited_at: new Date(timestamp).toISOString(),
              visit_count: 1,
            });
          }
          stmt.free();
        } catch {
          // Safari might have different schema versions
        }
      }

      db.close();
      fs.unlinkSync(tempPath);

      return entries;
    } catch (error) {
      try { fs.unlinkSync(tempPath); } catch {}
      throw error;
    }
  }

  private async importBookmarks(browserId: string, bookmarksPath: string): Promise<any[]> {
    if (!fs.existsSync(bookmarksPath)) {
      throw new Error('Bookmarks file not found');
    }

    if (['chrome', 'edge', 'brave', 'arc', 'opera', 'vivaldi'].includes(browserId)) {
      // Chromium-based browsers use JSON
      const data = JSON.parse(fs.readFileSync(bookmarksPath, 'utf-8'));
      return this.extractChromeBookmarks(data.roots);
    } else if (browserId === 'firefox') {
      // Firefox uses SQLite
      const tempPath = path.join(os.tmpdir(), `lockin_bookmarks_${Date.now()}.db`);
      fs.copyFileSync(bookmarksPath, tempPath);

      try {
        const buffer = fs.readFileSync(tempPath);
        const db = new this.SQL.Database(buffer);
        
        const stmt = db.prepare(`
          SELECT b.title, p.url, b.dateAdded
          FROM moz_bookmarks b
          JOIN moz_places p ON b.fk = p.id
          WHERE p.url LIKE 'http%'
          AND b.type = 1
          LIMIT 5000
        `);

        const bookmarks: any[] = [];
        while (stmt.step()) {
          const row = stmt.getAsObject();
          bookmarks.push({
            id: uuidv4(),
            url: row.url,
            title: row.title || this.getDomainFromUrl(row.url as string),
            created_at: row.dateAdded 
              ? new Date(Number(row.dateAdded) / 1000).toISOString()
              : new Date().toISOString(),
          });
        }
        stmt.free();
        db.close();
        fs.unlinkSync(tempPath);

        return bookmarks;
      } catch (error) {
        try { fs.unlinkSync(tempPath); } catch {}
        throw error;
      }
    }

    return [];
  }

  private extractChromeBookmarks(roots: any): any[] {
    const bookmarks: any[] = [];

    const traverse = (node: any, folder: string = '') => {
      if (!node) return;
      
      if (node.type === 'url' && node.url) {
        // Chrome date_added is in microseconds since 1601
        const chromeEpoch = 11644473600000000;
        const timestamp = node.date_added 
          ? (parseInt(node.date_added) - chromeEpoch) / 1000
          : Date.now();

        bookmarks.push({
          id: uuidv4(),
          url: node.url,
          title: node.name || this.getDomainFromUrl(node.url),
          folder: folder || null,
          created_at: new Date(timestamp).toISOString(),
        });
      } else if (node.children && Array.isArray(node.children)) {
        const newFolder = node.name && node.name !== 'Bookmarks Bar' && node.name !== 'Other Bookmarks'
          ? (folder ? `${folder}/${node.name}` : node.name)
          : folder;
        
        for (const child of node.children) {
          traverse(child, newFolder);
        }
      }
    };

    if (roots) {
      for (const rootKey of Object.keys(roots)) {
        traverse(roots[rootKey]);
      }
    }

    return bookmarks;
  }

  private getDomainFromUrl(url: string): string {
    try {
      return new URL(url).hostname;
    } catch {
      return url;
    }
  }

  private async importPasswords(browserId: string, passwordsPath: string): Promise<any[]> {
    if (!fs.existsSync(passwordsPath)) {
      throw new Error('Password database not found');
    }

    // Copy the database file to avoid lock issues
    const tempPath = path.join(os.tmpdir(), `lockin_passwords_${Date.now()}.db`);
    fs.copyFileSync(passwordsPath, tempPath);

    try {
      const buffer = fs.readFileSync(tempPath);
      const db = new this.SQL.Database(buffer);
      const entries: any[] = [];

      if (['chrome', 'edge', 'brave', 'arc', 'opera', 'vivaldi'].includes(browserId)) {
        // Chromium-based browsers
        // Note: Passwords are encrypted. On macOS, we need to get the key from Keychain
        const encryptionKey = await this.getChromeEncryptionKey(browserId);
        
        const stmt = db.prepare(`
          SELECT origin_url, username_value, password_value, date_created
          FROM logins
          WHERE username_value != '' AND password_value != ''
          ORDER BY date_created DESC
          LIMIT 1000
        `);

        while (stmt.step()) {
          const row = stmt.getAsObject();
          
          try {
            let decryptedPassword = '';
            const passwordBuffer = row.password_value as Uint8Array;
            
            if (passwordBuffer && passwordBuffer.length > 0) {
              decryptedPassword = await this.decryptChromePassword(passwordBuffer, encryptionKey);
            }

            if (decryptedPassword) {
              // Re-encrypt with our own encryption
              const reEncrypted = this.encryptForStorage(decryptedPassword);
              
              // Chrome timestamp: microseconds since 1601-01-01
              const chromeEpoch = 11644473600000000;
              const timestamp = row.date_created 
                ? (Number(row.date_created) - chromeEpoch) / 1000
                : Date.now();

              entries.push({
                domain: this.getDomainFromUrl(row.origin_url as string),
                username: row.username_value,
                passwordEncrypted: reEncrypted,
                createdAt: new Date(timestamp).toISOString(),
              });
            }
          } catch (decryptError) {
            // Skip entries we can't decrypt
            console.log('Could not decrypt password entry:', decryptError);
          }
        }
        stmt.free();
      }

      db.close();
      fs.unlinkSync(tempPath);

      return entries;
    } catch (error) {
      try { fs.unlinkSync(tempPath); } catch {}
      throw error;
    }
  }

  private async getChromeEncryptionKey(browserId: string): Promise<Buffer | null> {
    // Check cache first to avoid multiple Keychain prompts
    if (this.encryptionKeyCache.has(browserId)) {
      return this.encryptionKeyCache.get(browserId) || null;
    }

    let key: Buffer | null = null;

    if (this.platform === 'darwin') {
      try {
        // On macOS, Chrome stores the encryption key in Keychain
        let service = 'Chrome Safe Storage';
        if (browserId === 'edge') service = 'Microsoft Edge Safe Storage';
        else if (browserId === 'brave') service = 'Brave Safe Storage';
        else if (browserId === 'opera') service = 'Opera Safe Storage';
        else if (browserId === 'vivaldi') service = 'Vivaldi Safe Storage';
        else if (browserId === 'arc') service = 'Arc Safe Storage';
        
        // Use -g flag for generic password and -w to only output the password
        // Add -a flag to specify the account (Chrome uses 'Chrome' as account)
        let result: string;
        try {
          result = execSync(
            `security find-generic-password -s "${service}" -w 2>/dev/null`,
            { encoding: 'utf-8', timeout: 60000 }
          ).trim();
        } catch {
          // Try with account name
          result = execSync(
            `security find-generic-password -a "Chrome" -s "${service}" -w 2>/dev/null`,
            { encoding: 'utf-8', timeout: 60000 }
          ).trim();
        }
        
        if (result && result.length > 0) {
          // Derive the key using PBKDF2
          // Chrome uses 'saltysalt' as salt and 1003 iterations for macOS
          const salt = Buffer.from('saltysalt', 'utf-8');
          const iterations = 1003;
          const keyLength = 16; // 128 bits for AES-128
          
          key = crypto.pbkdf2Sync(result, salt, iterations, keyLength, 'sha1');
          console.log('Successfully derived Chrome encryption key');
        }
      } catch (error: any) {
        console.log('Keychain access error:', error.message);
        // Don't cache failures - user might allow next time
        return null;
      }
    } else if (this.platform === 'win32') {
      try {
        // On Windows, the key is in Local State file
        let localStatePath = '';
        const localAppData = process.env.LOCALAPPDATA || '';
        
        if (browserId === 'chrome') {
          localStatePath = path.join(localAppData, 'Google/Chrome/User Data/Local State');
        } else if (browserId === 'edge') {
          localStatePath = path.join(localAppData, 'Microsoft/Edge/User Data/Local State');
        }

        if (localStatePath && fs.existsSync(localStatePath)) {
          const localState = JSON.parse(fs.readFileSync(localStatePath, 'utf-8'));
          const encryptedKey = localState.os_crypt?.encrypted_key;
          
          if (encryptedKey) {
            // The key is base64 encoded and starts with "DPAPI"
            const keyBuffer = Buffer.from(encryptedKey, 'base64');
            // Remove "DPAPI" prefix (5 bytes)
            // Note: Full DPAPI decryption requires native Windows APIs
            // For now, we'll store the key for potential future use
            console.log('Windows DPAPI key found but decryption requires native module');
          }
        }
      } catch {}
    }
    
    // Cache the key
    if (key) {
      this.encryptionKeyCache.set(browserId, key);
      console.log('Cached encryption key for', browserId);
    }
    
    return key;
  }

  private async decryptChromePassword(encryptedData: Uint8Array, key: Buffer | null): Promise<string> {
    if (!key) {
      throw new Error('No encryption key available');
    }

    const data = Buffer.from(encryptedData);
    
    // Check if data is too short
    if (data.length < 3) {
      throw new Error('Data too short');
    }
    
    // Chrome v80+ uses AES-GCM with a "v10" or "v11" prefix
    const version = data.slice(0, 3).toString('utf-8');
    
    if (version === 'v10' || version === 'v11') {
      // AES-256-GCM encryption (Chrome uses 256-bit key on macOS)
      // Format: v10/v11 (3 bytes) + nonce (12 bytes) + ciphertext + tag (16 bytes)
      
      if (data.length < 3 + 12 + 16) {
        throw new Error('Encrypted data too short for v10/v11 format');
      }
      
      const nonce = data.slice(3, 3 + 12); // 12-byte nonce
      const ciphertextWithTag = data.slice(3 + 12);
      
      // The last 16 bytes are the GCM auth tag
      if (ciphertextWithTag.length < 16) {
        throw new Error('No auth tag found');
      }
      
      const authTag = ciphertextWithTag.slice(-16);
      const ciphertext = ciphertextWithTag.slice(0, -16);
      
      try {
        // Chrome on macOS uses AES-128-GCM with PBKDF2-derived 16-byte key
        const decipher = crypto.createDecipheriv('aes-128-gcm', key, nonce);
        decipher.setAuthTag(authTag);
        
        const decrypted = Buffer.concat([
          decipher.update(ciphertext),
          decipher.final()
        ]);
        
        return decrypted.toString('utf-8');
      } catch (err: any) {
        // Try without auth tag verification as fallback
        try {
          const decipher = crypto.createDecipheriv('aes-128-gcm', key, nonce);
          decipher.setAuthTag(authTag);
          decipher.setAutoPadding(false);
          
          const decrypted = decipher.update(ciphertext);
          return decrypted.toString('utf-8');
        } catch {
          throw new Error(`Failed to decrypt: ${err.message}`);
        }
      }
    } else {
      // Older encryption or unencrypted - try to return as-is if it's readable text
      const asString = data.toString('utf-8');
      // Check if it's printable ASCII
      if (/^[\x20-\x7E]+$/.test(asString)) {
        return asString;
      }
      
      // Try AES-CBC with empty IV (very old Chrome versions)
      try {
        const iv = Buffer.alloc(16, ' ');
        const decipher = crypto.createDecipheriv('aes-128-cbc', key, iv);
        decipher.setAutoPadding(true);
        
        const decrypted = Buffer.concat([
          decipher.update(data),
          decipher.final()
        ]);
        
        return decrypted.toString('utf-8');
      } catch {
        throw new Error('Failed to decrypt (unknown format)');
      }
    }
  }

  private encryptForStorage(plaintext: string): string {
    if (safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(plaintext);
      return encrypted.toString('base64');
    }
    
    // Fallback encryption
    const key = crypto.scryptSync('lockin-browser-key', 'salt', 32);
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
    let encrypted = cipher.update(plaintext, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    return iv.toString('hex') + ':' + encrypted;
  }

  private async importCookies(browserId: string, cookiesPath: string): Promise<any[]> {
    if (!fs.existsSync(cookiesPath)) {
      throw new Error('Cookies database not found');
    }

    // Copy the database file to avoid lock issues
    const tempPath = path.join(os.tmpdir(), `lockin_cookies_${Date.now()}.db`);
    fs.copyFileSync(cookiesPath, tempPath);

    try {
      const buffer = fs.readFileSync(tempPath);
      const db = new this.SQL.Database(buffer);
      const entries: any[] = [];

      if (['chrome', 'edge', 'brave', 'arc', 'opera', 'vivaldi'].includes(browserId)) {
        const encryptionKey = await this.getChromeEncryptionKey(browserId);
        
        // Try different column names (Chrome changed schema)
        let stmt;
        try {
          stmt = db.prepare(`
            SELECT host_key, name, encrypted_value, path, expires_utc, is_secure, is_httponly
            FROM cookies
            WHERE host_key NOT LIKE '%google%' AND host_key NOT LIKE '%facebook%'
            ORDER BY last_access_utc DESC
            LIMIT 500
          `);
        } catch {
          // Older schema
          stmt = db.prepare(`
            SELECT host_key, name, value, path, expires_utc, secure, httponly
            FROM cookies
            LIMIT 500
          `);
        }

        while (stmt.step()) {
          const row = stmt.getAsObject();
          
          try {
            let decryptedValue = '';
            const encryptedValue = row.encrypted_value as Uint8Array;
            
            if (encryptedValue && encryptedValue.length > 0 && encryptionKey) {
              try {
                decryptedValue = await this.decryptChromePassword(encryptedValue, encryptionKey);
              } catch {
                // Use empty value if decryption fails
              }
            }

            // Re-encrypt for our storage
            const reEncrypted = decryptedValue ? this.encryptForStorage(decryptedValue) : '';
            
            // Chrome timestamp
            const chromeEpoch = 11644473600000000;
            const expiresAt = row.expires_utc 
              ? new Date((Number(row.expires_utc) - chromeEpoch) / 1000).toISOString()
              : null;

            entries.push({
              domain: row.host_key,
              name: row.name,
              valueEncrypted: reEncrypted,
              path: row.path || '/',
              expiresAt,
              secure: row.is_secure === 1 || row.secure === 1,
              httpOnly: row.is_httponly === 1 || row.httponly === 1,
            });
          } catch {
            // Skip entries we can't process
          }
        }
        stmt.free();
      }

      db.close();
      fs.unlinkSync(tempPath);

      return entries;
    } catch (error) {
      try { fs.unlinkSync(tempPath); } catch {}
      throw error;
    }
  }
}
