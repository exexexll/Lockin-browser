/**
 * OpenAI GPT-Realtime Voice Service
 * 
 * Handles real-time speech-to-speech conversation using OpenAI GPT-Realtime API.
 * This service provides ultra-low latency voice interactions with natural conversation flow.
 * 
 * Features:
 * - Real-time bidirectional audio streaming (WebSocket)
 * - User interruption support (natural conversation flow)
 * - Function calling support (tool execution while speaking)
 * - Emotional tone control
 * - Low latency (<400ms end-to-end)
 * - Audio format conversion (PCM16)
 * 
 * Architecture:
 * - Backend service (runs in main process or separate backend)
 * - WebSocket connection to OpenAI Realtime API
 * - Audio streaming via WebRTC or WebSocket data messages
 * - Event-driven architecture for real-time processing
 */

import { EventEmitter } from 'events';
import WebSocket from 'ws';
import * as dotenv from 'dotenv';
import * as path from 'path';
import { app } from 'electron';

// Load environment variables
const isDev = !app.isPackaged;
if (isDev) {
  dotenv.config({ path: path.join(__dirname, '../../..', '.env') });
} else {
  dotenv.config({ path: path.join(process.resourcesPath, '.env') });
}

const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';

// ============= Types =============

export interface RealtimeVoiceConfig {
  apiKey: string;
  model?: 'gpt-4o-realtime-preview' | 'gpt-realtime';
  voice?: 'alloy' | 'echo' | 'fable' | 'onyx' | 'nova' | 'shimmer' | 'cedar' | 'marin';
  temperature?: number; // 0-2
  maxResponseOutputTokens?: number; // Maximum tokens in response
  inputAudioFormat?: 'pcm16' | 'g711_ulaw' | 'g711_alaw';
  outputAudioFormat?: 'pcm16' | 'g711_ulaw' | 'g711_alaw';
  inputAudioTranscriptionEnabled?: boolean; // Enable server-side transcription
  inputAudioTranscriptionModel?: 'whisper-1';
  turnDetection?: {
    type: 'server_vad' | 'none';
    threshold?: number; // 0-1
    prefixPaddingMs?: number;
    silenceDurationMs?: number;
  };
  tools?: Array<{
    type: 'function';
    name: string;
    description: string;
    parameters: Record<string, any>; // JSON Schema
  }>;
  toolChoice?: 'auto' | 'none' | { type: 'function'; name: string };
  instructions?: string; // System instructions
  modalities?: ('text' | 'audio')[];
  enableResponseAudio?: boolean; // Enable audio responses
}

export interface RealtimeMessage {
  type: string;
  [key: string]: any;
}

export interface AudioChunk {
  data: ArrayBuffer;
  timestamp: number;
  sequence: number;
}

export interface RealtimeError {
  code: 'CONNECTION_ERROR' | 'AUTH_ERROR' | 'API_ERROR' | 'NETWORK_ERROR' | 'TIMEOUT' | 'UNKNOWN';
  message: string;
  details?: any;
}

// ============= Constants =============

const REALTIME_API_URL = 'wss://api.openai.com/v1/realtime';
const CONNECTION_TIMEOUT_MS = 10000; // 10 seconds
const HEARTBEAT_INTERVAL_MS = 30000; // 30 seconds
const AUDIO_CHUNK_SIZE = 4096; // 4KB chunks for audio data
const DEFAULT_MODEL = 'gpt-4o-realtime-preview';
const DEFAULT_VOICE = 'nova';

// ============= Realtime Voice Service =============

export class RealtimeVoiceService extends EventEmitter {
  private ws: WebSocket | null = null;
  private config: RealtimeVoiceConfig;
  private isConnected: boolean = false;
  private isConnecting: boolean = false;
  private connectionTimeout: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private sessionId: string | null = null;
  private audioSequence: number = 0;
  private lastHeartbeat: number = 0;

