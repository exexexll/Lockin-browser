import { DatabaseService } from './database';
import { AIService } from './ai-service';
import { v4 as uuidv4 } from 'uuid';

export interface Album {
  id: string;
  name: string;
  description: string;
  type: 'vocab' | 'checklist' | 'questions' | 'notes' | 'custom' | 'calendar';
  aiPrompt: string;
  icon: string;
  color: string;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AlbumItem {
  id: string;
  albumId: string;
  originalText: string;
  processedContent: string;
  sourceUrl: string;
  sourceTitle: string;
  isCompleted: boolean;
  createdAt: string;
  metadata: Record<string, any>;
}

const ALBUM_PRESETS: Record<string, { description: string; aiPrompt: string; icon: string; color: string }> = {
  vocab: {
    description: 'Vocabulary bank with definitions',
    aiPrompt: 'For the given word or phrase, provide: 1) A clear definition 2) Part of speech 3) Example sentence 4) Synonyms. Format as JSON: { "word": "", "definition": "", "partOfSpeech": "", "example": "", "synonyms": [] }',
    icon: 'V',
    color: '#6366f1',
  },
  checklist: {
    description: 'Checkable bucket list or to-do items',
    aiPrompt: 'Convert this text into a clear, actionable checklist item. If it contains multiple items, split them. Return JSON: { "items": [{ "text": "", "priority": "high|medium|low" }] }',
    icon: 'C',
    color: '#10b981',
  },
  questions: {
    description: 'Practice questions for studying',
    aiPrompt: 'Based on this content, create practice questions. Include the answer. For math, use LaTeX notation (wrap in $$ for display or $ for inline). Return JSON: { "questions": [{ "question": "", "answer": "", "type": "multiple-choice|short-answer|true-false", "difficulty": "easy|medium|hard" }] }',
    icon: 'Q',
    color: '#f59e0b',
  },
  notes: {
    description: 'Quick notes and highlights',
    aiPrompt: 'Summarize and organize this note. Highlight key points. Return JSON: { "summary": "", "keyPoints": [], "tags": [] }',
    icon: 'N',
    color: '#8b5cf6',
  },
  custom: {
    description: 'Custom collection',
    aiPrompt: 'Process and format this text appropriately.',
    icon: 'F',
    color: '#64748b',
  },
  calendar: {
    description: 'Calendar events and scheduling',
    aiPrompt: 'Parse this text and extract event details. Return JSON: { "title": "", "date": "YYYY-MM-DD", "startTime": "HH:MM", "duration": 60, "reminder": 30, "color": "hsl(...)"}',
    icon: 'C',
    color: '#0ea5e9',
  },
};

export class AlbumService {
  private db: DatabaseService;
  private aiService: AIService;

  constructor(db: DatabaseService, aiService: AIService) {
    this.db = db;
    this.aiService = aiService;
    this.initTables();
  }

  private initTables(): void {
    // Create albums table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS albums (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        type TEXT NOT NULL DEFAULT 'custom',
        ai_prompt TEXT,
        icon TEXT DEFAULT '📁',
        color TEXT DEFAULT '#64748b',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Create album items table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS album_items (
        id TEXT PRIMARY KEY,
        album_id TEXT NOT NULL,
        original_text TEXT NOT NULL,
        processed_content TEXT,
        source_url TEXT,
        source_title TEXT,
        is_completed INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        metadata TEXT,
        FOREIGN KEY (album_id) REFERENCES albums(id) ON DELETE CASCADE
      )
    `);
  }

  // Create a new album
  createAlbum(name: string, type: Album['type'], customPrompt?: string): Album {
    const id = uuidv4();
    const preset = ALBUM_PRESETS[type] || ALBUM_PRESETS.custom;
    const aiPrompt = customPrompt || preset.aiPrompt;
    const now = new Date().toISOString();

    this.db.run(`
      INSERT INTO albums (id, name, description, type, ai_prompt, icon, color, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [id, name, preset.description, type, aiPrompt, preset.icon, preset.color, now, now]);

    return {
      id,
      name,
      description: preset.description,
      type,
      aiPrompt,
      icon: preset.icon,
      color: preset.color,
      itemCount: 0,
      createdAt: now,
      updatedAt: now,
    };
  }

  // Get all albums with item counts
  getAlbums(): Album[] {
    const albums = this.db.all<any>(`
      SELECT a.*, COUNT(ai.id) as item_count
      FROM albums a
      LEFT JOIN album_items ai ON a.id = ai.album_id
      GROUP BY a.id
      ORDER BY a.updated_at DESC
    `);

    return albums.map(a => ({
      id: a.id,
      name: a.name,
      description: a.description,
      type: a.type,
      aiPrompt: a.ai_prompt,
      icon: a.icon,
      color: a.color,
      itemCount: a.item_count,
      createdAt: a.created_at,
      updatedAt: a.updated_at,
    }));
  }

