import type { FastifyInstance } from 'fastify';
import type { WebSocket } from '@fastify/websocket';
import { eq, and, gt, isNull } from 'drizzle-orm';
import { getDatabase } from '../config/database.js';
import { syncChanges, devices, tabs, tabGroups, focusSessions, pendingActions } from '../database/schema.js';
import { nowISO } from '@lockin/shared';
import { nanoid } from 'nanoid';
import type { SyncChange } from '@lockin/shared';

interface AuthenticatedSocket {
  userId: string;
  deviceId: string;
  isAlive: boolean;
  lastActivity: number;
  readyState: number;
  send: (data: string) => void;
  close: (code?: number, reason?: string) => void;
  ping: () => void;
  terminate: () => void;
  on: (event: string, listener: (...args: any[]) => void) => void;
}

interface UserRoom {
  sockets: Map<string, AuthenticatedSocket>;
}

export class SyncGateway {
  private fastify: FastifyInstance;
  private userRooms: Map<string, UserRoom> = new Map();
  private heartbeatInterval: ReturnType<typeof setInterval> | null = null;
  private cleanupInterval: ReturnType<typeof setInterval> | null = null;

  constructor(fastify: FastifyInstance) {
    this.fastify = fastify;
    this.startHeartbeat();
    this.startCleanup();
  }

  async handleConnection(socket: WebSocket, userId: string, deviceId: string): Promise<void> {
    try {
      // Validate socket before proceeding
      if (!socket) {
        this.fastify.log.error({ userId, deviceId }, 'WebSocket is undefined');
        return;
      }

      const authSocket = socket as AuthenticatedSocket;
      
      // Ensure we can set properties on the socket
      if (typeof authSocket !== 'object') {
        this.fastify.log.error({ userId, deviceId, socketType: typeof authSocket }, 'Invalid socket type');
        return;
      }

      authSocket.userId = userId;
      authSocket.deviceId = deviceId;
      authSocket.isAlive = true;
      authSocket.lastActivity = Date.now();

      this.fastify.log.info({ userId, deviceId }, 'Setting up WebSocket connection...');

      // Add to user room
      let room = this.userRooms.get(userId);
      if (!room) {
        room = { sockets: new Map() };
        this.userRooms.set(userId, room);
      }
      room.sockets.set(deviceId, authSocket);

      this.fastify.log.info({ userId, deviceId, connections: room.sockets.size }, 'WebSocket connected');

      // Mark device as online in database (non-blocking)
      this.setDeviceOnline(userId, deviceId, true).catch(err => {
        this.fastify.log.error({ error: err.message }, 'Failed to mark device online');
      });

      // Notify other devices about this device coming online
      this.broadcastToUser(userId, deviceId, {
        type: 'presence:device_online',
        data: {
          device: {
            id: deviceId,
            user_id: userId,
            name: 'Device',
            type: 'desktop',
            platform: 'unknown',
            app_version: '1.0.0',
            last_seen: nowISO(),
            is_online: true,
          },
        },
      });

      // Handle incoming messages
      socket.on('message', async (message: Buffer) => {
        authSocket.lastActivity = Date.now();
        
        try {
          const data = JSON.parse(message.toString());
          await this.handleMessage(authSocket, data);
        } catch (error: any) {
          this.fastify.log.error({ error: error.message, userId, deviceId }, 'WebSocket message error');
          this.send(authSocket, { 
            type: 'error', 
            data: { code: 'PARSE_ERROR', message: 'Invalid message format' } 
          });
        }
      });

      // Handle pong (heartbeat response)
      socket.on('pong', () => {
        authSocket.isAlive = true;
      });

      // Handle close
      socket.on('close', async (code: number, reason: Buffer) => {
        this.fastify.log.info({ userId, deviceId, code, reason: reason?.toString() }, 'WebSocket disconnected');
        await this.handleDisconnect(authSocket);
      });

      // Handle error
      socket.on('error', (error: Error) => {
        this.fastify.log.error({ error: error.message, userId, deviceId }, 'WebSocket error');
      });

      // Send initial sync data (non-blocking to prevent connection issues)
      this.sendInitialSync(authSocket).catch(err => {
        this.fastify.log.error({ error: err.message }, 'Failed to send initial sync');
      });

      // Check and deliver pending actions (non-blocking)
      this.deliverPendingActions(authSocket).catch(err => {
        this.fastify.log.error({ error: err.message }, 'Failed to deliver pending actions');
      });

      this.fastify.log.info({ userId, deviceId }, 'WebSocket connection setup complete');
    } catch (error: any) {
      this.fastify.log.error({ error: error.message, stack: error.stack, userId, deviceId }, 'Failed to handle WebSocket connection');
      throw error;
    }
  }

