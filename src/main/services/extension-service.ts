import { DatabaseService } from './database';
import { v4 as uuidv4 } from 'uuid';
import * as fs from 'fs';
import * as path from 'path';

export interface Extension {
  id: string;
  name: string;
  description: string;
  version: string;
  icon: string;
  author: string;
  type: 'builtin' | 'user';
  enabled: boolean;
  config: Record<string, any>;
  createdAt: string;
}

export interface ExtensionScript {
  id: string;
  extensionId: string;
  type: 'content' | 'background';
  matchPatterns: string[];
  code: string;
}

// Built-in extensions (Ghost Autocomplete removed)
const BUILTIN_EXTENSIONS: Omit<Extension, 'id' | 'createdAt'>[] = [
  {
    name: 'Dark Reader',
    description: 'Apply dark mode to all websites automatically',
    version: '1.0.0',
    icon: 'DR',
    author: 'Lockin Browser',
    type: 'builtin',
    enabled: false,
    config: {
      brightness: 100,
      contrast: 100,
      sepia: 0,
    },
  },
  {
    name: 'Focus Timer',
    description: 'Pomodoro-style timer that integrates with your focus sessions',
    version: '1.0.0',
    icon: 'FT',
    author: 'Lockin Browser',
    type: 'builtin',
    enabled: false,
    config: {
      workMinutes: 25,
      breakMinutes: 5,
      longBreakMinutes: 15,
      sessionsBeforeLongBreak: 4,
    },
  },
  {
    name: 'Focus Lock',
    description: 'Lock out desktop distractions - only allowed apps visible during session',
    version: '1.0.0',
    icon: 'FL',
    author: 'Lockin Browser',
    type: 'builtin',
    enabled: false,
    config: {
      requiresSession: true, // Can only be enabled during active session
      allowedApps: [], // Bundle IDs of allowed apps
      showWarningOnEnable: true,
    },
  },
  {
    name: 'Reading Mode',
    description: 'Clean up articles for distraction-free reading',
    version: '1.0.0',
    icon: 'RM',
    author: 'Lockin Browser',
    type: 'builtin',
    enabled: false,
    config: {
      fontSize: 18,
      fontFamily: 'Georgia',
      maxWidth: 700,
    },
  },
  {
    name: 'Note Overlay',
    description: 'Take quick notes without leaving the current page',
    version: '1.0.0',
    icon: 'NO',
    author: 'Lockin Browser',
    type: 'builtin',
    enabled: false,
    config: {},
  },
  {
    name: 'Sid',
    description: 'AI focus companion - roasts you when distracted with Gen Z humor 😈',
    version: '1.0.0',
    icon: 'SD',
    author: 'Lockin Browser',
    type: 'builtin',
    enabled: false,
    config: {
      sassLevel: 'medium', // mild, medium, savage
      popupFrequency: 'medium', // low, medium, high
      enableCamera: false, // Camera for face detection
      enableOCR: true, // Screenshot OCR
      distractionThreshold: 45, // Seconds before popup
      cooldownAfterDismiss: 180, // 3 min cooldown after dismiss
      cooldownAfterConversation: 300, // 5 min after conversation
      maxPopupsPerHour: 6,
      quietHoursStart: null, // 0-23 or null
      quietHoursEnd: null, // 0-23 or null
    },
  },
];

export class ExtensionService {
  private db: DatabaseService;

  constructor(db: DatabaseService) {
    this.db = db;
    this.initTables();
    this.seedBuiltinExtensions();
  }

  private initTables(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS extensions (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        version TEXT DEFAULT '1.0.0',
        icon TEXT DEFAULT '🧩',
        author TEXT DEFAULT 'Unknown',
        type TEXT DEFAULT 'user',
        enabled INTEGER DEFAULT 0,
        config TEXT DEFAULT '{}',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);

    this.db.run(`
      CREATE TABLE IF NOT EXISTS extension_scripts (
        id TEXT PRIMARY KEY,
        extension_id TEXT NOT NULL,
        type TEXT DEFAULT 'content',
        match_patterns TEXT DEFAULT '["*://*/*"]',
        code TEXT NOT NULL,
        FOREIGN KEY (extension_id) REFERENCES extensions(id) ON DELETE CASCADE
      )
    `);
  }

