/**
 * Voice Services IPC Handlers
 * 
 * IPC handlers for voice services (STT, TTS, Realtime Voice)
 * These handlers bridge the renderer process with voice services in the main process.
 * 
 * Handlers:
 * - STT (Speech-to-Text): Transcription of audio
 * - TTS (Text-to-Speech): Audio generation from text
 * - Realtime Voice: Real-time speech-to-speech conversation
 * - Voice Recorder: Audio recording control (rendered in renderer, but may need coordination)
 */

import { ipcMain, BrowserWindow } from 'electron';
import { getSTTService, STTService } from './stt-service';
import { getTTSService, TTSService, TTSConfig } from './tts-service';
import { getRealtimeVoiceService, RealtimeVoiceService, RealtimeVoiceConfig } from './realtime-voice-service';

// ============= Types =============

export interface STTTranscribeRequest {
  audioData: ArrayBuffer;
  language?: string;
  prompt?: string;
}

export interface STTTranscribeResponse {
  text: string;
  language?: string;
  segments?: Array<{
    start: number;
    end: number;
    text: string;
  }>;
}

export interface TTSGenerateRequest {
  text: string;
  config?: Partial<TTSConfig>;
}

export interface TTSGenerateResponse {
  audioData: ArrayBuffer;
  format: string;
  duration?: number;
}

export interface VoiceServiceStatus {
  stt: {
    available: boolean;
    hasApiKey: boolean;
    activeTranscriptions: number;
  };
  tts: {
    provider: string;
    hasApiKey: boolean;
    activeGenerations: number;
  };
  realtime: {
    isConnected: boolean;
    isConnecting: boolean;
    sessionId: string | null;
  };
}

// ============= IPC Handler Setup =============

let handlersRegistered = false;

/**
 * Register all IPC handlers for voice services
 */
