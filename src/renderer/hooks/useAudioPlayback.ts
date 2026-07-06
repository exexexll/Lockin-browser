/**
 * Audio Playback Hook for TTS and Realtime Voice
 * 
 * Comprehensive audio playback system supporting:
 * - OpenAI TTS streaming (MP3 chunks)
 * - OpenAI Realtime API (PCM16 chunks)
 * - Web Audio API for low-latency playback
 * - Audio queue management with seamless transitions
 * - Error recovery and graceful degradation
 * 
 * Features:
 * - Real-time streaming audio playback
 * - Chunk buffering and queue management
 * - PCM16 and MP3 format support
 * - Interrupt/cancel playback
 * - Volume control
 * - Audio context state management
 * - Memory-efficient buffer handling
 * - Cross-browser compatibility
 * 
 * @module useAudioPlayback
 */

import { useRef, useState, useCallback, useEffect } from 'react';

// ============= Types =============

export interface AudioPlaybackConfig {
  /** Sample rate for PCM16 audio (default: 24000 for OpenAI) */
  sampleRate: number;
  /** Number of audio channels (default: 1 for mono) */
  channels: number;
  /** Buffer size in samples for scheduling (default: 4096) */
  bufferSize: number;
  /** Maximum queue size in chunks (default: 50) */
  maxQueueSize: number;
  /** Latency hint for AudioContext ('interactive' | 'balanced' | 'playback') */
  latencyHint: AudioContextLatencyCategory;
  /** Enable debug logging */
  debug: boolean;
  /** Volume (0-1) */
  volume: number;
}

export type AudioFormat = 'mp3' | 'pcm16' | 'opus' | 'wav';

export interface AudioChunk {
  /** Audio data as ArrayBuffer */
  data: ArrayBuffer;
  /** Audio format */
  format: AudioFormat;
  /** Sequence number for ordering */
  sequence: number;
  /** Whether this is the first chunk */
  isFirst: boolean;
  /** Whether this is the last chunk */
  isLast: boolean;
  /** Timestamp when chunk was received */
  timestamp: number;
}

export interface AudioPlaybackState {
  /** Whether audio is currently playing */
  isPlaying: boolean;
  /** Whether audio context is ready */
  isReady: boolean;
  /** Whether currently buffering */
  isBuffering: boolean;
  /** Current volume (0-1) */
  volume: number;
  /** Number of chunks in queue */
  queueLength: number;
  /** Current playback position in seconds */
  currentTime: number;
  /** Total buffered duration in seconds */
  bufferedDuration: number;
  /** Any error that occurred */
  error: string | null;
}

export interface AudioPlaybackControls {
  /** Play queued audio */
  play: () => Promise<void>;
  /** Pause playback */
  pause: () => void;
  /** Stop playback and clear queue */
  stop: () => void;
  /** Add audio chunk to queue */
  addChunk: (chunk: AudioChunk) => void;
  /** Set volume (0-1) */
  setVolume: (volume: number) => void;
  /** Interrupt current playback (for user interruption) */
  interrupt: () => void;
  /** Clear all queued chunks */
  clearQueue: () => void;
  /** Play a complete audio buffer (non-streaming) */
  playBuffer: (buffer: ArrayBuffer, format: AudioFormat) => Promise<void>;
  /** Get raw audio context (for advanced use) */
  getAudioContext: () => AudioContext | null;
}

export type UseAudioPlaybackReturn = AudioPlaybackState & AudioPlaybackControls;

// ============= Constants =============

const DEFAULT_CONFIG: AudioPlaybackConfig = {
  sampleRate: 24000, // OpenAI Realtime API default
  channels: 1, // Mono
  bufferSize: 4096,
  maxQueueSize: 50,
  latencyHint: 'interactive',
  debug: false,
  volume: 1.0,
};

// Schedule ahead time in seconds for gapless playback
const SCHEDULE_AHEAD_TIME = 0.1;
// Minimum buffer before starting playback (in chunks)
const MIN_BUFFER_CHUNKS = 2;

// ============= Utility Functions =============

/**
 * Convert PCM16 (Int16Array) to Float32Array for Web Audio API
 */
function pcm16ToFloat32(pcm16: Int16Array): Float32Array {
  const float32 = new Float32Array(pcm16.length);
  for (let i = 0; i < pcm16.length; i++) {
    // Convert Int16 (-32768 to 32767) to Float32 (-1.0 to 1.0)
    float32[i] = pcm16[i] / 32768;
  }
  return float32;
}

