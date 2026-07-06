/**
 * WebSocket Gateway
 * 
 * Manages WebSocket connections and routes messages to appropriate handlers
 */

import { FastifyInstance } from 'fastify';
import { WebSocket, RawData } from 'ws';
import { logger } from '../config/logger.js';
import { WSMessage, isValidMessageType, createErrorMessage } from './protocol.js';
import { StateHandler } from './handlers/state.js';
import { VoiceHandler } from './handlers/voice.js';
import { ToolHandler } from './handlers/tools.js';
import { ResearchHandler } from './handlers/research.js';
import { ChatHandler } from './handlers/chat.js';

// ============= Connection Interface =============

export interface Connection {
  socket: WebSocket;
  userId: string;
  deviceId: string;
  connectedAt: number;
  lastHeartbeat: number;
  stateHandler: StateHandler;
  voiceHandler: VoiceHandler;
  toolHandler: ToolHandler;
  researchHandler: ResearchHandler;
  chatHandler: ChatHandler;
}

// ============= WebSocket Gateway =============

export class WebSocketGateway {
  private connections: Map<string, Connection> = new Map();
  private fastify: FastifyInstance;

  constructor(fastify: FastifyInstance) {
    this.fastify = fastify;
  }

  /**
   * Handle new WebSocket connection
   */
  async handleConnection(
    socket: WebSocket,
    userId: string,
    deviceId: string
  ): Promise<void> {
    const connectionId = `${userId}:${deviceId}`;
    const now = Date.now();

    logger.info({ userId, deviceId, connectionId }, 'New WebSocket connection');

    // Create connection handlers
    const stateHandler = new StateHandler(this.fastify, userId, deviceId, socket);
    const voiceHandler = new VoiceHandler(this.fastify, userId, deviceId, socket);
    const toolHandler = new ToolHandler(this.fastify, userId, deviceId, socket);
    const researchHandler = new ResearchHandler(this.fastify, userId, deviceId, socket);
    const chatHandler = new ChatHandler(this.fastify, userId, deviceId, socket);

    // Create connection object
    const connection: Connection = {
      socket,
      userId,
      deviceId,
      connectedAt: now,
      lastHeartbeat: now,
      stateHandler,
      voiceHandler,
      toolHandler,
      researchHandler,
      chatHandler,
    };

    // Store connection
    this.connections.set(connectionId, connection);

    // Set up socket event handlers
    socket.on('message', (data: RawData) => {
      this.handleMessage(connection, data);
    });

    socket.on('close', (code: number, reason: Buffer) => {
      this.handleDisconnection(connectionId, code, reason);
    });

    socket.on('error', (error: Error) => {
      logger.error({ error: error.message, connectionId }, 'WebSocket error');
    });

    socket.on('pong', () => {
      connection.lastHeartbeat = Date.now();
    });

    // Send connection acknowledgment
    this.sendMessage(socket, {
      type: 'connection:ack',
      data: {
        capabilities: {
          tools: [
            'create_tab',
            'close_tab',
            'switch_tab',
            'navigate_to',
            'search_tabs',
            'start_focus_session',
            'set_focus_lock',
            // ... add all available tools
          ],
          voice: {
            stt: true,
            tts: true,
            realtime: true,
          },
          research: {
            serpapi: !!process.env.SERPAPI_API_KEY,
            apify: !!(process.env.APIFY_API_KEY || process.env.APIFY_API_TOKEN),
            twitter: !!process.env.TWITTER_BEARER_TOKEN,
            reddit: !!process.env.REDDIT_CLIENT_ID,
          },
        },
        serverVersion: '1.0.0',
      },
      timestamp: now,
    });

    // Start heartbeat
    this.startHeartbeat(connection);
  }

