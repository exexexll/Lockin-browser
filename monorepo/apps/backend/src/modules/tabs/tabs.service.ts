import { eq, and, isNull, desc } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import type { FastifyInstance } from 'fastify';
import { getDatabase } from '../../config/database.js';
import { tabs, tabGroups, pendingActions } from '../../database/schema.js';
import { nowISO } from '@lockin/shared';

export interface CreateTabInput {
  url: string;
  title?: string;
  favicon?: string;
  position?: number;
  group_id?: string;
  is_pinned?: boolean;
  is_active?: boolean;
}

export interface UpdateTabInput {
  url?: string;
  title?: string;
  favicon?: string;
  position?: number;
  group_id?: string | null;
  is_pinned?: boolean;
  is_active?: boolean;
  is_muted?: boolean;
  scroll_position_x?: number;
  scroll_position_y?: number;
  zoom_level?: number;
}

export interface CreateGroupInput {
  name: string;
  color?: string;
  collapsed?: boolean;
  position?: number;
}

export interface UpdateGroupInput {
  name?: string;
  color?: string;
  collapsed?: boolean;
  position?: number;
}

export class TabsService {
  private fastify: FastifyInstance;

  constructor(fastify: FastifyInstance) {
    this.fastify = fastify;
  }

  // ============= TABS =============

  async getTabs(userId: string, deviceId?: string): Promise<any[]> {
    const db = getDatabase();
    
    let query: any = { where: and(eq(tabs.user_id, userId), isNull(tabs.deleted_at)) };
    
    if (deviceId) {
      query.where = and(eq(tabs.user_id, userId), eq(tabs.device_id, deviceId), isNull(tabs.deleted_at));
    }

    const userTabs = await db.query.tabs.findMany({
      ...query,
      orderBy: [desc(tabs.position)],
    });

    return userTabs;
  }

  async getTab(userId: string, tabId: string): Promise<any | null> {
    const db = getDatabase();

    const tab = await db.query.tabs.findFirst({
      where: and(eq(tabs.id, tabId), eq(tabs.user_id, userId), isNull(tabs.deleted_at)),
    });

    return tab || null;
  }

  async createTab(userId: string, deviceId: string, input: CreateTabInput): Promise<any> {
    const db = getDatabase();
    const tabId = nanoid();
    const now = nowISO();

    await db.insert(tabs).values({
      id: tabId,
      user_id: userId,
      device_id: deviceId,
      url: input.url,
      title: input.title || 'New Tab',
      favicon: input.favicon,
      position: input.position ?? 0,
      group_id: input.group_id,
      is_pinned: input.is_pinned ?? false,
      is_active: input.is_active ?? false,
      is_muted: false,
      last_accessed_at: now,
      opened_at: now,
      created_at: now,
      updated_at: now,
    });

    const tab = await db.query.tabs.findFirst({
      where: eq(tabs.id, tabId),
    });

    // Broadcast via WebSocket
    this.fastify.syncGateway.broadcastToUser(userId, deviceId, {
      type: 'tab:created',
      data: { tab, device_id: deviceId },
    });

    return tab;
  }

  async createTabsBatch(userId: string, deviceId: string, tabInputs: CreateTabInput[]): Promise<any[]> {
    const createdTabs: any[] = [];
    
    for (const input of tabInputs) {
      const tab = await this.createTab(userId, deviceId, input);
      createdTabs.push(tab);
    }

    return createdTabs;
  }

  async updateTab(userId: string, deviceId: string, tabId: string, updates: UpdateTabInput): Promise<any> {
    const db = getDatabase();
    
    const existing = await db.query.tabs.findFirst({
      where: and(eq(tabs.id, tabId), eq(tabs.user_id, userId)),
    });

    if (!existing) {
      throw new Error('Tab not found');
    }

    await db.update(tabs)
      .set({
        ...updates,
        updated_at: nowISO(),
        version: (existing.version || 1) + 1,
      })
      .where(eq(tabs.id, tabId));

    const updatedTab = await db.query.tabs.findFirst({
      where: eq(tabs.id, tabId),
    });

    // Broadcast via WebSocket
    this.fastify.syncGateway.broadcastToUser(userId, deviceId, {
      type: 'tab:updated',
      data: { id: tabId, updates, device_id: deviceId },
    });

    return updatedTab;
  }

  async closeTab(userId: string, deviceId: string, tabId: string): Promise<void> {
    const db = getDatabase();

    await db.update(tabs)
      .set({
        deleted_at: nowISO(),
        updated_at: nowISO(),
      })
      .where(and(eq(tabs.id, tabId), eq(tabs.user_id, userId)));

    // Broadcast via WebSocket
    this.fastify.syncGateway.broadcastToUser(userId, deviceId, {
      type: 'tab:closed',
      data: { id: tabId, device_id: deviceId },
    });
  }

  async closeTabsBatch(userId: string, deviceId: string, tabIds: string[]): Promise<void> {
    for (const tabId of tabIds) {
      await this.closeTab(userId, deviceId, tabId);
    }
  }

