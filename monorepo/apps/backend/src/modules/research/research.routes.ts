import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { ResearchService } from './research.service.js';
import { z } from 'zod';

const attachmentSchema = z.object({
  type: z.enum(['image', 'document']),
  name: z.string(),
  mimeType: z.string().optional(),
  data: z.string().optional(), // Base64 encoded
  url: z.string().optional(),
});

const createResearchSchema = z.object({
  query: z.string().min(1).max(2000), // Increased limit for context
  max_results: z.number().min(5).max(50).default(20),
  target_device_ids: z.array(z.string()).optional(),
  preferred_sources: z.array(z.string()).optional(),
  attachments: z.array(attachmentSchema).max(5).optional(), // Max 5 attachments
  conversation_context: z.string().max(10000).optional(), // Previous conversation for follow-ups
});

export async function researchRoutes(fastify: FastifyInstance) {
  const researchService = new ResearchService(fastify);

  // Create research
  fastify.post('/', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const parseResult = createResearchSchema.safeParse(request.body);
    
    if (!parseResult.success) {
      return reply.status(400).send({
        success: false,
        error: 'Invalid request body',
        details: parseResult.error.errors,
      });
    }

    const { userId, deviceId } = request.user!;
    const { query, max_results, target_device_ids, preferred_sources, attachments, conversation_context } = parseResult.data;

    try {
      const workspace = await researchService.createResearch({
        userId,
        deviceId: deviceId!,
        query,
        maxResults: max_results,
        targetDeviceIds: target_device_ids,
        preferredSources: preferred_sources,
        attachments,
        conversationContext: conversation_context,
      });

      return reply.status(201).send({
        success: true,
        data: workspace,
      });
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({
        success: false,
        error: error.message || 'Failed to create research',
      });
    }
  });

  // Get research workspaces
  fastify.get('/', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.user!;
    const { limit = '20' } = request.query as { limit?: string };

    try {
      const workspaces = await researchService.getWorkspaces(userId, parseInt(limit, 10));
      return { success: true, data: workspaces };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to get workspaces',
      });
    }
  });

  // Get single workspace
  fastify.get('/:workspaceId', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.user!;
    const { workspaceId } = request.params as { workspaceId: string };

    try {
      const workspace = await researchService.getWorkspace(userId, workspaceId);
      
      if (!workspace) {
        return reply.status(404).send({
          success: false,
          error: 'Workspace not found',
        });
      }

      return { success: true, data: workspace };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to get workspace',
      });
    }
  });

  // Get research results
  fastify.get('/:workspaceId/results', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.user!;
    const { workspaceId } = request.params as { workspaceId: string };

    try {
      const results = await researchService.getResults(userId, workspaceId);
      return { success: true, data: results };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to get results',
      });
    }
  });

  // Get delivery (prepared tabs, summary)
  fastify.get('/:workspaceId/delivery', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.user!;
    const { workspaceId } = request.params as { workspaceId: string };

    try {
      const delivery = await researchService.getDelivery(userId, workspaceId);
      
      if (!delivery) {
        return reply.status(404).send({
          success: false,
          error: 'Delivery not found or not ready',
        });
      }

      return { success: true, data: delivery };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to get delivery',
      });
    }
  });

  // Cancel research
  fastify.post('/:workspaceId/cancel', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.user!;
    const { workspaceId } = request.params as { workspaceId: string };

    try {
      await researchService.cancelResearch(userId, workspaceId);
      return { success: true };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to cancel research',
      });
    }
  });

  // Stream summary generation (SSE endpoint)
  const streamSchema = z.object({
    query: z.string().min(1).max(2000),
    conversation_context: z.string().max(10000).optional(),
    attachments: z.array(attachmentSchema).max(5).optional(),
  });

  fastify.post('/:workspaceId/stream', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.user!;
    const { workspaceId } = request.params as { workspaceId: string };
    
    const parseResult = streamSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        success: false,
        error: 'Invalid request body',
        details: parseResult.error.errors,
      });
    }

    const { query, conversation_context, attachments } = parseResult.data;

    try {
      // Get results for this workspace
      const results = await researchService.getResultsForStreaming(userId, workspaceId);
      
      if (results.length === 0) {
        return reply.status(404).send({
          success: false,
          error: 'No results found for this workspace',
        });
      }

      // Stream the summary
      await researchService.streamSummary(reply, query, results, attachments, conversation_context);
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to stream summary',
      });
    }
  });

  // Direct streaming research (creates workspace + streams in one call)
  fastify.post('/stream', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const parseResult = createResearchSchema.safeParse(request.body);
    
    if (!parseResult.success) {
      return reply.status(400).send({
        success: false,
        error: 'Invalid request body',
        details: parseResult.error.errors,
      });
    }

    const { userId, deviceId } = request.user!;
    const { query, max_results, attachments, conversation_context } = parseResult.data;

    try {
      // Create workspace first
      const workspace = await researchService.createResearch({
        userId,
        deviceId: deviceId!,
        query,
        maxResults: max_results,
        attachments,
        conversationContext: conversation_context,
      });

      // Poll until ready or timeout (max 30 seconds)
      let attempts = 0;
      const maxAttempts = 60;
      
      // Set SSE headers
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      });

      const sendEvent = (data: object) => {
        reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
      };

      sendEvent({ type: 'workspace', id: workspace.id });
      sendEvent({ type: 'status', message: 'Searching for sources...' });

      while (attempts < maxAttempts) {
        await new Promise(resolve => setTimeout(resolve, 500));
        attempts++;

        const currentWorkspace = await researchService.getWorkspace(userId, workspace.id);
        if (!currentWorkspace) break;

        sendEvent({ type: 'progress', progress: currentWorkspace.progress, status: currentWorkspace.status });

        if (currentWorkspace.status === 'ready') {
          // Get results and stream summary
          const results = await researchService.getResultsForStreaming(userId, workspace.id);
          sendEvent({ type: 'sources_found', count: results.length });
          sendEvent({ type: 'status', message: 'Generating AI summary...' });
          
          // Now do the actual streaming part (headers already sent)
          await researchService.streamSummary(reply, query, results, attachments, conversation_context, true);
          return;
        }

        if (currentWorkspace.status === 'failed') {
          sendEvent({ type: 'error', message: currentWorkspace.error_message || 'Research failed' });
          reply.raw.end();
          return;
        }
      }

      sendEvent({ type: 'error', message: 'Research timed out' });
      reply.raw.end();
    } catch (error: any) {
      fastify.log.error(error);
      reply.raw.write(`data: ${JSON.stringify({ type: 'error', message: error.message || 'Failed' })}\n\n`);
      reply.raw.end();
    }
  });
}
