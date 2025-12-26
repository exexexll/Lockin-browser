import { sqliteTable, text, integer, real, index } from 'drizzle-orm/sqlite-core';
import { relations } from 'drizzle-orm';

// ============= USERS =============

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  password_hash: text('password_hash'),
  name: text('name').notNull(),
  avatar_url: text('avatar_url'),
  email_verified: integer('email_verified', { mode: 'boolean' }).default(false),
  subscription_tier: text('subscription_tier', { enum: ['free', 'pro', 'team'] }).default('free'),
  subscription_expires_at: text('subscription_expires_at'),
  preferences: text('preferences', { mode: 'json' }).$type<Record<string, unknown>>(),
  created_at: text('created_at').notNull().default(new Date().toISOString()),
  updated_at: text('updated_at').notNull().default(new Date().toISOString()),
}, (table) => ({
  emailIdx: index('users_email_idx').on(table.email),
}));

export const authSessions = sqliteTable('auth_sessions', {
  id: text('id').primaryKey(),
  user_id: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  device_id: text('device_id').notNull(),
  device_name: text('device_name').notNull(),
  device_type: text('device_type', { enum: ['desktop', 'mobile', 'web'] }).notNull(),
  platform: text('platform').notNull(),
  ip_address: text('ip_address'),
  user_agent: text('user_agent'),
  refresh_token_hash: text('refresh_token_hash'),
  last_active_at: text('last_active_at').notNull(),
  created_at: text('created_at').notNull().default(new Date().toISOString()),
  expires_at: text('expires_at').notNull(),
}, (table) => ({
  userIdx: index('auth_sessions_user_idx').on(table.user_id),
  deviceIdx: index('auth_sessions_device_idx').on(table.device_id),
}));

export const devices = sqliteTable('devices', {
  id: text('id').primaryKey(),
  user_id: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  type: text('type', { enum: ['desktop', 'mobile', 'web'] }).notNull(),
  platform: text('platform').notNull(),
  app_version: text('app_version'),
  push_token: text('push_token'),
  last_seen_at: text('last_seen_at').notNull(),
  is_online: integer('is_online', { mode: 'boolean' }).default(false),
  created_at: text('created_at').notNull().default(new Date().toISOString()),
}, (table) => ({
  userIdx: index('devices_user_idx').on(table.user_id),
}));

// ============= TABS =============

export const tabs = sqliteTable('tabs', {
  id: text('id').primaryKey(),
  user_id: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  device_id: text('device_id').notNull(),
  url: text('url').notNull(),
  title: text('title').notNull(),
  favicon: text('favicon'),
  position: integer('position').notNull().default(0),
  group_id: text('group_id').references(() => tabGroups.id, { onDelete: 'set null' }),
  is_pinned: integer('is_pinned', { mode: 'boolean' }).default(false),
  is_active: integer('is_active', { mode: 'boolean' }).default(false),
  is_muted: integer('is_muted', { mode: 'boolean' }).default(false),
  scroll_position_x: integer('scroll_position_x').default(0),
  scroll_position_y: integer('scroll_position_y').default(0),
  zoom_level: real('zoom_level').default(1),
  og_image: text('og_image'),
  og_description: text('og_description'),
  reading_time_minutes: integer('reading_time_minutes'),
  last_accessed_at: text('last_accessed_at').notNull(),
  opened_at: text('opened_at').notNull(),
  version: integer('version').notNull().default(1),
  deleted_at: text('deleted_at'),
  created_at: text('created_at').notNull().default(new Date().toISOString()),
  updated_at: text('updated_at').notNull().default(new Date().toISOString()),
}, (table) => ({
  userIdx: index('tabs_user_idx').on(table.user_id),
  deviceIdx: index('tabs_device_idx').on(table.device_id),
  groupIdx: index('tabs_group_idx').on(table.group_id),
}));

export const tabGroups = sqliteTable('tab_groups', {
  id: text('id').primaryKey(),
  user_id: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  device_id: text('device_id').notNull(),
  name: text('name').notNull(),
  color: text('color').notNull().default('grey'),
  collapsed: integer('collapsed', { mode: 'boolean' }).default(false),
  position: integer('position').notNull().default(0),
  version: integer('version').notNull().default(1),
  deleted_at: text('deleted_at'),
  created_at: text('created_at').notNull().default(new Date().toISOString()),
  updated_at: text('updated_at').notNull().default(new Date().toISOString()),
}, (table) => ({
  userIdx: index('tab_groups_user_idx').on(table.user_id),
}));

