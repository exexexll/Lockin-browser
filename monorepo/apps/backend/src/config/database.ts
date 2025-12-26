import * as path from 'path';
import * as fs from 'fs';
import * as schema from '../database/schema.js';

// JSON-based database for development (works with any Node version)
interface DatabaseData {
  users: any[];
  auth_sessions: any[];
  devices: any[];
  tabs: any[];
  tab_groups: any[];
  focus_sessions: any[];
  research_workspaces: any[];
  research_results: any[];
  sync_changes: any[];
  browsing_history: any[];
  pending_actions: any[];
}

const DB_FILE = path.join(process.cwd(), 'data', 'database.json');

class JsonDatabase {
  private data: DatabaseData;
  private saveDebounce: NodeJS.Timeout | null = null;
  public query: any;

  constructor() {
    this.data = this.loadFromDisk();
    this.query = this.createQueryHelpers();
    
    // Auto-save on exit
    process.on('beforeExit', () => this.saveToDisk());
    process.on('SIGINT', () => {
      this.saveToDisk();
      process.exit(0);
    });
  }

  private loadFromDisk(): DatabaseData {
    try {
      // Ensure data directory exists
      const dataDir = path.dirname(DB_FILE);
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }

      if (fs.existsSync(DB_FILE)) {
        const content = fs.readFileSync(DB_FILE, 'utf-8');
        console.log('📂 Loaded database from', DB_FILE);
        return JSON.parse(content);
      }
    } catch (error) {
      console.warn('⚠️ Failed to load database, starting fresh:', error);
    }

