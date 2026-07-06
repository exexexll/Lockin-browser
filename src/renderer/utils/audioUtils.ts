/**
 * Audio Utilities for Format Conversion
 * 
 * Minimal audio conversion utilities for:
 * - WebM/Opus to PCM16 conversion (for OpenAI Realtime API)
 * - Base64 encoding/decoding for audio data
 * 
 * OpenAI Realtime API Requirements:
 * - Format: PCM16 (16-bit signed integers)
 * - Sample Rate: 24000 Hz
 * - Channels: 1 (Mono)
 * - Encoding: Base64
 */

// ============= Constants =============

const OPENAI_REALTIME_SAMPLE_RATE = 24000;
const OPENAI_REALTIME_CHANNELS = 1;

// ============= Core Conversion Functions =============

/**
 * Convert Float32 audio samples to PCM16 (Int16)
 */
function float32ToPCM16(float32: Float32Array): Int16Array {
  const pcm16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const sample = Math.max(-1, Math.min(1, float32[i]));
    pcm16[i] = sample < 0 ? sample * 0x8000 : sample * 0x7FFF;
  }
  return pcm16;
}

/**
 * Convert stereo to mono by averaging channels
 */
function stereoToMono(stereo: Float32Array, channels: number = 2): Float32Array {
  if (channels === 1) return stereo;
  
  const monoLength = Math.floor(stereo.length / channels);
  const mono = new Float32Array(monoLength);
  
  for (let i = 0; i < monoLength; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch++) {
      sum += stereo[i * channels + ch];
    }
    mono[i] = sum / channels;
  }
  
  return mono;
}

/**
 * Interleave multiple channels into single array
 */
function interleaveChannels(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0];
  
  const length = channels[0].length;
  const numChannels = channels.length;
  const interleaved = new Float32Array(length * numChannels);
  
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      interleaved[i * numChannels + ch] = channels[ch][i];
    }
  }
  
  return interleaved;
}

/**
 * High-quality resampling using Web Audio API OfflineAudioContext
 */
async function resampleHighQuality(
  input: Float32Array,
  inputSampleRate: number,
  outputSampleRate: number
): Promise<Float32Array> {
  if (inputSampleRate === outputSampleRate) {
    return input;
  }
  
  const inputBuffer = new AudioBuffer({
    length: input.length,
    numberOfChannels: 1,
    sampleRate: inputSampleRate,
  });
  inputBuffer.getChannelData(0).set(input);
  
  const outputLength = Math.ceil(input.length * outputSampleRate / inputSampleRate);
  const offlineContext = new OfflineAudioContext(1, outputLength, outputSampleRate);
  
  const source = offlineContext.createBufferSource();
  source.buffer = inputBuffer;
  source.connect(offlineContext.destination);
  source.start(0);
  
  const outputBuffer = await offlineContext.startRendering();
  return outputBuffer.getChannelData(0);
}

// ============= Public API =============

/**
 * Convert WebM/Opus Blob to Base64-encoded PCM16 for OpenAI Realtime API
 */
export async function webmOpusToBase64PCM16(blob: Blob): Promise<string> {
  // Read blob as ArrayBuffer
  const arrayBuffer = await blob.arrayBuffer();
  
  // Decode using Web Audio API
  const audioContext = new AudioContext();
  let audioBuffer: AudioBuffer;
  
  try {
    audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
  } finally {
    await audioContext.close();
  }
  
  // Get audio data and convert to mono if needed
  let audioData: Float32Array;
  
  if (audioBuffer.numberOfChannels === 1) {
    audioData = audioBuffer.getChannelData(0);
  } else {
    const channels: Float32Array[] = [];
    for (let i = 0; i < audioBuffer.numberOfChannels; i++) {
      channels.push(audioBuffer.getChannelData(i));
    }
    audioData = stereoToMono(interleaveChannels(channels), audioBuffer.numberOfChannels);
  }
  
  // Resample to 24kHz if needed
  if (audioBuffer.sampleRate !== OPENAI_REALTIME_SAMPLE_RATE) {
    audioData = await resampleHighQuality(audioData, audioBuffer.sampleRate, OPENAI_REALTIME_SAMPLE_RATE);
  }
  
  // Convert to PCM16
  const pcm16 = float32ToPCM16(audioData);
  
  // Convert to base64
  const bytes = new Uint8Array(pcm16.buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Convert Base64 string to ArrayBuffer
 */
export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}
