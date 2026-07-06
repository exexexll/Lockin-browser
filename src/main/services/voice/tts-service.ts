/**
 * Text-to-Speech (TTS) Service
 * 
 * Unified TTS service supporting multiple providers:
 * - ElevenLabs v3 (Primary - Emotional Expressiveness)
 * - Azure Neural TTS (Alternative - 8 Emotional Styles)
 * - OpenAI TTS (Fallback - Cost-effective)
 * 
 * Features:
 * - Real-time streaming audio generation
 * - Emotional expressiveness (ElevenLabs, Azure)
 * - Multiple voice options per provider
 * - Low-latency audio playback
 * - Error handling and fallback logic
 * - Cost optimization
 */

import * as dotenv from 'dotenv';
import * as path from 'path';
import { app } from 'electron';
import { EventEmitter } from 'events';
import OpenAI from 'openai';

// Load environment variables
const isDev = !app.isPackaged;
if (isDev) {
  dotenv.config({ path: path.join(__dirname, '../../..', '.env') });
} else {
  dotenv.config({ path: path.join(process.resourcesPath, '.env') });
}

const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
const ELEVENLABS_API_KEY = process.env.ELEVENLABS_API_KEY || '';
const AZURE_SPEECH_KEY = process.env.AZURE_SPEECH_KEY || '';
const AZURE_SPEECH_REGION = process.env.AZURE_SPEECH_REGION || '';

// ============= Types =============

export type TTSProvider = 'openai' | 'elevenlabs' | 'azure';

export interface TTSConfig {
  provider: TTSProvider;
  apiKey?: string;
  voice?: string;
  model?: string;
  speed?: number; // 0.25 - 4.0 (1.0 = normal)
  emotion?: TTSEmotion;
  enableEmotionalTags?: boolean; // For ElevenLabs
}

export type TTSEmotion = 
  | 'neutral'
  | 'excited'
  | 'sad'
  | 'empathetic'
  | 'confident'
  | 'cheerful'
  | 'angry'
  | 'friendly'
  | 'unfriendly'
  | 'hopeful'
  | 'terrified'
  | 'whispers'
  | 'confused'
  | 'surprised';

export interface TTSResult {
  audioData: ArrayBuffer;
  format: 'mp3' | 'pcm' | 'opus';
  sampleRate: number;
  duration?: number; // Estimated duration in seconds
  provider: TTSProvider;
}

export interface TTSStreamChunk {
  audioData: ArrayBuffer;
  isFirst: boolean;
  isLast: boolean;
  sequence: number;
}

export interface TTSError {
  code: 'API_ERROR' | 'INVALID_TEXT' | 'RATE_LIMIT' | 'NETWORK_ERROR' | 'QUOTA_EXCEEDED' | 'VOICE_NOT_FOUND' | 'UNKNOWN';
  message: string;
  details?: any;
  provider?: TTSProvider;
}

export interface VoiceOption {
  id: string;
  name: string;
  provider: TTSProvider;
  gender?: 'male' | 'female' | 'neutral';
  language?: string;
  style?: string; // For Azure emotional styles
}

// ============= Constants =============

const DEFAULT_TIMEOUT_MS = 30000; // 30 seconds
const STREAM_CHUNK_SIZE_MS = 100; // 100ms chunks for streaming
const MAX_TEXT_LENGTH = 4096; // Maximum characters per request
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 1000;

// OpenAI TTS Voices
const OPENAI_VOICES: VoiceOption[] = [
  { id: 'alloy', name: 'Alloy', provider: 'openai', gender: 'neutral' },
  { id: 'echo', name: 'Echo', provider: 'openai', gender: 'male' },
  { id: 'fable', name: 'Fable', provider: 'openai', gender: 'male' },
  { id: 'onyx', name: 'Onyx', provider: 'openai', gender: 'male' },
  { id: 'nova', name: 'Nova', provider: 'openai', gender: 'female' },
  { id: 'shimmer', name: 'Shimmer', provider: 'openai', gender: 'female' },
];