// ============= BROWSING HISTORY =============

export const browsingHistory = sqliteTable('browsing_history', {
  id: text('id').primaryKey(),
  user_id: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  device_id: text('device_id').notNull(),
  url: text('url').notNull(),
  title: text('title').notNull(),
  favicon: text('favicon'),
  visited_at: text('visited_at').notNull(),
  created_at: text('created_at').notNull().default(new Date().toISOString()),
}, (table) => ({
  userIdx: index('browsing_history_user_idx').on(table.user_id),
  visitedAtIdx: index('browsing_history_visited_at_idx').on(table.visited_at),
}));

// ============= SESSIONS =============

export const focusSessions = sqliteTable('focus_sessions', {
  id: text('id').primaryKey(),
  user_id: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  device_id: text('device_id').notNull(),
  goal: text('goal').notNull(),
  context: text('context'),
  tags: text('tags', { mode: 'json' }).$type<string[]>(),
  started_at: text('started_at').notNull(),
  ended_at: text('ended_at'),
  paused_at: text('paused_at'),
  total_paused_duration_seconds: integer('total_paused_duration_seconds').default(0),
  status: text('status', { enum: ['active', 'paused', 'completed', 'abandoned'] }).default('active'),
  focus_score: real('focus_score'),
  concentration_score: real('concentration_score'),
  total_pages_visited: integer('total_pages_visited').default(0),
  focused_pages: integer('focused_pages').default(0),
  distraction_count: integer('distraction_count').default(0),
  summary: text('summary'),
  key_insights: text('key_insights', { mode: 'json' }).$type<string[]>(),
  improvements: text('improvements', { mode: 'json' }).$type<string[]>(),
  version: integer('version').notNull().default(1),
  deleted_at: text('deleted_at'),
  created_at: text('created_at').notNull().default(new Date().toISOString()),
  updated_at: text('updated_at').notNull().default(new Date().toISOString()),
}, (table) => ({
  userIdx: index('focus_sessions_user_idx').on(table.user_id),
  statusIdx: index('focus_sessions_status_idx').on(table.status),
}));

// ============= RESEARCH =============

export const researchWorkspaces = sqliteTable('research_workspaces', {
  id: text('id').primaryKey(),
  user_id: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  query: text('query').notNull(),
  refined_query: text('refined_query'),
  status: text('status', { 
    enum: ['pending', 'understanding_query', 'searching', 'scraping', 'analyzing', 'ranking', 'preparing_tabs', 'ready', 'delivered', 'failed'] 
  }).default('pending'),
  progress: integer('progress').default(0),
  error_message: text('error_message'),
  started_at: text('started_at').notNull(),
  completed_at: text('completed_at'),
  total_sources_searched: integer('total_sources_searched').default(0),
  total_results_found: integer('total_results_found').default(0),
  total_results_kept: integer('total_results_kept').default(0),
  ai_summary: text('ai_summary'),
  categories: text('categories', { mode: 'json' }).$type<Array<{ name: string; color: string; result_count: number; description: string }>>(),
  prepared_tabs: text('prepared_tabs', { mode: 'json' }).$type<Array<unknown>>(),
  source_device_id: text('source_device_id').notNull(),
  target_device_ids: text('target_device_ids', { mode: 'json' }).$type<string[]>(),
  version: integer('version').notNull().default(1),
  deleted_at: text('deleted_at'),
  created_at: text('created_at').notNull().default(new Date().toISOString()),
  updated_at: text('updated_at').notNull().default(new Date().toISOString()),
}, (table) => ({
  userIdx: index('research_workspaces_user_idx').on(table.user_id),
  statusIdx: index('research_workspaces_status_idx').on(table.status),
}));

export const researchResults = sqliteTable('research_results', {
  id: text('id').primaryKey(),
  workspace_id: text('workspace_id').notNull().references(() => researchWorkspaces.id, { onDelete: 'cascade' }),
  url: text('url').notNull(),
  title: text('title').notNull(),
  snippet: text('snippet').notNull(),
  full_content: text('full_content'),
  source: text('source').notNull(),
  source_position: integer('source_position').notNull(),
  relevance_score: real('relevance_score').notNull(),
  quality_score: real('quality_score').notNull(),
  freshness_score: real('freshness_score').notNull(),
  final_score: real('final_score').notNull(),
  category: text('category').notNull(),
  subcategory: text('subcategory'),
  favicon: text('favicon'),
  og_image: text('og_image'),
  published_at: text('published_at'),
  author: text('author'),
  domain: text('domain').notNull(),
  word_count: integer('word_count'),
  reading_time_minutes: integer('reading_time_minutes'),
  is_kept: integer('is_kept', { mode: 'boolean' }).default(true),
  rejection_reason: text('rejection_reason'),
  created_at: text('created_at').notNull().default(new Date().toISOString()),
}, (table) => ({
  workspaceIdx: index('research_results_workspace_idx').on(table.workspace_id),
  scoreIdx: index('research_results_score_idx').on(table.final_score),
}));