  async reorderTabs(userId: string, deviceId: string, tabIds: string[]): Promise<void> {
    const db = getDatabase();
    const now = nowISO();

    for (let i = 0; i < tabIds.length; i++) {
      await db.update(tabs)
        .set({ position: i, updated_at: now })
        .where(and(eq(tabs.id, tabIds[i]), eq(tabs.user_id, userId)));
    }

    // Broadcast via WebSocket
    this.fastify.syncGateway.broadcastToUser(userId, deviceId, {
      type: 'tabs:reordered',
      data: { tab_ids: tabIds, device_id: deviceId },
    });
  }

  // ============= GROUPS (ALBUMS) =============

  async getGroups(userId: string, deviceId?: string): Promise<any[]> {
    const db = getDatabase();
    
    let whereClause = and(eq(tabGroups.user_id, userId), isNull(tabGroups.deleted_at));
    
    if (deviceId) {
      whereClause = and(eq(tabGroups.user_id, userId), eq(tabGroups.device_id, deviceId), isNull(tabGroups.deleted_at));
    }

    const groups = await db.query.tabGroups.findMany({
      where: whereClause,
      orderBy: [desc(tabGroups.position)],
    });

    // Get tabs for each group
    const groupsWithTabs = await Promise.all(
      groups.map(async (group: { id: string; [key: string]: any }) => {
        const groupTabs = await db.query.tabs.findMany({
          where: and(eq(tabs.group_id, group.id), eq(tabs.user_id, userId), isNull(tabs.deleted_at)),
        });
        return { ...group, tabs: groupTabs, tab_ids: groupTabs.map((t: { id: string }) => t.id) };
      })
    );

    return groupsWithTabs;
  }

  async getGroup(userId: string, groupId: string): Promise<any | null> {
    const db = getDatabase();

    const group = await db.query.tabGroups.findFirst({
      where: and(eq(tabGroups.id, groupId), eq(tabGroups.user_id, userId), isNull(tabGroups.deleted_at)),
    });

    if (!group) return null;

    const groupTabs = await db.query.tabs.findMany({
      where: and(eq(tabs.group_id, group.id), eq(tabs.user_id, userId), isNull(tabs.deleted_at)),
    });

    return { ...group, tabs: groupTabs, tab_ids: groupTabs.map((t: { id: string }) => t.id) };
  }

  async createGroup(userId: string, deviceId: string, input: CreateGroupInput): Promise<any> {
    const db = getDatabase();
    const groupId = nanoid();
    const now = nowISO();

    await db.insert(tabGroups).values({
      id: groupId,
      user_id: userId,
      device_id: deviceId,
      name: input.name,
      color: input.color || 'grey',
      collapsed: input.collapsed ?? false,
      position: input.position ?? 0,
      created_at: now,
      updated_at: now,
    });

    const group = await db.query.tabGroups.findFirst({
      where: eq(tabGroups.id, groupId),
    });

    // Broadcast via WebSocket
    this.fastify.syncGateway.broadcastToUser(userId, deviceId, {
      type: 'group:created',
      data: { group: { ...group, tabs: [], tab_ids: [] }, device_id: deviceId },
    });

    return { ...group, tabs: [], tab_ids: [] };
  }

  async updateGroup(userId: string, deviceId: string, groupId: string, updates: UpdateGroupInput): Promise<any> {
    const db = getDatabase();

    const existing = await db.query.tabGroups.findFirst({
      where: and(eq(tabGroups.id, groupId), eq(tabGroups.user_id, userId)),
    });

    if (!existing) {
      throw new Error('Group not found');
    }

    await db.update(tabGroups)
      .set({
        ...updates,
        updated_at: nowISO(),
        version: (existing.version || 1) + 1,
      })
      .where(eq(tabGroups.id, groupId));

    const updatedGroup = await this.getGroup(userId, groupId);

    // Broadcast via WebSocket
    this.fastify.syncGateway.broadcastToUser(userId, deviceId, {
      type: 'group:updated',
      data: { id: groupId, updates, device_id: deviceId },
    });

    return updatedGroup;
  }

  async deleteGroup(userId: string, deviceId: string, groupId: string): Promise<void> {
    const db = getDatabase();
    const now = nowISO();

    // Soft delete the group
    await db.update(tabGroups)
      .set({ deleted_at: now, updated_at: now })
      .where(and(eq(tabGroups.id, groupId), eq(tabGroups.user_id, userId)));

    // Remove tabs from group
    await db.update(tabs)
      .set({ group_id: null, updated_at: now })
      .where(and(eq(tabs.group_id, groupId), eq(tabs.user_id, userId)));

    // Broadcast via WebSocket
    this.fastify.syncGateway.broadcastToUser(userId, deviceId, {
      type: 'group:deleted',
      data: { id: groupId, device_id: deviceId },
    });
  }

