import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { AuthService } from './auth.service.js';
import { z } from 'zod';

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(1),
  device_info: z.object({
    device_id: z.string(),
    device_name: z.string(),
    device_type: z.enum(['desktop', 'mobile', 'web']),
    platform: z.string(),
  }),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  device_info: z.object({
    device_id: z.string(),
    device_name: z.string(),
    device_type: z.enum(['desktop', 'mobile', 'web']),
    platform: z.string(),
  }),
});

const refreshSchema = z.object({
  refresh_token: z.string(),
  device_id: z.string(),
});

export async function authRoutes(fastify: FastifyInstance) {
  const authService = new AuthService(fastify);

  // Register
  fastify.post('/register', async (request: FastifyRequest, reply: FastifyReply) => {
    const parseResult = registerSchema.safeParse(request.body);
    
    if (!parseResult.success) {
      return reply.status(400).send({
        success: false,
        error: 'Invalid request body',
        details: parseResult.error.errors,
      });
    }

    const { email, password, name, device_info } = parseResult.data;

    try {
      const result = await authService.register({
        email,
        password,
        name,
        device_info,
      });

      return reply.status(201).send({
        success: true,
        data: result,
      });
    } catch (error: any) {
      if (error.message === 'EMAIL_EXISTS') {
        return reply.status(409).send({
          success: false,
          error: 'Email already registered',
          code: 'EMAIL_EXISTS',
        });
      }
      
      fastify.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Registration failed',
        code: 'REGISTRATION_FAILED',
      });
    }
  });

  // Login
  fastify.post('/login', async (request: FastifyRequest, reply: FastifyReply) => {
    const parseResult = loginSchema.safeParse(request.body);
    
    if (!parseResult.success) {
      return reply.status(400).send({
        success: false,
        error: 'Invalid request body',
        details: parseResult.error.errors,
      });
    }

    const { email, password, device_info } = parseResult.data;

    try {
      const result = await authService.login({
        email,
        password,
        device_info,
      });

      return {
        success: true,
        data: result,
      };
    } catch (error: any) {
      if (error.message === 'INVALID_CREDENTIALS') {
        return reply.status(401).send({
          success: false,
          error: 'Invalid email or password',
          code: 'INVALID_CREDENTIALS',
        });
      }
      
      fastify.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Login failed',
        code: 'LOGIN_FAILED',
      });
    }
  });

  // Refresh token
  fastify.post('/refresh', async (request: FastifyRequest, reply: FastifyReply) => {
    const parseResult = refreshSchema.safeParse(request.body);
    
    if (!parseResult.success) {
      return reply.status(400).send({
        success: false,
        error: 'Invalid request body',
        details: parseResult.error.errors,
      });
    }

    const { refresh_token, device_id } = parseResult.data;

    try {
      const tokens = await authService.refreshTokens(refresh_token, device_id);

      return {
        success: true,
        data: tokens,
      };
    } catch (error: any) {
      const errorMessages: Record<string, { status: number; message: string }> = {
        'SESSION_NOT_FOUND': { status: 401, message: 'Session not found' },
        'INVALID_REFRESH_TOKEN': { status: 401, message: 'Invalid refresh token' },
        'SESSION_EXPIRED': { status: 401, message: 'Session expired' },
      };

      const errorInfo = errorMessages[error.message];
      if (errorInfo) {
        return reply.status(errorInfo.status).send({
          success: false,
          error: errorInfo.message,
          code: error.message,
        });
      }

      fastify.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Token refresh failed',
        code: 'REFRESH_FAILED',
      });
    }
  });

  // Logout
  fastify.post('/logout', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId, deviceId } = request.user!;
      await authService.logout(userId, deviceId!);

      return { success: true };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Logout failed',
      });
    }
  });

  // Logout all devices
  fastify.post('/logout-all', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId, deviceId } = request.user!;
      const { keep_current } = request.body as { keep_current?: boolean };

      await authService.logoutAllDevices(userId, keep_current ? deviceId! : undefined);

      return { success: true };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Logout failed',
      });
    }
  });

  // Get current user
  fastify.get('/me', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId } = request.user!;
      const user = await authService.getUserById(userId);

      if (!user) {
        return reply.status(404).send({
          success: false,
          error: 'User not found',
          code: 'USER_NOT_FOUND',
        });
      }

      return { success: true, data: user };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to get user',
      });
    }
  });

  // Get active sessions
  fastify.get('/sessions', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId, deviceId } = request.user!;
      const sessions = await authService.getSessions(userId);

      // Mark current session
      const sessionsWithCurrent = sessions.map(s => ({
        ...s,
        is_current: s.device_id === deviceId,
      }));

      return { success: true, data: sessionsWithCurrent };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to get sessions',
      });
    }
  });

  // Revoke session
  fastify.delete('/sessions/:sessionId', {
    preHandler: [fastify.authenticate],
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { userId } = request.user!;
      const { sessionId } = request.params as { sessionId: string };

      await authService.revokeSession(userId, sessionId);

      return { success: true };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to revoke session',
      });
    }
  });
}