    return {
      users: [],
      auth_sessions: [],
      devices: [],
      tabs: [],
      tab_groups: [],
      focus_sessions: [],
      research_workspaces: [],
      research_results: [],
      sync_changes: [],
      browsing_history: [],
      pending_actions: [],
    };
  }

  private saveToDisk(): void {
    try {
      const dataDir = path.dirname(DB_FILE);
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      fs.writeFileSync(DB_FILE, JSON.stringify(this.data, null, 2));
    } catch (error) {
      console.error('❌ Failed to save database:', error);
    }
  }

  private debouncedSave(): void {
    if (this.saveDebounce) {
      clearTimeout(this.saveDebounce);
    }
    this.saveDebounce = setTimeout(() => {
      this.saveToDisk();
    }, 1000);
  }

  private getTableName(table: any): keyof DatabaseData {
    // Direct comparison with imported schema tables
    if (table === schema.users) return 'users';
    if (table === schema.authSessions) return 'auth_sessions';
    if (table === schema.devices) return 'devices';
    if (table === schema.tabs) return 'tabs';
    if (table === schema.tabGroups) return 'tab_groups';
    if (table === schema.focusSessions) return 'focus_sessions';
    if (table === schema.researchWorkspaces) return 'research_workspaces';
    if (table === schema.researchResults) return 'research_results';
    if (table === schema.syncChanges) return 'sync_changes';
    if (table === schema.browsingHistory) return 'browsing_history';
    if (table === schema.pendingActions) return 'pending_actions';
    
    // Fallback: warn and return users
    console.warn('Unknown table reference, defaulting to users');
    return 'users';
  }

  private createQueryHelpers() {
    const self = this;
    const createHelper = (tableName: keyof DatabaseData) => ({
      findFirst: async (opts?: { where?: any; orderBy?: any[] }) => {
        let items = [...self.data[tableName]];
        
        if (opts?.where) {
          items = items.filter(item => self.matchWhere(item, opts.where));
        }
        
        if (opts?.orderBy) {
          items = this.applyOrderBy(items, opts.orderBy);
        }
        
        return items[0] || null;
      },
      findMany: async (opts?: { where?: any; orderBy?: any[]; limit?: number; offset?: number }) => {
        let items = [...this.data[tableName]];
        
        if (opts?.where) {
          items = items.filter(item => this.matchWhere(item, opts.where));
        }
        
        if (opts?.orderBy) {
          items = this.applyOrderBy(items, opts.orderBy);
        }
        
        if (opts?.offset) {
          items = items.slice(opts.offset);
        }
        
        if (opts?.limit) {
          items = items.slice(0, opts.limit);
        }
        
        return items;
      },
    });

    return {
      users: createHelper('users'),
      authSessions: createHelper('auth_sessions'),
      devices: createHelper('devices'),
      tabs: createHelper('tabs'),
      tabGroups: createHelper('tab_groups'),
      focusSessions: createHelper('focus_sessions'),
      researchWorkspaces: createHelper('research_workspaces'),
      researchResults: createHelper('research_results'),
      syncChanges: createHelper('sync_changes'),
      browsingHistory: createHelper('browsing_history'),
      pendingActions: createHelper('pending_actions'),
    };
  }

  private matchWhere(item: any, where: any): boolean {
    if (!where) return true;
    if (where === undefined || where === null) return true;

    // Extract conditions from drizzle SQL object
    const conditions = this.extractConditions(where);
    
    
    // If no conditions could be extracted, match all items
    if (conditions.length === 0) {
      return true;
    }

    // All conditions must match (AND logic)
    return conditions.every(cond => {
      const itemValue = item[cond.column];
      switch (cond.operator) {
        case '=':
          return itemValue === cond.value;
        case '!=':
          return itemValue !== cond.value;
        case '>':
          return itemValue > cond.value;
        case '<':
          return itemValue < cond.value;
        case '>=':
          return itemValue >= cond.value;
        case '<=':
          return itemValue <= cond.value;
        case 'IS NULL':
          return itemValue === null || itemValue === undefined;
        case 'IS NOT NULL':
          return itemValue !== null && itemValue !== undefined;
        default:
          return true;
      }
    });
  }

  private extractConditions(where: any): Array<{ column: string; operator: string; value: any }> {
    const conditions: Array<{ column: string; operator: string; value: any }> = [];
    
    if (!where) return conditions;

    // Get chunks from drizzle SQL object
    let chunks: any[] | undefined;
    
    if (where.queryChunks && Array.isArray(where.queryChunks)) {
      chunks = where.queryChunks;
    } else if (typeof where.getSQL === 'function') {
      const sql = where.getSQL();
      if (sql && sql.queryChunks) {
        chunks = sql.queryChunks;
      }
    }
    
    if (!chunks || !Array.isArray(chunks)) {
      return conditions;
    }

    // Parse chunks - drizzle creates patterns like:
    // eq(): [{value:['']}, column, {value:[' = ']}, param, {value:['']}]
    // where:
    //   - {value: [string]} = SQL string wrapper (operator, prefix, suffix)
    //   - {name: string, ...} = column reference
    //   - {value: actual, brand: ...} = parameter value (value is NOT an array)
    let currentColumn: string | null = null;
    let currentOperator = '=';

    for (const chunk of chunks) {
      if (chunk === null || chunk === undefined) continue;

      if (typeof chunk === 'object') {
        // Check for nested SQL (from and() or other combinators)
        if (chunk.queryChunks && Array.isArray(chunk.queryChunks)) {
          const nested = this.extractConditions(chunk);
          conditions.push(...nested);
          continue;
        }

        // Check if this is a SQL string wrapper: { value: ['string'] }
        // vs a parameter value: { value: actualValue, brand: ... }
        if ('value' in chunk) {
          const val = chunk.value;
          
          // If value is an array, it's a SQL string wrapper
          if (Array.isArray(val)) {
            const str = val.join('').trim().toLowerCase();
            if (str === '=' || str === '==') {
              currentOperator = '=';
            } else if (str === '!=' || str === '<>') {
              currentOperator = '!=';
            } else if (str === '>') {
              currentOperator = '>';
            } else if (str === '<') {
              currentOperator = '<';
            } else if (str === '>=') {
              currentOperator = '>=';
            } else if (str === '<=') {
              currentOperator = '<=';
            } else if (str.includes('is null')) {
              if (currentColumn) {
                conditions.push({ column: currentColumn, operator: 'IS NULL', value: null });
                currentColumn = null;
                currentOperator = '=';
              }
            } else if (str.includes('is not null')) {
              if (currentColumn) {
                conditions.push({ column: currentColumn, operator: 'IS NOT NULL', value: null });
                currentColumn = null;
                currentOperator = '=';
              }
            }
            // Empty strings or 'and'/'or' are just separators
            continue;
          }
          
          // Otherwise it's a parameter value - add condition if we have a column
          if (currentColumn) {
            conditions.push({
              column: currentColumn,
              operator: currentOperator,
              value: val,
            });
            currentColumn = null;
            currentOperator = '=';
          }
          continue;
        }

        // Check for column reference - drizzle columns have 'name' property
        if ('name' in chunk && typeof chunk.name === 'string') {
          currentColumn = chunk.name;
          continue;
        }
      }
      // Plain string chunk (shouldn't happen with new drizzle but handle anyway)
      else if (typeof chunk === 'string') {
        const trimmed = chunk.trim().toLowerCase();
        if (trimmed === '=' || trimmed === '==') {
          currentOperator = '=';
        } else if (trimmed === '!=' || trimmed === '<>') {
          currentOperator = '!=';
        }
      }
    }

    return conditions;
  }

  private applyOrderBy(items: any[], orderBy: any[]): any[] {
    if (!orderBy || orderBy.length === 0) return items;

    return items.sort((a, b) => {
      for (const order of orderBy) {
        // Drizzle orderBy format
        const isDesc = order?.order === 'desc' || String(order).includes('desc');
        const column = order?.column?.name || order?.name;
        
        if (column) {
          const aVal = a[column];
          const bVal = b[column];
          
          if (aVal < bVal) return isDesc ? 1 : -1;
          if (aVal > bVal) return isDesc ? -1 : 1;
        }
      }
      return 0;
    });
  }

  // Insert operation
  insert(table: any) {
    const tableName = this.getTableName(table);
    return {
      values: async (values: any | any[]) => {
        const items = Array.isArray(values) ? values : [values];
        this.data[tableName].push(...items);
        this.debouncedSave();
        return { rowsAffected: items.length };
      },
    };
  }

  // Update operation
  update(table: any) {
    const tableName = this.getTableName(table);
    return {
      set: (updates: any) => ({
        where: async (condition: any) => {
          let updated = 0;
          this.data[tableName] = this.data[tableName].map(item => {
            if (this.matchWhere(item, condition)) {
              updated++;
              return { ...item, ...updates };
            }
            return item;
          });
          this.debouncedSave();
          return { rowsAffected: updated };
        },
      }),
    };
  }

  // Delete operation
  delete(table: any) {
    const tableName = this.getTableName(table);
    return {
      where: async (condition: any) => {
        const originalLength = this.data[tableName].length;
        this.data[tableName] = this.data[tableName].filter(
          item => !this.matchWhere(item, condition)
        );
        this.debouncedSave();
        return { rowsAffected: originalLength - this.data[tableName].length };
      },
    };
  }

  // Select operation (for simple queries)
  select(_fields?: any) {
    return {
      from: (table: any) => {
        const tableName = this.getTableName(table);
        return {
          where: (condition?: any) => ({
            limit: async (n: number) => {
              let items = [...this.data[tableName]];
              if (condition) {
                items = items.filter(item => this.matchWhere(item, condition));
              }
              return items.slice(0, n);
            },
            orderBy: (...orders: any[]) => ({
              limit: async (n: number) => {
                let items = [...this.data[tableName]];
                if (condition) {
                  items = items.filter(item => this.matchWhere(item, condition));
                }
                items = this.applyOrderBy(items, orders);
                return items.slice(0, n);
              },
              execute: async () => {
                let items = [...this.data[tableName]];
                if (condition) {
                  items = items.filter(item => this.matchWhere(item, condition));
                }
                return this.applyOrderBy(items, orders);
              },
            }),
            execute: async () => {
              let items = [...this.data[tableName]];
              if (condition) {
                items = items.filter(item => this.matchWhere(item, condition));
              }
              return items;
            },
          }),
          orderBy: (...orders: any[]) => ({
            limit: async (n: number) => {
              let items = this.applyOrderBy([...this.data[tableName]], orders);
              return items.slice(0, n);
            },
            execute: async () => {
              return this.applyOrderBy([...this.data[tableName]], orders);
            },
          }),
          limit: async (n: number) => {
            return this.data[tableName].slice(0, n);
          },
          execute: async () => {
            return [...this.data[tableName]];
          },
        };
      },
    };
  }

  // Force save
  forceSave(): void {
    if (this.saveDebounce) {
      clearTimeout(this.saveDebounce);
    }
    this.saveToDisk();
  }
}

let db: JsonDatabase;

export function createDatabaseClient(): JsonDatabase {
  if (db) return db;

  db = new JsonDatabase();
  console.log('✅ JSON database initialized');
  
  return db;
}

export function getDatabase(): JsonDatabase {
  if (!db) {
    throw new Error('Database not initialized. Call createDatabaseClient first.');
  }
  return db;
}

export function isMockDatabase(): boolean {
  return true; // Always true for JSON database
}

// Export types for compatibility
export type DatabaseClient = JsonDatabase;
