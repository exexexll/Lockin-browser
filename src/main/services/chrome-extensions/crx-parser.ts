/**
 * CRX Parser - Downloads and extracts Chrome extension CRX files
 * Supports CRX2 and CRX3 formats
 * 
 * CRX3 Format:
 * [4 bytes] Magic: "Cr24"
 * [4 bytes] Version: 3
 * [4 bytes] Header length
 * [header_length bytes] Protobuf header
 * [rest] ZIP archive
 */

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { app } from 'electron';
import AdmZip from 'adm-zip';

export interface CrxManifest {
  manifest_version: 2 | 3;
  name: string;
  version: string;
  description?: string;
  icons?: Record<string, string>;
  permissions?: string[];
  optional_permissions?: string[];
  host_permissions?: string[];
  background?: {
    scripts?: string[];
    service_worker?: string;
    persistent?: boolean;
  };
  content_scripts?: Array<{
    matches: string[];
    js?: string[];
    css?: string[];
    run_at?: 'document_start' | 'document_end' | 'document_idle';
    all_frames?: boolean;
  }>;
  action?: {
    default_popup?: string;
    default_icon?: string | Record<string, string>;
    default_title?: string;
  };
  browser_action?: {
    default_popup?: string;
    default_icon?: string | Record<string, string>;
    default_title?: string;
  };
  page_action?: {
    default_popup?: string;
    default_icon?: string | Record<string, string>;
    default_title?: string;
  };
  options_page?: string;
  options_ui?: {
    page: string;
    open_in_tab?: boolean;
  };
  web_accessible_resources?: Array<string | { resources: string[]; matches: string[] }>;
  content_security_policy?: string | { extension_pages?: string; sandbox?: string };
  minimum_chrome_version?: string;
  key?: string;
  update_url?: string;
  author?: string;
  homepage_url?: string;
  short_name?: string;
  default_locale?: string;
  commands?: Record<string, { suggested_key?: { default?: string }; description?: string }>;
}

export interface CrxParseResult {
  success: boolean;
  extensionId: string;
  manifest: CrxManifest;
  extractedPath: string;
  iconPath?: string;
  error?: string;
}

export interface DownloadProgress {
  phase: 'downloading' | 'extracting' | 'verifying' | 'complete' | 'error';
  progress: number; // 0-100
  message: string;
}

const CRX_MAGIC = Buffer.from([0x43, 0x72, 0x32, 0x34]); // "Cr24"
const CRX2_VERSION = 2;
const CRX3_VERSION = 3;

// Chrome extension IDs use base16 encoding with letters a-p
const EXTENSION_ID_REGEX = /^[a-p]{32}$/;
// More permissive regex that accepts a-z (some edge cases)
const EXTENSION_ID_REGEX_PERMISSIVE = /^[a-z]{32}$/;

// Maximum file size for CRX (100MB)
const MAX_CRX_SIZE = 100 * 1024 * 1024;
// Maximum icon file size (1MB)
const MAX_ICON_SIZE = 1 * 1024 * 1024;

export class CrxParser {
  private extensionsPath: string;
  private tempPath: string;
  private downloadTimeout = 60000; // 60 seconds
  private maxCrxSize = MAX_CRX_SIZE;

  constructor() {
    this.extensionsPath = path.join(app.getPath('userData'), 'ChromeExtensions');
    this.tempPath = path.join(app.getPath('temp'), 'lockin-extensions');
    this.ensureDirectories();
  }

  private ensureDirectories(): void {
    if (!fs.existsSync(this.extensionsPath)) {
      fs.mkdirSync(this.extensionsPath, { recursive: true });
    }
    if (!fs.existsSync(this.tempPath)) {
      fs.mkdirSync(this.tempPath, { recursive: true });
    }
  }

  /**
   * Sanitize a path to prevent path traversal attacks
   * Returns null if the path is invalid/unsafe
   */
  private sanitizePath(basePath: string, relativePath: string): string | null {
    // Normalize and resolve the path
    const normalizedRelative = path.normalize(relativePath);
    
    // Reject paths that try to escape the base directory
    if (normalizedRelative.startsWith('..') || path.isAbsolute(normalizedRelative)) {
      console.error(`[CrxParser] Path traversal attempt detected: ${relativePath}`);
      return null;
    }

    const fullPath = path.join(basePath, normalizedRelative);
    const resolvedPath = path.resolve(fullPath);
    const resolvedBase = path.resolve(basePath);

    // Ensure the resolved path is within the base directory
    if (!resolvedPath.startsWith(resolvedBase + path.sep) && resolvedPath !== resolvedBase) {
      console.error(`[CrxParser] Path escapes base directory: ${relativePath}`);
      return null;
    }

    return fullPath;
  }