// Azure Neural TTS Styles
const AZURE_EMOTIONAL_STYLES: Record<TTSEmotion, string> = {
  neutral: 'general',
  excited: 'excited',
  sad: 'sad',
  empathetic: 'friendly',
  confident: 'general',
  cheerful: 'cheerful',
  angry: 'angry',
  friendly: 'friendly',
  unfriendly: 'unfriendly',
  hopeful: 'hopeful',
  terrified: 'terrified',
  whispers: 'general', // Not directly supported, use general
  confused: 'general', // Not directly supported, use general
  surprised: 'excited', // Closest match
};

// ============= TTS Service =============

export class TTSService extends EventEmitter {
  private openai: OpenAI | null = null;
  private config: TTSConfig;
  private activeGenerations: Map<string, Promise<TTSResult>> = new Map();

  constructor(config: Partial<TTSConfig> = {}) {
    super();

    this.config = {
      provider: config.provider || 'openai',
      apiKey: config.apiKey,
      voice: config.voice || 'nova',
      model: config.model,
      speed: config.speed ?? 1.0,
      emotion: config.emotion || 'neutral',
      enableEmotionalTags: config.enableEmotionalTags ?? true,
    };

    // Initialize OpenAI client if OpenAI is selected or as fallback
    const apiKey = this.getApiKeyForProvider(this.config.provider);
    if (apiKey && (this.config.provider === 'openai' || !this.config.apiKey)) {
      this.openai = new OpenAI({ apiKey });
    }
  }

  /**
   * Update provider and configuration
   */
  updateConfig(config: Partial<TTSConfig>): void {
    this.config = {
      ...this.config,
      ...config,
    };

    // Reinitialize OpenAI if provider changed to OpenAI
    if (this.config.provider === 'openai') {
      const apiKey = this.getApiKeyForProvider('openai');
      if (apiKey) {
        this.openai = new OpenAI({ apiKey });
      }
    }
  }

  /**
   * Generate speech from text (non-streaming, complete audio)
   */
  async generateSpeech(text: string, options: Partial<TTSConfig> = {}): Promise<TTSResult> {
    const requestId = `tts-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const mergedConfig = { ...this.config, ...options };

    // Validate text
    if (!text || text.trim().length === 0) {
      throw {
        code: 'INVALID_TEXT',
        message: 'Text cannot be empty',
      } as TTSError;
    }

    if (text.length > MAX_TEXT_LENGTH) {
      throw {
        code: 'INVALID_TEXT',
        message: `Text exceeds maximum length of ${MAX_TEXT_LENGTH} characters`,
        details: { length: text.length, maxLength: MAX_TEXT_LENGTH },
      } as TTSError;
    }

    this.emit('generation-start', { requestId, provider: mergedConfig.provider });

    try {
      let result: TTSResult;

      switch (mergedConfig.provider) {
        case 'elevenlabs':
          result = await this.generateElevenLabs(text, mergedConfig, requestId);
          break;
        case 'azure':
          result = await this.generateAzure(text, mergedConfig, requestId);
          break;
        case 'openai':
        default:
          result = await this.generateOpenAI(text, mergedConfig, requestId);
          break;
      }

      this.emit('generation-complete', { requestId, result });
      return result;
    } catch (error: any) {
      const ttsError = this.parseError(error, mergedConfig.provider);
      this.emit('generation-error', { requestId, error: ttsError });

      // Fallback to OpenAI if other provider fails
      if (mergedConfig.provider !== 'openai' && this.openai) {
        console.warn(`[TTSService] ${mergedConfig.provider} failed, falling back to OpenAI`);
        try {
          const fallbackResult = await this.generateOpenAI(text, { ...mergedConfig, provider: 'openai' }, requestId);
          this.emit('generation-complete', { requestId, result: fallbackResult });
          return fallbackResult;
        } catch (fallbackError: any) {
          // Fallback also failed
          throw ttsError;
        }
      }

      throw ttsError;
    }
  }

  /**
   * Generate speech with streaming (real-time audio chunks)
   */
  async *generateSpeechStream(
    text: string,
    options: Partial<TTSConfig> = {}
  ): AsyncGenerator<TTSStreamChunk, void, unknown> {
    const requestId = `tts-stream-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const mergedConfig = { ...this.config, ...options };

    // Validate text
    if (!text || text.trim().length === 0) {
      throw {
        code: 'INVALID_TEXT',
        message: 'Text cannot be empty',
      } as TTSError;
    }

    this.emit('stream-start', { requestId, provider: mergedConfig.provider });

    try {
      let chunkGenerator: AsyncGenerator<TTSStreamChunk, void, unknown>;

      switch (mergedConfig.provider) {
        case 'elevenlabs':
          chunkGenerator = this.generateElevenLabsStream(text, mergedConfig, requestId);
          break;
        case 'azure':
          chunkGenerator = this.generateAzureStream(text, mergedConfig, requestId);
          break;
        case 'openai':
        default:
          chunkGenerator = this.generateOpenAIStream(text, mergedConfig, requestId);
          break;
      }

      let sequence = 0;
      for await (const chunk of chunkGenerator) {
        yield {
          ...chunk,
          sequence: sequence++,
        };
      }

      this.emit('stream-complete', { requestId });
    } catch (error: any) {
      const ttsError = this.parseError(error, mergedConfig.provider);
      this.emit('stream-error', { requestId, error: ttsError });
      throw ttsError;
    }
  }