  constructor(config: Partial<RealtimeVoiceConfig> = {}) {
    super();

    const apiKey = config.apiKey || OPENAI_API_KEY;
    if (!apiKey) {
      console.warn('[RealtimeVoiceService] OPENAI_API_KEY not set');
    }

    this.config = {
      apiKey,
      model: config.model || DEFAULT_MODEL,
      voice: config.voice || DEFAULT_VOICE,
      temperature: config.temperature ?? 0.8,
      maxResponseOutputTokens: config.maxResponseOutputTokens ?? 4096,
      inputAudioFormat: config.inputAudioFormat || 'pcm16',
      outputAudioFormat: config.outputAudioFormat || 'pcm16',
      inputAudioTranscriptionEnabled: config.inputAudioTranscriptionEnabled ?? true,
      inputAudioTranscriptionModel: config.inputAudioTranscriptionModel || 'whisper-1',
      turnDetection: config.turnDetection || {
        type: 'server_vad',
        threshold: 0.5,
        prefixPaddingMs: 300,
        silenceDurationMs: 500,
      },
      tools: config.tools || [],
      toolChoice: config.toolChoice || 'auto',
      instructions: config.instructions,
      modalities: config.modalities || ['text', 'audio'],
      enableResponseAudio: config.enableResponseAudio ?? true,
    };
  }

  /**
   * Update configuration
   */
  updateConfig(config: Partial<RealtimeVoiceConfig>): void {
    this.config = {
      ...this.config,
      ...config,
    };
  }

  /**
   * Connect to OpenAI Realtime API
   */
  async connect(): Promise<void> {
    if (this.isConnecting || this.isConnected) {
      return;
    }

    if (!this.config.apiKey) {
      throw {
        code: 'AUTH_ERROR',
        message: 'OpenAI API key not set',
      } as RealtimeError;
    }

    this.isConnecting = true;

    try {
      await this.establishConnection();
    } catch (error: any) {
      this.isConnecting = false;
      throw error;
    }
  }

  /**
   * Establish WebSocket connection
   */
  private async establishConnection(): Promise<void> {
    return new Promise((resolve, reject) => {
      // Set connection timeout
      this.connectionTimeout = setTimeout(() => {
        if (this.ws && this.ws.readyState !== WebSocket.OPEN) {
          this.ws.close();
          reject({
            code: 'TIMEOUT',
            message: 'Connection timeout',
          } as RealtimeError);
        }
      }, CONNECTION_TIMEOUT_MS);

      try {
        this.ws = new WebSocket(REALTIME_API_URL, {
          headers: {
            'Authorization': `Bearer ${this.config.apiKey}`,
            'OpenAI-Beta': 'realtime=v1',
          },
        });

        this.ws.on('open', () => {
          console.log('[RealtimeVoiceService] Connected to OpenAI Realtime API');
          clearTimeout(this.connectionTimeout!);
          this.isConnecting = false;
          this.isConnected = true;
          this.lastHeartbeat = Date.now();

          // Start heartbeat
          this.startHeartbeat();

          // Initialize session
          this.initializeSession();

          this.emit('connected');
          resolve();
        });

        this.ws.on('message', (data: WebSocket.Data) => {
          this.handleMessage(data);
        });

        this.ws.on('error', (error: Error) => {
          console.error('[RealtimeVoiceService] WebSocket error:', error);
          clearTimeout(this.connectionTimeout!);
          
          if (!this.isConnected) {
            this.isConnecting = false;
            reject({
              code: 'CONNECTION_ERROR',
              message: error.message,
            } as RealtimeError);
          } else {
            this.emit('error', {
              code: 'CONNECTION_ERROR',
              message: error.message,
            } as RealtimeError);
          }
        });

        this.ws.on('close', (code: number, reason: Buffer) => {
          console.log('[RealtimeVoiceService] WebSocket closed:', code, reason.toString());
          clearTimeout(this.connectionTimeout!);
          this.cleanup();
          
          this.isConnected = false;
          this.isConnecting = false;

          if (code === 1000) {
            this.emit('disconnected');
          } else {
            this.emit('error', {
              code: 'CONNECTION_ERROR',
              message: `Connection closed: ${reason.toString()}`,
            } as RealtimeError);
          }
        });

      } catch (error: any) {
        clearTimeout(this.connectionTimeout!);
        reject({
          code: 'CONNECTION_ERROR',
          message: error.message,
        } as RealtimeError);
      }
    });
  }