  /**
   * Validate extension ID format
   */
  static isValidExtensionId(extensionId: string): boolean {
    return EXTENSION_ID_REGEX_PERMISSIVE.test(extensionId);
  }

  /**
   * Get the download URL for a Chrome Web Store extension
   */
  getCrxDownloadUrl(extensionId: string, chromeVersion: string = '120.0.0.0'): string {
    // Primary URL - Google's update service
    const encodedId = encodeURIComponent(extensionId);
    return `https://clients2.google.com/service/update2/crx?response=redirect&acceptformat=crx2,crx3&prodversion=${chromeVersion}&x=id%3D${encodedId}%26installsource%3Dondemand%26uc`;
  }

  /**
   * Alternative download URL (backup)
   */
  getAlternateCrxUrl(extensionId: string): string {
    return `https://clients2.google.com/service/update2/crx?response=redirect&os=win&arch=x64&os_arch=x86_64&nacl_arch=x86-64&prod=chromecrx&prodchannel=&prodversion=120.0.0.0&lang=en&acceptformat=crx3&x=id%3D${extensionId}%26installsource%3Dondemand%26uc`;
  }

  /**
   * Download CRX file from Chrome Web Store
   */
  async downloadCrx(
    extensionId: string,
    onProgress?: (progress: DownloadProgress) => void
  ): Promise<string> {
    const reportProgress = (phase: DownloadProgress['phase'], progress: number, message: string) => {
      onProgress?.({ phase, progress, message });
    };

    // Validate extension ID format (32 lowercase letters a-p, but accept a-z for edge cases)
    if (!EXTENSION_ID_REGEX_PERMISSIVE.test(extensionId)) {
      throw new Error(`Invalid extension ID format: ${extensionId}. Must be 32 lowercase letters.`);
    }

    reportProgress('downloading', 0, 'Preparing download...');

    const crxPath = path.join(this.tempPath, `${extensionId}.crx`);
    const urls = [
      this.getCrxDownloadUrl(extensionId),
      this.getAlternateCrxUrl(extensionId),
    ];

    let lastError: Error | null = null;

    for (const url of urls) {
      try {
        reportProgress('downloading', 10, 'Connecting to Chrome Web Store...');
        
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.downloadTimeout);

        const response = await fetch(url, {
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            'Accept': 'application/x-chrome-extension,*/*',
          },
          redirect: 'follow',
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        const contentLength = parseInt(response.headers.get('content-length') || '0', 10);
        const reader = response.body?.getReader();
        
        if (!reader) {
          throw new Error('Failed to get response reader');
        }

        const chunks: Uint8Array[] = [];
        let receivedLength = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          
          chunks.push(value);
          receivedLength += value.length;

          if (contentLength > 0) {
            const progress = Math.round((receivedLength / contentLength) * 70) + 10;
            reportProgress('downloading', progress, `Downloading: ${Math.round(receivedLength / 1024)}KB / ${Math.round(contentLength / 1024)}KB`);
          } else {
            reportProgress('downloading', 50, `Downloading: ${Math.round(receivedLength / 1024)}KB`);
          }
        }

        // Combine chunks into single buffer
        const crxData = Buffer.concat(chunks.map(c => Buffer.from(c)));

        // Verify it's a valid CRX file
        if (!this.isCrxFile(crxData)) {
          throw new Error('Downloaded file is not a valid CRX extension');
        }

        // Save to temp file
        fs.writeFileSync(crxPath, crxData);
        reportProgress('downloading', 80, 'Download complete');
        
        console.log(`[CrxParser] Downloaded ${extensionId}: ${crxData.length} bytes`);
        return crxPath;

      } catch (error: any) {
        lastError = error;
        console.warn(`[CrxParser] Download attempt failed for ${extensionId}:`, error.message);
        continue;
      }
    }

