/**
 * Tool Handler
 * 
 * Handles tool execution messages
 * Note: Tool execution requests from the backend are forwarded to the browser
 * The browser executes tools and sends results back
 */

import { FastifyInstance } from 'fastify';
import { WebSocket } from 'ws';
import { WSMessage, ToolResultMessage, ToolExecuteMessage } from '../protocol.js';
import { logger } from '../../config/logger.js';

export class ToolHandler {
  private pendingToolExecutions: Map<string, {
    requestId: string;
    tool: string;
    startTime: number;
    resolve: (result: any) => void;
    reject: (error: any) => void;
  }> = new Map();

  constructor(
    private _fastify: FastifyInstance,
    private userId: string,
    private _deviceId: string,
    private socket: WebSocket
  ) {}

  /**
   * Handle tool execution messages
   */
  handleMessage(message: WSMessage, socket?: WebSocket): void {
    const _targetSocket = socket || this.socket;

    if (message.type === 'tool:execute') {
      const toolMessage = message as ToolExecuteMessage;
      const { tool, parameters, requestId } = toolMessage.data || {};

      logger.info({ tool, requestId, userId: this.userId }, 'Tool execution request received');

      // Forward tool execution to browser (client will execute and send result back)
      // This is a no-op in the backend - the browser handles execution
      // The backend just logs the request
      
      logger.debug({ tool, parameters, requestId }, 'Tool execution forwarded to browser');
    } else if (message.type === 'tool:result') {
      // Browser sent tool execution result
      const resultMessage = message as ToolResultMessage;
      const { requestId, success, result, error } = resultMessage.data || {};

      logger.info({ requestId, success }, 'Tool execution result received from browser');

      // If there's a pending execution waiting for this result, resolve it
      // (for future use when backend initiates tool executions)
      const pending = this.pendingToolExecutions.get(requestId || '');
      if (pending) {
        this.pendingToolExecutions.delete(requestId || '');
        if (success) {
          pending.resolve(result);
        } else {
          pending.reject(error || new Error('Tool execution failed'));
        }
      }
    } else {
      logger.warn({ type: message.type }, 'Unknown tool message type');
    }
  }

  /**
   * Execute tool and wait for result (future use)
   */
  async executeTool(
    tool: string,
    parameters: Record<string, any>,
    timeoutMs: number = 30000
  ): Promise<any> {
    const requestId = `tool-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const startTime = Date.now();

    return new Promise((resolve, reject) => {
      // Set timeout
      const timeout = setTimeout(() => {
        this.pendingToolExecutions.delete(requestId);
        reject(new Error('Tool execution timeout'));
      }, timeoutMs);

      // Store pending execution
      this.pendingToolExecutions.set(requestId, {
        requestId,
        tool,
        startTime,
        resolve: (result) => {
          clearTimeout(timeout);
          resolve(result);
        },
        reject: (error) => {
          clearTimeout(timeout);
          reject(error);
        },
      });

      // Send tool execution request to browser
      const message: ToolExecuteMessage = {
        type: 'tool:execute',
        id: requestId,
        data: {
          tool,
          parameters,
          requestId,
        },
        timestamp: Date.now(),
      };

      if (this.socket.readyState === WebSocket.OPEN) {
        this.socket.send(JSON.stringify(message));
      } else {
        clearTimeout(timeout);
        this.pendingToolExecutions.delete(requestId);
        reject(new Error('WebSocket not connected'));
      }
    });
  }
}