  /**
   * Initialize session with configuration
   */
  private initializeSession(): void {
    if (!this.ws || !this.isConnected) {
      return;
    }

    const sessionConfig: RealtimeMessage = {
      type: 'session.update',
      session: {
        modalities: this.config.modalities,
        instructions: this.config.instructions,
        voice: this.config.voice,
        input_audio_format: this.config.inputAudioFormat,
        output_audio_format: this.config.outputAudioFormat,
        input_audio_transcription: this.config.inputAudioTranscriptionEnabled ? {
          model: this.config.inputAudioTranscriptionModel,
        } : undefined,
        turn_detection: this.config.turnDetection,
        tools: this.config.tools,
        tool_choice: this.config.toolChoice,
        temperature: this.config.temperature,
        max_response_output_tokens: this.config.maxResponseOutputTokens,
      },
    };

    this.sendMessage(sessionConfig);
  }

  /**
   * Start conversation (begin listening for user input)
   */
  startConversation(): void {
    if (!this.ws || !this.isConnected) {
      throw {
        code: 'CONNECTION_ERROR',
        message: 'Not connected to Realtime API',
      } as RealtimeError;
    }

    // Session is already configured, ready to receive audio
    this.emit('conversation-started');
  }

  /**
   * Send audio chunk to API
   */
  sendAudio(audioData: ArrayBuffer): void {
    if (!this.ws || !this.isConnected) {
      console.warn('[RealtimeVoiceService] Not connected, cannot send audio');
      return;
    }

    // Convert ArrayBuffer to base64
    const base64 = Buffer.from(audioData).toString('base64');

    const message: RealtimeMessage = {
      type: 'input_audio_buffer.append',
      audio: base64,
    };

    this.sendMessage(message);
    this.audioSequence++;
  }

  /**
   * Commit audio buffer (signal end of user speech)
   */
  commitAudio(): void {
    if (!this.ws || !this.isConnected) {
      return;
    }

    const message: RealtimeMessage = {
      type: 'input_audio_buffer.commit',
    };

    this.sendMessage(message);
  }

  /**
   * Clear audio buffer (cancel current input)
   */
  clearAudioBuffer(): void {
    if (!this.ws || !this.isConnected) {
      return;
    }

    const message: RealtimeMessage = {
      type: 'input_audio_buffer.clear',
    };

    this.sendMessage(message);
  }

  /**
   * Interrupt response (user interrupts AI)
   */
  interrupt(): void {
    if (!this.ws || !this.isConnected) {
      return;
    }

    const message: RealtimeMessage = {
      type: 'response.interrupt',
    };

    this.sendMessage(message);
    this.emit('interrupted');
  }

  /**
   * Send text message (alternative to audio)
   */
  sendText(text: string): void {
    if (!this.ws || !this.isConnected) {
      return;
    }

    const message: RealtimeMessage = {
      type: 'conversation.item.create',
      item: {
        type: 'message',
        role: 'user',
        content: [
          {
            type: 'input_text',
            text,
          },
        ],
      },
    };

    this.sendMessage(message);
  }

  /**
   * Handle incoming messages
   */
  private handleMessage(data: WebSocket.Data): void {
    try {
      const message: RealtimeMessage = JSON.parse(data.toString());
      this.lastHeartbeat = Date.now();

      switch (message.type) {
        case 'session.created':
          this.sessionId = message.session?.id || null;
          this.emit('session-created', message.session);
          break;

        case 'session.updated':
          this.emit('session-updated', message.session);
          break;

        case 'input_audio_buffer.speech_started':
          this.emit('speech-started');
          break;

        case 'input_audio_buffer.speech_stopped':
          this.emit('speech-stopped');
          break;

        case 'conversation.item.input_audio_transcription.completed':
          const transcript = message.transcript;
          if (transcript) {
            this.emit('transcript', transcript);
          }
          break;

        case 'response.audio.delta':
          // Audio chunk from AI response
          const audioBase64 = message.delta;
          if (audioBase64) {
            const audioData = Buffer.from(audioBase64, 'base64');
            this.emit('audio-chunk', {
              data: audioData.buffer,
              timestamp: Date.now(),
              sequence: this.audioSequence++,
            } as AudioChunk);
          }
          break;

        case 'response.audio.done':
          this.emit('audio-complete');
          break;

        case 'response.audio_transcript.delta':
          // Transcript of AI response (for logging/debugging)
          this.emit('response-transcript-delta', message.delta);
          break;

        case 'response.audio_transcript.done':
          const responseText = message.transcript;
          if (responseText) {
            this.emit('response-transcript', responseText);
          }
          break;

        case 'response.function_call_arguments.done':
          // Function call requested
          this.handleFunctionCall(message.function_call);
          break;

        case 'response.done':
          this.emit('response-done', message);
          break;

        case 'error':
          const error = {
            code: 'API_ERROR',
            message: message.error?.message || 'Unknown error',
            details: message.error,
          } as RealtimeError;
          console.error('[RealtimeVoiceService] API error:', error);
          this.emit('error', error);
          break;

        case 'ping':
          // Respond to ping
          this.sendMessage({ type: 'pong' });
          break;

        default:
          // Unknown message type - emit for debugging
          this.emit('message', message);
      }
    } catch (error: any) {
      console.error('[RealtimeVoiceService] Failed to parse message:', error);
      this.emit('error', {
        code: 'UNKNOWN',
        message: 'Failed to parse message',
        details: error,
      } as RealtimeError);
    }
  }