  /**
   * Handle incoming message
   */
  private handleMessage(connection: Connection, data: RawData): void {
    try {
      const message: WSMessage = JSON.parse(data.toString());
      connection.lastHeartbeat = Date.now();

      // Validate message
      if (!isValidMessageType(message.type)) {
        logger.warn({ type: message.type }, 'Invalid message type');
        this.sendMessage(connection.socket, createErrorMessage(
          'INVALID_MESSAGE_TYPE',
          `Unknown message type: ${message.type}`
        ));
        return;
      }

      // Route message to appropriate handler
      switch (message.type) {
        case 'connection:hello':
          // Connection hello - already sent ack, just log
          logger.info({ userId: connection.userId }, 'Connection hello received');
          break;

        case 'connection:ping':
          // Heartbeat ping - respond with pong
          this.sendMessage(connection.socket, {
            type: 'connection:pong',
            timestamp: Date.now(),
          });
          break;

        case 'state:sync-request':
        case 'state:sync-response':
        case 'state:delta':
          connection.stateHandler.handleMessage(message);
          break;

        case 'voice:start':
        case 'voice:chunk':
        case 'voice:end':
        case 'voice:transcript':
        case 'voice:cancel':
        case 'voice:config':
          connection.voiceHandler.handleMessage(message);
          break;

        case 'voice:command':
        case 'chat:message':
        case 'chat:clear':
          connection.chatHandler.handleMessage(message);
          break;

        case 'tool:execute':
        case 'tool:result':
          connection.toolHandler.handleMessage(message, connection.socket);
          break;

        case 'research:start':
        case 'research:progress':
        case 'research:result':
        case 'research:error':
          connection.researchHandler.handleMessage(message);
          break;

        default:
          logger.warn({ type: message.type }, 'Unhandled message type');
      }
    } catch (error: any) {
      logger.error({ error: error.message }, 'Error handling message');
      this.sendMessage(connection.socket, createErrorMessage(
        'MESSAGE_PARSE_ERROR',
        'Failed to parse message',
        error.message
      ));
    }
  }

  /**
   * Handle disconnection
   */
  private handleDisconnection(
    connectionId: string,
    code: number,
    reason: Buffer
  ): void {
    const connection = this.connections.get(connectionId);
    if (!connection) {
      return;
    }

    logger.info(
      { connectionId, code, reason: reason.toString() },
      'WebSocket disconnected'
    );

    // Cleanup handlers
    if (connection.voiceHandler) {
      connection.voiceHandler.cleanup();
    }
    if (connection.chatHandler) {
      connection.chatHandler.cleanup();
    }

    // Remove connection
    this.connections.delete(connectionId);
  }

  /**
   * Send message to socket
   */
  private sendMessage(socket: WebSocket, message: WSMessage): void {
    if (socket.readyState === WebSocket.OPEN) {
      try {
        socket.send(JSON.stringify(message));
      } catch (error: any) {
        logger.error({ error: error.message }, 'Error sending message');
      }
    }
  }

  /**
   * Start heartbeat for connection
   */
  private startHeartbeat(connection: Connection): void {
    const interval = setInterval(() => {
      if (connection.socket.readyState !== WebSocket.OPEN) {
        clearInterval(interval);
        return;
      }

      const timeSinceLastHeartbeat = Date.now() - connection.lastHeartbeat;
      
      // If no activity for 2 minutes, close connection
      if (timeSinceLastHeartbeat > 120000) {
        logger.warn(
          { connectionId: `${connection.userId}:${connection.deviceId}` },
          'Heartbeat timeout, closing connection'
        );
        connection.socket.close(4003, 'Heartbeat timeout');
        clearInterval(interval);
        return;
      }

      // Send ping
      connection.socket.ping();
    }, 30000); // Ping every 30 seconds
  }

  /**
   * Get connection by ID
   */
  getConnection(userId: string, deviceId: string): Connection | undefined {
    return this.connections.get(`${userId}:${deviceId}`);
  }

  /**
   * Get all connections
   */
  getAllConnections(): Connection[] {
    return Array.from(this.connections.values());
  }
}


