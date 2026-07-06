import { DatabaseService } from './database';
import { v4 as uuidv4 } from 'uuid';
import { EventEmitter } from 'events';

export interface TabAlbum {
  id: string;
  name: string;
  color: string;
  isExpanded: boolean;
  isVisible: boolean; // Whether to show in tab column
  position: number;
  tabIds: string[]; // Tab IDs in this album
  createdAt: string;
  updatedAt: string;
  createdBy: 'user' | 'ai'; // Track if AI created it
  aiCategory?: string; // Category name from AI research
}

// Predefined color palette for albums
export const ALBUM_COLORS = [
  '#ef4444', // red
  '#f97316', // orange
  '#f59e0b', // amber
  '#84cc16', // lime
  '#22c55e', // green
  '#14b8a6', // teal
  '#06b6d4', // cyan
  '#3b82f6', // blue
  '#6366f1', // indigo
  '#8b5cf6', // violet
  '#a855f7', // purple
  '#ec4899', // pink
];

export class TabAlbumService extends EventEmitter {
  private db: DatabaseService;

  constructor(db: DatabaseService) {
    super();
    this.db = db;
    this.initTables();
  }

  private initTables(): void {
    // Create tab_albums table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS tab_albums (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT DEFAULT '#6366f1',
        is_expanded INTEGER DEFAULT 0,
        is_visible INTEGER DEFAULT 1,
        position INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        created_by TEXT DEFAULT 'user',
        ai_category TEXT
      )
    `);

    // Create tab_album_tabs junction table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS tab_album_tabs (
        id TEXT PRIMARY KEY,
        album_id TEXT NOT NULL,
        tab_id TEXT NOT NULL,
        position INTEGER DEFAULT 0,
        added_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (album_id) REFERENCES tab_albums(id) ON DELETE CASCADE,
        UNIQUE(album_id, tab_id)
      )
    `);

    // Create AI research history table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS ai_research_history (
        id TEXT PRIMARY KEY,
        query TEXT NOT NULL,
        refined_query TEXT,
        summary TEXT,
        total_results INTEGER DEFAULT 0,
        albums_created TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        device_type TEXT DEFAULT 'desktop',
        chat_history TEXT,
        results TEXT,
        key_insights TEXT
      )
    `);
    
    // Migration: Add results and key_insights columns if they don't exist
    // Check table schema first to avoid duplicate column errors
    const tableInfo = this.db.all(`PRAGMA table_info(ai_research_history)`);
    const existingColumns = new Set(tableInfo.map((col: { name: string }) => col.name));
    
    if (!existingColumns.has('results')) {
      this.db.run(`ALTER TABLE ai_research_history ADD COLUMN results TEXT`);
    }
    if (!existingColumns.has('key_insights')) {
      this.db.run(`ALTER TABLE ai_research_history ADD COLUMN key_insights TEXT`);
    }
  }

  // Create a new album
  createAlbum(name: string, color?: string, createdBy: 'user' | 'ai' = 'user', aiCategory?: string): TabAlbum {
    const id = uuidv4();
    const albumColor = color || ALBUM_COLORS[Math.floor(Math.random() * ALBUM_COLORS.length)];
    const now = new Date().toISOString();

    // Get max position
    const maxPos = this.db.get<{ max_pos: number }>(`SELECT MAX(position) as max_pos FROM tab_albums`);
    const position = (maxPos?.max_pos || 0) + 1;

    this.db.run(`
      INSERT INTO tab_albums (id, name, color, position, created_at, updated_at, created_by, ai_category)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [id, name, albumColor, position, now, now, createdBy, aiCategory || null]);

    const album: TabAlbum = {
      id,
      name,
      color: albumColor,
      isExpanded: false,
      isVisible: true,
      position,
      tabIds: [],
      createdAt: now,
      updatedAt: now,
      createdBy,
      aiCategory,
    };
    
    // Emit event for sync
    this.emit('album-created', album);
    
    return album;
  }

  // Get all albums
  getAlbums(): TabAlbum[] {
    const albums = this.db.all<any>(`
      SELECT * FROM tab_albums ORDER BY position ASC
    `);

    return albums.map(a => {
      const tabIds = this.db.all<{ tab_id: string }>(`
        SELECT tab_id FROM tab_album_tabs WHERE album_id = ? ORDER BY position ASC
      `, [a.id]).map(t => t.tab_id);

      return {
        id: a.id,
        name: a.name,
        color: a.color,
        isExpanded: !!a.is_expanded,
        isVisible: !!a.is_visible,
        position: a.position,
        tabIds,
        createdAt: a.created_at,
        updatedAt: a.updated_at,
        createdBy: a.created_by,
        aiCategory: a.ai_category,
      };
    });
  }

  // Get album by ID
  getAlbum(id: string): TabAlbum | null {
    const album = this.db.get<any>(`SELECT * FROM tab_albums WHERE id = ?`, [id]);
    if (!album) return null;

    const tabIds = this.db.all<{ tab_id: string }>(`
      SELECT tab_id FROM tab_album_tabs WHERE album_id = ? ORDER BY position ASC
    `, [id]).map(t => t.tab_id);

    return {
      id: album.id,
      name: album.name,
      color: album.color,
      isExpanded: !!album.is_expanded,
      isVisible: !!album.is_visible,
      position: album.position,
      tabIds,
      createdAt: album.created_at,
      updatedAt: album.updated_at,
      createdBy: album.created_by,
      aiCategory: album.ai_category,
    };
  }

  // Update album
  updateAlbum(id: string, updates: Partial<Pick<TabAlbum, 'name' | 'color' | 'isExpanded' | 'isVisible' | 'position'>>): void {
    const setClause: string[] = [];
    const values: any[] = [];

    if (updates.name !== undefined) { setClause.push('name = ?'); values.push(updates.name); }
    if (updates.color !== undefined) { setClause.push('color = ?'); values.push(updates.color); }
    if (updates.isExpanded !== undefined) { setClause.push('is_expanded = ?'); values.push(updates.isExpanded ? 1 : 0); }
    if (updates.isVisible !== undefined) { setClause.push('is_visible = ?'); values.push(updates.isVisible ? 1 : 0); }
    if (updates.position !== undefined) { setClause.push('position = ?'); values.push(updates.position); }

    if (setClause.length === 0) return;

    setClause.push('updated_at = ?');
    values.push(new Date().toISOString());
    values.push(id);

    this.db.run(`UPDATE tab_albums SET ${setClause.join(', ')} WHERE id = ?`, values);
    
    // Emit event for sync
    this.emit('album-updated', { id, updates });
  }

  // Toggle album expansion (and collapse others)
  toggleAlbumExpansion(id: string): TabAlbum | null {
    const album = this.getAlbum(id);
    if (!album) return null;

    const newExpanded = !album.isExpanded;

    // If expanding, collapse all other albums first
    if (newExpanded) {
      this.db.run(`UPDATE tab_albums SET is_expanded = 0`);
    }

    // Toggle this album
    this.db.run(`UPDATE tab_albums SET is_expanded = ?, updated_at = ? WHERE id = ?`, 
      [newExpanded ? 1 : 0, new Date().toISOString(), id]);

    return this.getAlbum(id);
  }

  // Delete album
  deleteAlbum(id: string): void {
    this.db.run(`DELETE FROM tab_album_tabs WHERE album_id = ?`, [id]);
    this.db.run(`DELETE FROM tab_albums WHERE id = ?`, [id]);
    
    // Emit event for sync
    this.emit('album-deleted', id);
  }

  // Clean up empty albums (delete albums with 0 tabs)
  cleanupEmptyAlbums(): number {
    // Find albums with no tabs
    const emptyAlbums = this.db.all<{ id: string; name: string }>(`
      SELECT a.id, a.name 
      FROM tab_albums a 
      LEFT JOIN tab_album_tabs t ON a.id = t.album_id 
      GROUP BY a.id 
      HAVING COUNT(t.tab_id) = 0
    `);

    let deletedCount = 0;
    for (const album of emptyAlbums) {
      console.log(`[TabAlbumService] Deleting empty album: ${album.name}`);
      this.deleteAlbum(album.id);
      deletedCount++;
    }

    if (deletedCount > 0) {
      console.log(`[TabAlbumService] Cleaned up ${deletedCount} empty albums`);
    }

    return deletedCount;
  }

  // Add tab to album
  addTabToAlbum(albumId: string, tabId: string): void {
    const now = new Date().toISOString();
    
    // Get max position in album
    const maxPos = this.db.get<{ max_pos: number }>(`
      SELECT MAX(position) as max_pos FROM tab_album_tabs WHERE album_id = ?
    `, [albumId]);
    const position = (maxPos?.max_pos || 0) + 1;

    // Remove from any existing album first
    this.db.run(`DELETE FROM tab_album_tabs WHERE tab_id = ?`, [tabId]);

    // Add to new album
    this.db.run(`
      INSERT INTO tab_album_tabs (id, album_id, tab_id, position, added_at)
      VALUES (?, ?, ?, ?, ?)
    `, [uuidv4(), albumId, tabId, position, now]);

    // Update album timestamp
    this.db.run(`UPDATE tab_albums SET updated_at = ? WHERE id = ?`, [now, albumId]);
  }

  // Remove tab from album
  removeTabFromAlbum(tabId: string): void {
    this.db.run(`DELETE FROM tab_album_tabs WHERE tab_id = ?`, [tabId]);
  }

  // Get album for a tab (if any)
  getAlbumForTab(tabId: string): TabAlbum | null {
    const result = this.db.get<{ album_id: string }>(`
      SELECT album_id FROM tab_album_tabs WHERE tab_id = ?
    `, [tabId]);

    if (!result) return null;
    return this.getAlbum(result.album_id);
  }

  // Get tabs not in any album
  getUnalbumizedTabIds(allTabIds: string[]): string[] {
    const albumizedTabs = new Set(
      this.db.all<{ tab_id: string }>(`SELECT tab_id FROM tab_album_tabs`).map(t => t.tab_id)
    );
    return allTabIds.filter(id => !albumizedTabs.has(id));
  }

  // ========== AI Research History ==========

  // Save research to history (with full results)
  saveResearchHistory(
    query: string,
    refinedQuery: string | null,
    summary: string,
    totalResults: number,
    albumsCreated: string[],
    chatHistory: any[],
    results?: any[],
    keyInsights?: string[]
  ): string {
    const id = uuidv4();
    const now = new Date().toISOString();

    this.db.run(`
      INSERT INTO ai_research_history (id, query, refined_query, summary, total_results, albums_created, created_at, chat_history, results, key_insights)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      id, 
      query, 
      refinedQuery, 
      summary, 
      totalResults, 
      JSON.stringify(albumsCreated), 
      now, 
      JSON.stringify(chatHistory),
      results ? JSON.stringify(results) : null,
      keyInsights ? JSON.stringify(keyInsights) : null
    ]);

    return id;
  }

  // Get research history
  getResearchHistory(limit: number = 20): any[] {
    const history = this.db.all<any>(`
      SELECT * FROM ai_research_history ORDER BY created_at DESC LIMIT ?
    `, [limit]);

    return history.map(h => ({
      id: h.id,
      query: h.query,
      refinedQuery: h.refined_query,
      summary: h.summary,
      totalResults: h.total_results,
      albumsCreated: JSON.parse(h.albums_created || '[]'),
      createdAt: h.created_at,
      deviceType: h.device_type,
      chatHistory: JSON.parse(h.chat_history || '[]'),
      results: h.results ? JSON.parse(h.results) : [],
      keyInsights: h.key_insights ? JSON.parse(h.key_insights) : [],
    }));
  }

  // Get single research entry with full results
  getResearch(id: string): any | null {
    const h = this.db.get<any>(`SELECT * FROM ai_research_history WHERE id = ?`, [id]);
    if (!h) return null;

    return {
      id: h.id,
      query: h.query,
      refinedQuery: h.refined_query,
      summary: h.summary,
      totalResults: h.total_results,
      albumsCreated: JSON.parse(h.albums_created || '[]'),
      createdAt: h.created_at,
      deviceType: h.device_type,
      chatHistory: JSON.parse(h.chat_history || '[]'),
      results: h.results ? JSON.parse(h.results) : [],
      keyInsights: h.key_insights ? JSON.parse(h.key_insights) : [],
    };
  }
}