  private async handleMessage(socket: AuthenticatedSocket, message: { type: string; data?: any }): Promise<void> {
    const { type, data } = message;
    const { userId, deviceId } = socket;

    this.fastify.log.debug({ type, userId, deviceId }, 'WebSocket message received');

    switch (type) {
      case 'sync:push':
        await this.handleSyncPush(socket, data);
        break;

      case 'sync:pull':
        await this.handleSyncPull(socket, data);
        break;

      case 'sync:ack':
        await this.handleSyncAck(socket, data);
        break;

      case 'tab:create':
        await this.handleTabCreate(socket, data);
        break;

      case 'tab:update':
        await this.handleTabUpdate(socket, data);
        break;

      case 'tab:close':
        await this.handleTabClose(socket, data);
        break;

      case 'tab:activate':
        await this.handleTabActivate(socket, data);
        break;

      case 'tabs:reorder':
        await this.handleTabsReorder(socket, data);
        break;

      case 'group:create':
        await this.handleGroupCreate(socket, data);
        break;

      case 'group:update':
        await this.handleGroupUpdate(socket, data);
        break;

      case 'group:delete':
        await this.handleGroupDelete(socket, data);
        break;

      case 'session:start':
        await this.handleSessionStart(socket, data);
        break;

      case 'session:pause':
        await this.handleSessionPause(socket, data);
        break;

      case 'session:resume':
        await this.handleSessionResume(socket, data);
        break;

      case 'session:end':
        await this.handleSessionEnd(socket, data);
        break;

      case 'presence:ping':
        this.send(socket, { type: 'presence:pong', data: { timestamp: Date.now() } });
        break;

      case 'presence:activity':
        await this.handlePresenceActivity(socket, data);
        break;

      case 'command:ack':
        await this.handleCommandAck(socket, data);
        break;

      case 'history:add':
        await this.handleHistoryAdd(socket, data);
        break;

      // ============= Focus Lock & Mobile Apps =============
      
      case 'device:apps':
        // Mobile device sending installed apps list - forward to all other devices (desktop)
        this.broadcastToUser(socket.userId, socket.deviceId, {
          type: 'device:apps',
          data: {
            device_id: socket.deviceId,
            installed_apps: data?.installed_apps || [],
            categories: data?.categories || [],
          },
        });
        this.fastify.log.info({ deviceId: socket.deviceId, appsCount: data?.installed_apps?.length || 0 }, 'Mobile apps forwarded to other devices');
        break;

      case 'command:focus_lock':
        // Desktop sending focus lock command to mobile - forward to all other devices
        this.broadcastToUser(socket.userId, socket.deviceId, {
          type: 'command:focus_lock',
          data: data,
        });
        this.fastify.log.info({ deviceId: socket.deviceId, enabled: data?.payload?.enabled }, 'Focus lock command forwarded');
        break;

      case 'focus_lock:deactivated':
        // Mobile device turned off focus lock - forward to desktop
        this.broadcastToUser(socket.userId, socket.deviceId, {
          type: 'focus_lock:deactivated',
          data: {
            device_id: socket.deviceId,
            ...data,
          },
        });
        this.fastify.log.info({ deviceId: socket.deviceId }, 'Focus lock deactivated - forwarded to other devices');
        break;

      case 'focus_lock:emergency_request':
        // Mobile requesting emergency unlock - forward to desktop
        this.broadcastToUser(socket.userId, socket.deviceId, {
          type: 'focus_lock:emergency_request',
          data: {
            device_id: socket.deviceId,
            ...data,
          },
        });
        this.fastify.log.info({ deviceId: socket.deviceId }, 'Emergency unlock request forwarded');
        break;

      case 'request:mobile_apps':
        // Desktop requesting mobile to refresh apps list - forward to mobile devices
        this.broadcastToUser(socket.userId, socket.deviceId, {
          type: 'request:mobile_apps',
          data: data,
        });
        this.fastify.log.info({ deviceId: socket.deviceId }, 'Mobile apps refresh request forwarded');
        break;

      default:
        this.fastify.log.warn({ type }, 'Unknown WebSocket message type');
        this.send(socket, { type: 'error', data: { code: 'UNKNOWN_TYPE', message: `Unknown message type: ${type}` } });
    }
  }

