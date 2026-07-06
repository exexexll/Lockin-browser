/**
 * Agent View Component (Sid 2.0 Cockpit)
 * 
 * Main interface for the Sid 2.0 voice AI orchestrator.
 * Comprehensive implementation with:
 * - Circular audio visualizer
 * - Voice recording with VAD
 * - Speech-to-text transcription
 * - Voice command → backend processing
 * - TTS audio playback
 * - Realtime voice API integration
 * - Research mode selection (Regular/Deep)
 * - Research progress and results display
 * - Settings integration
 * - Error handling and recovery
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { CircularAudioVisualizer, VisualizerState } from './CircularAudioVisualizer';
import { WaveformVisualizer } from './WaveformVisualizer';
import { LinkCardGrid, LinkCardData } from './LinkCardGrid';
import { ToolCallingIndicator, useToolCallingIndicator } from './ToolCallingIndicator';
import { Mic, MicOff, Sparkles, Settings, AlertCircle, Volume2, VolumeX, Brain, Zap, X, RotateCcw, ChevronLeft, MessageSquare, Send, User, Bot, Play, Pause, CheckCircle, Circle, Loader2, Lightbulb, Search, Target, BookOpen, MessageCircle, Radio, Globe } from 'lucide-react';

export type InteractionMode = 'text' | 'voice';
import { useVoiceRecorder } from '../../hooks/useVoiceRecorder';
import { useAudioPlayback, AudioChunk } from '../../hooks/useAudioPlayback';
import { mapResearchResultsToLinkCards } from './researchUtils';
import { webmOpusToBase64PCM16, base64ToArrayBuffer } from '../../utils/audioUtils';

// ============= Types =============

export interface AgentViewProps {
  className?: string;
  onError?: (error: string) => void;
  searchResults?: LinkCardData[];
  onOpenResult?: (url: string) => void;
  onOpenSettings?: () => void;
  vibrancyColor?: string | null;
  onCollapse?: () => void;
}

export type ResearchMode = 'regular' | 'deep-research';

interface TranscriptEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
}

interface VoiceSettings {
  provider: 'openai' | 'elevenlabs' | 'azure';
  voice: string;
  speed: number;
  volume: number;
  useRealtimeApi: boolean;
}

// Autonomous Agent Types
interface ActionStep {
  id: string;
  tool: string;
  arguments: Record<string, any>;
  description: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  result?: any;
  error?: string;
}

interface ActionPlan {
  id: string;
  goal: string;
  steps: ActionStep[];
  status: 'planning' | 'executing' | 'completed' | 'failed' | 'cancelled';
  totalSteps: number;
  completedSteps: number;
  currentStep?: string;
}

interface ContextSuggestion {
  id: string;
  type: 'action' | 'research' | 'navigation' | 'productivity';
  title: string;
  description: string;
  command: string;
  confidence: number;
}

interface ResearchTaskState {
  id: string;
  query: string;
  status: 'pending' | 'searching' | 'analyzing' | 'summarizing' | 'completed' | 'failed';
  progress: number;
  summary?: string;
  keyFindings?: string[];
}

// ============= Constants =============

const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  provider: 'openai',
  voice: 'nova',
  speed: 1.0,
  volume: 1.0,
  useRealtimeApi: false,
};

// ============= Component =============

export const AgentView: React.FC<AgentViewProps> = ({
  className = '',
  onError,
  searchResults = [],
  onOpenResult,
  onOpenSettings,
  vibrancyColor,
  onCollapse,
}) => {
  // ============= State =============
  
  // Interaction mode (text or voice)
  const [interactionMode, setInteractionMode] = useState<InteractionMode>('voice');
  
  
  // Research panel state
  const [researchSummary, setResearchSummary] = useState<string>('');
  const [researchInsights, setResearchInsights] = useState<string[]>([]);
  const [researchSources, setResearchSources] = useState<LinkCardData[]>([]);
  const [researchQuery, setResearchQuery] = useState<string>('');
  const [researchStatus, setResearchStatus] = useState<'idle' | 'searching' | 'analyzing' | 'streaming' | 'complete' | 'error'>('idle');
  const [researchStreamText, setResearchStreamText] = useState<string>('');
  
  // Core state
  const [visualizerState, setVisualizerState] = useState<VisualizerState>('idle');
  const [isListening, setIsListening] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'connected' | 'disconnected' | 'connecting'>('disconnected');
  const [error, setError] = useState<string | null>(null);
  
  // Research state
  const [researchMode, setResearchMode] = useState<ResearchMode>('regular');
  const [researchResults, setResearchResults] = useState<LinkCardData[]>([]);
  const [researchProgress, setResearchProgress] = useState<{ progress: number; stage: string; message?: string } | null>(null);
  const [isResearching, setIsResearching] = useState(false);
  
  // Voice state
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(DEFAULT_VOICE_SETTINGS);
  const [isProcessingVoice, setIsProcessingVoice] = useState(false);
  const [currentTranscript, setCurrentTranscript] = useState<string>('');
  const [transcriptHistory, setTranscriptHistory] = useState<TranscriptEntry[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  
  // Chat History Persistence State
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<Array<{
    id: string;
    title: string;
    created_at: string;
    updated_at: string;
    is_pinned: boolean;
  }>>([]);
  const [showConversationList, setShowConversationList] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  
  // Audio output state
  const [isAudioMuted, setIsAudioMuted] = useState(false);
  
  // Realtime API state
  const [isRealtimeConnected, setIsRealtimeConnected] = useState(false);
  const [isRealtimeConnecting, setIsRealtimeConnecting] = useState(false);
  
  // Text input state (fallback when mic unavailable)
  const [textInput, setTextInput] = useState('');
  const [showTextInput, setShowTextInput] = useState(false);
  
  // Tool calling indicator state
  const activeToolCalls = useToolCallingIndicator();
  
  // Autonomous Agent State
  const [activePlan, setActivePlan] = useState<ActionPlan | null>(null);
  const [suggestions, setSuggestions] = useState<ContextSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [autonomousResearch, setAutonomousResearch] = useState<ResearchTaskState | null>(null);
  const [agentMode, setAgentMode] = useState<'assistant' | 'autonomous'>('assistant');
  
  // Refs
  const audioStreamRef = useRef<MediaStream | null>(null);
  const ttsSequenceRef = useRef<number>(0);
  const pendingRequestRef = useRef<string | null>(null);
  const handleSpeechEndRef = useRef<() => void>(() => {});
  const isSpeakingRef = useRef(false);
  const interactionModeRef = useRef<InteractionMode>(interactionMode);
  const isAudioMutedRef = useRef(false);
  const isRecordingRef = useRef(false);
  
  // Keep refs in sync with state for use in closures
  useEffect(() => {
    isSpeakingRef.current = isSpeaking;
  }, [isSpeaking]);
  
  useEffect(() => {
    interactionModeRef.current = interactionMode;
  }, [interactionMode]);
  
  useEffect(() => {
    isAudioMutedRef.current = isAudioMuted;
  }, [isAudioMuted]);
  
  // ============= Hooks =============
  
  // Audio playback hook (defined first so it's available to recorder callbacks)
  const audioPlayback = useAudioPlayback({
    sampleRate: 24000,
    channels: 1,
    debug: false,
    volume: isAudioMuted ? 0 : voiceSettings.volume,
  });
  
  // Real-time transcription state
  const [interimTranscript, setInterimTranscript] = useState<string>('');
  
  // Voice recorder hook - optimized for ULTRA LOW latency (<800ms)
  const {
    isRecording,
    isSpeechDetected,
    volume,
    startRecording,
    stopRecording,
    error: recorderError,
  } = useVoiceRecorder({
    silenceThreshold: 0.015, // Slightly higher threshold to reduce false positives
    silenceDuration: 600, // 600ms - ultra fast response for natural conversation
    minSpeechDuration: 200, // Minimum 200ms of speech
    noiseSuppression: true,
    echoCancellation: true,
    autoGainControl: true,
    onSpeechStart: () => {
      console.log('[AgentView] 🎤 Speech started - VAD detected voice');
      setVisualizerState('listening');
      setIsListening(true);
      setError(null);
      setInterimTranscript(''); // Clear any previous interim
      
      // Interrupt TTS if speaking (user interruption)
      if (isSpeakingRef.current) {
        console.log('[AgentView] Interrupting TTS playback for user speech');
        audioPlayback.interrupt();
        setIsSpeaking(false);
        setVisualizerState('listening');
      }
    },
    onSpeechEnd: () => {
      console.log('[AgentView] 🎤 Speech ended - VAD detected silence, triggering STT');
      if (handleSpeechEndRef.current) {
        handleSpeechEndRef.current();
      } else {
        console.warn('[AgentView] handleSpeechEndRef is null!');
      }
    },
    onVolumeChange: (vol) => {
      // Volume updates for visual feedback
    },
  });
  
  // Keep isRecordingRef in sync
  useEffect(() => {
    isRecordingRef.current = isRecording;
  }, [isRecording]);
  
  // ============= Effects =============
  
  // Load chat history on mount
  useEffect(() => {
    const loadChatHistory = async () => {
      try {
        setIsLoadingHistory(true);
        console.log('[AgentView] Loading chat history...');
        
        // Get or create current conversation
        const result = await window.lockin?.sidChatGetOrCreateCurrent?.();
        
        if (result?.conversation) {
          setCurrentConversationId(result.conversation.id);
          
          // Convert stored messages to TranscriptEntry format
          if (result.messages && result.messages.length > 0) {
            const entries: TranscriptEntry[] = result.messages.map((msg: any) => ({
              id: msg.id,
              role: msg.role as 'user' | 'assistant',
              text: msg.content,
              timestamp: new Date(msg.timestamp).getTime(),
            }));
            setTranscriptHistory(entries);
            console.log(`[AgentView] Loaded ${entries.length} messages from history`);
          }
        }
        
        // Also load conversation list for switcher
        const convList = await window.lockin?.sidChatGetConversations?.(undefined, 20);
        if (convList) {
          setConversations(convList);
        }
      } catch (error) {
        console.error('[AgentView] Failed to load chat history:', error);
      } finally {
        setIsLoadingHistory(false);
      }
    };
    
    loadChatHistory();
  }, []);
  
  // Get microphone stream for visualizer - keep alive during active session
  useEffect(() => {
    const getAudioStream = async () => {
      // Get stream when starting to record or when in listening state
      if ((isRecording || isListening) && !audioStreamRef.current) {
        try {
          console.log('[AgentView] 🎤 Requesting microphone access...');
          const stream = await navigator.mediaDevices.getUserMedia({ 
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            } 
          });
          audioStreamRef.current = stream;
          console.log('[AgentView] ✅ Microphone access granted');
        } catch (err: any) {
          console.error('[AgentView] ❌ Failed to get microphone:', err);
          setError('Microphone access denied. Please allow microphone access.');
          if (onError) onError('Microphone access denied');
        }
      }
    };
    
    getAudioStream();
    
    // Only stop stream when completely idle (not recording, not listening, not processing)
    if (!isRecording && !isListening && !isProcessingVoice && audioStreamRef.current) {
      // Delay stopping to prevent frequent start/stop
      const timeout = setTimeout(() => {
        if (!isRecording && !isListening && audioStreamRef.current) {
          console.log('[AgentView] 🛑 Stopping microphone stream');
          audioStreamRef.current.getTracks().forEach(track => track.stop());
          audioStreamRef.current = null;
        }
      }, 1000);
      return () => clearTimeout(timeout);
    }

    return () => {
      // Component unmount - clean up
      if (audioStreamRef.current) {
        audioStreamRef.current.getTracks().forEach(track => track.stop());
        audioStreamRef.current = null;
      }
    };
  }, [isRecording, isListening, isProcessingVoice, onError]);

  // Update visualizer state based on recording state
  useEffect(() => {
    if (error || recorderError) {
      setVisualizerState('error');
    } else if (isSpeaking) {
      setVisualizerState('speaking');
    } else if (isProcessingVoice) {
      setVisualizerState('thinking');
    } else if (isRecording) {
      if (isSpeechDetected) {
        setVisualizerState('listening');
      } else {
        setVisualizerState('idle');
      }
    } else {
      setVisualizerState('idle');
    }
  }, [isRecording, isSpeechDetected, error, recorderError, isSpeaking, isProcessingVoice]);

  // Check backend connection status
  useEffect(() => {
    const checkStatus = async () => {
      try {
        const status = await window.lockin?.sidOrchestratorStatus?.() as any;
        if (status) {
          if (status.connectionState === 'connected') {
            setConnectionStatus('connected');
          } else if (status.connectionState === 'connecting' || status.connectionState === 'reconnecting') {
            setConnectionStatus('connecting');
          } else {
            setConnectionStatus('disconnected');
          }
        } else {
          setConnectionStatus('disconnected');
        }
      } catch (err) {
        console.error('[AgentView] Failed to check orchestrator status:', err);
        setConnectionStatus('disconnected');
      }
    };

    checkStatus();
    const interval = setInterval(checkStatus, 2000);

    return () => clearInterval(interval);
  }, []);

  // Set up TTS stream event listeners with comprehensive error handling
  useEffect(() => {
    const cleanupFunctions: Array<() => void> = [];
    let chunkCount = 0;
    
    // TTS stream chunk received
    if (window.lockin?.onVoiceTtsStreamChunk) {
      const cleanup = window.lockin.onVoiceTtsStreamChunk(async (eventData: any) => {
        try {
          // Handle different chunk formats from IPC
          const chunkData = eventData.chunk || eventData;
          const data = chunkData.data;
          const sequence = chunkData.sequence ?? eventData.sequence ?? chunkCount++;
          const isFirst = chunkData.isFirst ?? eventData.isFirst ?? (sequence === 0);
          const isLast = chunkData.isLast ?? eventData.isLast ?? false;
          
          // Validate data exists
          if (!data) {
            console.warn('[AgentView] ⚠️ TTS chunk has no data, skipping');
            return;
          }
          
          console.log('[AgentView] 🔊 TTS chunk received:', sequence, 'isFirst:', isFirst, 'isLast:', isLast, 'dataType:', typeof data);
          
          // Convert data to ArrayBuffer with format detection
          let audioData: ArrayBuffer;
          let format: 'mp3' | 'opus' | 'pcm16' = 'mp3';
          
          if (typeof data === 'string') {
            // Base64 string
            audioData = base64ToArrayBuffer(data);
          } else if (Array.isArray(data)) {
            // Array of numbers (from IPC)
            audioData = new Uint8Array(data).buffer as ArrayBuffer;
          } else if (data instanceof ArrayBuffer) {
            audioData = data;
          } else if (data instanceof Uint8Array) {
            audioData = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
          } else {
            console.error('[AgentView] ❌ Unknown TTS chunk data format:', typeof data, data);
            return;
          }
          
          // Validate ArrayBuffer
          if (audioData.byteLength === 0) {
            console.warn('[AgentView] ⚠️ TTS chunk is empty, skipping');
            return;
          }
          
          // Detect format from first bytes (optional but helpful for debugging)
          const header = new Uint8Array(audioData.slice(0, 4));
          if (header[0] === 0xFF && (header[1] & 0xE0) === 0xE0) {
            format = 'mp3';
          } else if (header[0] === 0x4F && header[1] === 0x67) {
            format = 'opus'; // OGG container
          }
          
          // Add to playback queue
          const audioChunk: AudioChunk = {
            data: audioData,
            format,
            sequence,
            isFirst,
            isLast,
            timestamp: Date.now(),
          };
          
          audioPlayback.addChunk(audioChunk);
          
          if (isFirst) {
            setIsSpeaking(true);
            isSpeakingRef.current = true;
            setVisualizerState('speaking');
            chunkCount = 1;
            
            // Ensure AudioContext is running before playing
            try {
              const ctx = audioPlayback.getAudioContext();
              if (ctx && ctx.state === 'suspended') {
                console.log('[AgentView] 🔊 Resuming suspended AudioContext');
                await ctx.resume();
              }
            } catch (ctxErr) {
              console.warn('[AgentView] Could not resume AudioContext:', ctxErr);
            }
            
            audioPlayback.play().catch(err => {
              console.error('[AgentView] ❌ Audio playback error:', err);
              setError('Audio playback failed. Please try again.');
            });
          }
          
          if (isLast) {
            // Reset chunk counter
            chunkCount = 0;
            // Mark end of stream - check immediately and then poll
            const checkEnd = () => {
              if (!audioPlayback.isPlaying) {
                setIsSpeaking(false);
                isSpeakingRef.current = false;
                setVisualizerState('idle');
              } else {
                // Still playing, check again soon
                setTimeout(checkEnd, 50);
              }
            };
            setTimeout(checkEnd, 100); // Start checking after 100ms
          }
        } catch (err) {
          console.error('[AgentView] ❌ Error processing TTS chunk:', err);
        }
      });
      cleanupFunctions.push(cleanup);
    }
    
    // TTS stream complete
    if (window.lockin?.onVoiceTtsStreamComplete) {
      const cleanup = window.lockin.onVoiceTtsStreamComplete(() => {
        console.log('[AgentView] TTS stream complete');
        // Wait for audio to finish playing (check more frequently for faster response)
        const checkPlaying = setInterval(() => {
          if (!audioPlayback.isPlaying) {
            clearInterval(checkPlaying);
            setIsSpeaking(false);
            isSpeakingRef.current = false;
            setVisualizerState('idle');
            
            // AUTO-RESTART RECORDING FOR CONTINUOUS TURN-TAKING IN VOICE MODE
            // Only if user was in voice mode and not muted
            if (interactionModeRef.current === 'voice' && !isAudioMutedRef.current) {
              console.log('[AgentView] 🔄 Auto-starting next turn...');
              setTimeout(() => {
                // Verify we're still in voice mode and not already recording
                if (interactionModeRef.current === 'voice' && !isRecordingRef.current && !isSpeakingRef.current) {
                  startRecording().catch(err => {
                    console.warn('[AgentView] Failed to auto-start recording:', err);
                  });
                }
              }, 200); // Brief pause before next turn
            }
          }
        }, 50); // Check every 50ms for faster response
        
        // Timeout fallback (reduced from 30s to 10s)
        setTimeout(() => {
          clearInterval(checkPlaying);
          setIsSpeaking(false);
          isSpeakingRef.current = false;
          setVisualizerState('idle');
        }, 10000);
      });
      cleanupFunctions.push(cleanup);
    }
    
    // TTS stream error
    if (window.lockin?.onVoiceTtsStreamError) {
      const cleanup = window.lockin.onVoiceTtsStreamError((data: { error: string }) => {
        console.error('[AgentView] TTS stream error:', data.error);
        setError(`TTS error: ${data.error}`);
        setIsSpeaking(false);
        audioPlayback.stop();
      });
      cleanupFunctions.push(cleanup);
    }
    
    return () => {
      cleanupFunctions.forEach(cleanup => cleanup());
    };
  }, [audioPlayback]);

  // Set up Realtime Voice event listeners
  useEffect(() => {
    const cleanupFunctions: Array<() => void> = [];
    
    // Realtime connection established
    if (window.lockin?.onVoiceRealtimeConnected) {
      const cleanup = window.lockin.onVoiceRealtimeConnected(() => {
        console.log('[AgentView] Realtime voice connected');
        setIsRealtimeConnected(true);
        setIsRealtimeConnecting(false);
      });
      cleanupFunctions.push(cleanup);
    }
    
    // Realtime connection closed
    if (window.lockin?.onVoiceRealtimeDisconnected) {
      const cleanup = window.lockin.onVoiceRealtimeDisconnected(() => {
        console.log('[AgentView] Realtime voice disconnected');
        setIsRealtimeConnected(false);
        setIsRealtimeConnecting(false);
      });
      cleanupFunctions.push(cleanup);
    }
    
    // Realtime audio response
    if (window.lockin?.onVoiceRealtimeAudioDelta) {
      const cleanup = window.lockin.onVoiceRealtimeAudioDelta((data: { audio: string; responseId: string }) => {
        // Convert base64 PCM16 to ArrayBuffer
        const audioData = base64ToArrayBuffer(data.audio);
        
        // Add to playback queue
        const audioChunk: AudioChunk = {
          data: audioData,
          format: 'pcm16',
          sequence: ttsSequenceRef.current++,
          isFirst: ttsSequenceRef.current === 1,
          isLast: false,
          timestamp: Date.now(),
        };
        
        audioPlayback.addChunk(audioChunk);
        
        if (!isSpeaking) {
          setIsSpeaking(true);
          setVisualizerState('speaking');
          audioPlayback.play();
        }
      });
      cleanupFunctions.push(cleanup);
    }
    
    // Realtime audio done
    if (window.lockin?.onVoiceRealtimeAudioDone) {
      const cleanup = window.lockin.onVoiceRealtimeAudioDone(() => {
        console.log('[AgentView] Realtime audio done');
        ttsSequenceRef.current = 0;
        // Audio will finish playing naturally
      });
      cleanupFunctions.push(cleanup);
    }
    
    // Realtime transcript
    if (window.lockin?.onVoiceRealtimeTranscript) {
      const cleanup = window.lockin.onVoiceRealtimeTranscript((data: { transcript: string; isFinal: boolean; role: 'user' | 'assistant' }) => {
        if (data.role === 'assistant' && data.isFinal) {
          addTranscriptEntry('assistant', data.transcript);
        }
      });
      cleanupFunctions.push(cleanup);
    }
    
    // Realtime error
    if (window.lockin?.onVoiceRealtimeError) {
      const cleanup = window.lockin.onVoiceRealtimeError((data: { error: string }) => {
        console.error('[AgentView] Realtime error:', data.error);
        setError(`Realtime error: ${data.error}`);
        setIsRealtimeConnected(false);
      });
      cleanupFunctions.push(cleanup);
    }
    
    return () => {
      cleanupFunctions.forEach(cleanup => cleanup());
    };
  }, [audioPlayback, isSpeaking]);

  // Research stream buffer ref
  const researchStreamRef = useRef<string>('');
  
  // Set up research event listeners
  useEffect(() => {
    const cleanupFunctions: Array<() => void> = [];

    // Research start event
    if (window.lockin?.onSidResearchStart) {
      const cleanup = window.lockin.onSidResearchStart((data: { requestId: string; query?: string }) => {
        console.log('[AgentView] Research started:', data.requestId);
        setIsResearching(true);
        setResearchProgress({ progress: 0, stage: 'starting', message: 'Starting research...' });
        setResearchResults([]);
        setVisualizerState('thinking');
        pendingRequestRef.current = data.requestId;
        
        // Update research panel state
        setResearchStatus('searching');
        setResearchQuery(data.query || '');
        setResearchSummary('');
        setResearchInsights([]);
        setResearchSources([]);
        researchStreamRef.current = '';
        setResearchStreamText('');
      });
      cleanupFunctions.push(cleanup);
    }

    // Research progress event
    if (window.lockin?.onSidResearchProgress) {
      const cleanup = window.lockin.onSidResearchProgress((data: { progress: number; stage: string; message?: string }) => {
        console.log('[AgentView] Research progress:', data.progress, data.stage);
        setResearchProgress({
          progress: data.progress,
          stage: data.stage,
          message: data.message,
        });
        setVisualizerState('thinking');
        
        // Update research panel status
        if (data.stage === 'generating' || data.stage === 'streaming') {
          setResearchStatus('streaming');
        } else if (data.stage === 'analyzing') {
          setResearchStatus('analyzing');
        } else if (data.stage === 'complete') {
          setResearchStatus('complete');
        } else {
          setResearchStatus('searching');
        }
      });
      cleanupFunctions.push(cleanup);
    }
    
    // Research streaming chunk (typewriter effect)
    if (window.lockin?.onSidResearchChunk) {
      const cleanup = window.lockin.onSidResearchChunk((chunk: string) => {
        researchStreamRef.current += chunk;
        setResearchStreamText(researchStreamRef.current);
        setResearchStatus('streaming');
      });
      cleanupFunctions.push(cleanup);
    }
    
    // Research insight received
    if (window.lockin?.onSidResearchInsight) {
      const cleanup = window.lockin.onSidResearchInsight((insight: string) => {
        console.log('[AgentView] Research insight:', insight);
        setResearchInsights(prev => [...prev, insight]);
      });
      cleanupFunctions.push(cleanup);
    }
    
    // Research sources received
    if (window.lockin?.onSidResearchSources) {
      const cleanup = window.lockin.onSidResearchSources((sources: LinkCardData[]) => {
        console.log('[AgentView] Research sources:', sources.length);
        setResearchSources(sources);
      });
      cleanupFunctions.push(cleanup);
    }

    // Research result event
    if (window.lockin?.onSidResearchResult) {
      const cleanup = window.lockin.onSidResearchResult((data: { requestId: string; results?: Array<{ title: string; url: string; snippet: string; source?: string; relevanceScore?: number; domain?: string }>; summary?: string }) => {
        console.log('[AgentView] Research result received:', data.requestId, data.results?.length);
        setIsResearching(false);
        setResearchProgress(null);
        setVisualizerState('idle');
        pendingRequestRef.current = null;
        
        // Map results to LinkCardData format
        if (data.results && Array.isArray(data.results)) {
          const linkCards = mapResearchResultsToLinkCards(data.results);
          setResearchResults(linkCards);
          setResearchSources(linkCards);
        }
        
        // Update research panel state
        setResearchStatus('complete');
        if (data.summary) {
          setResearchSummary(data.summary);
        } else if (researchStreamRef.current) {
          setResearchSummary(researchStreamRef.current);
        }
        
        // Speak summary if available
        if (data.summary && !isAudioMuted) {
          speakText(data.summary);
        }
      });
      cleanupFunctions.push(cleanup);
    }

    // Research error event
    if (window.lockin?.onSidResearchError) {
      const cleanup = window.lockin.onSidResearchError((data: { error?: { message?: string } }) => {
        console.error('[AgentView] Research error:', data.error);
        setIsResearching(false);
        setResearchProgress(null);
        setVisualizerState('error');
        pendingRequestRef.current = null;
        setError(data.error?.message || 'Research failed');
        setResearchStatus('error');
        if (onError) {
          onError(data.error?.message || 'Research failed');
        }
      });
      cleanupFunctions.push(cleanup);
    }

    return () => {
      cleanupFunctions.forEach(cleanup => cleanup());
    };
  }, [onError, isAudioMuted]);

  // ============= Autonomous Agent Event Listeners =============
  useEffect(() => {
    const cleanupFunctions: Array<() => void> = [];

    // Listen for action plan creation
    if (window.lockin?.onSidAgentPlanCreated) {
      const cleanup = window.lockin.onSidAgentPlanCreated((data: { plan: ActionPlan }) => {
        console.log('[AgentView] 🤖 Plan created:', data.plan.goal);
        setActivePlan(data.plan);
        addTranscriptEntry('assistant', `Planning: ${data.plan.goal}\n${data.plan.steps.length} steps identified.`);
      });
      cleanupFunctions.push(cleanup);
    }

    // Listen for step start
    if (window.lockin?.onSidAgentStepStart) {
      const cleanup = window.lockin.onSidAgentStepStart((data: { planId: string; step: ActionStep }) => {
        console.log('[AgentView] 🔄 Step started:', data.step.description);
        setActivePlan(prev => {
          if (!prev || prev.id !== data.planId) return prev;
          return {
            ...prev,
            currentStep: data.step.id,
            steps: prev.steps.map(s => s.id === data.step.id ? { ...s, status: 'running' } : s),
          };
        });
      });
      cleanupFunctions.push(cleanup);
    }

    // Listen for step complete
    if (window.lockin?.onSidAgentStepComplete) {
      const cleanup = window.lockin.onSidAgentStepComplete((data: { planId: string; step: ActionStep }) => {
        console.log('[AgentView] ✅ Step completed:', data.step.description);
        setActivePlan(prev => {
          if (!prev || prev.id !== data.planId) return prev;
          return {
            ...prev,
            completedSteps: prev.completedSteps + 1,
            steps: prev.steps.map(s => s.id === data.step.id ? { ...s, status: 'completed' } : s),
          };
        });
      });
      cleanupFunctions.push(cleanup);
    }

    // Listen for step error
    if (window.lockin?.onSidAgentStepError) {
      const cleanup = window.lockin.onSidAgentStepError((data: { planId: string; step: ActionStep; error: string }) => {
        console.error('[AgentView] ❌ Step failed:', data.step.description, data.error);
        setActivePlan(prev => {
          if (!prev || prev.id !== data.planId) return prev;
          return {
            ...prev,
            steps: prev.steps.map(s => s.id === data.step.id ? { ...s, status: 'failed', error: data.error } : s),
          };
        });
      });
      cleanupFunctions.push(cleanup);
    }

    // Listen for plan completion
    if (window.lockin?.onSidAgentPlanComplete) {
      const cleanup = window.lockin.onSidAgentPlanComplete((data: { plan: ActionPlan }) => {
        console.log('[AgentView] 🎉 Plan completed:', data.plan.goal);
        setActivePlan(data.plan);
        addTranscriptEntry('assistant', `Done! Completed ${data.plan.completedSteps}/${data.plan.totalSteps} steps for: ${data.plan.goal}`);
        // Auto-clear after delay
        setTimeout(() => setActivePlan(null), 5000);
      });
      cleanupFunctions.push(cleanup);
    }

    // Listen for suggestions
    if (window.lockin?.onSidAgentSuggestions) {
      const cleanup = window.lockin.onSidAgentSuggestions((data: { suggestions: ContextSuggestion[] }) => {
        console.log('[AgentView] 💡 Suggestions received:', data.suggestions.length);
        setSuggestions(data.suggestions);
      });
      cleanupFunctions.push(cleanup);
    }

    // Listen for research progress (autonomous)
    if (window.lockin?.onSidAgentResearchProgress) {
      const cleanup = window.lockin.onSidAgentResearchProgress((data: { task: ResearchTaskState }) => {
        console.log('[AgentView] 🔬 Research progress:', data.task.progress);
        setAutonomousResearch(data.task);
      });
      cleanupFunctions.push(cleanup);
    }

    // Listen for research completion (autonomous)
    if (window.lockin?.onSidAgentResearchComplete) {
      const cleanup = window.lockin.onSidAgentResearchComplete((data: { task: ResearchTaskState }) => {
        console.log('[AgentView] 🔬 Research complete:', data.task.query);
        setAutonomousResearch(data.task);
        if (data.task.summary) {
          addTranscriptEntry('assistant', `Research Summary: ${data.task.summary}`);
          if (!isAudioMuted) {
            speakText(data.task.summary.substring(0, 500));
          }
        }
        // Auto-clear after delay
        setTimeout(() => setAutonomousResearch(null), 10000);
      });
      cleanupFunctions.push(cleanup);
    }

    return () => {
      cleanupFunctions.forEach(cleanup => cleanup());
    };
  }, [isAudioMuted]);

  // Request context suggestions periodically
  useEffect(() => {
    if (connectionStatus !== 'connected' || !showSuggestions) return;

    const requestSuggestions = () => {
      window.lockin?.sidSendMessage?.({
        type: 'agent:suggestions',
        data: {},
        timestamp: Date.now(),
      });
    };

    // Request suggestions on mount and when context changes
    requestSuggestions();
    const interval = setInterval(requestSuggestions, 30000); // Every 30 seconds

    return () => clearInterval(interval);
  }, [connectionStatus, showSuggestions]);

  // ============= Handlers =============
  
  // Add transcript entry helper - now with persistence
  const addTranscriptEntry = useCallback(async (role: 'user' | 'assistant', text: string) => {
    const entry: TranscriptEntry = {
      id: `${role}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      role,
      text,
      timestamp: Date.now(),
    };
    setTranscriptHistory(prev => [...prev.slice(-50), entry]); // Keep last 50 entries in memory
    
    // Persist to database
    if (currentConversationId) {
      try {
        await window.lockin?.sidChatAddMessage?.({
          conversationId: currentConversationId,
          role,
          content: text,
        });
      } catch (error) {
        console.error('[AgentView] Failed to persist message:', error);
      }
    }
  }, [currentConversationId]);
  
  // Speak text using TTS - with comprehensive error handling
  const speakText = useCallback(async (text: string) => {
    // Edge case 1: Empty text
    if (!text || text.trim().length === 0) {
      console.warn('[AgentView] TTS: Empty text, skipping');
      return;
    }
    
    // Edge case 2: Audio is muted
    if (isAudioMuted) {
      console.log('[AgentView] TTS: Audio is muted, skipping speech');
      return;
    }
    
    // Edge case 3: Text too long - truncate for TTS
    const maxTextLength = 4000;
    let textToSpeak = text;
    if (text.length > maxTextLength) {
      console.warn('[AgentView] TTS: Text too long, truncating from', text.length, 'to', maxTextLength);
      textToSpeak = text.substring(0, maxTextLength) + '...';
    }
    
    console.log('[AgentView] 🔊 Starting TTS for text:', textToSpeak.substring(0, 100) + '...');
    
    try {
      setIsSpeaking(true);
      isSpeakingRef.current = true;
      setVisualizerState('speaking');
      ttsSequenceRef.current = 0;
      
      // Ensure audio playback is ready
      try {
        await audioPlayback.play();
      } catch (playErr) {
        console.warn('[AgentView] Audio playback init warning:', playErr);
      }
      
      // Start TTS streaming
      // NOTE: config must be nested object, not top-level properties!
      const result = await window.lockin?.voiceTtsGenerateStreamStart?.({
        text: textToSpeak,
        config: {
          provider: voiceSettings.provider || 'openai',
          voice: voiceSettings.voice || 'nova',
          speed: voiceSettings.speed || 1.0,
        },
      });
      
      console.log('[AgentView] TTS stream started:', result);
      
      // Edge case 4: TTS service not available
      if (!result) {
        throw new Error('TTS service returned no result');
      }
      
    } catch (err: any) {
      console.error('[AgentView] ❌ TTS error:', err);
      setError(`Speech failed: ${err.message || 'Unknown error'}`);
      setIsSpeaking(false);
      isSpeakingRef.current = false;
      setVisualizerState('idle');
      
      // Auto-clear error after 5 seconds
      setTimeout(() => setError(null), 5000);
    }
  }, [isAudioMuted, voiceSettings, audioPlayback]);
  
  // Process voice command via backend
  const processVoiceCommand = useCallback(async (transcript: string) => {
    if (!transcript.trim()) return;
    
    console.log('[AgentView] processVoiceCommand START:', transcript);
    setIsProcessingVoice(true);
    setVisualizerState('thinking');
    setInterimTranscript(''); // Clear interim transcript
    addTranscriptEntry('user', transcript);
    
    try {
      console.log('[AgentView] Sending to sidSendMessage...');
      // Send to backend for AI processing
      const response = await window.lockin?.sidSendMessage?.({
        type: 'voice:command',
        data: {
          transcript,
          mode: researchMode,
          context: {
            currentUrl: await window.lockin?.getCurrentUrl?.(),
            activeTab: await window.lockin?.getActiveTab?.(),
          },
        },
        timestamp: Date.now(),
      }) as any;
      
      console.log('[AgentView] sidSendMessage response:', JSON.stringify(response)?.substring(0, 300));
      
      if (response?.error) {
        throw new Error(response.error.message || 'Backend processing failed');
      }
      
      // Handle response
      const responseText = response?.data?.response || response?.response;
      if (responseText) {
        console.log('[AgentView] ✅ Adding assistant transcript:', responseText.substring(0, 100));
        addTranscriptEntry('assistant', responseText);
        
        // Speak the response in voice mode
        if (!isAudioMuted && interactionMode === 'voice') {
          console.log('[AgentView] 🔊 Starting TTS for response...');
          try {
            await speakText(responseText);
          } catch (speakErr: any) {
            console.error('[AgentView] ❌ speakText error:', speakErr);
          }
        }
      } else {
        console.log('[AgentView] No response text found in:', Object.keys(response || {}));
      }
      
      // Handle tool execution results
      if (response?.data?.toolResults) {
        console.log('[AgentView] Tool results:', response.data.toolResults);
      }
      
    } catch (err: any) {
      console.error('[AgentView] Voice command processing error:', err);
      setError(`Processing failed: ${err.message}`);
      setVisualizerState('error');
      if (onError) onError(err.message);
    } finally {
      setIsProcessingVoice(false);
      if (!isSpeaking) {
        setVisualizerState('idle');
      }
      console.log('[AgentView] processVoiceCommand END');
    }
  }, [researchMode, addTranscriptEntry, speakText, isAudioMuted, isSpeaking, onError, interactionMode]);

  // Handle speech end - comprehensive edge case handling
  const handleSpeechEnd = useCallback(async () => {
    console.log('[AgentView] 🎙️ handleSpeechEnd called');
    setVisualizerState('thinking');
    setIsListening(false);

    try {
      console.log('[AgentView] Stopping recording...');
      const audioBlob = await stopRecording();
      
      // Edge case 1: No audio blob
      if (!audioBlob) {
        console.warn('[AgentView] ⚠️ No audio blob received - recording may have failed');
        setVisualizerState('idle');
        setError('No audio captured. Please try again.');
        setTimeout(() => setError(null), 3000);
        return;
      }
      
      // Edge case 2: Audio blob too small (noise/empty)
      if (audioBlob.size < 1000) {
        console.warn('[AgentView] ⚠️ Audio blob too small:', audioBlob.size, 'bytes');
        setVisualizerState('idle');
        setError('Audio too short. Please speak longer.');
        setTimeout(() => setError(null), 3000);
        return;
      }
      
      console.log('[AgentView] ✅ Audio blob size:', audioBlob.size, 'bytes');

      // Convert blob to ArrayBuffer
      const arrayBuffer = await audioBlob.arrayBuffer();
      
      // Edge case 3: ArrayBuffer conversion failed
      if (!arrayBuffer || arrayBuffer.byteLength === 0) {
        console.error('[AgentView] ❌ ArrayBuffer conversion failed');
        setVisualizerState('idle');
        setError('Failed to process audio.');
        return;
      }

      // If using Realtime API and connected, send audio directly
      if (voiceSettings.useRealtimeApi && isRealtimeConnected) {
        try {
          console.log('[AgentView] Using Realtime API');
          // Convert WebM/Opus to PCM16 base64, then to ArrayBuffer for IPC
          const base64Audio = await webmOpusToBase64PCM16(audioBlob);
          const audioArrayBuffer = base64ToArrayBuffer(base64Audio);
          
          // IPC expects ArrayBuffer directly, not an object
          await window.lockin?.voiceRealtimeSendAudio?.(audioArrayBuffer);
          await window.lockin?.voiceRealtimeCommitAudio?.();
          
          return;
        } catch (realtimeErr: any) {
          console.error('[AgentView] Realtime audio error:', realtimeErr);
          // Fall back to STT + TTS
        }
      }

      // Send to STT service with retry logic
      const MAX_STT_RETRIES = 2;
      let sttRetryCount = 0;
      let transcriptResult: any = null;
      
      while (sttRetryCount <= MAX_STT_RETRIES && !transcriptResult?.text) {
        try {
          console.log('[AgentView] 🎯 Sending to STT service... (attempt', sttRetryCount + 1, ')');
          transcriptResult = await window.lockin?.voiceSttTranscribe?.({
            audioData: arrayBuffer,
          }) as any;
          
          console.log('[AgentView] STT result:', transcriptResult);
          
          // Check if we got a valid result
          if (transcriptResult?.text?.trim()) {
            break; // Success!
          }
          
          sttRetryCount++;
          if (sttRetryCount <= MAX_STT_RETRIES) {
            console.log('[AgentView] STT returned empty, retrying...');
            await new Promise(r => setTimeout(r, 500)); // Wait before retry
          }
        } catch (retryError: any) {
          console.error('[AgentView] STT attempt', sttRetryCount + 1, 'failed:', retryError);
          sttRetryCount++;
          if (sttRetryCount <= MAX_STT_RETRIES) {
            await new Promise(r => setTimeout(r, 500)); // Wait before retry
          }
        }
      }

      // Edge case 4: STT returned no result after retries
      if (!transcriptResult) {
        console.warn('[AgentView] ⚠️ STT returned null after', MAX_STT_RETRIES + 1, 'attempts');
        setVisualizerState('idle');
        setError('Speech recognition failed. Please try again.');
        setTimeout(() => setError(null), 3000);
        return;
      }

      // Edge case 5: STT returned empty text
      const transcriptText = transcriptResult?.text?.trim();
      if (!transcriptText) {
        console.warn('[AgentView] ⚠️ STT returned empty text after', MAX_STT_RETRIES + 1, 'attempts');
        setVisualizerState('idle');
        setError('Could not understand speech. Please try again.');
        setTimeout(() => setError(null), 3000);
        return;
      }
      
      console.log('[AgentView] ✅ Transcript:', transcriptText);
      setCurrentTranscript(transcriptText);
      
      // Process voice command via backend
      console.log('[AgentView] 🚀 Processing voice command...');
      try {
        await processVoiceCommand(transcriptText);
      } catch (cmdError: any) {
        console.error('[AgentView] ❌ Command processing error:', cmdError);
        setError('Failed to process command: ' + (cmdError.message || 'Unknown error'));
        setVisualizerState('error');
        setTimeout(() => {
          setError(null);
          setVisualizerState('idle');
        }, 5000);
      }
      
    } catch (err: any) {
      console.error('[AgentView] Error processing speech:', err);
      setError('Failed to process speech');
      setVisualizerState('error');
      if (onError) onError('Failed to process speech');
    }
  }, [stopRecording, voiceSettings.useRealtimeApi, isRealtimeConnected, processVoiceCommand, onError]);

  // Keep handleSpeechEndRef updated with latest handleSpeechEnd
  useEffect(() => {
    handleSpeechEndRef.current = handleSpeechEnd;
  }, [handleSpeechEnd]);

  // Toggle listening with proper AudioContext handling
  const handleToggleListening = useCallback(async () => {
    if (isMuted) {
      setIsMuted(false);
      return;
    }

    if (isRecording) {
      console.log('[AgentView] 🛑 Stopping recording');
      await stopRecording();
      setVisualizerState('idle');
      setIsListening(false);
    } else {
      try {
        setError(null);
        console.log('[AgentView] 🎤 Starting recording...');
        
        // Ensure AudioContext is running (browser policy requires user gesture)
        try {
          const ctx = audioPlayback.getAudioContext();
          if (ctx && ctx.state === 'suspended') {
            console.log('[AgentView] 🔊 Resuming suspended AudioContext for recording');
            await ctx.resume();
          }
        } catch (ctxErr) {
          console.warn('[AgentView] Could not resume AudioContext:', ctxErr);
          // Continue anyway - recording might still work
        }
        
        await startRecording();
        console.log('[AgentView] ✅ Recording started');
      } catch (err: any) {
        console.error('[AgentView] ❌ Failed to start recording:', err);
        
        // Check for specific error types
        if (err.name === 'NotAllowedError' || err.message?.includes('Permission denied')) {
          setError('Microphone access denied. Please allow microphone permissions.');
        } else if (err.name === 'NotFoundError' || err.message?.includes('not found')) {
          setError('No microphone found. Please connect a microphone.');
        } else {
          setError('Failed to start recording: ' + (err.message || 'Unknown error'));
        }
        
        setVisualizerState('error');
        if (onError) onError('Failed to start recording');
        
        // Auto-clear error
        setTimeout(() => {
          setError(null);
          setVisualizerState('idle');
        }, 5000);
      }
    }
  }, [isRecording, isMuted, startRecording, stopRecording, audioPlayback, onError]);

  // Toggle mute
  const handleToggleMute = useCallback(() => {
    setIsMuted(!isMuted);
    if (isRecording && !isMuted) {
      stopRecording();
      setVisualizerState('idle');
      setIsListening(false);
    }
  }, [isMuted, isRecording, stopRecording]);

  // Toggle audio output mute
  const handleToggleAudioMute = useCallback(() => {
    setIsAudioMuted(!isAudioMuted);
    if (!isAudioMuted && isSpeaking) {
      // Muting while speaking - stop playback
      audioPlayback.interrupt();
      setIsSpeaking(false);
    }
    audioPlayback.setVolume(isAudioMuted ? voiceSettings.volume : 0);
  }, [isAudioMuted, isSpeaking, audioPlayback, voiceSettings.volume]);

  // Change research mode
  const handleResearchModeChange = useCallback((mode: ResearchMode) => {
    setResearchMode(mode);
    console.log('[AgentView] Research mode changed to:', mode);
  }, []);

  // Connect to Realtime API
  const handleConnectRealtime = useCallback(async () => {
    if (isRealtimeConnected || isRealtimeConnecting) return;
    
    setIsRealtimeConnecting(true);
    try {
      await window.lockin?.voiceRealtimeConnect?.({
        voice: voiceSettings.voice as any,
        instructions: 'You are Sid, a helpful voice AI assistant for the Lockin Browser. Help users browse the web, research topics, and manage their focus sessions.',
        temperature: 0.7,
      });
    } catch (err: any) {
      console.error('[AgentView] Realtime connection error:', err);
      setError(`Failed to connect: ${err.message}`);
      setIsRealtimeConnecting(false);
    }
  }, [isRealtimeConnected, isRealtimeConnecting, voiceSettings.voice]);

  // Disconnect from Realtime API
  const handleDisconnectRealtime = useCallback(async () => {
    try {
      await window.lockin?.voiceRealtimeDisconnect?.();
      setIsRealtimeConnected(false);
    } catch (err: any) {
      console.error('[AgentView] Realtime disconnect error:', err);
    }
  }, []);

  // Clear error
  const handleClearError = useCallback(() => {
    setError(null);
    setVisualizerState('idle');
  }, []);

  // Reset conversation - clears current and starts fresh
  const handleResetConversation = useCallback(async () => {
    setTranscriptHistory([]);
    setCurrentTranscript('');
    setResearchResults([]);
    setResearchProgress(null);
    setIsResearching(false);
    setActivePlan(null);
    setAutonomousResearch(null);
    audioPlayback.stop();
    setIsSpeaking(false);
    setVisualizerState('idle');
    setTextInput('');
    
    // Create a new conversation for persistence
    try {
      const result = await window.lockin?.sidChatCreateConversation?.({
        mode: interactionMode,
      });
      if (result?.conversationId) {
        setCurrentConversationId(result.conversationId);
        console.log('[AgentView] Started new conversation:', result.conversationId);
        
        // Refresh conversation list
        const convList = await window.lockin?.sidChatGetConversations?.(undefined, 20);
        if (convList) {
          setConversations(convList);
        }
      }
    } catch (error) {
      console.error('[AgentView] Failed to create new conversation:', error);
    }
  }, [audioPlayback, interactionMode]);
  
  // Load a specific conversation from history
  const handleLoadConversation = useCallback(async (conversationId: string) => {
    try {
      setIsLoadingHistory(true);
      const messages = await window.lockin?.sidChatGetMessages?.(conversationId);
      
      if (messages) {
        const entries: TranscriptEntry[] = messages.map((msg: any) => ({
          id: msg.id,
          role: msg.role as 'user' | 'assistant',
          text: msg.content,
          timestamp: new Date(msg.timestamp).getTime(),
        }));
        setTranscriptHistory(entries);
        setCurrentConversationId(conversationId);
        setShowConversationList(false);
        console.log(`[AgentView] Loaded conversation ${conversationId} with ${entries.length} messages`);
      }
    } catch (error) {
      console.error('[AgentView] Failed to load conversation:', error);
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);
  
  // Delete a conversation
  const handleDeleteConversation = useCallback(async (conversationId: string) => {
    try {
      await window.lockin?.sidChatDeleteConversation?.(conversationId);
      
      // If we deleted the current conversation, create a new one
      if (conversationId === currentConversationId) {
        await handleResetConversation();
      }
      
      // Refresh conversation list
      const convList = await window.lockin?.sidChatGetConversations?.(undefined, 20);
      if (convList) {
        setConversations(convList);
      }
    } catch (error) {
      console.error('[AgentView] Failed to delete conversation:', error);
    }
  }, [currentConversationId, handleResetConversation]);

  // Execute a suggestion
  const handleExecuteSuggestion = useCallback((suggestion: ContextSuggestion) => {
    setTextInput(suggestion.command);
    setSuggestions([]);
    // Auto-submit
    setTimeout(() => {
      if (suggestion.command) {
        processVoiceCommand(suggestion.command);
      }
    }, 100);
  }, [processVoiceCommand]);

  // Cancel active plan
  const handleCancelPlan = useCallback(() => {
    if (activePlan) {
      window.lockin?.sidSendMessage?.({
        type: 'agent:cancel',
        data: { planId: activePlan.id },
        timestamp: Date.now(),
      });
      setActivePlan(null);
    }
  }, [activePlan]);

  // Start autonomous research
  const handleStartResearch = useCallback((query: string, depth: 'quick' | 'standard' | 'comprehensive' = 'standard') => {
    window.lockin?.sidSendMessage?.({
      type: 'agent:research',
      data: { query, depth },
      timestamp: Date.now(),
    });
  }, []);

  // Toggle agent mode
  const handleToggleAgentMode = useCallback(() => {
    setAgentMode(prev => prev === 'assistant' ? 'autonomous' : 'assistant');
  }, []);

  // Handle text input submission
  const handleTextSubmit = useCallback(async () => {
    const text = textInput.trim();
    if (!text || isProcessingVoice) return;
    
    setTextInput('');
    setCurrentTranscript(text);
    await processVoiceCommand(text);
  }, [textInput, isProcessingVoice, processVoiceCommand]);

  // Handle text input key press
  const handleTextKeyPress = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleTextSubmit();
    }
  }, [handleTextSubmit]);


  // ============= Render =============
  
  return (
    <div className={`flex flex-col h-full ${className}`}>
      {/* Simple Header - Status + Mode Toggle + Controls */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-white/5 bg-gradient-to-r from-purple-500/5 to-transparent">
        {/* Left: Sid branding + connection status */}
        <div className="flex items-center gap-2">
          <div 
            className={`w-2 h-2 rounded-full flex-shrink-0 ${
              connectionStatus === 'connected' ? 'bg-green-400' : 
              connectionStatus === 'connecting' ? 'bg-yellow-400 animate-pulse' : 'bg-red-400'
            }`}
          />
          <span className="text-xs font-medium text-white/70">Sid</span>
          {/* Research indicator */}
          {connectionStatus === 'connected' && (researchStatus === 'searching' || researchStatus === 'analyzing' || researchStatus === 'streaming') && (
            <div className="flex items-center gap-1 px-1.5 py-0.5 bg-purple-500/20 rounded-full">
              <Loader2 className="w-2.5 h-2.5 text-purple-400 animate-spin" />
              <span className="text-[10px] text-purple-300">Researching</span>
            </div>
          )}
        </div>
        
        {/* Right: Mode toggle + controls */}
        <div className="flex items-center gap-2">
          {/* Text/Voice toggle */}
          <div className="flex items-center gap-0.5 bg-white/5 rounded-lg p-0.5">
            <button
              onClick={() => setInteractionMode('text')}
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs transition-all ${
                interactionMode === 'text' 
                  ? 'bg-white/15 text-white' 
                  : 'text-white/50 hover:text-white/70'
              }`}
            >
              <MessageCircle className="w-3 h-3" />
              <span>Text</span>
            </button>
            <button
              onClick={() => setInteractionMode('voice')}
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs transition-all ${
                interactionMode === 'voice' 
                  ? 'bg-white/15 text-white' 
                  : 'text-white/50 hover:text-white/70'
              }`}
            >
              <Radio className="w-3 h-3" />
              <span>Voice</span>
            </button>
          </div>
          
          {/* Controls */}
          <div className="flex items-center gap-1">
            <button
              onClick={() => setShowConversationList(!showConversationList)}
              className={`p-1 rounded hover:bg-white/10 transition-colors ${showConversationList ? 'text-purple-400 bg-white/10' : 'text-white/50'}`}
              title="Chat history"
            >
              <MessageSquare className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setIsAudioMuted(!isAudioMuted)}
              className={`p-1 rounded hover:bg-white/10 transition-colors ${isAudioMuted ? 'text-red-400' : 'text-white/50'}`}
            >
              {isAudioMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={() => { handleResetConversation(); setInterimTranscript(''); setResearchStatus('idle'); setResearchSummary(''); setResearchSources([]); setResearchInsights([]); }}
              className="p-1 rounded hover:bg-white/10 transition-colors text-white/50 hover:text-white"
              title="New conversation"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
      
      {/* Conversation History Panel */}
      {showConversationList && (
        <div className="mx-3 mt-2 bg-black/40 border border-white/10 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 border-b border-white/5">
            <span className="text-xs font-medium text-white/70">Chat History</span>
            <button
              onClick={() => setShowConversationList(false)}
              className="p-0.5 hover:bg-white/10 rounded text-white/40"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          <div className="max-h-[200px] overflow-y-auto custom-scrollbar">
            {conversations.length === 0 ? (
              <div className="p-4 text-center text-white/40 text-xs">
                No conversations yet
              </div>
            ) : (
              <div className="p-1">
                {conversations.map((conv) => (
                  <div
                    key={conv.id}
                    className={`flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer transition-colors group ${
                      conv.id === currentConversationId 
                        ? 'bg-purple-500/20 text-purple-200' 
                        : 'hover:bg-white/5 text-white/60'
                    }`}
                    onClick={() => handleLoadConversation(conv.id)}
                  >
                    <MessageSquare className="w-3 h-3 flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs truncate">{conv.title}</p>
                      <p className="text-[9px] text-white/30">
                        {new Date(conv.updated_at).toLocaleDateString()}
                      </p>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteConversation(conv.id);
                      }}
                      className="p-1 opacity-0 group-hover:opacity-100 hover:bg-red-500/20 rounded text-red-400 transition-all"
                      title="Delete conversation"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Disconnected Banner */}
      {connectionStatus === 'disconnected' && (
        <div className="mx-3 mt-2 flex items-center justify-between px-3 py-2 bg-red-500/10 border border-red-500/20 rounded-lg">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-400" />
            <span className="text-xs text-red-300">AI assistant is disconnected</span>
          </div>
          <button
            onClick={() => window.lockin?.sidOrchestratorStatus?.()}
            className="px-2 py-1 text-[10px] bg-red-500/20 hover:bg-red-500/30 text-red-300 rounded transition-colors"
          >
            Retry
          </button>
        </div>
      )}

      {/* ============= VOICE MODE - Minimal & Clean ============= */}
      {interactionMode === 'voice' && (
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Live Transcript Area - Split View */}
          <div className="flex-1 flex flex-col p-3 overflow-hidden">
            {/* Scrollable transcript */}
            <div className="flex-1 overflow-y-auto custom-scrollbar space-y-3 pb-2">
              {/* Empty state - minimal */}
              {transcriptHistory.length === 0 && !isRecording && !isProcessingVoice && (
                <div className="h-full flex items-center justify-center">
                  <p className="text-white/30 text-sm">Tap to speak</p>
                </div>
              )}
              
              {/* Messages - clean bubbles without labels */}
              {transcriptHistory.map((entry) => (
                <div
                  key={entry.id}
                  className={`flex ${entry.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] px-3 py-2 rounded-2xl text-sm ${
                      entry.role === 'user'
                        ? 'bg-purple-500/25 text-white rounded-br-md'
                        : 'bg-white/10 text-white/90 rounded-bl-md'
                    }`}
                  >
                    <p className="leading-relaxed whitespace-pre-wrap">{entry.text}</p>
                  </div>
                </div>
              ))}
              
              {/* Interim transcript - shows real-time speech-to-text while recording */}
              {isRecording && interimTranscript && (
                <div className="flex justify-end">
                  <div className="max-w-[85%] px-3 py-2 rounded-2xl rounded-br-md bg-purple-500/20 text-white/70 text-sm italic">
                    <p className="leading-relaxed">{interimTranscript}</p>
                    <div className="flex items-center gap-1 mt-1">
                      <Mic className="w-3 h-3 text-purple-400 animate-pulse" />
                      <span className="text-[10px] text-purple-400/70">Transcribing...</span>
                    </div>
                  </div>
                </div>
              )}
              
              {/* Listening indicator - only when no interim transcript yet */}
              {isRecording && !interimTranscript && (
                <div className="flex justify-end">
                  <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-purple-500/15 text-purple-300/80">
                    <div className="flex gap-0.5">
                      <span className="w-1.5 h-1.5 bg-purple-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                      <span className="w-1.5 h-1.5 bg-purple-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                      <span className="w-1.5 h-1.5 bg-purple-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                    <span className="text-xs">Listening...</span>
                  </div>
                </div>
              )}
              
              {/* Speaking indicator - shows when AI is speaking */}
              {isSpeaking && (
                <div className="flex justify-start">
                  <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-cyan-500/15 text-cyan-300/80">
                    <Volume2 className="w-4 h-4 animate-pulse" />
                    <span className="text-xs">Speaking...</span>
                  </div>
                </div>
              )}
              
              {/* Processing indicator */}
              {isProcessingVoice && !isSpeaking && !isRecording && (
                <div className="flex justify-start">
                  <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-white/5 text-white/50">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span className="text-xs">Thinking...</span>
                  </div>
                </div>
              )}
            </div>
          </div>
          
          {/* Bottom Control Area - Visualizer + Mic Button */}
          <div className="p-3 pt-0">
            {/* Visualizer */}
            <div className="flex items-center justify-center mb-3">
              <WaveformVisualizer
                audioStream={audioStreamRef.current}
                state={visualizerState}
                width={200}
                height={50}
              />
            </div>
            
            {/* Mic Button - Large & Central */}
            <button
              onClick={handleToggleListening}
              disabled={isProcessingVoice || isSpeaking}
              className={`w-full flex items-center justify-center gap-3 py-4 rounded-2xl transition-all duration-300 ${
                isRecording
                  ? 'bg-gradient-to-r from-cyan-500 to-purple-500 text-white shadow-lg shadow-purple-500/20'
                  : 'bg-white/8 text-white/70 hover:bg-white/12 hover:text-white'
              } disabled:opacity-40 disabled:cursor-not-allowed`}
            >
              {isRecording ? (
                <>
                  <div className="w-4 h-4 bg-white rounded-sm" />
                  <span className="font-medium">Listening</span>
                </>
              ) : isSpeaking ? (
                <>
                  <Volume2 className="w-5 h-5 animate-pulse" />
                  <span className="font-medium">Sid is speaking...</span>
                </>
              ) : isProcessingVoice ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span className="font-medium">Processing...</span>
                </>
              ) : (
                <>
                  <Mic className="w-5 h-5" />
                  <span className="font-medium">Tap to speak</span>
                </>
              )}
            </button>
            
            {/* Error - Inline */}
            {error && (
              <div className="mt-2 flex items-center gap-2 px-3 py-2 bg-red-500/10 rounded-xl text-red-300 text-xs">
                <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                <span className="flex-1 truncate">{error}</span>
                <button onClick={() => setError(null)} className="p-0.5 hover:bg-red-500/20 rounded">
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============= TEXT MODE - Clean Chat ============= */}
      {interactionMode === 'text' && (
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Messages */}
          <div className="flex-1 p-3 overflow-y-auto custom-scrollbar">
            {transcriptHistory.length === 0 ? (
              <div className="h-full flex items-center justify-center">
                <p className="text-white/30 text-sm">
                  {connectionStatus === 'connected' ? 'Type a message' : 'Connecting...'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {transcriptHistory.map((entry) => (
                  <div
                    key={entry.id}
                    className={`flex ${entry.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] px-3 py-2 rounded-2xl text-sm ${
                        entry.role === 'user'
                          ? 'bg-purple-500/25 text-white rounded-br-md'
                          : 'bg-white/10 text-white/90 rounded-bl-md'
                      }`}
                    >
                      <p className="leading-relaxed whitespace-pre-wrap">{entry.text}</p>
                    </div>
                  </div>
                ))}
                
                {/* Processing indicator */}
                {isProcessingVoice && (
                  <div className="flex justify-start">
                    <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-white/5 text-white/50">
                      <Loader2 className="w-4 h-4 animate-spin" />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
          
          {/* Input Area */}
          <div className="p-3 pt-0">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                onKeyPress={handleTextKeyPress}
                placeholder="Message Sid..."
                disabled={isProcessingVoice}
                className="flex-1 px-4 py-3 bg-white/5 border border-white/10 rounded-2xl text-white placeholder-white/30 text-sm focus:outline-none focus:border-purple-500/40 transition-all disabled:opacity-50"
              />
              <button
                onClick={handleTextSubmit}
                disabled={!textInput.trim() || isProcessingVoice}
                className="p-3 rounded-2xl bg-purple-500/20 text-purple-400 hover:bg-purple-500/30 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
              >
                <Send className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      )}
      {/* === END OF TEXT MODE === */}

      {/* ============= RESEARCH RESULTS PANEL (inline, collapsible) ============= */}
      {(researchStatus !== 'idle' || researchSummary || researchSources.length > 0) && (
        <div className="mx-3 mb-2 bg-gradient-to-br from-purple-500/10 to-cyan-500/5 border border-purple-500/20 rounded-xl overflow-hidden">
          {/* Research Header */}
          <div className="flex items-center justify-between px-3 py-2 border-b border-white/5">
            <div className="flex items-center gap-2">
              <Search className="w-3.5 h-3.5 text-purple-400" />
              <span className="text-xs font-medium text-white/70 truncate max-w-[180px]">
                {researchQuery || 'Research Results'}
              </span>
            </div>
            <div className="flex items-center gap-1">
              {(researchStatus === 'searching' || researchStatus === 'analyzing' || researchStatus === 'streaming') && (
                <div className="flex items-center gap-1 px-1.5 py-0.5 bg-purple-500/20 rounded">
                  <Loader2 className="w-2.5 h-2.5 text-purple-400 animate-spin" />
                  <span className="text-[9px] text-purple-300">{researchProgress?.progress || 0}%</span>
                </div>
              )}
              <button
                onClick={() => { setResearchStatus('idle'); setResearchSummary(''); setResearchSources([]); setResearchInsights([]); setResearchQuery(''); }}
                className="p-1 hover:bg-white/10 rounded text-white/40 hover:text-white/60"
                title="Clear research"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
          
          {/* Research Content - Compact */}
          <div className="max-h-[250px] overflow-y-auto custom-scrollbar">
            {/* Summary */}
            {(researchSummary || researchStreamText) && (
              <div className="px-3 py-2 border-b border-white/5">
                <div className="text-xs text-white/80 leading-relaxed">
                  {researchStatus === 'streaming' ? (
                    <>
                      {researchStreamText}
                      <span className="inline-block w-1.5 h-3 bg-purple-400 ml-0.5 animate-pulse" />
                    </>
                  ) : (
                    researchSummary.length > 300 ? researchSummary.slice(0, 300) + '...' : researchSummary
                  )}
                </div>
              </div>
            )}
            
            {/* Key Insights (compact) */}
            {researchInsights.length > 0 && (
              <div className="px-3 py-2 border-b border-white/5">
                <div className="flex items-center gap-1 mb-1.5">
                  <Lightbulb className="w-3 h-3 text-amber-400" />
                  <span className="text-[10px] font-medium text-white/50">Key Insights</span>
                </div>
                <div className="space-y-1">
                  {researchInsights.slice(0, 3).map((insight, idx) => (
                    <div key={idx} className="flex items-start gap-1.5 text-[10px] text-white/60">
                      <CheckCircle className="w-2.5 h-2.5 text-amber-400 mt-0.5 flex-shrink-0" />
                      <span className="line-clamp-2">{insight}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            
            {/* Sources (compact grid) */}
            {researchSources.length > 0 && (
              <div className="px-3 py-2">
                <div className="flex items-center gap-1 mb-1.5">
                  <Globe className="w-3 h-3 text-cyan-400" />
                  <span className="text-[10px] font-medium text-white/50">Sources ({researchSources.length})</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {researchSources.slice(0, 6).map((source) => (
                    <button
                      key={source.id}
                      onClick={() => onOpenResult ? onOpenResult(source.url) : window.lockin?.createTab?.(source.url)}
                      className="flex items-center gap-1.5 px-2 py-1.5 bg-white/5 hover:bg-white/10 rounded text-left transition-colors"
                    >
                      <img
                        src={source.favicon || `https://www.google.com/s2/favicons?domain=${source.domain}&sz=16`}
                        alt=""
                        className="w-3 h-3 rounded flex-shrink-0"
                        onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                      />
                      <span className="text-[10px] text-white/70 truncate">{source.title}</span>
                    </button>
                  ))}
                </div>
                {researchSources.length > 6 && (
                  <button 
                    onClick={() => researchSources.slice(6).forEach(s => window.lockin?.createTab?.(s.url))}
                    className="w-full mt-1.5 py-1 text-[10px] text-purple-400 hover:text-purple-300 transition-colors"
                  >
                    Open {researchSources.length - 6} more sources...
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Error Display - Shared */}
      {error && (
        <div className="mx-3 mb-2 flex items-center gap-2 px-3 py-2 bg-red-500/10 border border-red-500/30 rounded-xl text-red-300 text-xs">
          <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
          <span className="flex-1 truncate">{error}</span>
          <button onClick={() => setError(null)} className="p-0.5 hover:bg-red-500/20 rounded">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Active Action Plan Display - Shared */}
      {activePlan && (
        <div className="mx-3 mb-2 px-3 py-2.5 bg-gradient-to-r from-purple-500/10 to-cyan-500/5 border border-purple-500/20 rounded-xl">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-purple-400" />
              <span className="text-sm font-medium text-white/90">
                {activePlan.status === 'executing' ? 'Executing Plan' : 
                 activePlan.status === 'completed' ? '✅ Plan Complete' :
                 activePlan.status === 'failed' ? '❌ Plan Failed' : 'Planning'}
              </span>
            </div>
            {activePlan.status === 'executing' && (
              <button
                onClick={handleCancelPlan}
                className="px-2 py-0.5 text-xs bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded transition-colors"
              >
                Cancel
              </button>
            )}
          </div>
          <p className="text-xs text-white/60 mb-2">{activePlan.goal}</p>
          <div className="space-y-1.5">
            {activePlan.steps.slice(0, 5).map((step, idx) => (
              <div key={step.id} className="flex items-center gap-2">
                <div className="flex-shrink-0">
                  {step.status === 'completed' ? (
                    <CheckCircle className="w-3.5 h-3.5 text-green-400" />
                  ) : step.status === 'running' ? (
                    <Loader2 className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
                  ) : step.status === 'failed' ? (
                    <AlertCircle className="w-3.5 h-3.5 text-red-400" />
                  ) : (
                    <Circle className="w-3.5 h-3.5 text-white/30" />
                  )}
                </div>
                <span className={`text-xs ${
                  step.status === 'completed' ? 'text-green-400/70' :
                  step.status === 'running' ? 'text-cyan-400' :
                  step.status === 'failed' ? 'text-red-400/70' :
                  'text-white/40'
                }`}>
                  {idx + 1}. {step.description}
                </span>
              </div>
            ))}
            {activePlan.steps.length > 5 && (
              <div className="text-xs text-white/30 pl-5">
                +{activePlan.steps.length - 5} more steps...
              </div>
            )}
          </div>
          <div className="mt-2 h-1 bg-white/10 rounded-full overflow-hidden">
            <div 
              className="h-full bg-gradient-to-r from-purple-500 to-cyan-500 transition-all duration-300"
              style={{ width: `${(activePlan.completedSteps / activePlan.totalSteps) * 100}%` }}
            />
          </div>
          <div className="text-[10px] text-white/40 mt-1 text-right">
            {activePlan.completedSteps}/{activePlan.totalSteps} steps
          </div>
        </div>
      )}

      {/* Autonomous Research Progress - Shared */}
      {autonomousResearch && (
        <div className="mx-3 mb-2 px-3 py-2.5 bg-gradient-to-r from-blue-500/10 to-purple-500/5 border border-blue-500/20 rounded-xl">
          <div className="flex items-center gap-2 mb-2">
            <BookOpen className="w-4 h-4 text-blue-400" />
            <span className="text-sm font-medium text-white/90">
              {autonomousResearch.status === 'completed' ? '🔬 Research Complete' : 'Researching...'}
            </span>
          </div>
          <p className="text-xs text-white/60 mb-2">"{autonomousResearch.query}"</p>
          {autonomousResearch.status !== 'completed' && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs text-white/40">
                <span>{autonomousResearch.status === 'searching' ? '🔍 Searching sources...' :
                       autonomousResearch.status === 'analyzing' ? '📊 Analyzing content...' :
                       autonomousResearch.status === 'summarizing' ? '✍️ Creating summary...' :
                       'Processing...'}</span>
                <span>{autonomousResearch.progress}%</span>
              </div>
              <div className="h-1 bg-white/10 rounded-full overflow-hidden">
                <div 
                  className="h-full bg-gradient-to-r from-blue-500 to-purple-500 transition-all duration-300"
                  style={{ width: `${autonomousResearch.progress}%` }}
                />
              </div>
            </div>
          )}
          {autonomousResearch.keyFindings && autonomousResearch.keyFindings.length > 0 && (
            <div className="mt-2 pt-2 border-t border-white/10">
              <span className="text-[10px] text-white/50 uppercase tracking-wide">Key Findings:</span>
              <ul className="mt-1 space-y-0.5">
                {autonomousResearch.keyFindings.slice(0, 3).map((finding, idx) => (
                  <li key={idx} className="text-xs text-white/70 flex items-start gap-1">
                    <span className="text-blue-400">•</span>
                    <span>{finding}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Smart Suggestions - Show when idle and not researching */}
      {suggestions.length > 0 && showSuggestions && !activePlan && !autonomousResearch && !isProcessingVoice && !isRecording && researchStatus === 'idle' && (
        <div className="mx-3 mb-2 px-3 py-2 bg-white/3 border border-white/5 rounded-xl">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-1.5">
              <Lightbulb className="w-3.5 h-3.5 text-yellow-400" />
              <span className="text-xs font-medium text-white/70">Suggestions</span>
            </div>
            <button 
              onClick={() => setShowSuggestions(false)}
              className="p-0.5 hover:bg-white/10 rounded text-white/30 hover:text-white/50"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          <div className="grid gap-1.5">
            {suggestions.slice(0, 3).map((suggestion) => (
              <button
                key={suggestion.id}
                onClick={() => handleExecuteSuggestion(suggestion)}
                className="flex items-center gap-2 px-2 py-1.5 bg-white/5 hover:bg-white/10 rounded-lg text-left transition-colors group"
              >
              <div className={`flex-shrink-0 p-1 rounded ${
                suggestion.type === 'action' ? 'bg-purple-500/20 text-purple-400' :
                suggestion.type === 'research' ? 'bg-blue-500/20 text-blue-400' :
                suggestion.type === 'navigation' ? 'bg-green-500/20 text-green-400' :
                'bg-orange-500/20 text-orange-400'
              }`}>
                {suggestion.type === 'action' ? <Zap className="w-3 h-3" /> :
                 suggestion.type === 'research' ? <Search className="w-3 h-3" /> :
                 suggestion.type === 'navigation' ? <Target className="w-3 h-3" /> :
                 <Brain className="w-3 h-3" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-medium text-white/80 truncate">{suggestion.title}</div>
                <div className="text-[10px] text-white/40 truncate">{suggestion.description}</div>
              </div>
              <Play className="w-3 h-3 text-white/30 group-hover:text-white/60 flex-shrink-0" />
            </button>
          ))}
          </div>
        </div>
      )}

    </div>
  );
};

export default AgentView;