// ============= PENDING ACTIONS =============

export const pendingActions = sqliteTable('pending_actions', {
  id: text('id').primaryKey(),
  user_id: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  target_device_id: text('target_device_id').notNull(),
  source_device_id: text('source_device_id').notNull(),
  action_type: text('action_type', { 
    enum: ['open_tabs', 'close_tabs', 'create_album', 'delete_album', 'add_to_album', 'research_complete'] 
  }).notNull(),
  payload: text('payload', { mode: 'json' }).$type<Record<string, unknown>>(),
  priority: integer('priority').default(0),
  executed: integer('executed', { mode: 'boolean' }).default(false),
  executed_at: text('executed_at'),
  expires_at: text('expires_at'),
  created_at: text('created_at').notNull().default(new Date().toISOString()),
}, (table) => ({
  userIdx: index('pending_actions_user_idx').on(table.user_id),
  targetDeviceIdx: index('pending_actions_target_device_idx').on(table.target_device_id),
  executedIdx: index('pending_actions_executed_idx').on(table.executed),
}));

// ============= SYNC =============

export const syncChanges = sqliteTable('sync_changes', {
  id: text('id').primaryKey(),
  user_id: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  device_id: text('device_id').notNull(),
  table_name: text('table_name').notNull(),
  operation: text('operation', { enum: ['INSERT', 'UPDATE', 'DELETE'] }).notNull(),
  row_id: text('row_id').notNull(),
  data: text('data', { mode: 'json' }).$type<Record<string, unknown>>(),
  timestamp: integer('timestamp').notNull(),
  server_timestamp: integer('server_timestamp'),
  acknowledged: integer('acknowledged', { mode: 'boolean' }).default(false),
  created_at: text('created_at').notNull().default(new Date().toISOString()),
}, (table) => ({
  userIdx: index('sync_changes_user_idx').on(table.user_id),
  timestampIdx: index('sync_changes_timestamp_idx').on(table.timestamp),
}));

// ============= RELATIONS =============

export const usersRelations = relations(users, ({ many }) => ({
  authSessions: many(authSessions),
  devices: many(devices),
  tabs: many(tabs),
  tabGroups: many(tabGroups),
  focusSessions: many(focusSessions),
  researchWorkspaces: many(researchWorkspaces),
  syncChanges: many(syncChanges),
}));

export const authSessionsRelations = relations(authSessions, ({ one }) => ({
  user: one(users, {
    fields: [authSessions.user_id],
    references: [users.id],
  }),
}));

export const tabsRelations = relations(tabs, ({ one }) => ({
  user: one(users, {
    fields: [tabs.user_id],
    references: [users.id],
  }),
  group: one(tabGroups, {
    fields: [tabs.group_id],
    references: [tabGroups.id],
  }),
}));

export const tabGroupsRelations = relations(tabGroups, ({ one, many }) => ({
  user: one(users, {
    fields: [tabGroups.user_id],
    references: [users.id],
  }),
  tabs: many(tabs),
}));

export const focusSessionsRelations = relations(focusSessions, ({ one }) => ({
  user: one(users, {
    fields: [focusSessions.user_id],
    references: [users.id],
  }),
}));

export const researchWorkspacesRelations = relations(researchWorkspaces, ({ one, many }) => ({
  user: one(users, {
    fields: [researchWorkspaces.user_id],
    references: [users.id],
  }),
  results: many(researchResults),
}));

export const researchResultsRelations = relations(researchResults, ({ one }) => ({
  workspace: one(researchWorkspaces, {
    fields: [researchResults.workspace_id],
    references: [researchWorkspaces.id],
  }),
}));

export const pendingActionsRelations = relations(pendingActions, ({ one }) => ({
  user: one(users, {
    fields: [pendingActions.user_id],
    references: [users.id],
  }),
}));

