import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { TabsService } from './tabs.service.js';

export async function tabsRoutes(fastify: FastifyInstance) {
  const tabsService = new TabsService(fastify);

  // ============= TAB ROUTES =============

  // Get all tabs for user
  fastify.get('/', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const { device_id } = request.query as { device_id?: string };

    const tabs = await tabsService.getTabs(request.userId!, device_id);

    return { success: true, data: tabs };
  });

  // Get single tab
  fastify.get('/:id', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const { id } = request.params as { id: string };

    const tab = await tabsService.getTab(request.userId!, id);

    if (!tab) {
      return _reply.status(404).send({ success: false, error: 'Tab not found' });
    }

    return { success: true, data: tab };
  });

  // Create tab
  fastify.post('/', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const body = request.body as {
      url: string;
      title?: string;
      favicon?: string;
      position?: number;
      group_id?: string;
      is_pinned?: boolean;
      is_active?: boolean;
    };

    const tab = await tabsService.createTab(request.userId!, request.deviceId!, body);

    return { success: true, data: tab };
  });

  // Create multiple tabs (batch)
  fastify.post('/batch', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const { tabs: tabInputs } = request.body as { tabs: any[] };

    const tabs = await tabsService.createTabsBatch(request.userId!, request.deviceId!, tabInputs);

    return { success: true, data: tabs };
  });

  // Update tab
  fastify.put('/:id', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    const updates = request.body as any;

    try {
      const tab = await tabsService.updateTab(request.userId!, request.deviceId!, id, updates);
      return { success: true, data: tab };
    } catch (error: any) {
      if (error.message === 'Tab not found') {
        return _reply.status(404).send({ success: false, error: 'Tab not found' });
      }
      throw error;
    }
  });

  // Close tab
  fastify.delete('/:id', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const { id } = request.params as { id: string };

    await tabsService.closeTab(request.userId!, request.deviceId!, id);

    return { success: true };
  });

  // Close multiple tabs (batch)
  fastify.delete('/batch', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const { tab_ids } = request.body as { tab_ids: string[] };

    await tabsService.closeTabsBatch(request.userId!, request.deviceId!, tab_ids);

    return { success: true };
  });

  // Reorder tabs
  fastify.put('/reorder', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const { tab_ids } = request.body as { tab_ids: string[] };

    await tabsService.reorderTabs(request.userId!, request.deviceId!, tab_ids);

    return { success: true };
  });

  // ============= GROUP (ALBUM) ROUTES =============

  // Get all groups
  fastify.get('/groups', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const { device_id } = request.query as { device_id?: string };

    const groups = await tabsService.getGroups(request.userId!, device_id);

    return { success: true, data: groups };
  });

  // Get single group
  fastify.get('/groups/:id', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const { id } = request.params as { id: string };

    const group = await tabsService.getGroup(request.userId!, id);

    if (!group) {
      return _reply.status(404).send({ success: false, error: 'Group not found' });
    }

    return { success: true, data: group };
  });

  // Create group
  fastify.post('/groups', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const body = request.body as {
      name: string;
      color?: string;
      collapsed?: boolean;
      position?: number;
    };

    const group = await tabsService.createGroup(request.userId!, request.deviceId!, body);

    return { success: true, data: group };
  });

  // Update group
  fastify.put('/groups/:id', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    const updates = request.body as any;

    try {
      const group = await tabsService.updateGroup(request.userId!, request.deviceId!, id, updates);
      return { success: true, data: group };
    } catch (error: any) {
      if (error.message === 'Group not found') {
        return _reply.status(404).send({ success: false, error: 'Group not found' });
      }
      throw error;
    }
  });

  // Delete group
  fastify.delete('/groups/:id', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const { id } = request.params as { id: string };

    await tabsService.deleteGroup(request.userId!, request.deviceId!, id);

    return { success: true };
  });

  // Add tabs to group
  fastify.post('/groups/:id/tabs', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    const { tab_ids } = request.body as { tab_ids: string[] };

    await tabsService.addTabsToGroup(request.userId!, request.deviceId!, id, tab_ids);

    return { success: true };
  });

  // Remove tab from group
  fastify.delete('/groups/:groupId/tabs/:tabId', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const { groupId, tabId } = request.params as { groupId: string; tabId: string };

    await tabsService.removeTabFromGroup(request.userId!, request.deviceId!, groupId, tabId);

    return { success: true };
  });

  // ============= REMOTE COMMAND ROUTES =============

  // Send command to another device
  fastify.post('/command', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const { target_device_id, action_type, payload } = request.body as {
      target_device_id: string;
      action_type: string;
      payload: any;
    };

    const result = await tabsService.sendRemoteCommand(
      request.userId!,
      request.deviceId!,
      target_device_id,
      action_type,
      payload
    );

    return { success: true, data: result };
  });

  // Get pending commands for this device
  fastify.get('/commands/pending', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const actions = await tabsService.getPendingActions(request.userId!, request.deviceId!);

    return { success: true, data: actions };
  });

  // Mark command as executed
  fastify.post('/commands/:id/executed', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const { id } = request.params as { id: string };

    await tabsService.markActionExecuted(request.userId!, id);

    return { success: true };
  });

  // Purge all tabs for user (or specific device)
  fastify.delete('/purge', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const { device_id } = request.query as { device_id?: string };

    const purged = await tabsService.purgeAllTabs(request.userId!, device_id);

    fastify.log.info({ userId: request.userId, deviceId: device_id, purged }, 'Tabs purged');

    // Broadcast purge event to all connected devices
    if (fastify.syncGateway) {
      fastify.syncGateway.broadcastToUser(request.userId!, request.deviceId!, {
        type: 'tabs:purged',
        data: { 
          device_id: device_id || null,
          count: purged,
          purged_by: request.deviceId,
        },
      });
    }

    return { success: true, data: { purged } };
  });

  // Get tab count for debugging
  fastify.get('/count', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const count = await tabsService.getTabCount(request.userId!);

    return { success: true, data: { count } };
  });
}