  // Get album by ID
  getAlbum(id: string): Album | null {
    const album = this.db.get<any>(`SELECT * FROM albums WHERE id = ?`, [id]);
    if (!album) return null;

    const itemCount = this.db.get<{ count: number }>(`SELECT COUNT(*) as count FROM album_items WHERE album_id = ?`, [id]);

    return {
      id: album.id,
      name: album.name,
      description: album.description,
      type: album.type,
      aiPrompt: album.ai_prompt,
      icon: album.icon,
      color: album.color,
      itemCount: itemCount?.count || 0,
      createdAt: album.created_at,
      updatedAt: album.updated_at,
    };
  }

  // Update album
  updateAlbum(id: string, updates: Partial<Pick<Album, 'name' | 'description' | 'aiPrompt' | 'icon' | 'color'>>): void {
    const setClause: string[] = [];
    const values: any[] = [];

    if (updates.name) { setClause.push('name = ?'); values.push(updates.name); }
    if (updates.description) { setClause.push('description = ?'); values.push(updates.description); }
    if (updates.aiPrompt) { setClause.push('ai_prompt = ?'); values.push(updates.aiPrompt); }
    if (updates.icon) { setClause.push('icon = ?'); values.push(updates.icon); }
    if (updates.color) { setClause.push('color = ?'); values.push(updates.color); }

    setClause.push('updated_at = ?');
    values.push(new Date().toISOString());
    values.push(id);

    this.db.run(`UPDATE albums SET ${setClause.join(', ')} WHERE id = ?`, values);
  }

  // Delete album
  deleteAlbum(id: string): void {
    this.db.run(`DELETE FROM album_items WHERE album_id = ?`, [id]);
    this.db.run(`DELETE FROM albums WHERE id = ?`, [id]);
  }

  // Add item to album with AI processing
  async addItem(
    albumId: string, 
    text: string, 
    sourceUrl: string, 
    sourceTitle: string
  ): Promise<AlbumItem | null> {
    const album = this.getAlbum(albumId);
    if (!album) return null;

    const id = uuidv4();
    let processedContent = text;
    let metadata: Record<string, any> = {};

    // Process with AI if available
    try {
      const aiResult = await this.aiService.processAlbumItem(text, album.type, album.aiPrompt);
      processedContent = aiResult.processed;
      metadata = aiResult.metadata || {};
    } catch (error) {
      console.error('AI processing failed:', error);
      // Fallback: use original text
      processedContent = text;
    }

    const now = new Date().toISOString();

    this.db.run(`
      INSERT INTO album_items (id, album_id, original_text, processed_content, source_url, source_title, created_at, metadata)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [id, albumId, text, processedContent, sourceUrl, sourceTitle, now, JSON.stringify(metadata)]);

    // Update album timestamp
    this.db.run(`UPDATE albums SET updated_at = ? WHERE id = ?`, [now, albumId]);

    return {
      id,
      albumId,
      originalText: text,
      processedContent,
      sourceUrl,
      sourceTitle,
      isCompleted: false,
      createdAt: now,
      metadata,
    };
  }

  // Get items in album
  getAlbumItems(albumId: string): AlbumItem[] {
    const items = this.db.all<any>(`
      SELECT * FROM album_items WHERE album_id = ? ORDER BY created_at DESC
    `, [albumId]);

    return items.map(i => ({
      id: i.id,
      albumId: i.album_id,
      originalText: i.original_text,
      processedContent: i.processed_content,
      sourceUrl: i.source_url,
      sourceTitle: i.source_title,
      isCompleted: !!i.is_completed,
      createdAt: i.created_at,
      metadata: JSON.parse(i.metadata || '{}'),
    }));
  }

  // Toggle item completion (for checklists)
  toggleItemCompletion(itemId: string): void {
    this.db.run(`UPDATE album_items SET is_completed = NOT is_completed WHERE id = ?`, [itemId]);
  }

  // Delete item
  deleteItem(itemId: string): void {
    this.db.run(`DELETE FROM album_items WHERE id = ?`, [itemId]);
  }

  // Search across albums
  searchItems(query: string): AlbumItem[] {
    const items = this.db.all<any>(`
      SELECT ai.*, a.name as album_name, a.icon as album_icon
      FROM album_items ai
      JOIN albums a ON ai.album_id = a.id
      WHERE ai.original_text LIKE ? OR ai.processed_content LIKE ?
      ORDER BY ai.created_at DESC
      LIMIT 50
    `, [`%${query}%`, `%${query}%`]);

    return items.map(i => ({
      id: i.id,
      albumId: i.album_id,
      originalText: i.original_text,
      processedContent: i.processed_content,
      sourceUrl: i.source_url,
      sourceTitle: i.source_title,
      isCompleted: !!i.is_completed,
      createdAt: i.created_at,
      metadata: { ...JSON.parse(i.metadata || '{}'), albumName: i.album_name, albumIcon: i.album_icon },
    }));
  }

  // Get album presets for creating new albums
  getPresets(): typeof ALBUM_PRESETS {
    return ALBUM_PRESETS;
  }
}