  private seedBuiltinExtensions(): void {
    // Remove Ghost Autocomplete if it exists (feature removed)
    this.db.run(`DELETE FROM extensions WHERE name = 'Ghost Autocomplete' AND type = 'builtin'`);
    
    // Add any missing built-in extensions (for existing databases)
    for (const ext of BUILTIN_EXTENSIONS) {
      const exists = this.db.get<{ count: number }>(
        `SELECT COUNT(*) as count FROM extensions WHERE name = ? AND type = 'builtin'`,
        [ext.name]
      );
      
      if (!exists || exists.count === 0) {
        const id = uuidv4();
        this.db.run(`
          INSERT INTO extensions (id, name, description, version, icon, author, type, enabled, config, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [id, ext.name, ext.description, ext.version, ext.icon, ext.author, ext.type, ext.enabled ? 1 : 0, JSON.stringify(ext.config), new Date().toISOString()]);
        console.log(`[ExtensionService] Added missing built-in extension: ${ext.name}`);
      }
    }
  }

  getExtensions(): Extension[] {
    const extensions = this.db.all<any>(`SELECT * FROM extensions ORDER BY type, name`);
    return extensions.map(e => ({
      id: e.id,
      name: e.name,
      description: e.description,
      version: e.version,
      icon: e.icon,
      author: e.author,
      type: e.type,
      enabled: !!e.enabled,
      config: JSON.parse(e.config || '{}'),
      createdAt: e.created_at,
    }));
  }

  getExtension(id: string): Extension | null {
    const e = this.db.get<any>(`SELECT * FROM extensions WHERE id = ?`, [id]);
    if (!e) return null;
    return {
      id: e.id,
      name: e.name,
      description: e.description,
      version: e.version,
      icon: e.icon,
      author: e.author,
      type: e.type,
      enabled: !!e.enabled,
      config: JSON.parse(e.config || '{}'),
      createdAt: e.created_at,
    };
  }

  toggleExtension(id: string): boolean {
    const ext = this.getExtension(id);
    if (!ext) return false;
    
    const newState = !ext.enabled;
    this.db.run(`UPDATE extensions SET enabled = ? WHERE id = ?`, [newState ? 1 : 0, id]);
    return newState;
  }

  // Get cleanup script for an extension (removes its DOM elements)
  getExtensionCleanupScript(extensionName: string): string {
    switch (extensionName) {
      case 'Focus Timer':
        return `
          (function() {
            const timer = document.getElementById('lockin-focus-timer');
            if (timer) timer.remove();
            console.log('[Lockin] Focus Timer removed');
          })();
        `;
      case 'Note Overlay':
        return `
          (function() {
            const overlay = document.getElementById('lockin-note-overlay');
            if (overlay) overlay.remove();
            console.log('[Lockin] Note Overlay removed');
          })();
        `;
      case 'Dark Reader':
        return `
          (function() {
            const style = document.getElementById('lockin-dark-reader');
            if (style) style.remove();
            console.log('[Lockin] Dark Reader removed');
          })();
        `;
      case 'Reading Mode':
        return `
          (function() {
            const overlay = document.getElementById('lockin-reading-mode');
            const content = document.getElementById('lockin-reading-content');
            if (overlay) overlay.remove();
            if (content) content.remove();
            console.log('[Lockin] Reading Mode removed');
          })();
        `;
      default:
        return '';
    }
  }

  updateExtensionConfig(id: string, config: Record<string, any>): void {
    this.db.run(`UPDATE extensions SET config = ? WHERE id = ?`, [JSON.stringify(config), id]);
  }

  addUserExtension(data: {
    name: string;
    description: string;
    code: string;
    matchPatterns?: string[];
  }): Extension {
    const id = uuidv4();
    const now = new Date().toISOString();

    this.db.run(`
      INSERT INTO extensions (id, name, description, version, icon, author, type, enabled, config, created_at)
      VALUES (?, ?, ?, '1.0.0', '🧩', 'User', 'user', 1, '{}', ?)
    `, [id, data.name, data.description, now]);

    // Add the script
    const scriptId = uuidv4();
    this.db.run(`
      INSERT INTO extension_scripts (id, extension_id, type, match_patterns, code)
      VALUES (?, ?, 'content', ?, ?)
    `, [scriptId, id, JSON.stringify(data.matchPatterns || ['*://*/*']), data.code]);

    return this.getExtension(id)!;
  }

  deleteExtension(id: string): void {
    const ext = this.getExtension(id);
    if (ext?.type === 'builtin') {
      throw new Error('Cannot delete built-in extensions');
    }
    this.db.run(`DELETE FROM extension_scripts WHERE extension_id = ?`, [id]);
    this.db.run(`DELETE FROM extensions WHERE id = ?`, [id]);
  }

  getExtensionScripts(extensionId: string): ExtensionScript[] {
    const scripts = this.db.all<any>(`SELECT * FROM extension_scripts WHERE extension_id = ?`, [extensionId]);
    return scripts.map(s => ({
      id: s.id,
      extensionId: s.extension_id,
      type: s.type,
      matchPatterns: JSON.parse(s.match_patterns || '[]'),
      code: s.code,
    }));
  }

  getEnabledExtensionsForUrl(url: string): { extension: Extension; scripts: ExtensionScript[] }[] {
    const enabledExtensions = this.getExtensions().filter(e => e.enabled);
    const results: { extension: Extension; scripts: ExtensionScript[] }[] = [];

    for (const ext of enabledExtensions) {
      const scripts = this.getExtensionScripts(ext.id);
      const matchingScripts = scripts.filter(script => {
        return script.matchPatterns.some(pattern => this.matchUrl(url, pattern));
      });

      if (matchingScripts.length > 0 || ext.type === 'builtin') {
        results.push({ extension: ext, scripts: matchingScripts });
      }
    }

    return results;
  }

  private matchUrl(url: string, pattern: string): boolean {
    if (pattern === '*://*/*' || pattern === '<all_urls>') return true;
    
    try {
      // Convert pattern to regex
      const regexPattern = pattern
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*');
      const regex = new RegExp(`^${regexPattern}$`);
      return regex.test(url);
    } catch {
      return false;
    }
  }

  // Generate Dark Reader script
  generateDarkReaderScript(config: Record<string, any>): string {
    return `
(function() {
  const style = document.createElement('style');
  style.id = 'lockin-dark-reader';
  style.textContent = \`
    html {
      filter: invert(1) hue-rotate(180deg) brightness(${(config.brightness || 100) / 100}) contrast(${(config.contrast || 100) / 100}) sepia(${(config.sepia || 0) / 100});
    }
    img, video, canvas, svg, [style*="background-image"] {
      filter: invert(1) hue-rotate(180deg);
    }
  \`;
  document.head.appendChild(style);
  console.log('[Lockin] Dark Reader extension loaded');
})();
    `;
  }

  // Generate Reading Mode script
  generateReadingModeScript(config: Record<string, any>): string {
    return `
(function() {
  console.log('[Lockin] Reading Mode script starting...');
  if (document.getElementById('lockin-reading-mode')) {
    console.log('[Lockin] Reading Mode already loaded');
    return;
  }
  
  // Check if Dark Reader is enabled
  const isDarkModeEnabled = () => document.getElementById('lockin-dark-reader') !== null;
  
  // Create reading mode overlay
  const overlay = document.createElement('div');
  overlay.id = 'lockin-reading-mode';
  
  const closeBtn = document.createElement('button');
  closeBtn.textContent = '✕ Close Reading Mode';
  closeBtn.style.cssText = \`
    position: fixed;
    top: 20px;
    right: 20px;
    background: #6366f1;
    color: white;
    border: none;
    padding: 10px 20px;
    border-radius: 8px;
    cursor: pointer;
    z-index: 1000000;
    font-size: 14px;
    font-weight: 500;
  \`;
  
  const content = document.createElement('div');
  content.id = 'lockin-reading-content';
  
  overlay.appendChild(closeBtn);
  overlay.appendChild(content);
  document.body.appendChild(overlay);
  
  // Activate immediately on load
  const darkMode = isDarkModeEnabled();
  
  overlay.style.cssText = \`
    position: fixed;
    inset: 0;
    z-index: 999999;
    background: \${darkMode ? '#1a1a2e' : '#fefefe'};
    overflow-y: auto;
    padding: 40px;
    display: block;
  \`;
  
  content.style.cssText = \`
    max-width: ${config.maxWidth || 700}px;
    margin: 0 auto;
    font-family: ${config.fontFamily || 'Georgia'}, serif;
    font-size: ${config.fontSize || 18}px;
    line-height: 1.8;
    color: \${darkMode ? '#e0e0e0' : '#1f2937'};
  \`;
  
  const titleEl = document.createElement('h1');
  titleEl.textContent = document.title;
  titleEl.style.cssText = \`margin-bottom: 24px; font-size: 2em; color: \${darkMode ? '#f8fafc' : '#111827'};\`;
  content.appendChild(titleEl);
  
  const article = document.querySelector('article') || 
                 document.querySelector('[role="main"]') ||
                 document.querySelector('main') || 
                 document.querySelector('.post-content') ||
                 document.querySelector('.article-content') ||
                 document.querySelector('.entry-content') ||
                 document.body;
  
  const clone = article.cloneNode(true);
  clone.querySelectorAll('script, style, iframe, .ad, .advertisement, nav, header, footer, aside').forEach(el => el.remove());
  content.appendChild(clone);
  
  content.querySelectorAll('img').forEach(img => {
    img.style.maxWidth = '100%';
    img.style.height = 'auto';
    img.style.borderRadius = '8px';
  });
  content.querySelectorAll('a').forEach(a => {
    a.style.color = '#6366f1';
  });
  
  closeBtn.onclick = () => {
    overlay.remove();
  };
  
  console.log('[Lockin] Reading Mode activated');
})();
    `;
  }

  // Generate Focus Timer script
  generateFocusTimerScript(config: Record<string, any>): string {
    const workMinutes = config.workMinutes || 25;
    const breakMinutes = config.breakMinutes || 5;
    const longBreakMinutes = config.longBreakMinutes || 15;
    const sessionsBeforeLongBreak = config.sessionsBeforeLongBreak || 4;
    
    return `
(function() {
  if (document.getElementById('lockin-focus-timer')) return;
  
  let timerState = 'idle'; // idle, work, break, longBreak
  let timeLeft = ${workMinutes * 60};
  let sessionsCompleted = 0;
  let timerInterval = null;
  
  // Helper to create styled elements (avoids innerHTML for Trusted Types)
  function createEl(tag, styles, text) {
    const el = document.createElement(tag);
    if (styles) el.style.cssText = styles;
    if (text) el.textContent = text;
    return el;
  }
  
  // Create timer widget
  const widget = document.createElement('div');
  widget.id = 'lockin-focus-timer';
  widget.style.cssText = \`
    position: fixed;
    bottom: 20px;
    right: 20px;
    background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%);
    border: 1px solid rgba(99, 102, 241, 0.3);
    border-radius: 16px;
    padding: 16px 20px;
    z-index: 999999;
    font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    box-shadow: 0 10px 40px rgba(0,0,0,0.3);
    min-width: 180px;
  \`;
  
  // Header row
  const header = createEl('div', 'display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;');
  const title = createEl('span', 'color: #a5b4fc; font-size: 12px; font-weight: 500;', 'FOCUS TIMER');
  const minimizeBtn = createEl('button', 'background: none; border: none; color: #64748b; cursor: pointer; font-size: 16px;', '−');
  minimizeBtn.id = 'lockin-timer-minimize';
  header.appendChild(title);
  header.appendChild(minimizeBtn);
  
  // Display
  const display = createEl('div', 'font-size: 32px; font-weight: 700; color: #f8fafc; text-align: center; font-variant-numeric: tabular-nums;', '${String(workMinutes).padStart(2, '0')}:00');
  display.id = 'lockin-timer-display';
  
  // Status
  const status = createEl('div', 'color: #64748b; font-size: 12px; text-align: center; margin: 8px 0;', 'Ready to focus');
  status.id = 'lockin-timer-status';
  
  // Buttons row
  const btnRow = createEl('div', 'display: flex; gap: 8px; justify-content: center; margin-top: 12px;');
  const startBtn = createEl('button', 'background: #6366f1; color: white; border: none; padding: 8px 16px; border-radius: 8px; cursor: pointer; font-size: 13px; font-weight: 500;', 'Start');
  startBtn.id = 'lockin-timer-start';
  const resetBtn = createEl('button', 'background: rgba(255,255,255,0.1); color: #94a3b8; border: none; padding: 8px 12px; border-radius: 8px; cursor: pointer; font-size: 13px;', 'Reset');
  resetBtn.id = 'lockin-timer-reset';
  btnRow.appendChild(startBtn);
  btnRow.appendChild(resetBtn);
  
  // Sessions counter
  const sessionsEl = createEl('div', 'color: #64748b; font-size: 11px; text-align: center; margin-top: 10px;', 'Sessions: 0 / ${sessionsBeforeLongBreak}');
  sessionsEl.id = 'lockin-timer-sessions';
  
  widget.appendChild(header);
  widget.appendChild(display);
  widget.appendChild(status);
  widget.appendChild(btnRow);
  widget.appendChild(sessionsEl);
  
  document.body.appendChild(widget);
  
  let isMinimized = false;
  minimizeBtn.onclick = () => {
    isMinimized = !isMinimized;
    widget.style.padding = isMinimized ? '8px 12px' : '16px 20px';
    display.style.display = isMinimized ? 'none' : 'block';
    status.style.display = isMinimized ? 'none' : 'block';
    btnRow.style.display = isMinimized ? 'none' : 'flex';
    sessionsEl.style.display = isMinimized ? 'none' : 'block';
    minimizeBtn.textContent = isMinimized ? '+' : '−';
  };
  
  function updateDisplay() {
    const mins = Math.floor(timeLeft / 60);
    const secs = timeLeft % 60;
    display.textContent = String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
    sessionsEl.textContent = 'Sessions: ' + sessionsCompleted + ' / ${sessionsBeforeLongBreak}';
  }
  
  function startTimer() {
    if (timerState === 'idle') {
      timerState = 'work';
      status.textContent = '🎯 Focus time!';
      status.style.color = '#6366f1';
    }
    
    startBtn.textContent = 'Pause';
    
    timerInterval = setInterval(() => {
      timeLeft--;
      updateDisplay();
      
      if (timeLeft <= 0) {
        clearInterval(timerInterval);
        timerInterval = null;
        
        if (timerState === 'work') {
          sessionsCompleted++;
          if (sessionsCompleted % ${sessionsBeforeLongBreak} === 0) {
            timerState = 'longBreak';
            timeLeft = ${longBreakMinutes * 60};
            status.textContent = '🌟 Long break!';
            status.style.color = '#10b981';
          } else {
            timerState = 'break';
            timeLeft = ${breakMinutes * 60};
            status.textContent = '☕ Short break!';
            status.style.color = '#f59e0b';
          }
          new Notification('Focus Timer', { body: 'Time for a break!' });
        } else {
          timerState = 'work';
          timeLeft = ${workMinutes * 60};
          status.textContent = '🎯 Focus time!';
          status.style.color = '#6366f1';
          new Notification('Focus Timer', { body: 'Break is over. Time to focus!' });
        }
        updateDisplay();
        startBtn.textContent = 'Start';
      }
    }, 1000);
  }
  
  function pauseTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
      startBtn.textContent = 'Resume';
    }
  }
  
  function resetTimer() {
    pauseTimer();
    timerState = 'idle';
    timeLeft = ${workMinutes * 60};
    status.textContent = 'Ready to focus';
    status.style.color = '#64748b';
    startBtn.textContent = 'Start';
    updateDisplay();
  }
  
  startBtn.onclick = () => {
    if (timerInterval) {
      pauseTimer();
    } else {
      startTimer();
    }
  };
  
  resetBtn.onclick = resetTimer;
  
  // Request notification permission
  if (Notification.permission === 'default') {
    Notification.requestPermission();
  }
  
  console.log('[Lockin] Focus Timer extension loaded');
})();
    `;
  }

  // Generate Note Overlay script - unified storage across all tabs
  generateNoteOverlayScript(config: Record<string, any>): string {
    // Get saved notes from database
    const savedNotes = this.db.getSetting('unified_notes') || '';
    const escapedNotes = JSON.stringify(savedNotes);
    
    return `
(function() {
  console.log('[Lockin] Note Overlay script starting...');
  if (document.getElementById('lockin-note-overlay')) {
    console.log('[Lockin] Note Overlay already loaded');
    return;
  }
  
  // Load unified notes from app storage (passed from main process)
  let notes = ${escapedNotes};
  
  // Helper to create styled elements (avoids innerHTML for Trusted Types)
  function createEl(tag, styles, text) {
    const el = document.createElement(tag);
    if (styles) el.style.cssText = styles;
    if (text) el.textContent = text;
    return el;
  }
  
  // Create note widget - visible immediately
  const widget = document.createElement('div');
  widget.id = 'lockin-note-overlay';
  widget.style.cssText = \`
    position: fixed;
    bottom: 20px;
    right: 20px;
    width: 380px;
    background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%);
    border: 1px solid rgba(99, 102, 241, 0.3);
    border-radius: 16px;
    z-index: 999998;
    font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    box-shadow: 0 10px 40px rgba(0,0,0,0.3);
    display: block;
    overflow: hidden;
  \`;
  
  // Header
  const header = createEl('div', 'padding: 12px 16px; border-bottom: 1px solid rgba(255,255,255,0.1); display: flex; justify-content: space-between; align-items: center;');
  const titleSpan = createEl('span', 'color: #a5b4fc; font-size: 13px; font-weight: 600;', '📝 Quick Notes (Unified)');
  const closeBtn = createEl('button', 'background: none; border: none; color: #64748b; cursor: pointer; font-size: 18px;', '✕');
  header.appendChild(titleSpan);
  header.appendChild(closeBtn);
  
  // Info banner
  const infoBanner = createEl('div', 'padding: 8px 16px; background: rgba(99, 102, 241, 0.1); border-bottom: 1px solid rgba(99, 102, 241, 0.1);');
  const infoText = createEl('span', 'color: #818cf8; font-size: 11px;', 'Notes are synced across all tabs and windows');
  infoBanner.appendChild(infoText);
  
  // Textarea
  const textarea = document.createElement('textarea');
  textarea.id = 'lockin-note-textarea';
  textarea.placeholder = 'Type your notes here... They\\'ll be available on all tabs!';
  textarea.style.cssText = \`
    width: 100%;
    height: 220px;
    background: transparent;
    border: none;
    padding: 16px;
    color: #e0e0e0;
    font-size: 14px;
    line-height: 1.6;
    resize: none;
    outline: none;
    box-sizing: border-box;
  \`;
  textarea.value = notes;
  
  // Footer
  const footer = createEl('div', 'padding: 8px 16px 12px; border-top: 1px solid rgba(255,255,255,0.1); display: flex; justify-content: space-between; align-items: center;');
  const statusEl = createEl('span', 'color: #64748b; font-size: 11px;', 'Auto-saved');
  const clearBtn = createEl('button', 'background: rgba(239, 68, 68, 0.2); color: #f87171; border: none; padding: 4px 8px; border-radius: 4px; cursor: pointer; font-size: 11px;', 'Clear');
  footer.appendChild(statusEl);
  footer.appendChild(clearBtn);
  
  widget.appendChild(header);
  widget.appendChild(infoBanner);
  widget.appendChild(textarea);
  widget.appendChild(footer);
  
  document.body.appendChild(widget);
  
  // Focus textarea immediately
  setTimeout(() => textarea.focus(), 100);
  
  // Convert string to base64 (UTF-8 safe)
  function toBase64(str) {
    try {
      // Modern browsers
      return btoa(encodeURIComponent(str).replace(/%([0-9A-F]{2})/g, (_, p1) => String.fromCharCode(parseInt(p1, 16))));
    } catch(e) {
      // Fallback
      return btoa(unescape(encodeURIComponent(str)));
    }
  }
  
  // Save function - sends to main process for unified storage via special console message
  function saveNotes() {
    try {
      // Use special console message format that main process can intercept
      const encoded = toBase64(textarea.value);
      console.log('[LOCKIN_NOTES_SAVE]:' + encoded);
      statusEl.textContent = 'Saved ✓';
      notes = textarea.value; // Update local copy
    } catch(e) {
      statusEl.textContent = 'Save failed';
      console.error('[Lockin] Failed to save notes:', e);
    }
  }
  
  let saveTimeout;
  textarea.oninput = () => {
    clearTimeout(saveTimeout);
    statusEl.textContent = 'Saving...';
    saveTimeout = setTimeout(saveNotes, 500);
  };
  
  // Save on blur
  textarea.onblur = () => {
    if (textarea.value !== notes) {
      saveNotes();
    }
  };
  
  closeBtn.onclick = () => {
    // Save before closing
    saveNotes();
    widget.remove();
  };
  
  clearBtn.onclick = () => {
    if (confirm('Clear all notes?')) {
      textarea.value = '';
      saveNotes();
      statusEl.textContent = 'Cleared';
    }
  };
  
  console.log('[Lockin] Note Overlay activated with', notes.length, 'chars loaded (unified storage)');
})();
    `;
  }

  // Get the script for a built-in extension
  getBuiltinExtensionScript(extensionName: string, config: Record<string, any>): string | null {
    switch (extensionName) {
      case 'Dark Reader':
        return this.generateDarkReaderScript(config);
      case 'Reading Mode':
        return this.generateReadingModeScript(config);
      case 'Focus Timer':
        return this.generateFocusTimerScript(config);
      case 'Note Overlay':
        return this.generateNoteOverlayScript(config);
      default:
        return null;
    }
  }
}