  private async handleSyncPush(socket: AuthenticatedSocket, data: { changes: SyncChange[] }): Promise<void> {
    const db = getDatabase();
    const { changes } = data;
    const serverTimestamp = Date.now();
    const acknowledgedIds: string[] = [];
    const serverTimestamps: Record<string, number> = {};

    for (const change of changes) {
      try {
        // Save change to database
        await db.insert(syncChanges).values({
          id: change.id,
          user_id: socket.userId,
          device_id: socket.deviceId,
          table_name: change.table_name,
          operation: change.operation,
          row_id: change.row_id,
          data: change.data,
          timestamp: change.timestamp,
          server_timestamp: serverTimestamp,
          acknowledged: false,
          created_at: nowISO(),
        });

        // Apply change to main tables
        await this.applyChange(socket.userId, change);

        acknowledgedIds.push(change.id);
        serverTimestamps[change.id] = serverTimestamp;

        // Broadcast to other devices
        this.broadcastToUser(socket.userId, socket.deviceId, {
          type: 'sync:changes',
          data: {
            changes: [{ ...change, server_timestamp: serverTimestamp }],
            server_timestamp: serverTimestamp,
          },
        });
      } catch (error: any) {
        this.fastify.log.error({ error: error.message, changeId: change.id }, 'Failed to process sync change');
      }
    }

    // Send acknowledgment
    this.send(socket, {
      type: 'sync:ack',
      data: {
        change_ids: acknowledgedIds,
        server_timestamps: serverTimestamps,
      },
    });
  }

  private async handleSyncPull(socket: AuthenticatedSocket, data: { since: number; tables?: string[] }): Promise<void> {
    const db = getDatabase();
    const { since, tables: tableFilter } = data;

    let changes = await db.query.syncChanges.findMany({
      where: and(
        eq(syncChanges.user_id, socket.userId),
        gt(syncChanges.server_timestamp, since),
      ),
      orderBy: (table: typeof syncChanges, { asc }: { asc: (col: any) => any }) => [asc(table.server_timestamp)],
      limit: 1000,
    });

    // Filter by tables if specified
    if (tableFilter && tableFilter.length > 0) {
      changes = changes.filter((c: typeof changes[0]) => tableFilter.includes(c.table_name));
    }

    this.send(socket, {
      type: 'sync:changes',
      data: {
        changes: changes.map((c: typeof changes[0]) => ({
          id: c.id,
          table_name: c.table_name,
          operation: c.operation,
          row_id: c.row_id,
          data: c.data,
          timestamp: c.timestamp,
          device_id: c.device_id,
          user_id: c.user_id,
          synced: true,
          acknowledged: c.acknowledged,
          server_timestamp: c.server_timestamp,
        })),
        server_timestamp: Date.now(),
      },
    });
  }

  private async handleSyncAck(socket: AuthenticatedSocket, data: { change_ids: string[] }): Promise<void> {
    const db = getDatabase();
    
    for (const changeId of data.change_ids) {
      await db.update(syncChanges)
        .set({ acknowledged: true })
        .where(and(
          eq(syncChanges.id, changeId),
          eq(syncChanges.user_id, socket.userId),
        ));
    }
  }

  private async handleTabCreate(socket: AuthenticatedSocket, data: { tab: any }): Promise<void> {
    const db = getDatabase();
    const { tab } = data || {};
    const now = nowISO();

    // Validate tab data exists
    if (!tab || typeof tab !== 'object') {
      this.fastify.log.error({ data }, 'Invalid tab:create data - missing tab object');
      this.send(socket, { type: 'error', data: { code: 'INVALID_DATA', message: 'Missing tab object' } });
      return;
    }

    const tabId = tab.id || nanoid();

    await db.insert(tabs).values({
      id: tabId,
      user_id: socket.userId,
      device_id: socket.deviceId,
      url: tab.url,
      title: tab.title || 'New Tab',
      favicon: tab.favicon,
      position: tab.position || 0,
      group_id: tab.group_id,
      is_pinned: tab.is_pinned || false,
      is_active: tab.is_active || false,
      is_muted: tab.is_muted || false,
      scroll_position_x: tab.scroll_position_x || 0,
      scroll_position_y: tab.scroll_position_y || 0,
      zoom_level: tab.zoom_level || 1,
      og_image: tab.og_image,
      og_description: tab.og_description,
      last_accessed_at: now,
      opened_at: now,
      created_at: now,
      updated_at: now,
    });

    const createdTab = await db.query.tabs.findFirst({
      where: eq(tabs.id, tabId),
    });

    // Broadcast to other devices
    this.broadcastToUser(socket.userId, socket.deviceId, {
      type: 'tab:created',
      data: { tab: createdTab, device_id: socket.deviceId },
    });

    // Send confirmation to sender
    this.send(socket, {
      type: 'tab:created',
      data: { tab: createdTab, device_id: socket.deviceId, confirmed: true },
    });
  }

