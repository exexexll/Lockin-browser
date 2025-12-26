import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { eq, and, isNull, desc, gt, sql } from 'drizzle-orm';
import { getDatabase } from '../../config/database.js';
import { tabs, tabGroups, focusSessions, devices, syncChanges, browsingHistory } from '../../database/schema.js';
import { nowISO } from '@lockin/shared';
import { nanoid } from 'nanoid';

export async function syncRoutes(fastify: FastifyInstance) {
  const db = getDatabase();

  // ============= TABS =============

  // Get all tabs for user (with pagination and filtering)
  fastify.get('/tabs', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId } = request.user!;
      const { device_id, limit = '100', offset = '0', include_deleted } = request.query as {
        device_id?: string;
        limit?: string;
        offset?: string;
        include_deleted?: string;
      };

      let query = db.query.tabs.findMany({
        where: and(
          eq(tabs.user_id, userId),
          device_id ? eq(tabs.device_id, device_id) : undefined,
          include_deleted !== 'true' ? isNull(tabs.deleted_at) : undefined,
        ),
        orderBy: [desc(tabs.last_accessed_at)],
        limit: Math.min(parseInt(limit, 10), 500),
        offset: parseInt(offset, 10),
      });

      const result = await query;

      // Get total count
      const countResult = await db.select({ count: sql<number>`count(*)` })
        .from(tabs)
        .where(and(
          eq(tabs.user_id, userId),
          device_id ? eq(tabs.device_id, device_id) : undefined,
          include_deleted !== 'true' ? isNull(tabs.deleted_at) : undefined,
        ));

      const totalCount = (countResult as unknown as { count: number }[])[0]?.count || 0;

      return {
        success: true,
        data: {
          tabs: result,
          total: totalCount,
          limit: parseInt(limit, 10),
          offset: parseInt(offset, 10),
        },
      };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to get tabs' });
    }
  });

  // Get tabs grouped by device
  fastify.get('/tabs/by-device', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId } = request.user!;

      // Get all user's devices
      const userDevices = await db.query.devices.findMany({
        where: eq(devices.user_id, userId),
      });

      // Get tabs for each device
      const result: Record<string, { device: typeof userDevices[0]; tabs: any[] }> = {};

      for (const device of userDevices) {
        const deviceTabs = await db.query.tabs.findMany({
          where: and(
            eq(tabs.user_id, userId),
            eq(tabs.device_id, device.id),
            isNull(tabs.deleted_at),
          ),
          orderBy: [desc(tabs.position)],
        });

        result[device.id] = {
          device,
          tabs: deviceTabs,
        };
      }

      return {
        success: true,
        data: result,
      };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to get tabs by device' });
    }
  });

  // Create tab
  fastify.post('/tabs', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId, deviceId } = request.user!;
      const body = request.body as {
        url: string;
        title?: string;
        favicon?: string;
        position?: number;
        group_id?: string;
        is_pinned?: boolean;
      };

      const tabId = nanoid();
      const now = nowISO();

      await db.insert(tabs).values({
        id: tabId,
        user_id: userId,
        device_id: deviceId!,
        url: body.url,
        title: body.title || 'New Tab',
        favicon: body.favicon,
        position: body.position || 0,
        group_id: body.group_id,
        is_pinned: body.is_pinned || false,
        is_active: false,
        is_muted: false,
        scroll_position_x: 0,
        scroll_position_y: 0,
        zoom_level: 1,
        last_accessed_at: now,
        opened_at: now,
        created_at: now,
        updated_at: now,
      });

      const tab = await db.query.tabs.findFirst({
        where: eq(tabs.id, tabId),
      });

      // Broadcast to other devices
      fastify.syncGateway.broadcastToUser(userId, deviceId!, {
        type: 'tab:created',
        data: { tab, device_id: deviceId },
      });

      return reply.status(201).send({ success: true, data: tab });
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to create tab' });
    }
  });

  // Update tab
  fastify.patch('/tabs/:tabId', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId, deviceId } = request.user!;
      const { tabId } = request.params as { tabId: string };
      const updates = request.body as Partial<{
        url: string;
        title: string;
        favicon: string;
        position: number;
        group_id: string | null;
        is_pinned: boolean;
        is_active: boolean;
        is_muted: boolean;
        scroll_position_x: number;
        scroll_position_y: number;
        zoom_level: number;
      }>;

      // Verify tab belongs to user
      const existing = await db.query.tabs.findFirst({
        where: and(eq(tabs.id, tabId), eq(tabs.user_id, userId)),
      });

      if (!existing) {
        return reply.status(404).send({ success: false, error: 'Tab not found' });
      }

      await db.update(tabs)
        .set({
          ...updates,
          updated_at: nowISO(),
          version: (existing.version || 1) + 1,
        })
        .where(eq(tabs.id, tabId));

      const updated = await db.query.tabs.findFirst({
        where: eq(tabs.id, tabId),
      });

      // Broadcast update
      fastify.syncGateway.broadcastToUser(userId, deviceId!, {
        type: 'tab:updated',
        data: { id: tabId, updates, device_id: deviceId },
      });

      return { success: true, data: updated };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to update tab' });
    }
  });

  // Delete tab (soft delete)
  fastify.delete('/tabs/:tabId', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId, deviceId } = request.user!;
      const { tabId } = request.params as { tabId: string };

      // Verify tab belongs to user
      const existing = await db.query.tabs.findFirst({
        where: and(eq(tabs.id, tabId), eq(tabs.user_id, userId)),
      });

      if (!existing) {
        return reply.status(404).send({ success: false, error: 'Tab not found' });
      }

      await db.update(tabs)
        .set({
          deleted_at: nowISO(),
          updated_at: nowISO(),
        })
        .where(eq(tabs.id, tabId));

      // Broadcast deletion
      fastify.syncGateway.broadcastToUser(userId, deviceId!, {
        type: 'tab:closed',
        data: { id: tabId, device_id: deviceId },
      });

      return { success: true, data: { id: tabId, deleted: true } };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to delete tab' });
    }
  });

  // ============= TAB GROUPS =============

  fastify.get('/groups', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId } = request.user!;

      const groups = await db.query.tabGroups.findMany({
        where: and(
          eq(tabGroups.user_id, userId),
          isNull(tabGroups.deleted_at),
        ),
        orderBy: [desc(tabGroups.position)],
      });

      return { success: true, data: groups };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to get groups' });
    }
  });

  // ============= DEVICES =============

  fastify.get('/devices', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId } = request.user!;

      const userDevices = await db.query.devices.findMany({
        where: eq(devices.user_id, userId),
        orderBy: [desc(devices.last_seen_at)],
      });

      // Mark online devices based on WebSocket connections
      const onlineDeviceIds = fastify.syncGateway.getOnlineDevicesForUser(userId);
      
      const devicesWithStatus = userDevices.map((device: typeof userDevices[number]) => ({
        ...device,
        is_online: onlineDeviceIds.includes(device.id),
      }));

      return { success: true, data: devicesWithStatus };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to get devices' });
    }
  });

  // Update device info
  fastify.patch('/devices/:deviceId', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId } = request.user!;
      const { deviceId } = request.params as { deviceId: string };
      const updates = request.body as { name?: string; push_token?: string };

      await db.update(devices)
        .set({
          ...updates,
          last_seen_at: nowISO(),
        })
        .where(and(
          eq(devices.id, deviceId),
          eq(devices.user_id, userId),
        ));

      const updated = await db.query.devices.findFirst({
        where: eq(devices.id, deviceId),
      });

      return { success: true, data: updated };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to update device' });
    }
  });

  // ============= SESSIONS =============

  fastify.get('/sessions', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId } = request.user!;
      const { limit = '20', status } = request.query as { limit?: string; status?: string };

      const sessions = await db.query.focusSessions.findMany({
        where: and(
          eq(focusSessions.user_id, userId),
          isNull(focusSessions.deleted_at),
          status ? eq(focusSessions.status, status as any) : undefined,
        ),
        orderBy: [desc(focusSessions.started_at)],
        limit: parseInt(limit, 10),
      });

      return { success: true, data: sessions };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to get sessions' });
    }
  });

  fastify.get('/sessions/active', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId } = request.user!;

      const session = await db.query.focusSessions.findFirst({
        where: and(
          eq(focusSessions.user_id, userId),
          eq(focusSessions.status, 'active'),
        ),
      });

      return { success: true, data: session || null };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to get active session' });
    }
  });

  fastify.get('/sessions/:sessionId', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId } = request.user!;
      const { sessionId } = request.params as { sessionId: string };

      const session = await db.query.focusSessions.findFirst({
        where: and(
          eq(focusSessions.id, sessionId),
          eq(focusSessions.user_id, userId),
        ),
      });

      if (!session) {
        return reply.status(404).send({ success: false, error: 'Session not found' });
      }

      return { success: true, data: session };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to get session' });
    }
  });

  // ============= BROWSING HISTORY =============

  // Get history (unified across all devices)
  fastify.get('/history', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId } = request.user!;
      const { limit = '100', offset = '0' } = request.query as { limit?: string; offset?: string };

      const history = await db.query.browsingHistory.findMany({
        where: eq(browsingHistory.user_id, userId),
        orderBy: [desc(browsingHistory.visited_at)],
        limit: Math.min(parseInt(limit, 10), 500),
        offset: parseInt(offset, 10),
      });

      return { success: true, data: history };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to get history' });
    }
  });

  // Add history entry
  fastify.post('/history', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId, deviceId } = request.user!;
      const body = request.body as {
        id?: string;
        url: string;
        title: string;
        favicon?: string;
        visited_at?: string;
      };

      const historyId = body.id || nanoid();
      const now = nowISO();

      await db.insert(browsingHistory).values({
        id: historyId,
        user_id: userId,
        device_id: deviceId || 'unknown',
        url: body.url,
        title: body.title,
        favicon: body.favicon,
        visited_at: body.visited_at || now,
        created_at: now,
      });

      const entry = await db.query.browsingHistory.findFirst({
        where: eq(browsingHistory.id, historyId),
      });

      // Broadcast to other devices
      fastify.syncGateway.broadcastToUser(userId, deviceId!, {
        type: 'history:added',
        data: { entry },
      });

      return reply.status(201).send({ success: true, data: entry });
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to add history entry' });
    }
  });

  // Delete history entry
  fastify.delete('/history/:historyId', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId } = request.user!;
      const { historyId } = request.params as { historyId: string };

      await db.delete(browsingHistory)
        .where(and(
          eq(browsingHistory.id, historyId),
          eq(browsingHistory.user_id, userId),
        ));

      return { success: true };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to delete history entry' });
    }
  });

  // Clear all history
  fastify.delete('/history', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId } = request.user!;

      await db.delete(browsingHistory)
        .where(eq(browsingHistory.user_id, userId));

      return { success: true };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to clear history' });
    }
  });

  // ============= SYNC CHANGES =============

  // Get changes since timestamp
  fastify.get('/changes', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId } = request.user!;
      const { since, tables } = request.query as { since?: string; tables?: string };

      const sinceTimestamp = since ? parseInt(since, 10) : 0;
      const tableFilter = tables ? tables.split(',') : undefined;

      let changes = await db.query.syncChanges.findMany({
        where: and(
          eq(syncChanges.user_id, userId),
          gt(syncChanges.server_timestamp, sinceTimestamp),
        ),
        orderBy: [desc(syncChanges.server_timestamp)],
        limit: 1000,
      });

      if (tableFilter) {
        changes = changes.filter((c: typeof changes[number]) => tableFilter.includes(c.table_name));
      }

      return {
        success: true,
        data: {
          changes,
          server_timestamp: Date.now(),
        },
      };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to get changes' });
    }
  });

  // Push changes
  fastify.post('/changes', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId, deviceId } = request.user!;
      const { changes } = request.body as { changes: any[] };

      if (!Array.isArray(changes) || changes.length === 0) {
        return reply.status(400).send({ success: false, error: 'No changes provided' });
      }

      const serverTimestamp = Date.now();
      const acknowledgedIds: string[] = [];

      for (const change of changes) {
        try {
          await db.insert(syncChanges).values({
            id: change.id || nanoid(),
            user_id: userId,
            device_id: deviceId!,
            table_name: change.table_name,
            operation: change.operation,
            row_id: change.row_id,
            data: change.data,
            timestamp: change.timestamp,
            server_timestamp: serverTimestamp,
            acknowledged: false,
            created_at: nowISO(),
          });

          acknowledgedIds.push(change.id);

          // Broadcast to other devices
          fastify.syncGateway.broadcastToUser(userId, deviceId!, {
            type: 'sync:changes',
            data: {
              changes: [{ ...change, server_timestamp: serverTimestamp }],
              server_timestamp: serverTimestamp,
            },
          });
        } catch (error) {
          fastify.log.error({ error, changeId: change.id }, 'Failed to process change');
        }
      }

      return {
        success: true,
        data: {
          acknowledged: acknowledgedIds,
          server_timestamp: serverTimestamp,
        },
      };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to push changes' });
    }
  });

  // Full sync endpoint
  fastify.get('/full', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId } = request.user!;

      const [userTabs, userGroups, userSessions, userDevices] = await Promise.all([
        db.query.tabs.findMany({
          where: and(eq(tabs.user_id, userId), isNull(tabs.deleted_at)),
        }),
        db.query.tabGroups.findMany({
          where: and(eq(tabGroups.user_id, userId), isNull(tabGroups.deleted_at)),
        }),
        db.query.focusSessions.findMany({
          where: and(eq(focusSessions.user_id, userId), isNull(focusSessions.deleted_at)),
          limit: 50,
          orderBy: [desc(focusSessions.started_at)],
        }),
        db.query.devices.findMany({
          where: eq(devices.user_id, userId),
        }),
      ]);

      // Get active session
      const activeSession = userSessions.find((s: typeof userSessions[number]) => s.status === 'active');

      // Get online device IDs
      const onlineDeviceIds = fastify.syncGateway.getOnlineDevicesForUser(userId);

      return {
        success: true,
        data: {
          tabs: userTabs,
          tab_groups: userGroups,
          sessions: userSessions,
          active_session: activeSession || null,
          devices: userDevices.map((d: typeof userDevices[number]) => ({
            ...d,
            is_online: onlineDeviceIds.includes(d.id),
          })),
          server_timestamp: Date.now(),
        },
      };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({ success: false, error: 'Failed to get full sync data' });
    }
  });
}