  // ============= Provider Implementations =============

  /**
   * Generate speech using OpenAI TTS
   */
  private async generateOpenAI(
    text: string,
    config: TTSConfig,
    requestId: string
  ): Promise<TTSResult> {
    if (!this.openai) {
      throw {
        code: 'API_ERROR',
        message: 'OpenAI API key not set',
        provider: 'openai',
      } as TTSError;
    }

    const voice = config.voice || 'nova';
    const model = config.model || 'tts-1'; // 'tts-1' (standard) or 'tts-1-hd' (higher quality)

    try {
      const response = await Promise.race([
        this.openai.audio.speech.create({
          model: model as 'tts-1' | 'tts-1-hd',
          voice: voice as 'alloy' | 'echo' | 'fable' | 'onyx' | 'nova' | 'shimmer',
          input: text,
          speed: config.speed || 1.0,
          response_format: 'mp3', // 'mp3', 'opus', 'aac', 'flac', 'pcm'
        }),
        this.createTimeoutPromise(DEFAULT_TIMEOUT_MS),
      ]);

      const arrayBuffer = await response.arrayBuffer();

      return {
        audioData: arrayBuffer,
        format: 'mp3',
        sampleRate: 24000, // OpenAI TTS uses 24kHz
        provider: 'openai',
      };
    } catch (error: any) {
      throw this.parseError(error, 'openai');
    }
  }

  /**
   * Generate speech using OpenAI TTS with streaming
   */
  private async *generateOpenAIStream(
    text: string,
    config: TTSConfig,
    requestId: string
  ): AsyncGenerator<TTSStreamChunk, void, unknown> {
    if (!this.openai) {
      throw {
        code: 'API_ERROR',
        message: 'OpenAI API key not set',
        provider: 'openai',
      } as TTSError;
    }

    const voice = config.voice || 'nova';
    const model = config.model || 'tts-1';

    try {
      const response = await Promise.race([
        this.openai.audio.speech.create({
          model: model as 'tts-1' | 'tts-1-hd',
          voice: voice as 'alloy' | 'echo' | 'fable' | 'onyx' | 'nova' | 'shimmer',
          input: text,
          speed: config.speed || 1.0,
          response_format: 'mp3', // Use mp3 - more compatible, can be played in single chunk
        }),
        this.createTimeoutPromise(DEFAULT_TIMEOUT_MS),
      ]);

      // OpenAI TTS doesn't support true streaming - it returns the complete audio file
      // We send the COMPLETE audio as a SINGLE chunk to avoid decoding issues
      // Chunking compressed audio at arbitrary byte boundaries produces invalid audio data!
      const arrayBuffer = await response.arrayBuffer();
      
      console.log('[TTSService] OpenAI TTS generated audio, size:', arrayBuffer.byteLength, 'bytes');

      // Send as single chunk - this ensures the renderer gets valid audio data
      yield {
        audioData: arrayBuffer,
        isFirst: true,
        isLast: true,
        sequence: 0,
      };
    } catch (error: any) {
      console.error('[TTSService] OpenAI TTS stream error:', error);
      throw this.parseError(error, 'openai');
    }
  }

