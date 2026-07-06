/**
 * Circular Audio Visualizer Component - Clean & Minimal
 * 
 * Smooth, elegant visualizer with:
 * - Pulsing core orb
 * - Subtle ring animations
 * - Clean state-based colors
 * - No sparkles/particles (cleaner design)
 */

import React, { useRef, useEffect, useCallback, useMemo } from 'react';

export type VisualizerState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'error';

// ============= Inline Audio Analyser Hook =============

interface UseAudioAnalyserOptions {
  fftSize?: number;
  smoothingTimeConstant?: number;
}

interface UseAudioAnalyserReturn {
  getFrequencyData: () => Uint8Array | null;
  getRMS: () => number;
}

function useAudioAnalyser(
  audioStream: MediaStream | null,
  options: UseAudioAnalyserOptions = {}
): UseAudioAnalyserReturn {
  const { fftSize = 256, smoothingTimeConstant = 0.8 } = options;
  
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const frequencyDataRef = useRef<Uint8Array | null>(null);
  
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
      frequencyDataRef.current = null;
      return;
    }
    
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      const audioContext = new AudioContextClass();
      audioContextRef.current = audioContext;
      
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = fftSize;
      analyser.smoothingTimeConstant = smoothingTimeConstant;
      analyserRef.current = analyser;
      
      const source = audioContext.createMediaStreamSource(audioStream);
      source.connect(analyser);
      sourceRef.current = source;
      
      frequencyDataRef.current = new Uint8Array(analyser.frequencyBinCount);
    } catch (error) {
      console.error('[AudioAnalyser] Setup error:', error);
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
      analyserRef.current = null;
      frequencyDataRef.current = null;
    };
  }, [audioStream, fftSize, smoothingTimeConstant]);
  
  const getFrequencyData = useCallback((): Uint8Array | null => {
    if (!analyserRef.current || !frequencyDataRef.current) return null;
    // @ts-ignore
    analyserRef.current.getByteFrequencyData(frequencyDataRef.current);
    return frequencyDataRef.current;
  }, []);
  
  const getRMS = useCallback((): number => {
    if (!analyserRef.current || !frequencyDataRef.current) return 0;
    // @ts-ignore
    analyserRef.current.getByteFrequencyData(frequencyDataRef.current);
    let sum = 0;
    for (let i = 0; i < frequencyDataRef.current.length; i++) {
      const normalized = frequencyDataRef.current[i] / 255;
      sum += normalized * normalized;
    }
    return Math.sqrt(sum / frequencyDataRef.current.length);
  }, []);
  
  return { getFrequencyData, getRMS };
}

// ============= Component =============

export interface CircularAudioVisualizerProps {
  audioStream: MediaStream | null;
  state: VisualizerState;
  size?: number;
  onClick?: () => void;
  className?: string;
}

// Clean, minimal color palette
const STATE_COLORS = {
  idle: {
    primary: '#6366f1',
    glow: '#818cf8',
    ring: '#4f46e5',
  },
  listening: {
    primary: '#22d3ee',
    glow: '#67e8f9',
    ring: '#06b6d4',
  },
  thinking: {
    primary: '#a855f7',
    glow: '#c084fc',
    ring: '#9333ea',
  },
  speaking: {
    primary: '#f59e0b',
    glow: '#fbbf24',
    ring: '#d97706',
  },
  error: {
    primary: '#ef4444',
    glow: '#f87171',
    ring: '#dc2626',
  },
};