  private async handleTabUpdate(socket: AuthenticatedSocket, data: { id: string; updates: any }): Promise<void> {
    const db = getDatabase();
    const { id, updates } = data;

    const existing = await db.query.tabs.findFirst({
      where: and(eq(tabs.id, id), eq(tabs.user_id, socket.userId)),
    });

    if (!existing) {
      this.send(socket, { type: 'error', data: { code: 'NOT_FOUND', message: 'Tab not found' } });
      return;
    }

    await db.update(tabs)
      .set({
        ...updates,
        updated_at: nowISO(),
        version: (existing.version || 1) + 1,
      })
      .where(eq(tabs.id, id));

    // Broadcast to other devices
    this.broadcastToUser(socket.userId, socket.deviceId, {
      type: 'tab:updated',
      data: { id, updates, device_id: socket.deviceId },
    });
  }

  private async handleTabClose(socket: AuthenticatedSocket, data: { id: string }): Promise<void> {
    const db = getDatabase();
    const { id } = data;

    // Soft delete
    await db.update(tabs)
      .set({
        deleted_at: nowISO(),
        updated_at: nowISO(),
      })
      .where(and(
        eq(tabs.id, id),
        eq(tabs.user_id, socket.userId),
      ));

    // Broadcast to other devices
    this.broadcastToUser(socket.userId, socket.deviceId, {
      type: 'tab:closed',
      data: { id, device_id: socket.deviceId },
    });
  }

  private async handleTabActivate(socket: AuthenticatedSocket, data: { id: string }): Promise<void> {
    const db = getDatabase();
    const { id } = data;

    // Deactivate all tabs for this device
    await db.update(tabs)
      .set({ is_active: false })
      .where(and(
        eq(tabs.user_id, socket.userId),
        eq(tabs.device_id, socket.deviceId),
      ));

    // Activate selected tab
    await db.update(tabs)
      .set({
        is_active: true,
        last_accessed_at: nowISO(),
        updated_at: nowISO(),
      })
      .where(and(
        eq(tabs.id, id),
        eq(tabs.user_id, socket.userId),
      ));

    // Broadcast to other devices
    this.broadcastToUser(socket.userId, socket.deviceId, {
      type: 'tab:activated',
      data: { id, device_id: socket.deviceId },
    });
  }

  private async handleTabsReorder(socket: AuthenticatedSocket, data: { tab_ids: string[] }): Promise<void> {
    const db = getDatabase();
    const { tab_ids } = data;

    for (let i = 0; i < tab_ids.length; i++) {
      await db.update(tabs)
        .set({ position: i, updated_at: nowISO() })
        .where(and(
          eq(tabs.id, tab_ids[i]),
          eq(tabs.user_id, socket.userId),
        ));
    }

    // Broadcast to other devices
    this.broadcastToUser(socket.userId, socket.deviceId, {
      type: 'tabs:reordered',
      data: { tab_ids, device_id: socket.deviceId },
    });
  }

  private async handleGroupCreate(socket: AuthenticatedSocket, data: { group: any }): Promise<void> {
    const db = getDatabase();
    const { group } = data;
    const now = nowISO();
    const groupId = group.id || nanoid();

    await db.insert(tabGroups).values({
      id: groupId,
      user_id: socket.userId,
      device_id: socket.deviceId,
      name: group.name,
      color: group.color || 'grey',
      collapsed: group.collapsed || false,
      position: group.position || 0,
      created_at: now,
      updated_at: now,
    });

    const createdGroup = await db.query.tabGroups.findFirst({
      where: eq(tabGroups.id, groupId),
    });

    this.broadcastToUser(socket.userId, socket.deviceId, {
      type: 'group:created',
      data: { group: createdGroup, device_id: socket.deviceId },
    });
  }

