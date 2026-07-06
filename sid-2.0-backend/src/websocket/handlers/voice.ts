/**
 * Voice Handler
 * 
 * Handles voice processing messages for the Sid 2.0 backend.
 * 
 * Architecture:
 * - Primary voice processing (STT/TTS/Realtime) is done client-side using OpenAI APIs directly
 * - This handler manages voice session state and can optionally relay/log voice events
 * - Server-side processing can be enabled for advanced features like:
 *   - Voice activity logging and analytics
 *   - Transcript storage and search
 *   - Multi-device voice sync
 *   - Custom voice processing pipelines
 */

import { FastifyInstance } from 'fastify';
import { WebSocket } from 'ws';
import { WSMessage, createMessage } from '../protocol.js';
import { logger } from '../../config/logger.js';

// ============= Types =============

interface VoiceSession {
  sessionId: string;
  startTime: number;
  chunks: number;
  totalBytes: number;
  transcripts: Array<{
    text: string;
    timestamp: number;
    isFinal: boolean;
  }>;
}

interface VoiceConfig {
  /** Whether to store transcripts server-side */
  storeTranscripts: boolean;
  /** Maximum session duration in ms (default: 5 minutes) */
  maxSessionDuration: number;
  /** Whether to log voice chunks (for debugging) */
  debugLogging: boolean;
}

// ============= Voice Handler =============

export class VoiceHandler {
  private activeSession: VoiceSession | null = null;
  private config: VoiceConfig;
  private sessionTimeout: NodeJS.Timeout | null = null;

  constructor(
    private _fastify: FastifyInstance,
    private userId: string,
    private deviceId: string,
    private socket: WebSocket,
    config?: Partial<VoiceConfig>
  ) {
    this.config = {
      storeTranscripts: config?.storeTranscripts ?? false,
      maxSessionDuration: config?.maxSessionDuration ?? 5 * 60 * 1000, // 5 minutes
      debugLogging: config?.debugLogging ?? false,
    };
  }

  /**
   * Handle voice messages
   */
  handleMessage(message: WSMessage): void {
    switch (message.type) {
      case 'voice:start':
        this.handleVoiceStart(message);
        break;

      case 'voice:chunk':
        this.handleVoiceChunk(message);
        break;

      case 'voice:end':
        this.handleVoiceEnd(message);
        break;

      case 'voice:transcript':
        this.handleVoiceTranscript(message);
        break;

      case 'voice:cancel':
        this.handleVoiceCancel(message);
        break;

      case 'voice:config':
        this.handleVoiceConfig(message);
        break;

      default:
        logger.warn({ type: message.type, userId: this.userId }, 'Unknown voice message type');
    }
  }

  /**
   * Handle voice session start
   */
  private handleVoiceStart(message: WSMessage): void {
    const sessionId = message.data?.sessionId || `voice-${Date.now()}`;
    
    // End any existing session
    if (this.activeSession) {
      this.endSession('new_session_started');
    }

    this.activeSession = {
      sessionId,
      startTime: Date.now(),
      chunks: 0,
      totalBytes: 0,
      transcripts: [],
    };

    // Set session timeout
    this.sessionTimeout = setTimeout(() => {
      logger.warn({ sessionId, userId: this.userId }, 'Voice session timed out');
      this.endSession('timeout');
    }, this.config.maxSessionDuration);

    logger.info({ 
      sessionId, 
      userId: this.userId,
      deviceId: this.deviceId,
    }, 'Voice session started');

    // Acknowledge session start
    this.sendMessage({
      type: 'voice:started',
      data: {
        sessionId,
        timestamp: Date.now(),
      },
    });
  }

  /**
   * Handle voice audio chunk
   */
  private handleVoiceChunk(message: WSMessage): void {
    if (!this.activeSession) {
      logger.warn({ userId: this.userId }, 'Received voice chunk without active session');
      return;
    }

    const { sequence, data, format } = message.data || {};
    const chunkSize = data ? (typeof data === 'string' ? data.length : data.byteLength) : 0;

    this.activeSession.chunks++;
    this.activeSession.totalBytes += chunkSize;

    if (this.config.debugLogging) {
      logger.debug({
        sessionId: this.activeSession.sessionId,
        sequence,
        chunkSize,
        totalChunks: this.activeSession.chunks,
        format,
      }, 'Voice chunk received');
    }

    // Chunks are processed client-side, but we track them for analytics
  }

  /**
   * Handle voice session end
   */
  private handleVoiceEnd(_message: WSMessage): void {
    this.endSession('completed');
  }

  /**
   * Handle transcript received from client
   */
  private handleVoiceTranscript(message: WSMessage): void {
    const { text, isFinal } = message.data || {};

    if (!text) return;

    if (this.activeSession && this.config.storeTranscripts) {
      this.activeSession.transcripts.push({
        text,
        timestamp: Date.now(),
        isFinal: isFinal ?? true,
      });
    }

    logger.info({
      userId: this.userId,
      sessionId: this.activeSession?.sessionId,
      textLength: text.length,
      isFinal,
    }, 'Voice transcript received');
  }

  /**
   * Handle voice session cancel
   */
  private handleVoiceCancel(message: WSMessage): void {
    const reason = message.data?.reason || 'user_cancelled';
    this.endSession(reason);
  }

  /**
   * Handle voice configuration update
   */
  private handleVoiceConfig(message: WSMessage): void {
    const { storeTranscripts, debugLogging } = message.data || {};

    if (typeof storeTranscripts === 'boolean') {
      this.config.storeTranscripts = storeTranscripts;
    }

    if (typeof debugLogging === 'boolean') {
      this.config.debugLogging = debugLogging;
    }

    logger.info({ config: this.config, userId: this.userId }, 'Voice config updated');

    this.sendMessage({
      type: 'voice:config:ack',
      data: { config: this.config },
    });
  }

  /**
   * End the current voice session
   */
  private endSession(reason: string): void {
    if (!this.activeSession) return;

    // Clear timeout
    if (this.sessionTimeout) {
      clearTimeout(this.sessionTimeout);
      this.sessionTimeout = null;
    }

    const session = this.activeSession;
    const duration = Date.now() - session.startTime;

    logger.info({
      sessionId: session.sessionId,
      userId: this.userId,
      duration,
      chunks: session.chunks,
      totalBytes: session.totalBytes,
      transcriptCount: session.transcripts.length,
      reason,
    }, 'Voice session ended');

    // Send session summary
    this.sendMessage({
      type: 'voice:ended',
      data: {
        sessionId: session.sessionId,
        duration,
        chunks: session.chunks,
        totalBytes: session.totalBytes,
        reason,
      },
    });

    this.activeSession = null;
  }

  /**
   * Send message to client
   */
  private sendMessage(message: { type: string; data?: any }): void {
    if (this.socket.readyState === WebSocket.OPEN) {
      try {
        this.socket.send(JSON.stringify(createMessage(message.type, message.data)));
      } catch (error: any) {
        logger.error({ error: error.message }, 'Error sending voice message');
      }
    }
  }

  /**
   * Get current session info
   */
  getSessionInfo(): VoiceSession | null {
    return this.activeSession;
  }

  /**
   * Check if there's an active session
   */
  hasActiveSession(): boolean {
    return this.activeSession !== null;
  }

  /**
   * Cleanup on disconnect
   */
  cleanup(): void {
    if (this.activeSession) {
      this.endSession('disconnected');
    }
  }
}


