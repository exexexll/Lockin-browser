import initSqlJs, { Database as SqlJsDatabase } from 'sql.js';
import { app } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { v4 as uuidv4 } from 'uuid';

export class DatabaseService {
  private db: SqlJsDatabase | null = null;
  private dbPath: string;
  private SQL: any = null;
  private saveTimeout: NodeJS.Timeout | null = null;

  constructor() {
    const userDataPath = app.getPath('userData');
    this.dbPath = path.join(userDataPath, 'lockin.db');
  }

  async initialize(): Promise<void> {
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    this.SQL = await initSqlJs();

    try {
      if (fs.existsSync(this.dbPath)) {
        const buffer = fs.readFileSync(this.dbPath);
        this.db = new this.SQL.Database(buffer);
      } else {
        this.db = new this.SQL.Database();
      }
    } catch (error) {
      console.error('Error loading database, creating new one:', error);
      this.db = new this.SQL.Database();
    }

    this.createTables();
    this.saveDatabase();
  }

  private debouncedSave(): void {
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
    }
    this.saveTimeout = setTimeout(() => {
      this.saveDatabase();
    }, 1000);
  }

  private saveDatabase(): void {
    if (!this.db) return;
    try {
      const data = this.db.export();
      const buffer = Buffer.from(data);
      fs.writeFileSync(this.dbPath, buffer);
    } catch (error) {
      console.error('Error saving database:', error);
    }
  }

  // Force immediate save (bypass debounce)
  forceSave(): void {
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
      this.saveTimeout = null;
    }
    this.saveDatabase();
  }

  private createTables(): void {
    if (!this.db) return;

    // Profiles table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        avatar TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        last_login DATETIME
      )
    `);

    // Sessions table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        profile_id TEXT,
        goal TEXT NOT NULL,
        context TEXT,
        files TEXT,
        started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        ended_at DATETIME,
        summary TEXT,
        focus_score REAL,
        total_pages INTEGER DEFAULT 0,
        focused_pages INTEGER DEFAULT 0,
        distractions INTEGER DEFAULT 0,
        key_insights TEXT,
        improvements TEXT,
        FOREIGN KEY (profile_id) REFERENCES profiles(id)
      )
    `);

    // Page visits table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS page_visits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT,
        url TEXT NOT NULL,
        title TEXT,
        visited_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        is_focused BOOLEAN DEFAULT 1,
        duration INTEGER DEFAULT 0,
        FOREIGN KEY (session_id) REFERENCES sessions(id)
      )
    `);

    // Distractions table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS distractions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT,
        url TEXT NOT NULL,
        reason TEXT,
        detected_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (session_id) REFERENCES sessions(id)
      )
    `);

    // History table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        profile_id TEXT,
        url TEXT NOT NULL,
        title TEXT,
        favicon TEXT,
        visited_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        visit_count INTEGER DEFAULT 1,
        FOREIGN KEY (profile_id) REFERENCES profiles(id)
      )
    `);

    // Search queries table for AI analysis
    this.db.run(`
      CREATE TABLE IF NOT EXISTS search_queries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        query TEXT NOT NULL,
        search_engine TEXT,
        url TEXT,
        searched_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        ai_summary TEXT,
        session_id TEXT,
        FOREIGN KEY (session_id) REFERENCES sessions(id)
      )
    `);

    // Bookmarks table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS bookmarks (
        id TEXT PRIMARY KEY,
        profile_id TEXT,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        favicon TEXT,
        folder_id TEXT,
        position INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (profile_id) REFERENCES profiles(id),
        FOREIGN KEY (folder_id) REFERENCES bookmark_folders(id)
      )
    `);

    // Bookmark folders table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS bookmark_folders (
        id TEXT PRIMARY KEY,
        profile_id TEXT,
        name TEXT NOT NULL,
        parent_id TEXT,
        position INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (profile_id) REFERENCES profiles(id),
        FOREIGN KEY (parent_id) REFERENCES bookmark_folders(id)
      )
    `);

    // Settings table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT
      )
    `);

    // Privacy settings table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS privacy_settings (
        profile_id TEXT PRIMARY KEY,
        block_trackers BOOLEAN DEFAULT 1,
        block_ads BOOLEAN DEFAULT 1,
        do_not_track BOOLEAN DEFAULT 1,
        clear_on_exit BOOLEAN DEFAULT 0,
        https_only BOOLEAN DEFAULT 1,
        FOREIGN KEY (profile_id) REFERENCES profiles(id)
      )
    `);

    // Concentration tracking table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS concentration_metrics (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        tab_id TEXT NOT NULL,
        url TEXT NOT NULL,
        start_time DATETIME NOT NULL,
        end_time DATETIME,
        active_seconds INTEGER DEFAULT 0,
        idle_seconds INTEGER DEFAULT 0,
        mouse_clicks INTEGER DEFAULT 0,
        key_presses INTEGER DEFAULT 0,
        scroll_events INTEGER DEFAULT 0,
        focus_switches INTEGER DEFAULT 0,
        concentration_score REAL DEFAULT 0,
        FOREIGN KEY (session_id) REFERENCES sessions(id)
      )
    `);

    // Grouped history view with concentration
    this.db.run(`
      CREATE TABLE IF NOT EXISTS history_groups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT,
        group_start DATETIME NOT NULL,
        group_end DATETIME,
        dominant_domain TEXT,
        page_count INTEGER DEFAULT 1,
        avg_concentration REAL DEFAULT 0,
        group_type TEXT DEFAULT 'browsing',
        FOREIGN KEY (session_id) REFERENCES sessions(id)
      )
    `);

    // Sid Chat History - Conversations table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS sid_conversations (
        id TEXT PRIMARY KEY,
        title TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        profile_id TEXT,
        mode TEXT DEFAULT 'voice',
        is_pinned BOOLEAN DEFAULT 0,
        FOREIGN KEY (profile_id) REFERENCES profiles(id)
      )
    `);

    // Sid Chat Messages table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS sid_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        metadata TEXT,
        FOREIGN KEY (conversation_id) REFERENCES sid_conversations(id) ON DELETE CASCADE
      )
    `);

    // Create index for faster message lookups
    this.db.run(`
      CREATE INDEX IF NOT EXISTS idx_sid_messages_conversation 
      ON sid_messages(conversation_id)
    `);

    this.saveDatabase();
  }

  private runQuery(sql: string, params: any[] = []): void {
    if (!this.db) return;
    this.db.run(sql, params);
    this.debouncedSave();
  }

  private getOne(sql: string, params: any[] = []): any {
    if (!this.db) return null;
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    if (stmt.step()) {
      const row = stmt.getAsObject();
      stmt.free();
      return row;
    }
    stmt.free();
    return null;
  }

  private getAll(sql: string, params: any[] = []): any[] {
    if (!this.db) return [];
    const results: any[] = [];
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    while (stmt.step()) {
      results.push(stmt.getAsObject());
    }
    stmt.free();
    return results;
  }

  // ===== PROFILE METHODS =====
  createProfile(id: string, name: string, email: string, passwordHash: string, avatar?: string): void {
    this.runQuery(
      'INSERT INTO profiles (id, name, email, password_hash, avatar) VALUES (?, ?, ?, ?, ?)',
      [id, name, email, passwordHash, avatar || null]
    );
  }

  getProfileByEmail(email: string): any {
    return this.getOne('SELECT * FROM profiles WHERE email = ?', [email]);
  }

  getProfileById(id: string): any {
    return this.getOne('SELECT * FROM profiles WHERE id = ?', [id]);
  }

  getAllProfiles(): any[] {
    return this.getAll('SELECT id, name, email, avatar, created_at, last_login FROM profiles');
  }

  updateProfileLastLogin(id: string): void {
    this.runQuery('UPDATE profiles SET last_login = CURRENT_TIMESTAMP WHERE id = ?', [id]);
  }

  updateProfile(id: string, data: { name?: string; avatar?: string }): void {
    const updates: string[] = [];
    const values: any[] = [];
    
    if (data.name !== undefined) {
      updates.push('name = ?');
      values.push(data.name);
    }
    if (data.avatar !== undefined) {
      updates.push('avatar = ?');
      values.push(data.avatar);
    }
    
    if (updates.length > 0) {
      values.push(id);
      this.runQuery(`UPDATE profiles SET ${updates.join(', ')} WHERE id = ?`, values);
    }
  }

  deleteProfile(id: string): void {
    // Delete related data first
    this.runQuery('DELETE FROM privacy_settings WHERE profile_id = ?', [id]);
    this.runQuery('DELETE FROM bookmarks WHERE profile_id = ?', [id]);
    this.runQuery('DELETE FROM bookmark_folders WHERE profile_id = ?', [id]);
    this.runQuery('DELETE FROM history WHERE profile_id = ?', [id]);
    this.runQuery('DELETE FROM sessions WHERE profile_id = ?', [id]);
    this.runQuery('DELETE FROM profiles WHERE id = ?', [id]);
  }

  // ===== SESSION METHODS =====
  // files can be strings or objects with name/path/summary
  createSession(id: string, profileId: string | null, goal: string, context: string, files: any[]): void {
    // Store timestamp as ISO string to avoid UTC/local timezone issues
    const startedAt = new Date().toISOString();
    this.runQuery(
      'INSERT INTO sessions (id, profile_id, goal, context, files, started_at) VALUES (?, ?, ?, ?, ?, ?)',
      [id, profileId, goal, context, JSON.stringify(files), startedAt]
    );
  }

  getSession(id: string): any {
    return this.getOne('SELECT * FROM sessions WHERE id = ?', [id]);
  }

  getAllSessions(profileId?: string): any[] {
    if (profileId) {
      return this.getAll('SELECT * FROM sessions WHERE profile_id = ? ORDER BY started_at DESC', [profileId]);
    }
    return this.getAll('SELECT * FROM sessions ORDER BY started_at DESC');
  }

  getActiveSessions(): any[] {
    return this.getAll('SELECT * FROM sessions WHERE ended_at IS NULL');
  }

  updateSession(id: string, data: any): void {
    const fields = Object.keys(data).map(key => `${key} = ?`).join(', ');
    const values = [...Object.values(data), id];
    this.runQuery(`UPDATE sessions SET ${fields} WHERE id = ?`, values);
  }

  /**
   * Update session context and files (for background file processing)
   */
  updateSessionContext(id: string, context: string, files: any[]): void {
    this.runQuery(
      `UPDATE sessions SET context = ?, files = ? WHERE id = ?`,
      [context, JSON.stringify(files), id]
    );
  }

  endSession(id: string, summary: string, focusScore: number, keyInsights?: string[], improvements?: string[]): void {
    // Store timestamp as ISO string to avoid UTC/local timezone issues
    const endedAt = new Date().toISOString();
    this.runQuery(
      `UPDATE sessions SET 
        ended_at = ?, 
        summary = ?, 
        focus_score = ?,
        key_insights = ?,
        improvements = ?
      WHERE id = ?`,
      [endedAt, summary, focusScore, JSON.stringify(keyInsights || []), JSON.stringify(improvements || []), id]
    );
  }

  // ===== PAGE VISITS =====
  recordVisit(sessionId: string, url: string, title: string, isFocused: boolean): void {
    // Store timestamp as ISO string to avoid UTC/local timezone issues
    const visitedAt = new Date().toISOString();
    this.runQuery(
      'INSERT INTO page_visits (session_id, url, title, is_focused, visited_at) VALUES (?, ?, ?, ?, ?)',
      [sessionId, url, title, isFocused ? 1 : 0, visitedAt]
    );
  }

  getSessionVisits(sessionId: string): any[] {
    return this.getAll('SELECT * FROM page_visits WHERE session_id = ? ORDER BY visited_at', [sessionId]);
  }

  updateVisitDuration(id: number, duration: number): void {
    this.runQuery('UPDATE page_visits SET duration = ? WHERE id = ?', [duration, id]);
  }

  // ===== DISTRACTIONS =====
  recordDistraction(sessionId: string, url: string, reason: string): void {
    // Store timestamp as ISO string to avoid UTC/local timezone issues
    const detectedAt = new Date().toISOString();
    this.runQuery(
      'INSERT INTO distractions (session_id, url, reason, detected_at) VALUES (?, ?, ?, ?)',
      [sessionId, url, reason, detectedAt]
    );
  }

  getSessionDistractions(sessionId: string): any[] {
    return this.getAll('SELECT * FROM distractions WHERE session_id = ?', [sessionId]);
  }

  // ===== HISTORY =====
  addToHistory(profileId: string | null, url: string, title: string, favicon?: string): void {
    // Store timestamp as ISO string to avoid UTC/local timezone issues
    const visitedAt = new Date().toISOString();
    
    // Check if URL exists in recent history (handle NULL profile_id correctly)
    let existing;
    if (profileId) {
      existing = this.getOne(
        'SELECT id, visit_count FROM history WHERE url = ? AND profile_id = ? ORDER BY visited_at DESC LIMIT 1',
        [url, profileId]
      );
    } else {
      existing = this.getOne(
        'SELECT id, visit_count FROM history WHERE url = ? AND profile_id IS NULL ORDER BY visited_at DESC LIMIT 1',
        [url]
      );
    }
    
    if (existing) {
      this.runQuery(
        'UPDATE history SET visit_count = ?, visited_at = ?, title = ?, favicon = ? WHERE id = ?',
        [existing.visit_count + 1, visitedAt, title, favicon || null, existing.id]
      );
    } else {
      this.runQuery(
        'INSERT INTO history (profile_id, url, title, favicon, visited_at) VALUES (?, ?, ?, ?, ?)',
        [profileId, url, title, favicon || null, visitedAt]
      );
    }
  }

  getHistory(profileId?: string, limit: number = 100): any[] {
    if (profileId) {
      return this.getAll('SELECT * FROM history WHERE profile_id = ? ORDER BY visited_at DESC LIMIT ?', [profileId, limit]);
    }
    // Return all history when no profile ID (including NULL profile entries)
    return this.getAll('SELECT * FROM history ORDER BY visited_at DESC LIMIT ?', [limit]);
  }

  getHistoryWithOptions(profileId: string | undefined, options: { 
    limit?: number; 
    search?: string; 
    startDate?: string; 
    endDate?: string 
  }): any[] {
    let sql = 'SELECT * FROM history WHERE 1=1';
    const params: any[] = [];

    // Only filter by profile if explicitly provided, otherwise return all
    if (profileId) {
      sql += ' AND (profile_id = ? OR profile_id IS NULL)';
      params.push(profileId);
    }

    if (options.search) {
      sql += ' AND (title LIKE ? OR url LIKE ?)';
      params.push(`%${options.search}%`, `%${options.search}%`);
    }

    if (options.startDate) {
      sql += ' AND visited_at >= ?';
      params.push(options.startDate);
    }

    if (options.endDate) {
      sql += ' AND visited_at <= ?';
      params.push(options.endDate);
    }

    sql += ' ORDER BY visited_at DESC';

    if (options.limit) {
      sql += ' LIMIT ?';
      params.push(options.limit);
    }

    return this.getAll(sql, params);
  }

  deleteHistoryItem(id: number): void {
    this.runQuery('DELETE FROM history WHERE id = ?', [id]);
  }

  clearHistory(profileId?: string): void {
    if (profileId) {
      this.runQuery('DELETE FROM history WHERE profile_id = ?', [profileId]);
    } else {
      this.runQuery('DELETE FROM history');
    }
  }

  clearHistoryWithOptions(profileId: string | undefined, options?: { startDate?: string; endDate?: string }): void {
    let sql = 'DELETE FROM history WHERE 1=1';
    const params: any[] = [];

    if (profileId) {
      sql += ' AND profile_id = ?';
      params.push(profileId);
    }

    if (options?.startDate) {
      sql += ' AND visited_at >= ?';
      params.push(options.startDate);
    }

    if (options?.endDate) {
      sql += ' AND visited_at <= ?';
      params.push(options.endDate);
    }

    this.runQuery(sql, params);
  }

  // ===== SEARCH QUERIES =====
  addSearchQuery(query: string, searchEngine: string, url: string, sessionId?: string): void {
    this.runQuery(
      'INSERT INTO search_queries (query, search_engine, url, session_id) VALUES (?, ?, ?, ?)',
      [query, searchEngine, url, sessionId || null]
    );
  }

  getSearchQueries(limit: number = 100): any[] {
    return this.getAll(
      'SELECT * FROM search_queries ORDER BY searched_at DESC LIMIT ?',
      [limit]
    );
  }

  updateSearchQuerySummary(id: number, summary: string): void {
    this.runQuery('UPDATE search_queries SET ai_summary = ? WHERE id = ?', [summary, id]);
  }

  // ===== BOOKMARKS =====
  addBookmark(id: string, profileId: string | null, url: string, title: string, folderId?: string, favicon?: string): void {
    const position = this.getAll(
      'SELECT MAX(position) as max_pos FROM bookmarks WHERE profile_id IS ? AND folder_id IS ?',
      [profileId, folderId || null]
    )[0]?.max_pos || 0;

    this.runQuery(
      'INSERT INTO bookmarks (id, profile_id, url, title, folder_id, favicon, position) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, profileId, url, title, folderId || null, favicon || null, position + 1]
    );
  }

  addBookmarkWithId(url: string, title: string, profileId: string | null, folder?: string): string {
    const id = uuidv4();
    let folderId: string | undefined = undefined;

    if (folder) {
      const existingFolder = this.getOne(
        'SELECT id FROM bookmark_folders WHERE name = ? AND profile_id IS ?',
        [folder, profileId]
      );
      if (existingFolder) {
        folderId = existingFolder.id;
      } else {
        folderId = uuidv4();
        this.createBookmarkFolder(folder, profileId, undefined, folderId);
      }
    }

    this.addBookmark(id, profileId, url, title, folderId);
    return id;
  }

  getBookmarks(profileId?: string): any[] {
    if (profileId) {
      return this.getAll(
        'SELECT * FROM bookmarks WHERE profile_id = ? ORDER BY position',
        [profileId]
      );
    }
    return this.getAll('SELECT * FROM bookmarks ORDER BY position');
  }

  getBookmarksByFolder(folderId: string | null, profileId?: string): any[] {
    if (profileId) {
      return this.getAll(
        'SELECT * FROM bookmarks WHERE profile_id = ? AND folder_id IS ? ORDER BY position',
        [profileId, folderId]
      );
    }
    return this.getAll(
      'SELECT * FROM bookmarks WHERE folder_id IS ? ORDER BY position',
      [folderId]
    );
  }

  updateBookmark(id: string, data: { title?: string; url?: string; folderId?: string }): void {
    const updates: string[] = [];
    const values: any[] = [];
    
    if (data.title !== undefined) {
      updates.push('title = ?');
      values.push(data.title);
    }
    if (data.url !== undefined) {
      updates.push('url = ?');
      values.push(data.url);
    }
    if (data.folderId !== undefined) {
      updates.push('folder_id = ?');
      values.push(data.folderId);
    }
    
    if (updates.length > 0) {
      values.push(id);
      this.runQuery(`UPDATE bookmarks SET ${updates.join(', ')} WHERE id = ?`, values);
    }
  }

  deleteBookmark(id: string): void {
    this.runQuery('DELETE FROM bookmarks WHERE id = ?', [id]);
  }

  deleteBookmarkByUrl(url: string, profileId: string | null): boolean {
    // First check if bookmark exists
    const existing = this.getOne(
      'SELECT id FROM bookmarks WHERE url = ? AND profile_id IS ?',
      [url, profileId]
    );
    if (!existing) return false;
    
    // Delete it
    this.runQuery(
      'DELETE FROM bookmarks WHERE url = ? AND profile_id IS ?', 
      [url, profileId]
    );
    return true;
  }

  // ===== BOOKMARK FOLDERS =====
  createBookmarkFolder(name: string, profileId: string | null, parentId?: string | null | undefined, id?: string): string {
    const folderId = id || uuidv4();
    const position = this.getAll(
      'SELECT MAX(position) as max_pos FROM bookmark_folders WHERE profile_id IS ? AND parent_id IS ?',
      [profileId, parentId || null]
    )[0]?.max_pos || 0;

    this.runQuery(
      'INSERT INTO bookmark_folders (id, profile_id, name, parent_id, position) VALUES (?, ?, ?, ?, ?)',
      [folderId, profileId, name, parentId || null, position + 1]
    );

    return folderId;
  }

  getBookmarkFolders(profileId?: string): any[] {
    if (profileId) {
      return this.getAll(
        'SELECT * FROM bookmark_folders WHERE profile_id = ? ORDER BY position',
        [profileId]
      );
    }
    return this.getAll('SELECT * FROM bookmark_folders ORDER BY position');
  }

  updateBookmarkFolder(id: string, name: string): void {
    this.runQuery('UPDATE bookmark_folders SET name = ? WHERE id = ?', [name, id]);
  }

  deleteBookmarkFolder(id: string): void {
    // Move bookmarks to root
    this.runQuery('UPDATE bookmarks SET folder_id = NULL WHERE folder_id = ?', [id]);
    // Delete subfolders
    this.runQuery('DELETE FROM bookmark_folders WHERE parent_id = ?', [id]);
    // Delete folder
    this.runQuery('DELETE FROM bookmark_folders WHERE id = ?', [id]);
  }

  // ===== SETTINGS =====
  getSetting(key: string): any {
    const result = this.getOne('SELECT value FROM settings WHERE key = ?', [key]);
    if (result) {
      try {
        return JSON.parse(result.value);
      } catch {
        return result.value;
      }
    }
    return null;
  }

  setSetting(key: string, value: any): void {
    this.runQuery(
      'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
      [key, JSON.stringify(value)]
    );
  }

  // ===== PRIVACY SETTINGS =====
  getPrivacySettings(profileId: string): any {
    const result = this.getOne('SELECT * FROM privacy_settings WHERE profile_id = ?', [profileId]);
    return result || {
      block_trackers: true,
      block_ads: true,
      do_not_track: true,
      clear_on_exit: false,
      https_only: true,
    };
  }

  updatePrivacySettings(profileId: string, settings: any): void {
    this.runQuery(
      `INSERT OR REPLACE INTO privacy_settings 
      (profile_id, block_trackers, block_ads, do_not_track, clear_on_exit, https_only)
      VALUES (?, ?, ?, ?, ?, ?)`,
      [
        profileId,
        settings.block_trackers ? 1 : 0,
        settings.block_ads ? 1 : 0,
        settings.do_not_track ? 1 : 0,
        settings.clear_on_exit ? 1 : 0,
        settings.https_only ? 1 : 0,
      ]
    );
  }

  // ===== BULK IMPORT =====
  bulkInsertHistory(entries: any[], profileId: string | null): void {
    for (const entry of entries) {
      this.runQuery(
        'INSERT INTO history (profile_id, url, title, visited_at, visit_count) VALUES (?, ?, ?, ?, ?)',
        [profileId, entry.url, entry.title, entry.visited_at, entry.visit_count || 1]
      );
    }
  }

  bulkInsertBookmarks(bookmarks: any[], profileId: string | null): void {
    for (const bookmark of bookmarks) {
      const id = uuidv4();
      this.runQuery(
        'INSERT INTO bookmarks (id, profile_id, url, title, created_at) VALUES (?, ?, ?, ?, ?)',
        [id, profileId, bookmark.url, bookmark.title, bookmark.created_at || new Date().toISOString()]
      );
    }
  }

  // ===== CONCENTRATION TRACKING =====
  startConcentrationTracking(sessionId: string, tabId: string, url: string): number {
    this.runQuery(
      'INSERT INTO concentration_metrics (session_id, tab_id, url, start_time) VALUES (?, ?, ?, ?)',
      [sessionId, tabId, url, new Date().toISOString()]
    );
    
    const result = this.getOne('SELECT last_insert_rowid() as id');
    return result?.id || 0;
  }

  updateConcentrationMetrics(
    metricId: number, 
    data: {
      activeSeconds?: number;
      idleSeconds?: number;
      mouseClicks?: number;
      keyPresses?: number;
      scrollEvents?: number;
      focusSwitches?: number;
    }
  ): void {
    const updates: string[] = [];
    const params: any[] = [];
    
    if (data.activeSeconds !== undefined) {
      updates.push('active_seconds = active_seconds + ?');
      params.push(data.activeSeconds);
    }
    if (data.idleSeconds !== undefined) {
      updates.push('idle_seconds = idle_seconds + ?');
      params.push(data.idleSeconds);
    }
    if (data.mouseClicks !== undefined) {
      updates.push('mouse_clicks = mouse_clicks + ?');
      params.push(data.mouseClicks);
    }
    if (data.keyPresses !== undefined) {
      updates.push('key_presses = key_presses + ?');
      params.push(data.keyPresses);
    }
    if (data.scrollEvents !== undefined) {
      updates.push('scroll_events = scroll_events + ?');
      params.push(data.scrollEvents);
    }
    if (data.focusSwitches !== undefined) {
      updates.push('focus_switches = focus_switches + ?');
      params.push(data.focusSwitches);
    }
    
    if (updates.length > 0) {
      params.push(metricId);
      this.runQuery(
        `UPDATE concentration_metrics SET ${updates.join(', ')} WHERE id = ?`,
        params
      );
    }
  }

  endConcentrationTracking(metricId: number): void {
    // Calculate concentration score
    const metric = this.getOne('SELECT * FROM concentration_metrics WHERE id = ?', [metricId]);
    if (!metric) return;

    const totalTime = metric.active_seconds + metric.idle_seconds;
    if (totalTime === 0) {
      this.runQuery(
        'UPDATE concentration_metrics SET end_time = ?, concentration_score = 0 WHERE id = ?',
        [new Date().toISOString(), metricId]
      );
      return;
    }

    // Calculate score based on activity metrics
    const activeRatio = metric.active_seconds / totalTime;
    const activityScore = Math.min(100, (metric.mouse_clicks + metric.key_presses + metric.scroll_events) / (totalTime / 60) * 10);
    const focusPenalty = Math.min(30, metric.focus_switches * 5);
    
    const score = Math.max(0, Math.min(100, 
      (activeRatio * 50) + // 50% weight for active time ratio
      (activityScore * 0.3) + // 30% weight for activity level
      (20 - focusPenalty) // 20% weight for focus consistency
    ));

    this.runQuery(
      'UPDATE concentration_metrics SET end_time = ?, concentration_score = ? WHERE id = ?',
      [new Date().toISOString(), score, metricId]
    );
  }

  getSessionConcentrationMetrics(sessionId: string): any[] {
    return this.getAll(
      'SELECT * FROM concentration_metrics WHERE session_id = ? ORDER BY start_time DESC',
      [sessionId]
    );
  }

  getAverageConcentration(sessionId: string): number {
    const result = this.getOne(
      'SELECT AVG(concentration_score) as avg_score FROM concentration_metrics WHERE session_id = ? AND concentration_score > 0',
      [sessionId]
    );
    return result?.avg_score || 0;
  }

  // ===== GROUPED HISTORY =====
  getGroupedHistory(options: { 
    limit?: number; 
    sessionId?: string;
    groupBy?: 'hour' | 'day' | 'domain';
  }): any[] {
    const limit = options.limit || 50;
    
    if (options.groupBy === 'domain') {
      return this.getAll(`
        SELECT 
          SUBSTR(url, INSTR(url, '://') + 3, 
            CASE WHEN INSTR(SUBSTR(url, INSTR(url, '://') + 3), '/') > 0 
            THEN INSTR(SUBSTR(url, INSTR(url, '://') + 3), '/') - 1 
            ELSE LENGTH(SUBSTR(url, INSTR(url, '://') + 3)) END
          ) as domain,
          COUNT(*) as visit_count,
          MAX(visited_at) as last_visit,
          GROUP_CONCAT(DISTINCT title) as titles
        FROM history 
        GROUP BY domain 
        ORDER BY visit_count DESC 
        LIMIT ?
      `, [limit]);
    }

    if (options.groupBy === 'hour') {
      return this.getAll(`
        SELECT 
          strftime('%Y-%m-%d %H:00', visited_at) as time_group,
          COUNT(*) as page_count,
          GROUP_CONCAT(DISTINCT SUBSTR(url, INSTR(url, '://') + 3, 
            CASE WHEN INSTR(SUBSTR(url, INSTR(url, '://') + 3), '/') > 0 
            THEN INSTR(SUBSTR(url, INSTR(url, '://') + 3), '/') - 1 
            ELSE LENGTH(SUBSTR(url, INSTR(url, '://') + 3)) END
          )) as domains
        FROM history 
        GROUP BY time_group 
        ORDER BY time_group DESC 
        LIMIT ?
      `, [limit]);
    }

    // Default: group by day
    return this.getAll(`
      SELECT 
        DATE(visited_at) as date_group,
        COUNT(*) as page_count,
        COUNT(DISTINCT SUBSTR(url, INSTR(url, '://') + 3, 
          CASE WHEN INSTR(SUBSTR(url, INSTR(url, '://') + 3), '/') > 0 
          THEN INSTR(SUBSTR(url, INSTR(url, '://') + 3), '/') - 1 
          ELSE LENGTH(SUBSTR(url, INSTR(url, '://') + 3)) END
        )) as unique_domains
      FROM history 
      GROUP BY date_group 
      ORDER BY date_group DESC 
      LIMIT ?
    `, [limit]);
  }

  // ===== SID CHAT HISTORY METHODS =====
  
  /**
   * Create a new conversation
   */
  createSidConversation(id: string, title?: string, profileId?: string, mode: 'voice' | 'text' = 'voice'): void {
    const now = new Date().toISOString();
    this.runQuery(
      `INSERT INTO sid_conversations (id, title, created_at, updated_at, profile_id, mode) 
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, title || 'New Conversation', now, now, profileId || null, mode]
    );
  }

  /**
   * Get all conversations, ordered by most recent
   */
  getSidConversations(profileId?: string, limit: number = 50): any[] {
    if (profileId) {
      return this.getAll(
        `SELECT * FROM sid_conversations 
         WHERE profile_id = ? OR profile_id IS NULL
         ORDER BY is_pinned DESC, updated_at DESC 
         LIMIT ?`,
        [profileId, limit]
      );
    }
    return this.getAll(
      `SELECT * FROM sid_conversations 
       ORDER BY is_pinned DESC, updated_at DESC 
       LIMIT ?`,
      [limit]
    );
  }

  /**
   * Get a single conversation by ID
   */
  getSidConversation(conversationId: string): any {
    return this.getOne(
      'SELECT * FROM sid_conversations WHERE id = ?',
      [conversationId]
    );
  }

  /**
   * Update conversation title or pinned status
   */
  updateSidConversation(conversationId: string, updates: { title?: string; is_pinned?: boolean }): void {
    const setParts: string[] = [];
    const values: any[] = [];
    
    if (updates.title !== undefined) {
      setParts.push('title = ?');
      values.push(updates.title);
    }
    if (updates.is_pinned !== undefined) {
      setParts.push('is_pinned = ?');
      values.push(updates.is_pinned ? 1 : 0);
    }
    
    setParts.push('updated_at = ?');
    values.push(new Date().toISOString());
    values.push(conversationId);
    
    if (setParts.length > 1) {
      this.runQuery(
        `UPDATE sid_conversations SET ${setParts.join(', ')} WHERE id = ?`,
        values
      );
    }
  }

  /**
   * Delete a conversation and all its messages
   */
  deleteSidConversation(conversationId: string): void {
    this.runQuery('DELETE FROM sid_messages WHERE conversation_id = ?', [conversationId]);
    this.runQuery('DELETE FROM sid_conversations WHERE id = ?', [conversationId]);
  }

  /**
   * Add a message to a conversation
   */
  addSidMessage(
    id: string, 
    conversationId: string, 
    role: 'user' | 'assistant', 
    content: string,
    metadata?: Record<string, any>
  ): void {
    const now = new Date().toISOString();
    this.runQuery(
      `INSERT INTO sid_messages (id, conversation_id, role, content, timestamp, metadata) 
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, conversationId, role, content, now, metadata ? JSON.stringify(metadata) : null]
    );
    
    // Update conversation's updated_at timestamp
    this.runQuery(
      'UPDATE sid_conversations SET updated_at = ? WHERE id = ?',
      [now, conversationId]
    );
    
    // Auto-generate title from first user message if title is default
    if (role === 'user') {
      const conversation = this.getSidConversation(conversationId);
      if (conversation && conversation.title === 'New Conversation') {
        const title = content.length > 50 ? content.substring(0, 50) + '...' : content;
        this.updateSidConversation(conversationId, { title });
      }
    }
  }

  /**
   * Get all messages in a conversation
   */
  getSidMessages(conversationId: string, limit?: number): any[] {
    if (limit) {
      return this.getAll(
        `SELECT * FROM sid_messages 
         WHERE conversation_id = ? 
         ORDER BY timestamp ASC 
         LIMIT ?`,
        [conversationId, limit]
      );
    }
    return this.getAll(
      `SELECT * FROM sid_messages 
       WHERE conversation_id = ? 
       ORDER BY timestamp ASC`,
      [conversationId]
    );
  }

  /**
   * Get the most recent conversation (or create one if none exists)
   */
  getOrCreateCurrentSidConversation(profileId?: string): { conversation: any; messages: any[] } {
    const conversations = this.getSidConversations(profileId, 1);
    
    if (conversations.length > 0) {
      const conversation = conversations[0];
      const messages = this.getSidMessages(conversation.id);
      return { conversation, messages };
    }
    
    // Create a new conversation
    const id = uuidv4();
    this.createSidConversation(id, 'New Conversation', profileId);
    const conversation = this.getSidConversation(id);
    return { conversation, messages: [] };
  }

  /**
   * Clear all messages from a conversation (keep the conversation)
   */
  clearSidConversationMessages(conversationId: string): void {
    this.runQuery('DELETE FROM sid_messages WHERE conversation_id = ?', [conversationId]);
    this.runQuery(
      'UPDATE sid_conversations SET updated_at = ?, title = ? WHERE id = ?',
      [new Date().toISOString(), 'New Conversation', conversationId]
    );
  }

  /**
   * Delete all conversations and messages
   */
  clearAllSidHistory(profileId?: string): void {
    if (profileId) {
      // Get all conversation IDs for this profile
      const conversations = this.getAll(
        'SELECT id FROM sid_conversations WHERE profile_id = ?',
        [profileId]
      );
      for (const conv of conversations) {
        this.runQuery('DELETE FROM sid_messages WHERE conversation_id = ?', [conv.id]);
      }
      this.runQuery('DELETE FROM sid_conversations WHERE profile_id = ?', [profileId]);
    } else {
      this.runQuery('DELETE FROM sid_messages');
      this.runQuery('DELETE FROM sid_conversations');
    }
  }

  close(): void {
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
    }
    if (this.db) {
      this.saveDatabase();
      this.db.close();
    }
  }

  // Generic methods for custom queries
  run(sql: string, params: any[] = []): void {
    if (!this.db) return;
    try {
      this.db.run(sql, params);
      this.debouncedSave();
    } catch (error) {
      console.error('Database run error:', error);
    }
  }

  all<T = any>(sql: string, params: any[] = []): T[] {
    if (!this.db) return [];
    try {
      const stmt = this.db.prepare(sql);
      if (params.length > 0) {
        stmt.bind(params);
      }
      const results: T[] = [];
      while (stmt.step()) {
        results.push(stmt.getAsObject() as T);
      }
      stmt.free();
      return results;
    } catch (error) {
      console.error('Database all error:', error);
      return [];
    }
  }

  get<T = any>(sql: string, params: any[] = []): T | undefined {
    const results = this.all<T>(sql, params);
    return results[0];
  }
}