  private async handleGroupUpdate(socket: AuthenticatedSocket, data: { id: string; updates: any }): Promise<void> {
    const db = getDatabase();
    const { id, updates } = data;

    await db.update(tabGroups)
      .set({ ...updates, updated_at: nowISO() })
      .where(and(
        eq(tabGroups.id, id),
        eq(tabGroups.user_id, socket.userId),
      ));

    this.broadcastToUser(socket.userId, socket.deviceId, {
      type: 'group:updated',
      data: { id, updates, device_id: socket.deviceId },
    });
  }

  private async handleGroupDelete(socket: AuthenticatedSocket, data: { id: string }): Promise<void> {
    const db = getDatabase();
    const { id } = data;

    await db.update(tabGroups)
      .set({ deleted_at: nowISO(), updated_at: nowISO() })
      .where(and(
        eq(tabGroups.id, id),
        eq(tabGroups.user_id, socket.userId),
      ));

    // Remove group from tabs
    await db.update(tabs)
      .set({ group_id: null, updated_at: nowISO() })
      .where(and(
        eq(tabs.group_id, id),
        eq(tabs.user_id, socket.userId),
      ));

    this.broadcastToUser(socket.userId, socket.deviceId, {
      type: 'group:deleted',
      data: { id, device_id: socket.deviceId },
    });
  }

  private async handleSessionStart(socket: AuthenticatedSocket, data: { goal: string; context?: string; tags?: string[] }): Promise<void> {
    const db = getDatabase();
    const sessionId = nanoid();
    const now = nowISO();

    // End any existing active session first
    await db.update(focusSessions)
      .set({ status: 'abandoned', ended_at: now, updated_at: now })
      .where(and(
        eq(focusSessions.user_id, socket.userId),
        eq(focusSessions.status, 'active'),
      ));

    await db.insert(focusSessions).values({
      id: sessionId,
      user_id: socket.userId,
      device_id: socket.deviceId,
      goal: data.goal,
      context: data.context,
      tags: data.tags || [],
      started_at: now,
      status: 'active',
      created_at: now,
      updated_at: now,
    });

    const session = await db.query.focusSessions.findFirst({
      where: eq(focusSessions.id, sessionId),
    });

    // Broadcast to all devices (including sender)
    this.broadcastToAllUserDevices(socket.userId, {
      type: 'session:started',
      data: { session, device_id: socket.deviceId },
    });
  }

  private async handleSessionPause(socket: AuthenticatedSocket, data: { session_id: string }): Promise<void> {
    const db = getDatabase();
    const now = nowISO();

    await db.update(focusSessions)
      .set({ status: 'paused', paused_at: now, updated_at: now })
      .where(and(
        eq(focusSessions.id, data.session_id),
        eq(focusSessions.user_id, socket.userId),
      ));

    const session = await db.query.focusSessions.findFirst({
      where: eq(focusSessions.id, data.session_id),
    });

    this.broadcastToAllUserDevices(socket.userId, {
      type: 'session:updated',
      data: { session, device_id: socket.deviceId },
    });
  }

  private async handleSessionResume(socket: AuthenticatedSocket, data: { session_id: string }): Promise<void> {
    const db = getDatabase();
    const now = nowISO();

    const existing = await db.query.focusSessions.findFirst({
      where: eq(focusSessions.id, data.session_id),
    });

    if (existing && existing.paused_at) {
      const pauseDuration = Math.round((Date.now() - new Date(existing.paused_at).getTime()) / 1000);
      
      await db.update(focusSessions)
        .set({
          status: 'active',
          paused_at: null,
          total_paused_duration_seconds: (existing.total_paused_duration_seconds || 0) + pauseDuration,
          updated_at: now,
        })
        .where(eq(focusSessions.id, data.session_id));
    }

    const session = await db.query.focusSessions.findFirst({
      where: eq(focusSessions.id, data.session_id),
    });

    this.broadcastToAllUserDevices(socket.userId, {
      type: 'session:updated',
      data: { session, device_id: socket.deviceId },
    });
  }

