# Voice Assistant Pipeline Audit

## Complete Pipeline Flow

```
┌─────────────────────────────────────────────────────────────────────────┐
│ STAGE 1: USER VOICE INPUT                                               │
│ Frontend: useVoiceRecorder.ts                                           │
│ - Captures microphone audio via Web Audio API                           │
│ - Voice Activity Detection (VAD) using RMS threshold                    │
│ - Silence duration: 600ms (configurable)                                │
│ - Records as WebM/Opus format                                           │
│ Status: ✅ WORKING                                                      │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ STAGE 2: SPEECH-TO-TEXT (STT)                                           │
│ Main: voice/stt-service.ts                                              │
│ - IPC: voice:stt:transcribe                                             │
│ - Uses OpenAI Whisper API (whisper-1)                                   │
│ - Supports retry logic (3 attempts)                                     │
│ - Validates audio size/duration                                         │
│ Status: ✅ WORKING                                                      │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ STAGE 3: AI PROCESSING                                                  │
│ Main: sid-orchestrator-service.ts                                       │
│ - IPC: sidSendMessage                                                   │
│ - Sends to Sid 2.0 backend via WebSocket                                │
│ - Backend: GPT-4 with tool calling                                      │
│ - Returns response text + tool calls                                    │
│ Status: ✅ WORKING (requires backend connection)                        │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ STAGE 4: TOOL EXECUTION                                                 │
│ Main: sid-orchestrator-service.ts executeTools()                        │
│ - 30+ browser tools implemented                                         │
│ - Research tools use LOCAL research-service.ts                          │
│ - summarize_page uses OpenAI GPT-4o-mini                                │
│ Status: ✅ WORKING (fixed in this session)                              │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ STAGE 5: TEXT-TO-SPEECH (TTS)                                           │
│ Main: voice/tts-service.ts                                              │
│ - IPC: voice:tts:generate-stream-start                                  │
│ - Events: voice:tts:stream-chunk, voice:tts:stream-complete             │
│ - Uses OpenAI TTS API (tts-1)                                           │
│ - Streams MP3 audio chunks                                              │
│ Status: ✅ WORKING                                                      │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ STAGE 6: AUDIO PLAYBACK                                                 │
│ Frontend: useAudioPlayback.ts                                           │
│ - Receives chunks via IPC events                                        │
│ - Decodes MP3 using Web Audio API decodeAudioData                       │
│ - Queues and plays seamlessly                                           │
│ - Signals completion for turn-taking                                    │
│ Status: ✅ WORKING                                                      │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ STAGE 7: TURN-TAKING                                                    │
│ Frontend: AgentView.tsx                                                 │
│ - onVoiceTtsStreamComplete triggers auto-restart                        │
│ - 200ms delay before next turn                                          │
│ - Checks: voice mode, not muted, not recording                          │
│ Status: ✅ WORKING                                                      │
└─────────────────────────────────────────────────────────────────────────┘
```

## Edge Cases Handled

### Stage 1: Voice Recording
| Edge Case | Handling |
|-----------|----------|
| No microphone | Error message: "No microphone found" |
| Permission denied | Error message: "Microphone permission denied" |
| Mic in use | Error message: "Microphone is already in use" |
| Too short speech | Discard if < 200ms (minSpeechDuration) |
| Audio blob < 1KB | Error: "Audio too short. Please speak longer." |

### Stage 2: STT
| Edge Case | Handling |
|-----------|----------|
| No API key | Throws error: "OpenAI API key not set" |
| Empty result | Retry up to 3 times with 500ms delay |
| Audio too large | Validates < 25MB before sending |
| Network error | Retry with exponential backoff |

### Stage 3: AI Processing
| Edge Case | Handling |
|-----------|----------|
| Backend disconnected | Shows "Reconnect" button |
| Empty transcript | Returns early, no processing |
| Timeout | 30s default timeout |

### Stage 4: Tool Execution
| Edge Case | Handling |
|-----------|----------|
| No active tab | Returns: "No active tab with content" |
| Unknown tool | Returns: "Unknown tool: {name}" |
| Tool error | Catches and returns error message |

### Stage 5: TTS
| Edge Case | Handling |
|-----------|----------|
| No API key | Throws error: "TTS API key not configured" |
| Stream error | Emits voice:tts:stream-error event |
| No window | Logs error, doesn't crash |

### Stage 6: Audio Playback
| Edge Case | Handling |
|-----------|----------|
| AudioContext suspended | Auto-resumes on user gesture |
| Decode error | Logs warning, continues |
| Queue overflow | Max 50 chunks in queue |

### Stage 7: Turn-Taking
| Edge Case | Handling |
|-----------|----------|
| Text mode | No auto-restart |
| Audio muted | No auto-restart |
| Already recording | No restart |
| Fallback timeout | 10s max wait for audio finish |

## Files Audited

| File | Lines | Status |
|------|-------|--------|
| `useVoiceRecorder.ts` | 471 | ✅ Comprehensive |
| `useAudioPlayback.ts` | 607 | ✅ Comprehensive |
| `AgentView.tsx` | 2037 | ✅ Full pipeline |
| `stt-service.ts` | 455 | ✅ With retry |
| `tts-service.ts` | 973 | ✅ Multi-provider |
| `voice-ipc-handlers.ts` | 562 | ✅ All handlers |
| `sid-orchestrator-service.ts` | 3810 | ✅ Fixed research |

## Remaining Improvements

1. **Streaming STT** - Currently batch-only, could add real-time streaming
2. **Better error recovery** - Auto-reconnect on backend disconnect
3. **Interrupt handling** - User can interrupt AI mid-speech
4. **Multi-language** - STT supports it, but not exposed in UI
