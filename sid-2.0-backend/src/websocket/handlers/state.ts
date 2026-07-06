/**
 * State Handler
 * 
 * Handles state synchronization messages
 */

import { FastifyInstance } from 'fastify';
import { WebSocket } from 'ws';
import { WSMessage, BrowserStateShadow, StateSyncRequestMessage, StateDeltaMessage } from '../protocol.js';
import { logger } from '../../config/logger.js';
import { getStateShadowService } from '../../services/state-shadow-service.js';

export class StateHandler {
  private stateShadowService = getStateShadowService();

  constructor(
    private _fastify: FastifyInstance,
    private userId: string,
    private deviceId: string,
    private socket: WebSocket
  ) {}

  /**
   * Handle state messages
   */
  handleMessage(message: WSMessage): void {
    switch (message.type) {
      case 'state:sync-request':
        // Server requesting full state sync from client
        // In this architecture, client should send full state on connection
        // This message type is for server-initiated refresh requests
        logger.info({ userId: this.userId, deviceId: this.deviceId }, 'State sync requested by server');
        break;

      case 'state:sync-response':
        // Client sending full state (initial sync or full refresh)
        this.handleStateSync(message);
        break;

      case 'state:delta':
        // Client sending state delta (JSON-Patch)
        this.handleStateDelta(message as StateDeltaMessage);
        break;

      default:
        logger.warn({ type: message.type }, 'Unknown state message type');
    }
  }

  /**
   * Handle full state sync
   */
  private handleStateSync(message: WSMessage): void {
    const state = message.data as BrowserStateShadow;
    
    if (!state || !state.userId || !state.deviceId) {
      logger.warn('Invalid state sync data');
      return;
    }

    // Update state shadow
    this.stateShadowService.setStateShadow(this.userId, this.deviceId, state);
    
    logger.info({ userId: this.userId, deviceId: this.deviceId, tabCount: state.tabs?.length || 0 }, 'State shadow updated (full sync)');
  }

  /**
   * Handle state delta (JSON-Patch format)
   */
  private handleStateDelta(message: StateDeltaMessage): void {
    const patches = message.data?.patches || [];

    if (patches.length === 0) {
      logger.warn('Empty state delta received');
      return;
    }

    // Apply patches to state shadow
    const success = this.stateShadowService.applyPatch(this.userId, this.deviceId, patches);

    if (!success) {
      // Send conflict message to client
      this.sendMessage({
        type: 'state:conflict',
        data: {
          conflict: 'Failed to apply state patch',
        },
      });
    } else {
      logger.debug({ userId: this.userId, deviceId: this.deviceId, patchCount: patches.length }, 'State delta applied');
    }
  }

  /**
   * Request full state sync from client
   */
  requestStateSync(): void {
    const message: StateSyncRequestMessage = {
      type: 'state:sync-request',
      timestamp: Date.now(),
    };
    this.sendMessage(message);
  }

  /**
   * Get current state shadow
   */
  getStateShadow(): BrowserStateShadow | null {
    return this.stateShadowService.getStateShadow(this.userId, this.deviceId);
  }

  /**
   * Send message to socket
   */
  private sendMessage(message: WSMessage): void {
    if (this.socket.readyState === WebSocket.OPEN) {
      try {
        this.socket.send(JSON.stringify(message));
      } catch (error: any) {
        logger.error({ error: error.message }, 'Error sending state message');
      }
    }
  }

  /**
   * Cleanup on disconnect
   */
  cleanup(): void {
    // Optionally clear state shadow on disconnect
    // For now, we keep it cached for reconnection scenarios
    // this.stateShadowService.clearStateShadow(this.userId, this.deviceId);
  }
}