  private async handleSessionEnd(socket: AuthenticatedSocket, data: { session_id: string; reason?: string }): Promise<void> {
    const db = getDatabase();
    const { session_id, reason } = data;
    const now = nowISO();

    await db.update(focusSessions)
      .set({
        ended_at: now,
        status: reason === 'abandoned' ? 'abandoned' : 'completed',
        updated_at: now,
      })
      .where(and(
        eq(focusSessions.id, session_id),
        eq(focusSessions.user_id, socket.userId),
      ));

    const session = await db.query.focusSessions.findFirst({
      where: eq(focusSessions.id, session_id),
    });

    // Broadcast to all devices
    this.broadcastToAllUserDevices(socket.userId, {
      type: 'session:ended',
      data: { session_id, session, device_id: socket.deviceId },
    });
  }

  private async handleCommandAck(socket: AuthenticatedSocket, data: { action_id: string; success: boolean; error?: string }): Promise<void> {
    const db = getDatabase();
    
    await db.update(pendingActions)
      .set({
        executed: true,
        executed_at: nowISO(),
      })
      .where(and(
        eq(pendingActions.id, data.action_id),
        eq(pendingActions.user_id, socket.userId),
      ));

    this.fastify.log.info({ actionId: data.action_id, success: data.success }, 'Command acknowledged');
  }

  private async handlePresenceActivity(socket: AuthenticatedSocket, data: { current_url?: string; is_active: boolean }): Promise<void> {
    const db = getDatabase();
    
    await db.update(devices)
      .set({ last_seen_at: nowISO() })
      .where(and(
        eq(devices.id, socket.deviceId),
        eq(devices.user_id, socket.userId),
      ));

    this.broadcastToUser(socket.userId, socket.deviceId, {
      type: 'presence:device_activity',
      data: {
        device_id: socket.deviceId,
        current_url: data.current_url,
        is_active: data.is_active,
      },
    });
  }

  private async handleHistoryAdd(socket: AuthenticatedSocket, data: any): Promise<void> {
    // Acknowledge and broadcast to other devices
    this.broadcastToUser(socket.userId, socket.deviceId, {
      type: 'history:added',
      data: {
        entry: data,
        device_id: socket.deviceId,
      },
    });

    // Send acknowledgment back to sender
    this.send(socket, { 
      type: 'history:ack', 
      data: { success: true, id: data?.id } 
    });
  }

  private async handleDisconnect(socket: AuthenticatedSocket): Promise<void> {
    const room = this.userRooms.get(socket.userId);
    if (room) {
      room.sockets.delete(socket.deviceId);
      if (room.sockets.size === 0) {
        this.userRooms.delete(socket.userId);
      }
    }

    // Mark device as offline
    await this.setDeviceOnline(socket.userId, socket.deviceId, false);

    // Notify other devices
    this.broadcastToUser(socket.userId, socket.deviceId, {
      type: 'presence:device_offline',
      data: { device_id: socket.deviceId },
    });
  }

  private async deliverPendingActions(socket: AuthenticatedSocket): Promise<void> {
    const db = getDatabase();

    const actions = await db.query.pendingActions.findMany({
      where: and(
        eq(pendingActions.user_id, socket.userId),
        eq(pendingActions.target_device_id, socket.deviceId),
        eq(pendingActions.executed, false),
      ),
    });

    if (actions.length === 0) return;

    this.fastify.log.info({ 
      userId: socket.userId, 
      deviceId: socket.deviceId, 
      count: actions.length 
    }, 'Delivering pending actions');

    for (const action of actions) {
      this.send(socket, {
        type: `command:${action.action_type}`,
        data: {
          action_id: action.id,
          payload: action.payload,
          source_device_id: action.source_device_id,
          created_at: action.created_at,
        },
      });
    }

    // Send summary
    this.send(socket, {
      type: 'pending_actions:summary',
      data: {
        count: actions.length,
        action_ids: actions.map((a: { id: string }) => a.id),
      },
    });
  }