export const CircularAudioVisualizer: React.FC<CircularAudioVisualizerProps> = ({
  audioStream,
  state,
  size = 256,
  onClick,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationFrameRef = useRef<number | null>(null);
  const smoothedRMSRef = useRef<number>(0);

  const { getRMS } = useAudioAnalyser(audioStream, {
    fftSize: 256,
    smoothingTimeConstant: 0.85,
  });

  const colors = useMemo(() => STATE_COLORS[state], [state]);
  
  const config = useMemo(() => ({
    centerX: size / 2,
    centerY: size / 2,
    coreRadius: size * 0.15,
    ringRadius: size * 0.28,
    outerRadius: size * 0.38,
  }), [size]);

  // Draw smooth glow
  const drawGlow = useCallback((ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string, intensity: number) => {
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, color + Math.floor(intensity * 60).toString(16).padStart(2, '0'));
    gradient.addColorStop(0.5, color + Math.floor(intensity * 25).toString(16).padStart(2, '0'));
    gradient.addColorStop(1, color + '00');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }, []);

  // Draw core orb
  const drawCore = useCallback((ctx: CanvasRenderingContext2D, rms: number, time: number) => {
    const { centerX, centerY, coreRadius } = config;
    
    // Smooth RMS
    smoothedRMSRef.current += (rms - smoothedRMSRef.current) * 0.12;
    const smoothedRMS = smoothedRMSRef.current;
    
    // Subtle pulse based on audio
    const audioScale = 1 + smoothedRMS * 0.3;
    const breathe = 1 + Math.sin(time * 1.5) * 0.03;
    const radius = coreRadius * audioScale * breathe;

    // Outer glow
    drawGlow(ctx, centerX, centerY, radius * 2, colors.glow, 0.4 + smoothedRMS * 0.3);

    // Core gradient - smooth and clean
    const coreGradient = ctx.createRadialGradient(
      centerX - radius * 0.2, centerY - radius * 0.2, 0,
      centerX, centerY, radius
    );
    coreGradient.addColorStop(0, '#ffffff');
    coreGradient.addColorStop(0.4, colors.glow);
    coreGradient.addColorStop(1, colors.primary);

    ctx.fillStyle = coreGradient;
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    ctx.fill();

    // Subtle inner highlight
    const highlightGradient = ctx.createRadialGradient(
      centerX - radius * 0.25, centerY - radius * 0.25, 0,
      centerX, centerY, radius * 0.6
    );
    highlightGradient.addColorStop(0, 'rgba(255,255,255,0.4)');
    highlightGradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = highlightGradient;
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }, [config, colors, drawGlow]);

  // Draw subtle ring
  const drawRing = useCallback((ctx: CanvasRenderingContext2D, rms: number, time: number) => {
    const { centerX, centerY, ringRadius } = config;
    
    // Single clean ring with subtle pulse
    const pulse = Math.sin(time * 2) * 3 + rms * 8;
    const radius = ringRadius + pulse;
    
    ctx.strokeStyle = colors.ring + '40';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    ctx.stroke();
  }, [config, colors]);

  // Draw thinking spinner
  const drawThinkingSpinner = useCallback((ctx: CanvasRenderingContext2D, time: number) => {
    const { centerX, centerY, ringRadius } = config;
    
    // Rotating arc
    const startAngle = time * 2;
    const arcLength = Math.PI * 0.6;
    
    ctx.strokeStyle = colors.glow;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(centerX, centerY, ringRadius * 0.85, startAngle, startAngle + arcLength);
    ctx.stroke();
    
    // Second arc
    ctx.strokeStyle = colors.primary + '60';
    ctx.beginPath();
    ctx.arc(centerX, centerY, ringRadius * 0.85, startAngle + Math.PI, startAngle + Math.PI + arcLength);
    ctx.stroke();
  }, [config, colors]);

  // Draw audio bars (minimal, only for listening/speaking)
  const drawAudioBars = useCallback((ctx: CanvasRenderingContext2D, rms: number, time: number) => {
    const { centerX, centerY, ringRadius, outerRadius } = config;
    const barCount = 24;
    const angleStep = (Math.PI * 2) / barCount;
    
    for (let i = 0; i < barCount; i++) {
      const angle = i * angleStep - Math.PI / 2;
      
      // Create wave effect
      const wave = Math.sin(time * 3 + i * 0.3) * 0.3 + 0.5;
      const amplitude = rms * wave;
      
      const innerR = ringRadius + 5;
      const barLength = (outerRadius - ringRadius - 5) * Math.max(amplitude, 0.08);
      
      const x1 = centerX + Math.cos(angle) * innerR;
      const y1 = centerY + Math.sin(angle) * innerR;
      const x2 = centerX + Math.cos(angle) * (innerR + barLength);
      const y2 = centerY + Math.sin(angle) * (innerR + barLength);

      ctx.strokeStyle = colors.glow + Math.floor((0.3 + amplitude * 0.7) * 255).toString(16).padStart(2, '0');
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  }, [config, colors]);

  // Main render
  const renderFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const time = Date.now() * 0.001;

    // Clear
    ctx.clearRect(0, 0, size, size);

    const rms = getRMS();

    // Background glow
    drawGlow(ctx, config.centerX, config.centerY, config.outerRadius * 1.1, colors.primary, 0.12);

    // State-based rendering
    if (state === 'idle') {
      drawRing(ctx, 0.05, time);
      drawCore(ctx, 0.05, time);
    } else if (state === 'listening') {
      drawAudioBars(ctx, rms, time);
      drawRing(ctx, rms, time);
      drawCore(ctx, rms, time);
    } else if (state === 'thinking') {
      drawThinkingSpinner(ctx, time);
      drawCore(ctx, 0.15, time);
    } else if (state === 'speaking') {
      drawAudioBars(ctx, rms * 0.7 + 0.2, time);
      drawRing(ctx, rms * 0.7 + 0.2, time);
      drawCore(ctx, rms * 0.7 + 0.2, time);
    } else if (state === 'error') {
      drawCore(ctx, 0.1, time);
      // Draw X icon
      const { centerX, centerY, coreRadius } = config;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      const iconSize = coreRadius * 0.35;
      ctx.beginPath();
      ctx.moveTo(centerX - iconSize, centerY - iconSize);
      ctx.lineTo(centerX + iconSize, centerY + iconSize);
      ctx.moveTo(centerX + iconSize, centerY - iconSize);
      ctx.lineTo(centerX - iconSize, centerY + iconSize);
      ctx.stroke();
    }

    animationFrameRef.current = requestAnimationFrame(renderFrame);
  }, [size, state, colors, config, getRMS, drawGlow, drawCore, drawRing, drawAudioBars, drawThinkingSpinner]);

  useEffect(() => {
    animationFrameRef.current = requestAnimationFrame(renderFrame);
    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [renderFrame]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      onClick={onClick}
      className={`${className} transition-transform duration-200 hover:scale-105`}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        display: 'block',
        cursor: onClick ? 'pointer' : 'default',
      }}
    />
  );
};

export default CircularAudioVisualizer;