  async addTabsToGroup(userId: string, deviceId: string, groupId: string, tabIds: string[]): Promise<void> {
    const db = getDatabase();
    const now = nowISO();

    for (const tabId of tabIds) {
      await db.update(tabs)
        .set({ group_id: groupId, updated_at: now })
        .where(and(eq(tabs.id, tabId), eq(tabs.user_id, userId)));
    }

    // Broadcast via WebSocket
    this.fastify.syncGateway.broadcastToUser(userId, deviceId, {
      type: 'tabs:grouped',
      data: { group_id: groupId, tab_ids: tabIds, device_id: deviceId },
    });
  }

  async removeTabFromGroup(userId: string, deviceId: string, groupId: string, tabId: string): Promise<void> {
    const db = getDatabase();

    await db.update(tabs)
      .set({ group_id: null, updated_at: nowISO() })
      .where(and(eq(tabs.id, tabId), eq(tabs.user_id, userId), eq(tabs.group_id, groupId)));

    // Broadcast via WebSocket
    this.fastify.syncGateway.broadcastToUser(userId, deviceId, {
      type: 'tab:ungrouped',
      data: { group_id: groupId, tab_id: tabId, device_id: deviceId },
    });
  }

  // ============= REMOTE COMMANDS =============

  async sendRemoteCommand(
    userId: string, 
    sourceDeviceId: string, 
    targetDeviceId: string, 
    actionType: string, 
    payload: any
  ): Promise<{ queued: boolean; delivered: boolean }> {
    const db = getDatabase();

    // Check if target device is online
    const onlineDevices = this.fastify.syncGateway.getOnlineDevicesForUser(userId);
    const isOnline = onlineDevices.includes(targetDeviceId);

    if (isOnline) {
      // Send directly via WebSocket
      const room = (this.fastify.syncGateway as any).userRooms.get(userId);
      if (room) {
        const socket = room.sockets.get(targetDeviceId);
        if (socket) {
          this.fastify.syncGateway.send(socket, {
            type: `command:${actionType}`,
            data: { 
              payload, 
              source_device_id: sourceDeviceId,
              timestamp: Date.now(),
            },
          });
          return { queued: false, delivered: true };
        }
      }
    }

    // Device is offline, queue the action
    const actionId = nanoid();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(); // 7 days

    await db.insert(pendingActions).values({
      id: actionId,
      user_id: userId,
      source_device_id: sourceDeviceId,
      target_device_id: targetDeviceId,
      action_type: actionType as any,
      payload,
      priority: 0,
      executed: false,
      expires_at: expiresAt,
      created_at: nowISO(),
    });

    return { queued: true, delivered: false };
  }

  async getPendingActions(userId: string, deviceId: string): Promise<any[]> {
    const db = getDatabase();

    const actions = await db.query.pendingActions.findMany({
      where: and(
        eq(pendingActions.user_id, userId),
        eq(pendingActions.target_device_id, deviceId),
        eq(pendingActions.executed, false),
      ),
      orderBy: [desc(pendingActions.priority), desc(pendingActions.created_at)],
    });

    return actions;
  }

  async markActionExecuted(userId: string, actionId: string): Promise<void> {
    const db = getDatabase();

    await db.update(pendingActions)
      .set({
        executed: true,
        executed_at: nowISO(),
      })
      .where(and(eq(pendingActions.id, actionId), eq(pendingActions.user_id, userId)));
  }

  // ============= MAINTENANCE =============

  async purgeAllTabs(userId: string, deviceId?: string): Promise<number> {
    const db = getDatabase();

    // First count how many we'll delete (ALL tabs, including soft-deleted)
    const toDelete = await db.query.tabs.findMany({
      where: deviceId 
        ? and(eq(tabs.user_id, userId), eq(tabs.device_id, deviceId))
        : eq(tabs.user_id, userId),
    });
    
    const count = toDelete.length;

    // HARD delete ALL tabs (including soft-deleted)
    if (deviceId) {
      await db.delete(tabs).where(and(eq(tabs.user_id, userId), eq(tabs.device_id, deviceId)));
    } else {
      // Delete everything for user
      await db.delete(tabs).where(eq(tabs.user_id, userId));
      await db.delete(tabGroups).where(eq(tabGroups.user_id, userId));
    }

    this.fastify.log.info({ userId, deviceId, deleted: count }, 'Purged all tabs');
    return count;
  }

  async getTabCount(userId: string): Promise<{ total: number; active: number; byDevice: Record<string, number> }> {
    const db = getDatabase();

    // Count ALL tabs (including soft-deleted)
    const allTabs = await db.query.tabs.findMany({
      where: eq(tabs.user_id, userId),
    });

    // Count only active tabs
    const activeTabs = allTabs.filter((t: { deleted_at: string | null }) => !t.deleted_at);

    const byDevice: Record<string, number> = {};
    for (const tab of allTabs) {
      const deviceId = tab.device_id || 'unknown';
      byDevice[deviceId] = (byDevice[deviceId] || 0) + 1;
    }

    return { 
      total: allTabs.length, 
      active: activeTabs.length,
      byDevice 
    };
  }
}