export function setupVoiceIPCHandlers(): void {
  if (handlersRegistered) {
    console.warn('[VoiceIPC] Handlers already registered, skipping');
    return;
  }

  // Helper to safely remove and register handlers
  const safeHandle = (channel: string, handler: (...args: any[]) => any) => {
    try {
      ipcMain.removeHandler(channel);
    } catch (e) {
      // Handler didn't exist, that's fine
    }
    ipcMain.handle(channel, handler);
  };

  // ============= STT Handlers =============

  safeHandle('voice:stt:transcribe', async (_event, request: STTTranscribeRequest): Promise<STTTranscribeResponse> => {
    const sttService = getSTTService();
    if (!sttService) {
      throw new Error('STT service not initialized');
    }

    try {
      const result = await sttService.transcribeAudio(request.audioData, 'audio.webm', {
        language: request.language,
        prompt: request.prompt,
      });

      return {
        text: result.text,
        language: result.language,
        segments: result.segments,
      };
    } catch (error: any) {
      console.error('[VoiceIPC] STT transcription error:', error);
      throw {
        code: error.code || 'UNKNOWN',
        message: error.message || 'Transcription failed',
      };
    }
  });

  safeHandle('voice:stt:status', async (): Promise<VoiceServiceStatus['stt']> => {
    const sttService = getSTTService();
    if (!sttService) {
      return {
        available: false,
        hasApiKey: false,
        activeTranscriptions: 0,
      };
    }

    return sttService.getStatus();
  });

  safeHandle('voice:stt:validate-api-key', async (_event, _apiKey?: string): Promise<{ valid: boolean; error?: string }> => {
    const sttService = getSTTService();
    if (!sttService) {
      return { valid: false, error: 'STT service not initialized' };
    }
    
    // Check if service has API key configured
    const status = sttService.getStatus();
    return { valid: status.hasApiKey };
  });

  // ============= TTS Handlers =============

  // TTS: Generate speech (returns audio data)
  safeHandle('voice:tts:generate', async (_event, request: TTSGenerateRequest): Promise<TTSGenerateResponse> => {
    const ttsService = getTTSService();
    if (!ttsService) {
      throw new Error('TTS service not initialized');
    }

    try {
      const config = request.config || {};
      const result = await ttsService.generateSpeech(request.text, config);

      return {
        audioData: result.audioData,
        format: result.format || 'mp3',
        duration: result.duration,
      };
    } catch (error: any) {
      console.error('[VoiceIPC] TTS generation error:', error);
      throw {
        code: error.code || 'UNKNOWN',
        message: error.message || 'TTS generation failed',
        provider: error.provider,
      };
    }
  });

  // TTS: Generate speech stream (for real-time playback)
  // Note: Streaming TTS is more complex - we use events for this
  // The renderer should use voice:tts:generate-stream-start and listen for events
  safeHandle('voice:tts:generate-stream-start', async (_event, request: TTSGenerateRequest): Promise<{ requestId: string }> => {
    console.log('[VoiceIPC] 🔊 TTS stream start requested:', request.text?.substring(0, 50) + '...');
    
    const ttsService = getTTSService();
    if (!ttsService) {
      console.error('[VoiceIPC] ❌ TTS service not initialized');
      throw new Error('TTS service not initialized');
    }

    // Check service status
    const status = ttsService.getStatus();
    console.log('[VoiceIPC] TTS service status:', status);
    
    if (!status.hasApiKey) {
      console.error('[VoiceIPC] ❌ TTS service has no API key');
      throw new Error('TTS API key not configured');
    }

    // Generate unique request ID
    const requestId = `tts-stream-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    console.log('[VoiceIPC] Generated requestId:', requestId);

    // Start async generation and emit events
    (async () => {
      try {
        const config = request.config || {};
        console.log('[VoiceIPC] Starting TTS stream generation with config:', config);
        
        const stream = ttsService.generateSpeechStream(request.text, config);

        // Get the sender window for event emission
        const windows = BrowserWindow.getAllWindows();
        const senderWindow = windows.find(w => !w.isDestroyed());

        if (!senderWindow) {
          console.error('[VoiceIPC] ❌ No window found for TTS stream events');
          return;
        }

        let chunkCount = 0;
        for await (const chunk of stream) {
          chunkCount++;
          console.log('[VoiceIPC] 🔊 Sending TTS chunk:', chunkCount, 'size:', chunk.audioData.byteLength, 'isLast:', chunk.isLast);
          
          senderWindow.webContents.send('voice:tts:stream-chunk', {
            requestId,
            chunk: {
              data: Array.from(new Uint8Array(chunk.audioData)),
              isFirst: chunk.isFirst,
              isLast: chunk.isLast,
              sequence: chunk.sequence,
            },
          });
        }

        console.log('[VoiceIPC] ✅ TTS stream complete, total chunks:', chunkCount);
        senderWindow.webContents.send('voice:tts:stream-complete', { requestId });
      } catch (error: any) {
        console.error('[VoiceIPC] ❌ TTS stream error:', error.message, error);
        const windows = BrowserWindow.getAllWindows();
        const senderWindow = windows.find(w => !w.isDestroyed());
        if (senderWindow) {
          senderWindow.webContents.send('voice:tts:stream-error', {
            requestId,
            error: {
              code: error.code || 'UNKNOWN',
              message: error.message || 'TTS stream failed',
            },
          });
        }
      }
    })();

    return { requestId };
  });

  safeHandle('voice:tts:status', async (): Promise<VoiceServiceStatus['tts']> => {
    const ttsService = getTTSService();
    if (!ttsService) {
      return {
        provider: 'openai',
        hasApiKey: false,
        activeGenerations: 0,
      };
    }

    return ttsService.getStatus();
  });

  safeHandle('voice:tts:get-voices', async (_event, provider?: string): Promise<Array<{ id: string; name: string; provider: string; gender?: string; language?: string }>> => {
    const ttsService = getTTSService();
    if (!ttsService) {
      return [];
    }

    return ttsService.getAvailableVoices(provider as any);
  });

  // ============= Realtime Voice Handlers =============

  safeHandle('voice:realtime:connect', async (_event, config?: Partial<RealtimeVoiceConfig>): Promise<void> => {
    const realtimeService = getRealtimeVoiceService();
    if (!realtimeService) {
      throw new Error('Realtime voice service not initialized');
    }

    if (config) {
      realtimeService.updateConfig(config);
    }

    await realtimeService.connect();
  });

  safeHandle('voice:realtime:disconnect', async (): Promise<void> => {
    const realtimeService = getRealtimeVoiceService();
    if (!realtimeService) {
      return;
    }

    realtimeService.disconnect();
  });

  safeHandle('voice:realtime:start-conversation', async (): Promise<void> => {
    const realtimeService = getRealtimeVoiceService();
    if (!realtimeService) {
      throw new Error('Realtime voice service not initialized');
    }

    realtimeService.startConversation();
  });

  safeHandle('voice:realtime:send-audio', async (_event, audioData: ArrayBuffer): Promise<void> => {
    const realtimeService = getRealtimeVoiceService();
    if (!realtimeService) {
      throw new Error('Realtime voice service not initialized');
    }

    realtimeService.sendAudio(audioData);
  });

  safeHandle('voice:realtime:commit-audio', async (): Promise<void> => {
    const realtimeService = getRealtimeVoiceService();
    if (!realtimeService) {
      throw new Error('Realtime voice service not initialized');
    }

    realtimeService.commitAudio();
  });

  safeHandle('voice:realtime:clear-audio', async (): Promise<void> => {
    const realtimeService = getRealtimeVoiceService();
    if (!realtimeService) {
      throw new Error('Realtime voice service not initialized');
    }

    realtimeService.clearAudioBuffer();
  });

  safeHandle('voice:realtime:interrupt', async (): Promise<void> => {
    const realtimeService = getRealtimeVoiceService();
    if (!realtimeService) {
      throw new Error('Realtime voice service not initialized');
    }

    realtimeService.interrupt();
  });

  safeHandle('voice:realtime:send-text', async (_event, text: string): Promise<void> => {
    const realtimeService = getRealtimeVoiceService();
    if (!realtimeService) {
      throw new Error('Realtime voice service not initialized');
    }

    realtimeService.sendText(text);
  });

  safeHandle('voice:realtime:submit-function-result', async (_event, callId: string, result: any): Promise<void> => {
    const realtimeService = getRealtimeVoiceService();
    if (!realtimeService) {
      throw new Error('Realtime voice service not initialized');
    }

    realtimeService.submitFunctionResult(callId, result);
  });

  safeHandle('voice:realtime:status', async (): Promise<VoiceServiceStatus['realtime']> => {
    const realtimeService = getRealtimeVoiceService();
    if (!realtimeService) {
      return {
        isConnected: false,
        isConnecting: false,
        sessionId: null,
      };
    }

    return realtimeService.getStatus();
  });

  safeHandle('voice:realtime:update-config', async (_event, config: Partial<RealtimeVoiceConfig>): Promise<void> => {
    const realtimeService = getRealtimeVoiceService();
    if (!realtimeService) {
      throw new Error('Realtime voice service not initialized');
    }

    realtimeService.updateConfig(config);
  });

  // ============= Combined Status =============

  safeHandle('voice:status', async (): Promise<VoiceServiceStatus> => {
    const sttService = getSTTService();
    const ttsService = getTTSService();
    const realtimeService = getRealtimeVoiceService();

    return {
      stt: sttService ? sttService.getStatus() : {
        available: false,
        hasApiKey: false,
        activeTranscriptions: 0,
      },
      tts: ttsService ? ttsService.getStatus() : {
        provider: 'openai',
        hasApiKey: false,
        activeGenerations: 0,
      },
      realtime: realtimeService ? realtimeService.getStatus() : {
        isConnected: false,
        isConnecting: false,
        sessionId: null,
      },
    };
  });

  // ============= Realtime Voice Event Forwarding =============
  // Forward realtime voice service events to renderer
  setupRealtimeVoiceEventForwarding();

  handlersRegistered = true;
  console.log('[VoiceIPC] Voice service IPC handlers registered');
}

/**
 * Set up event forwarding from realtime voice service to renderer
 */
function setupRealtimeVoiceEventForwarding(): void {
  const realtimeService = getRealtimeVoiceService();
  if (!realtimeService) {
    console.warn('[VoiceIPC] Realtime voice service not available for event forwarding');
    return;
  }

  const sendToAllWindows = (channel: string, data?: any) => {
    const windows = BrowserWindow.getAllWindows();
    for (const win of windows) {
      if (!win.isDestroyed()) {
        try {
          win.webContents.send(channel, data);
        } catch (error) {
          // Ignore errors for destroyed windows
        }
      }
    }
  };

  // Connection events
  realtimeService.on('connected', () => {
    console.log('[VoiceIPC] Realtime voice connected');
    sendToAllWindows('voice:realtime:connected');
  });

  realtimeService.on('disconnected', () => {
    console.log('[VoiceIPC] Realtime voice disconnected');
    sendToAllWindows('voice:realtime:disconnected');
  });

  realtimeService.on('error', (error: any) => {
    console.error('[VoiceIPC] Realtime voice error:', error);
    sendToAllWindows('voice:realtime:error', { error: error?.message || 'Unknown error' });
  });

  // Speech detection events
  realtimeService.on('speech-started', () => {
    sendToAllWindows('voice:realtime:speech-started');
  });

  realtimeService.on('speech-stopped', () => {
    sendToAllWindows('voice:realtime:speech-stopped');
  });

  // Audio response events
  realtimeService.on('audio-chunk', (chunk: { data: ArrayBuffer; timestamp: number; sequence: number }) => {
    // Convert ArrayBuffer to base64 for IPC transfer
    const buffer = Buffer.from(chunk.data);
    const base64Audio = buffer.toString('base64');
    
    sendToAllWindows('voice:realtime:audio-chunk', {
      data: chunk.data,
      timestamp: chunk.timestamp,
      sequence: chunk.sequence,
    });
    
    // Also send as audio-delta format for AgentView compatibility
    sendToAllWindows('voice:realtime:audio-delta', {
      audio: base64Audio,
      responseId: `realtime-${chunk.sequence}`,
    });
  });

  realtimeService.on('audio-complete', () => {
    sendToAllWindows('voice:realtime:audio-complete');
    sendToAllWindows('voice:realtime:audio-done');
  });

  // Transcript events
  realtimeService.on('transcript', (transcript: string) => {
    sendToAllWindows('voice:realtime:transcript', { 
      transcript, 
      isFinal: false, 
      role: 'user' as const 
    });
  });

  realtimeService.on('transcript-final', (transcript: string) => {
    sendToAllWindows('voice:realtime:transcript', { 
      transcript, 
      isFinal: true, 
      role: 'user' as const 
    });
  });

  realtimeService.on('response-transcript', (transcript: string) => {
    sendToAllWindows('voice:realtime:response-transcript', transcript);
    sendToAllWindows('voice:realtime:transcript', { 
      transcript, 
      isFinal: true, 
      role: 'assistant' as const 
    });
  });

  realtimeService.on('response-transcript-delta', (delta: string) => {
    sendToAllWindows('voice:realtime:response-transcript-delta', delta);
  });

  // Function call events
  realtimeService.on('function-call', (call: { name: string; arguments: any; callId: string }) => {
    sendToAllWindows('voice:realtime:function-call', call);
  });

  console.log('[VoiceIPC] Realtime voice event forwarding configured');
}

/**
 * Remove all IPC handlers (for cleanup/testing)
 */
export function removeVoiceIPCHandlers(): void {
  const channels = [
    'voice:stt:transcribe',
    'voice:stt:status',
    'voice:stt:validate-api-key',
    'voice:tts:generate',
    'voice:tts:generate-stream-start',
    'voice:tts:status',
    'voice:tts:get-voices',
    'voice:realtime:connect',
    'voice:realtime:disconnect',
    'voice:realtime:start-conversation',
    'voice:realtime:send-audio',
    'voice:realtime:commit-audio',
    'voice:realtime:clear-audio',
    'voice:realtime:interrupt',
    'voice:realtime:send-text',
    'voice:realtime:submit-function-result',
    'voice:realtime:status',
    'voice:realtime:update-config',
    'voice:status',
  ];

  for (const channel of channels) {
    try {
      ipcMain.removeHandler(channel);
    } catch (e) {
      // Handler may not exist
    }
  }

  handlersRegistered = false;
  console.log('[VoiceIPC] Voice service IPC handlers removed');
}