  /**
   * Handle function call from API
   */
  private async handleFunctionCall(functionCall: any): Promise<void> {
    const { name, arguments: args } = functionCall;
    
    this.emit('function-call', {
      name,
      arguments: typeof args === 'string' ? JSON.parse(args) : args,
    });

    // Note: Function execution should be handled by the caller
    // This service just emits the event and waits for result
  }

  /**
   * Submit function call result
   */
  submitFunctionResult(callId: string, result: any): void {
    if (!this.ws || !this.isConnected) {
      return;
    }

    const message: RealtimeMessage = {
      type: 'conversation.item.create',
      item: {
        type: 'function_call_output',
        call_id: callId,
        output: JSON.stringify(result),
      },
    };

    this.sendMessage(message);
  }

  /**
   * Send message to API
   */
  private sendMessage(message: RealtimeMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      console.warn('[RealtimeVoiceService] Cannot send message, WebSocket not open');
      return;
    }

    try {
      const json = JSON.stringify(message);
      this.ws.send(json);
    } catch (error: any) {
      console.error('[RealtimeVoiceService] Failed to send message:', error);
      this.emit('error', {
        code: 'UNKNOWN',
        message: 'Failed to send message',
        details: error,
      } as RealtimeError);
    }
  }

  /**
   * Start heartbeat
   */
  private startHeartbeat(): void {
    this.stopHeartbeat();

    this.heartbeatTimer = setInterval(() => {
      if (this.isConnected && this.ws && this.ws.readyState === WebSocket.OPEN) {
        const timeSinceLastHeartbeat = Date.now() - this.lastHeartbeat;

        // Check if we've received messages recently
        if (timeSinceLastHeartbeat > HEARTBEAT_INTERVAL_MS * 3) {
          console.warn('[RealtimeVoiceService] Heartbeat timeout, reconnecting');
          this.disconnect();
          return;
        }

        // Send ping
        this.sendMessage({ type: 'ping' });
      }
    }, HEARTBEAT_INTERVAL_MS);
  }

  /**
   * Stop heartbeat
   */
  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  /**
   * Disconnect from API
   */
  disconnect(): void {
    this.cleanup();

    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN) {
        this.ws.close(1000, 'Client disconnect');
      } else {
        this.ws.terminate();
      }
      this.ws = null;
    }

    this.isConnected = false;
    this.isConnecting = false;
  }

  /**
   * Cleanup resources
   */
  private cleanup(): void {
    this.stopHeartbeat();

    if (this.connectionTimeout) {
      clearTimeout(this.connectionTimeout);
      this.connectionTimeout = null;
    }

    this.sessionId = null;
    this.audioSequence = 0;
  }

  /**
   * Get connection status
   */
  getStatus(): {
    isConnected: boolean;
    isConnecting: boolean;
    sessionId: string | null;
  } {
    return {
      isConnected: this.isConnected,
      isConnecting: this.isConnecting,
      sessionId: this.sessionId,
    };
  }
}

// ============= Singleton Instance =============

let realtimeVoiceService: RealtimeVoiceService | null = null;

export function initRealtimeVoiceService(config: Partial<RealtimeVoiceConfig> = {}): RealtimeVoiceService {
  if (!realtimeVoiceService) {
    realtimeVoiceService = new RealtimeVoiceService(config);
  }
  return realtimeVoiceService;
}

export function getRealtimeVoiceService(): RealtimeVoiceService | null {
  return realtimeVoiceService;
}