/**
 * Convert Base64 string to ArrayBuffer
 */
function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Create AudioBuffer from PCM16 data
 */
function createAudioBufferFromPCM16(
  audioContext: AudioContext,
  pcm16Data: ArrayBuffer,
  sampleRate: number,
  channels: number
): AudioBuffer {
  const int16Array = new Int16Array(pcm16Data);
  const float32Array = pcm16ToFloat32(int16Array);
  
  const samplesPerChannel = Math.floor(float32Array.length / channels);
  const audioBuffer = audioContext.createBuffer(channels, samplesPerChannel, sampleRate);
  
  if (channels === 1) {
    // Mono
    audioBuffer.getChannelData(0).set(float32Array);
  } else {
    // Stereo or more - deinterleave
    for (let channel = 0; channel < channels; channel++) {
      const channelData = audioBuffer.getChannelData(channel);
      for (let i = 0; i < samplesPerChannel; i++) {
        channelData[i] = float32Array[i * channels + channel];
      }
    }
  }
  
  return audioBuffer;
}

// ============= Hook Implementation =============

export function useAudioPlayback(config: Partial<AudioPlaybackConfig> = {}): UseAudioPlaybackReturn {
  const mergedConfig = { ...DEFAULT_CONFIG, ...config };
  
  // State
  const [isPlaying, setIsPlaying] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [volume, setVolumeState] = useState(mergedConfig.volume);
  const [queueLength, setQueueLength] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [bufferedDuration, setBufferedDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  
  // Refs
  const audioContextRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const chunkQueueRef = useRef<AudioChunk[]>([]);
  const scheduledSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const nextScheduleTimeRef = useRef<number>(0);
  const isProcessingRef = useRef<boolean>(false);
  const animationFrameRef = useRef<number | null>(null);
  const streamingCompleteRef = useRef<boolean>(false);
  
  // Debug logging
  const log = useCallback((...args: any[]) => {
    if (mergedConfig.debug) {
      console.log('[AudioPlayback]', ...args);
    }
  }, [mergedConfig.debug]);
  
  // Initialize AudioContext
  const initAudioContext = useCallback(async () => {
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      return audioContextRef.current;
    }
    
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      audioContextRef.current = new AudioContextClass({
        sampleRate: mergedConfig.sampleRate,
        latencyHint: mergedConfig.latencyHint,
      });
      
      // Create gain node for volume control
      gainNodeRef.current = audioContextRef.current.createGain();
      gainNodeRef.current.gain.value = volume;
      gainNodeRef.current.connect(audioContextRef.current.destination);
      
      // Resume context if suspended (browser autoplay policy)
      if (audioContextRef.current.state === 'suspended') {
        await audioContextRef.current.resume();
      }
      
      setIsReady(true);
      log('AudioContext initialized, sample rate:', audioContextRef.current.sampleRate);
      
      return audioContextRef.current;
    } catch (err: any) {
      const errorMsg = `Failed to initialize AudioContext: ${err.message}`;
      setError(errorMsg);
      console.error('[AudioPlayback]', errorMsg);
      return null;
    }
  }, [mergedConfig.sampleRate, mergedConfig.latencyHint, volume, log]);
  
  // Decode audio chunk based on format
  const decodeAudioChunk = useCallback(async (
    audioContext: AudioContext,
    chunk: AudioChunk
  ): Promise<AudioBuffer | null> => {
    try {
      switch (chunk.format) {
        case 'pcm16':
          // Direct PCM16 to AudioBuffer conversion
          return createAudioBufferFromPCM16(
            audioContext,
            chunk.data,
            mergedConfig.sampleRate,
            mergedConfig.channels
          );
          
        case 'mp3':
        case 'opus':
        case 'wav':
          // Use Web Audio API decodeAudioData for compressed formats
          const audioBuffer = await audioContext.decodeAudioData(chunk.data.slice(0));
          return audioBuffer;
          
        default:
          throw new Error(`Unsupported audio format: ${chunk.format}`);
      }
    } catch (err: any) {
      log('Failed to decode audio chunk:', err.message);
      return null;
    }
  }, [mergedConfig.sampleRate, mergedConfig.channels, log]);
  
  // Schedule audio buffer for playback
  const scheduleBuffer = useCallback((audioBuffer: AudioBuffer) => {
    const audioContext = audioContextRef.current;
    const gainNode = gainNodeRef.current;
    
    if (!audioContext || !gainNode) return;
    
    const source = audioContext.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(gainNode);
    
    // Calculate when to start this buffer
    const currentTime = audioContext.currentTime;
    const startTime = Math.max(currentTime, nextScheduleTimeRef.current);
    
    source.start(startTime);
    
    // Update next schedule time
    nextScheduleTimeRef.current = startTime + audioBuffer.duration;
    
    // Track source for cleanup
    scheduledSourcesRef.current.push(source);
    
    // Remove source from tracking when finished
    source.onended = () => {
      const index = scheduledSourcesRef.current.indexOf(source);
      if (index > -1) {
        scheduledSourcesRef.current.splice(index, 1);
      }
      
      // Check if all audio finished
      if (scheduledSourcesRef.current.length === 0 && 
          chunkQueueRef.current.length === 0 &&
          streamingCompleteRef.current) {
        setIsPlaying(false);
        setCurrentTime(0);
        streamingCompleteRef.current = false;
      }
    };
    
    log('Scheduled buffer:', audioBuffer.duration.toFixed(3), 's at', startTime.toFixed(3));
  }, [log]);
  
  // Process chunk queue
  const processQueue = useCallback(async () => {
    if (isProcessingRef.current) return;
    if (chunkQueueRef.current.length === 0) return;
    
    const audioContext = audioContextRef.current;
    if (!audioContext) return;
    
    isProcessingRef.current = true;
    
    try {
      while (chunkQueueRef.current.length > 0) {
        const chunk = chunkQueueRef.current.shift()!;
        setQueueLength(chunkQueueRef.current.length);
        
        const audioBuffer = await decodeAudioChunk(audioContext, chunk);
        if (audioBuffer) {
          scheduleBuffer(audioBuffer);
          setBufferedDuration(prev => prev + audioBuffer.duration);
        }
        
        // Mark streaming complete if this was the last chunk
        if (chunk.isLast) {
          streamingCompleteRef.current = true;
        }
      }
    } finally {
      isProcessingRef.current = false;
    }
  }, [decodeAudioChunk, scheduleBuffer]);
  
  // Update current time display
  const updateTimeDisplay = useCallback(() => {
    const audioContext = audioContextRef.current;
    if (!audioContext || !isPlaying) return;
    
    // Calculate approximate current time based on scheduled buffers
    const currentContextTime = audioContext.currentTime;
    // This is a simplified calculation
    setCurrentTime(currentContextTime);
    
    animationFrameRef.current = requestAnimationFrame(updateTimeDisplay);
  }, [isPlaying]);
  
  // Start time display updates when playing
  useEffect(() => {
    if (isPlaying) {
      animationFrameRef.current = requestAnimationFrame(updateTimeDisplay);
    } else if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    
    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [isPlaying, updateTimeDisplay]);
  
  // Auto-process queue when chunks are added
  useEffect(() => {
    if (isPlaying && queueLength > 0) {
      processQueue();
    }
  }, [isPlaying, queueLength, processQueue]);
  
  // Cleanup on unmount
  useEffect(() => {
    return () => {
      // Stop all scheduled sources
      scheduledSourcesRef.current.forEach(source => {
        try {
          source.stop();
        } catch {
          // Ignore errors if already stopped
        }
      });
      scheduledSourcesRef.current = [];
      
      // Close audio context
      if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
        audioContextRef.current.close();
      }
      
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, []);
  
  // ============= Public Controls =============
  
  const play = useCallback(async () => {
    setError(null);
    
    const audioContext = await initAudioContext();
    if (!audioContext) return;
    
    // Resume if suspended
    if (audioContext.state === 'suspended') {
      await audioContext.resume();
    }
    
    // Initialize schedule time
    nextScheduleTimeRef.current = audioContext.currentTime + SCHEDULE_AHEAD_TIME;
    
    setIsPlaying(true);
    
    // Start processing queue
    if (chunkQueueRef.current.length >= MIN_BUFFER_CHUNKS) {
      setIsBuffering(false);
      processQueue();
    } else {
      setIsBuffering(true);
    }
    
    log('Playback started');
  }, [initAudioContext, processQueue, log]);
  
  const pause = useCallback(() => {
    const audioContext = audioContextRef.current;
    if (audioContext && audioContext.state === 'running') {
      audioContext.suspend();
    }
    setIsPlaying(false);
    log('Playback paused');
  }, [log]);
  
  const stop = useCallback(() => {
    // Stop all scheduled sources
    scheduledSourcesRef.current.forEach(source => {
      try {
        source.stop();
      } catch {
        // Ignore
      }
    });
    scheduledSourcesRef.current = [];
    
    // Clear queue
    chunkQueueRef.current = [];
    setQueueLength(0);
    
    // Reset state
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
    setBufferedDuration(0);
    streamingCompleteRef.current = false;
    nextScheduleTimeRef.current = 0;
    
    log('Playback stopped');
  }, [log]);
  
  const addChunk = useCallback((chunk: AudioChunk) => {
    // Validate chunk
    if (!chunk.data || chunk.data.byteLength === 0) {
      log('Skipping empty chunk');
      return;
    }
    
    // Enforce max queue size
    if (chunkQueueRef.current.length >= mergedConfig.maxQueueSize) {
      log('Queue full, dropping oldest chunk');
      chunkQueueRef.current.shift();
    }
    
    // Add to queue in order
    const insertIndex = chunkQueueRef.current.findIndex(c => c.sequence > chunk.sequence);
    if (insertIndex === -1) {
      chunkQueueRef.current.push(chunk);
    } else {
      chunkQueueRef.current.splice(insertIndex, 0, chunk);
    }
    
    setQueueLength(chunkQueueRef.current.length);
    
    // Start processing if playing and we have enough buffer
    if (isPlaying && chunkQueueRef.current.length >= MIN_BUFFER_CHUNKS) {
      setIsBuffering(false);
      processQueue();
    }
    
    log('Added chunk:', chunk.sequence, 'queue length:', chunkQueueRef.current.length);
  }, [isPlaying, mergedConfig.maxQueueSize, processQueue, log]);
  
  const setVolume = useCallback((newVolume: number) => {
    const clampedVolume = Math.max(0, Math.min(1, newVolume));
    setVolumeState(clampedVolume);
    
    if (gainNodeRef.current) {
      // Smooth volume transition to avoid clicks
      const audioContext = audioContextRef.current;
      if (audioContext) {
        gainNodeRef.current.gain.setTargetAtTime(
          clampedVolume,
          audioContext.currentTime,
          0.015 // Time constant for smooth transition
        );
      }
    }
    
    log('Volume set to:', clampedVolume);
  }, [log]);
  
  const interrupt = useCallback(() => {
    // For user interruption - stop immediately
    stop();
    log('Playback interrupted');
  }, [stop, log]);
  
  const clearQueue = useCallback(() => {
    chunkQueueRef.current = [];
    setQueueLength(0);
    log('Queue cleared');
  }, [log]);
  
  const playBuffer = useCallback(async (buffer: ArrayBuffer, format: AudioFormat) => {
    setError(null);
    
    const audioContext = await initAudioContext();
    if (!audioContext) return;
    
    if (audioContext.state === 'suspended') {
      await audioContext.resume();
    }
    
    try {
      let audioBuffer: AudioBuffer;
      
      if (format === 'pcm16') {
        audioBuffer = createAudioBufferFromPCM16(
          audioContext,
          buffer,
          mergedConfig.sampleRate,
          mergedConfig.channels
        );
      } else {
        audioBuffer = await audioContext.decodeAudioData(buffer.slice(0));
      }
      
      // Play immediately
      setIsPlaying(true);
      nextScheduleTimeRef.current = audioContext.currentTime;
      scheduleBuffer(audioBuffer);
      setBufferedDuration(audioBuffer.duration);
      streamingCompleteRef.current = true;
      
      log('Playing buffer:', audioBuffer.duration.toFixed(3), 's');
    } catch (err: any) {
      const errorMsg = `Failed to play buffer: ${err.message}`;
      setError(errorMsg);
      console.error('[AudioPlayback]', errorMsg);
    }
  }, [initAudioContext, mergedConfig.sampleRate, mergedConfig.channels, scheduleBuffer, log]);
  
  const getAudioContext = useCallback(() => {
    return audioContextRef.current;
  }, []);
  
  return {
    // State
    isPlaying,
    isReady,
    isBuffering,
    volume,
    queueLength,
    currentTime,
    bufferedDuration,
    error,
    // Controls
    play,
    pause,
    stop,
    addChunk,
    setVolume,
    interrupt,
    clearQueue,
    playBuffer,
    getAudioContext,
  };
}

// Types are exported inline above