    throw new Error(`Failed to download extension ${extensionId}: ${lastError?.message || 'Unknown error'}`);
  }

  /**
   * Check if buffer is a valid CRX file
   */
  private isCrxFile(buffer: Buffer): boolean {
    if (buffer.length < 16) return false;
    return buffer.slice(0, 4).equals(CRX_MAGIC);
  }

  /**
   * Parse CRX file and extract contents
   */
  async parseCrx(
    crxPath: string,
    onProgress?: (progress: DownloadProgress) => void
  ): Promise<CrxParseResult> {
    const reportProgress = (phase: DownloadProgress['phase'], progress: number, message: string) => {
      onProgress?.({ phase, progress, message });
    };

    reportProgress('extracting', 85, 'Reading CRX file...');

    // Check file size before reading
    const stats = fs.statSync(crxPath);
    if (stats.size > this.maxCrxSize) {
      throw new Error(`CRX file too large: ${stats.size} bytes (max: ${this.maxCrxSize})`);
    }

    const crxBuffer = fs.readFileSync(crxPath);
    
    // Verify magic number
    if (!this.isCrxFile(crxBuffer)) {
      throw new Error('Invalid CRX file: Missing magic number');
    }

    // Verify minimum buffer size for header
    if (crxBuffer.length < 16) {
      throw new Error('Invalid CRX file: File too small to contain valid header');
    }

    // Read version
    const version = crxBuffer.readUInt32LE(4);
    
    let zipStartOffset: number;
    let extensionPublicKey: Buffer | null = null;

    if (version === CRX2_VERSION) {
      // CRX2 format
      const publicKeyLength = crxBuffer.readUInt32LE(8);
      const signatureLength = crxBuffer.readUInt32LE(12);
      
      // Bounds checking for CRX2
      const minHeaderSize = 16 + publicKeyLength + signatureLength;
      if (minHeaderSize > crxBuffer.length || publicKeyLength > 1024 * 1024 || signatureLength > 1024 * 1024) {
        throw new Error('Invalid CRX file: Corrupted CRX2 header');
      }
      
      extensionPublicKey = crxBuffer.slice(16, 16 + publicKeyLength);
      zipStartOffset = 16 + publicKeyLength + signatureLength;
      
    } else if (version === CRX3_VERSION) {
      // CRX3 format
      const headerLength = crxBuffer.readUInt32LE(8);
      
      // Bounds checking for CRX3
      if (12 + headerLength > crxBuffer.length || headerLength > 10 * 1024 * 1024) {
        throw new Error('Invalid CRX file: Corrupted CRX3 header');
      }
      
      zipStartOffset = 12 + headerLength;
      
      // CRX3 header is protobuf, but we mainly need the ZIP content
      // The public key can be extracted from protobuf if needed
      
    } else {
      throw new Error(`Unsupported CRX version: ${version}`);
    }

    // Ensure zipStartOffset is within bounds
    if (zipStartOffset >= crxBuffer.length) {
      throw new Error('Invalid CRX file: ZIP offset beyond file size');
    }

    // Extract ZIP content
    const zipBuffer = crxBuffer.slice(zipStartOffset);
    
    // Verify ZIP magic number (PK)
    if (zipBuffer[0] !== 0x50 || zipBuffer[1] !== 0x4B) {
      throw new Error('Invalid CRX file: ZIP content not found');
    }

    reportProgress('extracting', 90, 'Extracting extension files...');

    // Generate extension ID from public key or file hash
    let extensionId: string;
    if (extensionPublicKey) {
      extensionId = this.generateExtensionId(extensionPublicKey);
    } else {
      // For CRX3, use hash of the ZIP content as fallback
      // In production, we'd extract the key from protobuf header
      extensionId = this.generateExtensionIdFromZip(zipBuffer);
    }

    // Extract to extensions directory
    const extractPath = path.join(this.extensionsPath, extensionId);
    
    // Remove existing version if present
    if (fs.existsSync(extractPath)) {
      fs.rmSync(extractPath, { recursive: true, force: true });
    }
    fs.mkdirSync(extractPath, { recursive: true });

    // Extract ZIP contents with path traversal protection
    const zip = new AdmZip(zipBuffer);
    const zipEntries = zip.getEntries();
    
    // Validate all entries before extraction
    for (const entry of zipEntries) {
      const entryName = entry.entryName;
      
      // Check for path traversal attempts
      const sanitizedPath = this.sanitizePath(extractPath, entryName);
      if (!sanitizedPath) {
        fs.rmSync(extractPath, { recursive: true, force: true });
        throw new Error(`Invalid extension: Malicious path in ZIP: ${entryName}`);
      }
      
      // Check for dangerous file names
      if (entryName.includes('\0') || entryName.includes('\\')) {
        fs.rmSync(extractPath, { recursive: true, force: true });
        throw new Error(`Invalid extension: Dangerous file name: ${entryName}`);
      }
    }
    
    // Safe to extract
    zip.extractAllTo(extractPath, true);

    reportProgress('verifying', 95, 'Verifying extension...');

    // Read and parse manifest
    const manifestPath = path.join(extractPath, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      // Clean up failed extraction
      fs.rmSync(extractPath, { recursive: true, force: true });
      throw new Error('Invalid extension: manifest.json not found');
    }

    const manifestContent = fs.readFileSync(manifestPath, 'utf-8');
    
    // Limit manifest size to prevent DoS
    if (manifestContent.length > 1024 * 1024) {
      fs.rmSync(extractPath, { recursive: true, force: true });
      throw new Error('Invalid extension: manifest.json too large');
    }
    
    let manifest: CrxManifest;
    
    try {
      manifest = JSON.parse(manifestContent);
    } catch (e) {
      fs.rmSync(extractPath, { recursive: true, force: true });
      throw new Error('Invalid extension: Failed to parse manifest.json');
    }

    // Resolve i18n placeholders (__MSG_*__) from _locales
    manifest = this.resolveI18nPlaceholders(manifest, extractPath);

    // Validate required manifest fields
    if (!manifest.name || !manifest.version || !manifest.manifest_version) {
      fs.rmSync(extractPath, { recursive: true, force: true });
      throw new Error('Invalid extension: Missing required manifest fields');
    }
    
    // Validate manifest values - allow longer names after i18n resolution
    if (typeof manifest.name !== 'string' || manifest.name.length > 500) {
      fs.rmSync(extractPath, { recursive: true, force: true });
      throw new Error('Invalid extension: Invalid manifest name');
    }
    
    if (typeof manifest.version !== 'string' || manifest.version.length > 50) {
      fs.rmSync(extractPath, { recursive: true, force: true });
      throw new Error('Invalid extension: Invalid manifest version');
    }

    // Find icon path with security validation
    let iconPath: string | undefined;
    if (manifest.icons && typeof manifest.icons === 'object') {
      // Prefer larger icons
      const iconSizes = ['128', '96', '64', '48', '32', '16'];
      for (const size of iconSizes) {
        const iconRelPath = manifest.icons[size];
        if (iconRelPath && typeof iconRelPath === 'string') {
          // Sanitize icon path to prevent traversal
          const sanitizedIconPath = this.sanitizePath(extractPath, iconRelPath);
          if (sanitizedIconPath && fs.existsSync(sanitizedIconPath)) {
            // Check file size
            const iconStats = fs.statSync(sanitizedIconPath);
            if (iconStats.size <= MAX_ICON_SIZE) {
              iconPath = sanitizedIconPath;
              break;
            }
          }
        }
      }
    }

    // Clean up temp CRX file
    try {
      fs.unlinkSync(crxPath);
    } catch (e) {
      // Ignore cleanup errors
    }

    reportProgress('complete', 100, 'Extension installed successfully');

    console.log(`[CrxParser] Extracted ${manifest.name} v${manifest.version} to ${extractPath}`);

    return {
      success: true,
      extensionId,
      manifest,
      extractedPath: extractPath,
      iconPath,
    };
  }

  /**
   * Generate extension ID from public key (SHA256 hash, first 32 chars, a-p encoding)
   */
  private generateExtensionId(publicKey: Buffer): string {
    const hash = crypto.createHash('sha256').update(publicKey).digest();
    // Convert to a-p encoding (each byte becomes a letter a-p)
    let id = '';
    for (let i = 0; i < 16; i++) {
      const byte = hash[i];
      id += String.fromCharCode(97 + (byte >> 4)); // First nibble
      id += String.fromCharCode(97 + (byte & 0x0f)); // Second nibble
    }
    return id;
  }

  /**
   * Generate extension ID from ZIP content (fallback for CRX3)
   */
  private generateExtensionIdFromZip(zipBuffer: Buffer): string {
    const hash = crypto.createHash('sha256').update(zipBuffer).digest();
    let id = '';
    for (let i = 0; i < 16; i++) {
      const byte = hash[i];
      id += String.fromCharCode(97 + (byte >> 4));
      id += String.fromCharCode(97 + (byte & 0x0f));
    }
    return id;
  }

  /**
   * Resolve i18n placeholders (__MSG_*__) in manifest from _locales
   */
  private resolveI18nPlaceholders(manifest: CrxManifest, extractPath: string): CrxManifest {
    // Load messages from _locales
    const messages = this.loadI18nMessages(extractPath, manifest.default_locale);
    
    if (!messages || Object.keys(messages).length === 0) {
      return manifest;
    }

    // Deep clone manifest to avoid mutating original
    const resolved = JSON.parse(JSON.stringify(manifest));

    // Resolve placeholders in string fields
    const resolveString = (value: string): string => {
      if (!value || typeof value !== 'string') return value;
      
      return value.replace(/__MSG_(\w+)__/gi, (match, key) => {
        const messageObj = messages[key] || messages[key.toLowerCase()];
        if (messageObj && messageObj.message) {
          return messageObj.message;
        }
        // Return original if not found
        return match;
      });
    };

    // Resolve in common manifest fields
    if (resolved.name) resolved.name = resolveString(resolved.name);
    if (resolved.short_name) resolved.short_name = resolveString(resolved.short_name);
    if (resolved.description) resolved.description = resolveString(resolved.description);
    if (resolved.author) resolved.author = resolveString(resolved.author);
    
    // Resolve in action/browser_action/page_action
    if (resolved.action?.default_title) {
      resolved.action.default_title = resolveString(resolved.action.default_title);
    }
    if (resolved.browser_action?.default_title) {
      resolved.browser_action.default_title = resolveString(resolved.browser_action.default_title);
    }
    if (resolved.page_action?.default_title) {
      resolved.page_action.default_title = resolveString(resolved.page_action.default_title);
    }

    // Resolve in commands
    if (resolved.commands) {
      for (const cmd of Object.values(resolved.commands) as any[]) {
        if (cmd.description) {
          cmd.description = resolveString(cmd.description);
        }
      }
    }

    console.log(`[CrxParser] Resolved i18n: ${manifest.name} -> ${resolved.name}`);
    
    return resolved;
  }

  /**
   * Load i18n messages from _locales directory
   */
  private loadI18nMessages(extractPath: string, defaultLocale?: string): Record<string, { message: string; description?: string }> {
    const localesPath = path.join(extractPath, '_locales');
    
    if (!fs.existsSync(localesPath)) {
      return {};
    }

    // Try locales in order of preference
    const localesToTry = [
      defaultLocale,           // Default locale from manifest
      'en',                    // English
      'en_US',                 // US English
      'en_GB',                 // British English
    ].filter(Boolean) as string[];

    // Also try any locale that exists if none of the above work
    try {
      const availableLocales = fs.readdirSync(localesPath);
      if (availableLocales.length > 0) {
        // Add first available locale as fallback
        localesToTry.push(availableLocales[0]);
      }
    } catch (e) {
      // Ignore
    }

    for (const locale of localesToTry) {
      const messagesPath = path.join(localesPath, locale, 'messages.json');
      
      if (fs.existsSync(messagesPath)) {
        try {
          const content = fs.readFileSync(messagesPath, 'utf-8');
          const messages = JSON.parse(content);
          console.log(`[CrxParser] Loaded i18n messages from ${locale}`);
          return messages;
        } catch (e) {
          console.warn(`[CrxParser] Failed to parse ${messagesPath}:`, e);
          continue;
        }
      }
    }

    return {};
  }

  /**
   * Download and install extension from Chrome Web Store
   */
  async downloadAndInstall(
    extensionId: string,
    onProgress?: (progress: DownloadProgress) => void
  ): Promise<CrxParseResult> {
    try {
      const crxPath = await this.downloadCrx(extensionId, onProgress);
      return await this.parseCrx(crxPath, onProgress);
    } catch (error: any) {
      onProgress?.({ phase: 'error', progress: 0, message: error.message });
      throw error;
    }
  }

  /**
   * Load extension from local unpacked directory
   */
  async loadUnpacked(directoryPath: string): Promise<CrxParseResult> {
    const manifestPath = path.join(directoryPath, 'manifest.json');
    
    if (!fs.existsSync(manifestPath)) {
      throw new Error('Invalid extension directory: manifest.json not found');
    }

    const manifestContent = fs.readFileSync(manifestPath, 'utf-8');
    let manifest: CrxManifest;
    
    try {
      manifest = JSON.parse(manifestContent);
    } catch (e) {
      throw new Error('Invalid extension: Failed to parse manifest.json');
    }

    // Resolve i18n placeholders (__MSG_*__) from _locales
    manifest = this.resolveI18nPlaceholders(manifest, directoryPath);

    // Generate ID from directory path hash
    const extensionId = this.generateExtensionIdFromZip(Buffer.from(directoryPath));

    // Copy to extensions directory
    const extractPath = path.join(this.extensionsPath, extensionId);
    
    if (fs.existsSync(extractPath)) {
      fs.rmSync(extractPath, { recursive: true, force: true });
    }

    // Copy directory recursively
    this.copyDirectory(directoryPath, extractPath);

    // Find icon
    let iconPath: string | undefined;
    if (manifest.icons) {
      const iconSizes = ['128', '96', '64', '48', '32', '16'];
      for (const size of iconSizes) {
        if (manifest.icons[size]) {
          const potentialPath = path.join(extractPath, manifest.icons[size]);
          if (fs.existsSync(potentialPath)) {
            iconPath = potentialPath;
            break;
          }
        }
      }
    }

    return {
      success: true,
      extensionId,
      manifest,
      extractedPath: extractPath,
      iconPath,
    };
  }

  /**
   * Copy directory recursively with security checks
   */
  private copyDirectory(src: string, dest: string, depth: number = 0): void {
    // Prevent infinite recursion
    if (depth > 20) {
      throw new Error('Directory structure too deep');
    }
    
    fs.mkdirSync(dest, { recursive: true });
    
    const entries = fs.readdirSync(src, { withFileTypes: true });
    
    for (const entry of entries) {
      // Skip hidden files and dangerous names
      if (entry.name.startsWith('.') || entry.name.includes('\0')) {
        continue;
      }
      
      const srcPath = path.join(src, entry.name);
      const destPath = path.join(dest, entry.name);
      
      // Check for symlinks - don't follow them
      if (entry.isSymbolicLink()) {
        console.warn(`[CrxParser] Skipping symlink: ${srcPath}`);
        continue;
      }
      
      // Verify the file is still within the source directory (no symlink tricks)
      const realSrcPath = fs.realpathSync(srcPath);
      const realSrc = fs.realpathSync(src);
      if (!realSrcPath.startsWith(realSrc + path.sep) && realSrcPath !== realSrc) {
        console.warn(`[CrxParser] Skipping file outside source: ${srcPath}`);
        continue;
      }
      
      if (entry.isDirectory()) {
        this.copyDirectory(srcPath, destPath, depth + 1);
      } else if (entry.isFile()) {
        // Check file size before copying
        const stats = fs.statSync(srcPath);
        if (stats.size > this.maxCrxSize) {
          console.warn(`[CrxParser] Skipping oversized file: ${srcPath}`);
          continue;
        }
        fs.copyFileSync(srcPath, destPath);
      }
    }
  }

  /**
   * Remove installed extension
   */
  removeExtension(extensionId: string): void {
    const extPath = path.join(this.extensionsPath, extensionId);
    if (fs.existsSync(extPath)) {
      fs.rmSync(extPath, { recursive: true, force: true });
      console.log(`[CrxParser] Removed extension: ${extensionId}`);
    }
  }

  /**
   * Get path to installed extension
   */
  getExtensionPath(extensionId: string): string | null {
    const extPath = path.join(this.extensionsPath, extensionId);
    return fs.existsSync(extPath) ? extPath : null;
  }

  /**
   * List all installed extension directories
   */
  listInstalledExtensions(): string[] {
    if (!fs.existsSync(this.extensionsPath)) {
      return [];
    }
    
    return fs.readdirSync(this.extensionsPath, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name);
  }

  /**
   * Get manifest for installed extension with i18n placeholders resolved
   */
  getManifest(extensionId: string): CrxManifest | null {
    const extPath = this.getExtensionPath(extensionId);
    if (!extPath) return null;
    
    const manifestPath = path.join(extPath, 'manifest.json');
    if (!fs.existsSync(manifestPath)) return null;
    
    try {
      const rawManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
      // Resolve i18n placeholders
      return this.resolveI18nPlaceholders(rawManifest, extPath);
    } catch {
      return null;
    }
  }

  /**
   * Get extensions directory path
   */
  getExtensionsDirectory(): string {
    return this.extensionsPath;
  }
}

export const crxParser = new CrxParser();

