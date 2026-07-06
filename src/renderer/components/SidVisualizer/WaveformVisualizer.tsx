/**
 * Waveform Audio Visualizer
 * 
 * Real-time audio waveform visualization that matches actual audio input.
 * Clean, minimal design with smooth animations.
 */

import React, { useRef, useEffect, useCallback, useMemo } from 'react';

export type WaveformState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'error';

interface WaveformVisualizerProps {
  audioStream: MediaStream | null;
  state: WaveformState;
  width?: number;
  height?: number;
  className?: string;
}

// State colors
const STATE_COLORS = {
  idle: { primary: '#6366f1', bg: '#4f46e5' },
  listening: { primary: '#22d3ee', bg: '#06b6d4' },
  thinking: { primary: '#a855f7', bg: '#9333ea' },
  speaking: { primary: '#fbbf24', bg: '#f59e0b' },
  error: { primary: '#f87171', bg: '#ef4444' },
};

export const WaveformVisualizer: React.FC<WaveformVisualizerProps> = ({
  audioStream,
  state,
  width = 280,
  height = 80,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationFrameRef = useRef<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const dataArrayRef = useRef<Uint8Array | null>(null);
  const smoothedDataRef = useRef<number[]>([]);

  const colors = useMemo(() => STATE_COLORS[state], [state]);
  const barCount = 32;

  // Setup audio analyser
  useEffect(() => {
    if (!audioStream) {
      if (sourceRef.current) {
        sourceRef.current.disconnect();
        sourceRef.current = null;
      }
      if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
        audioContextRef.current.close();
        audioContextRef.current = null;
      }
      analyserRef.current = null;
      dataArrayRef.current = null;
      return;
    }

    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      const audioContext = new AudioContextClass();
      audioContextRef.current = audioContext;

      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.7;
      analyserRef.current = analyser;

      const source = audioContext.createMediaStreamSource(audioStream);
      source.connect(analyser);
      sourceRef.current = source;

      dataArrayRef.current = new Uint8Array(analyser.frequencyBinCount);
      smoothedDataRef.current = new Array(barCount).fill(0);
    } catch (error) {
      console.error('[WaveformVisualizer] Setup error:', error);
    }

    return () => {
      if (sourceRef.current) {
        sourceRef.current.disconnect();
        sourceRef.current = null;
      }
      if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
        audioContextRef.current.close();
        audioContextRef.current = null;
      }
    };
  }, [audioStream, barCount]);

  // Render loop
  const render = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const time = Date.now() * 0.001;

    // Clear
    ctx.clearRect(0, 0, width, height);

    // Get audio data
    let audioLevels: number[] = new Array(barCount).fill(0);
    
    if (analyserRef.current && dataArrayRef.current && (state === 'listening' || state === 'speaking')) {
      // @ts-ignore
      analyserRef.current.getByteFrequencyData(dataArrayRef.current);
      
      // Map frequency data to bar count
      const step = Math.floor(dataArrayRef.current.length / barCount);
      for (let i = 0; i < barCount; i++) {
        let sum = 0;
        for (let j = 0; j < step; j++) {
          sum += dataArrayRef.current[i * step + j] || 0;
        }
        audioLevels[i] = (sum / step) / 255;
      }
    } else if (state === 'thinking') {
      // Animated wave for thinking state
      for (let i = 0; i < barCount; i++) {
        audioLevels[i] = 0.3 + Math.sin(time * 3 + i * 0.3) * 0.2;
      }
    } else if (state === 'idle') {
      // Subtle idle animation
      for (let i = 0; i < barCount; i++) {
        audioLevels[i] = 0.08 + Math.sin(time * 1.5 + i * 0.2) * 0.04;
      }
    }

    // Smooth the data
    for (let i = 0; i < barCount; i++) {
      smoothedDataRef.current[i] += (audioLevels[i] - smoothedDataRef.current[i]) * 0.25;
    }

    // Draw waveform bars
    const barWidth = (width - (barCount - 1) * 2) / barCount;
    const centerY = height / 2;
    const maxBarHeight = (height - 16) / 2;

    for (let i = 0; i < barCount; i++) {
      const x = i * (barWidth + 2);
      const level = smoothedDataRef.current[i];
      const barHeight = Math.max(2, level * maxBarHeight);

      // Create gradient for each bar
      const gradient = ctx.createLinearGradient(x, centerY - barHeight, x, centerY + barHeight);
      gradient.addColorStop(0, colors.primary);
      gradient.addColorStop(0.5, colors.primary + 'cc');
      gradient.addColorStop(1, colors.primary);

      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.roundRect(x, centerY - barHeight, barWidth, barHeight * 2, 2);
      ctx.fill();
    }

    // Add subtle glow effect
    ctx.shadowBlur = 0;

    animationFrameRef.current = requestAnimationFrame(render);
  }, [width, height, barCount, state, colors]);

  // Start animation
  useEffect(() => {
    animationFrameRef.current = requestAnimationFrame(render);
    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [render]);

  return (
    <div className={`relative ${className}`}>
      <canvas
        ref={canvasRef}
        width={width}
        height={height}
        style={{ width: `${width}px`, height: `${height}px` }}
      />
      {/* State indicator */}
      <div className="absolute bottom-1 right-2 flex items-center gap-1.5">
        <div 
          className={`w-1.5 h-1.5 rounded-full ${
            state === 'listening' ? 'bg-cyan-400 animate-pulse' :
            state === 'speaking' ? 'bg-amber-400 animate-pulse' :
            state === 'thinking' ? 'bg-purple-400 animate-pulse' :
            state === 'error' ? 'bg-red-400' :
            'bg-white/30'
          }`}
        />
        <span className="text-[10px] text-white/40 uppercase tracking-wider">
          {state}
        </span>
      </div>
    </div>
  );
};

export default WaveformVisualizer;