  private async sendInitialSync(socket: AuthenticatedSocket): Promise<void> {
    try {
      const db = getDatabase();
      this.fastify.log.info({ userId: socket.userId, deviceId: socket.deviceId }, 'Sending initial sync...');

      const [userTabs, userGroups, activeSession, onlineDevices] = await Promise.all([
        db.query.tabs.findMany({
          where: and(
            eq(tabs.user_id, socket.userId),
            isNull(tabs.deleted_at),
          ),
        }),
        db.query.tabGroups.findMany({
          where: and(
            eq(tabGroups.user_id, socket.userId),
            isNull(tabGroups.deleted_at),
          ),
        }),
        db.query.focusSessions.findFirst({
          where: and(
            eq(focusSessions.user_id, socket.userId),
            eq(focusSessions.status, 'active'),
          ),
        }),
        db.query.devices.findMany({
          where: eq(devices.user_id, socket.userId),
        }),
      ]);

      // Mark current online devices
      const onlineDeviceIds = this.getOnlineDevicesForUser(socket.userId);
      const devicesWithStatus = onlineDevices.map((d: { id: string; [key: string]: any }) => ({
        ...d,
        is_online: onlineDeviceIds.includes(d.id),
      }));

      const syncData = {
        type: 'sync:initial',
        data: {
          tabs: userTabs,
          tab_groups: userGroups,
          active_session: activeSession || null,
          devices: devicesWithStatus,
          last_sync_timestamp: Date.now(),
        },
      };
      
      this.fastify.log.info({ 
        userId: socket.userId, 
        tabsCount: userTabs.length,
        groupsCount: userGroups.length,
        devicesCount: devicesWithStatus.length,
      }, 'Initial sync data prepared');

      this.send(socket, syncData);
      this.fastify.log.info({ userId: socket.userId }, 'Initial sync sent successfully');
    } catch (error: any) {
      this.fastify.log.error({ error: error.message, stack: error.stack, userId: socket.userId }, 'Failed to send initial sync');
    }
  }

  private async applyChange(userId: string, change: SyncChange): Promise<void> {
    // Changes are applied through specific handlers
    // This hook is for any additional processing needed
    this.fastify.log.debug({ userId, changeId: change.id, table: change.table_name }, 'Applied change');
  }

  private async setDeviceOnline(userId: string, deviceId: string, isOnline: boolean): Promise<void> {
    const db = getDatabase();
    await db.update(devices)
      .set({
        is_online: isOnline,
        last_seen_at: nowISO(),
      })
      .where(and(
        eq(devices.id, deviceId),
        eq(devices.user_id, userId),
      ));
  }

  // Public methods for external use

  send(socket: AuthenticatedSocket, message: any): void {
    if (socket.readyState === 1) { // WebSocket.OPEN
      socket.send(JSON.stringify(message));
    }
  }

  broadcastToUser(userId: string, excludeDeviceId: string, message: any): void {
    const room = this.userRooms.get(userId);
    if (!room) return;

    const payload = JSON.stringify(message);
    for (const [deviceId, socket] of room.sockets) {
      if (deviceId !== excludeDeviceId && socket.readyState === 1) {
        socket.send(payload);
      }
    }
  }

  broadcastToAllUserDevices(userId: string, message: any): void {
    const room = this.userRooms.get(userId);
    if (!room) return;

    const payload = JSON.stringify(message);
    for (const socket of room.sockets.values()) {
      if (socket.readyState === 1) {
        socket.send(payload);
      }
    }
  }

  getConnectionCount(): number {
    let count = 0;
    for (const room of this.userRooms.values()) {
      count += room.sockets.size;
    }
    return count;
  }

  getOnlineDevicesForUser(userId: string): string[] {
    const room = this.userRooms.get(userId);
    if (!room) return [];
    return Array.from(room.sockets.keys());
  }

  private startHeartbeat(): void {
    this.heartbeatInterval = setInterval(() => {
      for (const room of this.userRooms.values()) {
        for (const socket of room.sockets.values()) {
          if (!socket.isAlive) {
            this.fastify.log.warn({ userId: socket.userId, deviceId: socket.deviceId }, 'Terminating inactive socket');
            socket.terminate();
            continue;
          }
          socket.isAlive = false;
          socket.ping();
        }
      }
    }, 30000); // 30 seconds
  }

  private startCleanup(): void {
    // Clean up stale connections every 5 minutes
    this.cleanupInterval = setInterval(() => {
      const now = Date.now();
      const staleThreshold = 5 * 60 * 1000; // 5 minutes

      for (const room of this.userRooms.values()) {
        for (const socket of room.sockets.values()) {
          if (now - socket.lastActivity > staleThreshold) {
            this.fastify.log.info({ userId: socket.userId, deviceId: socket.deviceId }, 'Closing stale connection');
            socket.close(4003, 'Connection timeout');
          }
        }
      }
    }, 5 * 60 * 1000);
  }

  destroy(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
    
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }

    // Close all connections gracefully
    for (const room of this.userRooms.values()) {
      for (const socket of room.sockets.values()) {
        socket.close(1001, 'Server shutting down');
      }
    }
    this.userRooms.clear();
    
    this.fastify.log.info('SyncGateway destroyed');
  }
}