  /**
   * Generate speech using ElevenLabs TTS (with emotional tags)
   */
  private async generateElevenLabs(
    text: string,
    config: TTSConfig,
    requestId: string
  ): Promise<TTSResult> {
    const apiKey = this.getApiKeyForProvider('elevenlabs');
    if (!apiKey) {
      throw {
        code: 'API_ERROR',
        message: 'ElevenLabs API key not set',
        provider: 'elevenlabs',
      } as TTSError;
    }

    const voiceId = config.voice || '21m00Tcm4TlvDq8ikWAM'; // Default: Rachel (multilingual)
    const modelId = config.model || 'eleven_multilingual_v2'; // 'eleven_multilingual_v2' or 'eleven_turbo_v2_5'

    // Process emotional tags if enabled
    let processedText = text;
    if (config.enableEmotionalTags && config.emotion && config.emotion !== 'neutral') {
      processedText = this.injectEmotionalTag(text, config.emotion);
    }

    try {
      const response = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?optimize_streaming_latency=3`, // Latency optimization (0-4, 3 = balanced)
        {
          method: 'POST',
          headers: {
            'Accept': 'audio/mpeg',
            'Content-Type': 'application/json',
            'xi-api-key': apiKey,
          },
          body: JSON.stringify({
            text: processedText,
            model_id: modelId,
            voice_settings: {
              stability: 0.5,
              similarity_boost: 0.75,
              style: 0.0, // Style exaggeration (0-1)
              use_speaker_boost: true,
            },
          }),
        }
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw {
          status: response.status,
          message: errorData.detail?.message || errorData.message || `HTTP ${response.status}`,
          data: errorData,
        };
      }

      const arrayBuffer = await response.arrayBuffer();

      return {
        audioData: arrayBuffer,
        format: 'mp3',
        sampleRate: 44100, // ElevenLabs uses 44.1kHz
        provider: 'elevenlabs',
      };
    } catch (error: any) {
      throw this.parseError(error, 'elevenlabs');
    }
  }

  /**
   * Generate speech using ElevenLabs TTS with streaming
   */
  private async *generateElevenLabsStream(
    text: string,
    config: TTSConfig,
    requestId: string
  ): AsyncGenerator<TTSStreamChunk, void, unknown> {
    const apiKey = this.getApiKeyForProvider('elevenlabs');
    if (!apiKey) {
      throw {
        code: 'API_ERROR',
        message: 'ElevenLabs API key not set',
        provider: 'elevenlabs',
      } as TTSError;
    }

    const voiceId = config.voice || '21m00Tcm4TlvDq8ikWAM';
    const modelId = config.model || 'eleven_turbo_v2_5'; // Use turbo model for streaming (lower latency)

    // Process emotional tags
    let processedText = text;
    if (config.enableEmotionalTags && config.emotion && config.emotion !== 'neutral') {
      processedText = this.injectEmotionalTag(text, config.emotion);
    }

    try {
      const response = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/stream?optimize_streaming_latency=4`, // Maximum latency optimization for streaming
        {
          method: 'POST',
          headers: {
            'Accept': 'audio/mpeg',
            'Content-Type': 'application/json',
            'xi-api-key': apiKey,
          },
          body: JSON.stringify({
            text: processedText,
            model_id: modelId,
            voice_settings: {
              stability: 0.5,
              similarity_boost: 0.75,
              style: 0.0,
              use_speaker_boost: true,
            },
          }),
        }
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw {
          status: response.status,
          message: errorData.detail?.message || errorData.message || `HTTP ${response.status}`,
          data: errorData,
        };
      }

      if (!response.body) {
        throw { code: 'API_ERROR', message: 'No response body', provider: 'elevenlabs' } as TTSError;
      }

      // ElevenLabs returns MP3 - we need to accumulate the COMPLETE audio
      // Chunking MP3 at arbitrary byte boundaries produces invalid audio data!
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
        }
        
        // Combine all chunks into single buffer
        const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
        const buffer = new Uint8Array(totalLength);
        let offset = 0;
        for (const chunk of chunks) {
          buffer.set(chunk, offset);
          offset += chunk.length;
        }
        
        console.log('[TTSService] ElevenLabs TTS generated audio, size:', buffer.length, 'bytes');
        
        // Send as single chunk to ensure valid audio data
        yield {
          audioData: buffer.buffer,
          isFirst: true,
          isLast: true,
          sequence: 0,
        };
      } finally {
        reader.releaseLock();
      }
    } catch (error: any) {
      throw this.parseError(error, 'elevenlabs');
    }
  }

  /**
   * Generate speech using Azure Neural TTS (with emotional styles)
   */
  private async generateAzure(
    text: string,
    config: TTSConfig,
    requestId: string
  ): Promise<TTSResult> {
    const apiKey = this.getApiKeyForProvider('azure');
    const region = AZURE_SPEECH_REGION;

    if (!apiKey || !region) {
      throw {
        code: 'API_ERROR',
        message: 'Azure Speech API key or region not set',
        provider: 'azure',
      } as TTSError;
    }

    const voice = config.voice || 'en-US-JennyNeural'; // Default: Jenny (female, English)
    const style = AZURE_EMOTIONAL_STYLES[config.emotion || 'neutral'];

    // Build SSML with emotional style
    const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US">
      <voice name="${voice}">
        <mstts:express-as style="${style}">
          ${this.escapeXml(text)}
        </mstts:express-as>
      </voice>
    </speak>`;

    try {
      // Get access token
      const tokenResponse = await fetch(
        `https://${region}.api.cognitive.microsoft.com/sts/v1.0/issueToken`,
        {
          method: 'POST',
          headers: {
            'Ocp-Apim-Subscription-Key': apiKey,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        }
      );

      if (!tokenResponse.ok) {
        throw {
          status: tokenResponse.status,
          message: `Failed to get Azure token: ${tokenResponse.statusText}`,
        };
      }

      const accessToken = await tokenResponse.text();

      // Generate speech
      const speechResponse = await fetch(
        `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/ssml+xml',
            'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3', // High quality, mono
          },
          body: ssml,
        }
      );

      if (!speechResponse.ok) {
        const errorText = await speechResponse.text();
        throw {
          status: speechResponse.status,
          message: `Azure TTS failed: ${errorText}`,
        };
      }

      const arrayBuffer = await speechResponse.arrayBuffer();

      return {
        audioData: arrayBuffer,
        format: 'mp3',
        sampleRate: 24000, // Azure uses 24kHz for this format
        provider: 'azure',
      };
    } catch (error: any) {
      throw this.parseError(error, 'azure');
    }
  }

  /**
   * Generate speech using Azure Neural TTS with streaming
   */
  private async *generateAzureStream(
    text: string,
    config: TTSConfig,
    requestId: string
  ): AsyncGenerator<TTSStreamChunk, void, unknown> {
    const apiKey = this.getApiKeyForProvider('azure');
    const region = AZURE_SPEECH_REGION;

    if (!apiKey || !region) {
      throw {
        code: 'API_ERROR',
        message: 'Azure Speech API key or region not set',
        provider: 'azure',
      } as TTSError;
    }

    const voice = config.voice || 'en-US-JennyNeural';
    const style = AZURE_EMOTIONAL_STYLES[config.emotion || 'neutral'];

    const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US">
      <voice name="${voice}">
        <mstts:express-as style="${style}">
          ${this.escapeXml(text)}
        </mstts:express-as>
      </voice>
    </speak>`;

    try {
      // Get access token
      const tokenResponse = await fetch(
        `https://${region}.api.cognitive.microsoft.com/sts/v1.0/issueToken`,
        {
          method: 'POST',
          headers: {
            'Ocp-Apim-Subscription-Key': apiKey,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        }
      );

      if (!tokenResponse.ok) {
        throw {
          status: tokenResponse.status,
          message: `Failed to get Azure token: ${tokenResponse.statusText}`,
        };
      }

      const accessToken = await tokenResponse.text();

      // Generate speech with streaming
      const speechResponse = await fetch(
        `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/ssml+xml',
            'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
          },
          body: ssml,
        }
      );

      if (!speechResponse.ok) {
        const errorText = await speechResponse.text();
        throw {
          status: speechResponse.status,
          message: `Azure TTS failed: ${errorText}`,
        };
      }

      if (!speechResponse.body) {
        throw { code: 'API_ERROR', message: 'No response body', provider: 'azure' } as TTSError;
      }

      // Azure returns MP3 - accumulate COMPLETE audio to avoid decoding issues
      const reader = speechResponse.body.getReader();
      const chunks: Uint8Array[] = [];

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
        }
        
        // Combine all chunks into single buffer
        const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
        const buffer = new Uint8Array(totalLength);
        let offset = 0;
        for (const chunk of chunks) {
          buffer.set(chunk, offset);
          offset += chunk.length;
        }

        console.log('[TTSService] Azure TTS generated audio, size:', buffer.length, 'bytes');

        // Send as single chunk for valid audio data
        yield {
          audioData: buffer.buffer,
          isFirst: true,
          isLast: true,
          sequence: 0,
        };
      } finally {
        reader.releaseLock();
      }
    } catch (error: any) {
      throw this.parseError(error, 'azure');
    }
  }

  // ============= Helper Methods =============

  /**
   * Inject emotional tag into text (ElevenLabs format)
   */
  private injectEmotionalTag(text: string, emotion: TTSEmotion): string {
    const tagMap: Record<TTSEmotion, string> = {
      neutral: '',
      excited: '[excited]',
      sad: '[sad]',
      empathetic: '[empathetic]',
      confident: '[confident]',
      cheerful: '[cheerful]',
      angry: '[angry]',
      friendly: '[friendly]',
      unfriendly: '[unfriendly]',
      hopeful: '[hopeful]',
      terrified: '[terrified]',
      whispers: '[whispers]',
      confused: '[confused]',
      surprised: '[surprised]',
    };

    const tag = tagMap[emotion];
    if (!tag) return text;

    // Insert tag at the beginning or after first sentence for better effect
    const firstSentenceEnd = text.search(/[.!?]\s/);
    if (firstSentenceEnd > 0) {
      return text.slice(0, firstSentenceEnd + 1) + ` ${tag} ` + text.slice(firstSentenceEnd + 1);
    }

    return `${tag} ${text}`;
  }

  /**
   * Escape XML for SSML (Azure)
   */
  private escapeXml(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  /**
   * Get API key for provider
   */
  private getApiKeyForProvider(provider: TTSProvider): string {
    if (this.config.apiKey) {
      return this.config.apiKey;
    }

    switch (provider) {
      case 'openai':
        return OPENAI_API_KEY;
      case 'elevenlabs':
        return ELEVENLABS_API_KEY;
      case 'azure':
        return AZURE_SPEECH_KEY;
      default:
        return '';
    }
  }

  /**
   * Parse error from API response
   */
  private parseError(error: any, provider: TTSProvider): TTSError {
    if (error.code) {
      return error as TTSError;
    }

    if (error.status === 429) {
      return {
        code: 'RATE_LIMIT',
        message: 'Rate limit exceeded. Please try again later.',
        details: error,
        provider,
      };
    }

    if (error.status === 401 || error.status === 403) {
      return {
        code: 'API_ERROR',
        message: 'Invalid API key or authentication failed',
        details: error,
        provider,
      };
    }

    if (error.status === 402 || error.message?.includes('quota')) {
      return {
        code: 'QUOTA_EXCEEDED',
        message: 'API quota exceeded. Please check your subscription.',
        details: error,
        provider,
      };
    }

    if (error.message?.includes('network') || error.message?.includes('timeout') || error.message?.includes('ECONNREFUSED')) {
      return {
        code: 'NETWORK_ERROR',
        message: 'Network error. Please check your connection.',
        details: error,
        provider,
      };
    }

    if (error.status >= 500) {
      return {
        code: 'API_ERROR',
        message: `${provider} API error. Please try again later.`,
        details: error,
        provider,
      };
    }

    return {
      code: 'UNKNOWN',
      message: error.message || 'Unknown error occurred',
      details: error,
      provider,
    };
  }

  /**
   * Create timeout promise
   */
  private createTimeoutPromise(ms: number): Promise<never> {
    return new Promise((_, reject) => {
      setTimeout(() => reject(new Error('TTS generation timeout')), ms);
    });
  }

  /**
   * Sleep utility
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Get available voices for provider
   */
  getAvailableVoices(provider?: TTSProvider): VoiceOption[] {
    const targetProvider = provider || this.config.provider;

    switch (targetProvider) {
      case 'openai':
        return OPENAI_VOICES;
      case 'elevenlabs':
        // ElevenLabs voices are fetched from API, return common ones
        return [
          { id: '21m00Tcm4TlvDq8ikWAM', name: 'Rachel (Multilingual)', provider: 'elevenlabs', gender: 'female' },
          { id: 'pNInz6obpgDQGcFmaJgB', name: 'Adam (Multilingual)', provider: 'elevenlabs', gender: 'male' },
          { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Bella (Multilingual)', provider: 'elevenlabs', gender: 'female' },
          { id: 'ErXwobaYiN019PkySvjV', name: 'Antoni (Multilingual)', provider: 'elevenlabs', gender: 'male' },
          { id: 'MF3mGyEYCl7XYWbV9V6O', name: 'Elli (Multilingual)', provider: 'elevenlabs', gender: 'female' },
        ];
      case 'azure':
        // Common Azure Neural TTS voices
        return [
          { id: 'en-US-JennyNeural', name: 'Jenny (US English)', provider: 'azure', gender: 'female', language: 'en-US' },
          { id: 'en-US-GuyNeural', name: 'Guy (US English)', provider: 'azure', gender: 'male', language: 'en-US' },
          { id: 'en-US-AriaNeural', name: 'Aria (US English)', provider: 'azure', gender: 'female', language: 'en-US' },
          { id: 'en-US-DavisNeural', name: 'Davis (US English)', provider: 'azure', gender: 'male', language: 'en-US' },
        ];
      default:
        return [];
    }
  }

  /**
   * Get service status
   */
  getStatus(): {
    provider: TTSProvider;
    hasApiKey: boolean;
    activeGenerations: number;
  } {
    return {
      provider: this.config.provider,
      hasApiKey: !!this.getApiKeyForProvider(this.config.provider),
      activeGenerations: this.activeGenerations.size,
    };
  }
}

// ============= Singleton Instance =============

let ttsService: TTSService | null = null;

export function initTTSService(config: Partial<TTSConfig> = {}): TTSService {
  if (!ttsService) {
    ttsService = new TTSService(config);
  }
  return ttsService;
}

export function getTTSService(): TTSService | null {
  return ttsService;
}


