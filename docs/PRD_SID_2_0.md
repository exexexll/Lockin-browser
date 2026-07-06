# PRD: Sid 2.0 - Voice AI Browser Orchestrator

## 1. Executive Summary
Sid 2.0 is a complete reimagining of the Lockin Browser AI companion. It moves away from a simple "sassy" extension to a core, voice-first browser orchestrator. Sid 2.0 lives in a dedicated Sidebar view, powered by a standalone high-performance backend, and possesses full agency to control browser components, conduct deep multi-source research, and visualize information through interactive gadgets.

---

## 2. Core Vision & Philosophy
- **Agency over Interaction**: Sid is not just a chatbot; it is an agent that *does* things for the user.
- **Voice-First**: Primary interaction via real-time voice with zero-latency visual feedback.
- **Intelligence Tiers**: Toggle between "Regular" (efficiency) and "Deep Research" (GPT-o1/o3 level reasoning).
- **Zero Slop**: High-fidelity UI, robust tool-calling, and exhaustive edge-case handling.

---

## 3. Architecture & Infrastructure

### 3.1 Standalone AI Backend
- **Technology Stack**: Node.js (Fastify) + WebSockets (WSS).
- **Independence**: Deployable as a separate service (Docker/Cloud).
- **Authentication**: JWT-based handshake between Browser and Backend.
- **State Management**: Maintains a real-time "Shadow DOM" of the browser state (active tabs, history, sessions).

### 3.2 Tool-Calling System (Browser agency)
Sid 2.0 can access and control the following components via a secure IPC bridge:
- **Tab Management**: `createTab`, `closeTab`, `organizeTabsByTopic`, `groupTabsIntoAlbum`.
- **Navigation**: `navigate(url)`, `goBack`, `goForward`.
- **Browser Features**: `toggleCleanse`, `applyBoostStyle`, `startFocusSession`, `setFocusLock`.
- **Contextual Reading**: `readCurrentPageContent`, `summarizeViewport`, `extractKeyFacts`.

---

## 4. UI/UX Specifications

### 4.1 Window Switcher (Top Bar Gadget)
- **Visuals**: A sleek, pill-shaped toggle at the top of the browser.
- **Toggles**: [ BROWSE ] | [ AGENT ]
- **Keyboard Navigation**:
    - Focus on Sidebar + `ArrowRight` -> Switch to Agent View.
    - Focus on Sidebar + `ArrowLeft` -> Switch to Browse View.
- **Transitions**: Smooth horizontal slide animation between views.

### 4.2 Agent Sidebar View (The "Cockpit")
The second tab in the left sidebar hosts the Sid 2.0 interface.

#### 4.2.1 Circular Audio Visualizer (The Gadget)
- **Position**: Fixed at the top of the Agent tab.
- **Visuals**:
    - Central core: AI status indicator (thinking, listening, idle).
    - Perimeter: Dynamic frequency bars that respond to audio input.
    - Outer glow: Dynamic "pulse" effect synced to volume RMS.
- **Performance**: Rendered via HTML5 Canvas to ensure <1% CPU usage.
- **Interaction**: Click to toggle mute/listen; Drag to reorder gadgets.

#### 4.2.2 Search Results & Link Cards
- **Link Cards**: Visual cards for search results including:
    - Favicon + Domain.
    - Page Title.
    - AI-generated snippet.
    - **Screenshot Preview**: High-quality thumbnail of the destination page.
- **Interactions**:
    - **Drag-to-Viewport**: Drag a card into the main browser area to open it in a new tab.
    - **Agent Commands**: "Sid, open the first three results and put them in a 'Competitor Research' album."

---

## 5. Intelligence & Research Modes

### 5.1 Deep Research Mode
- **Model**: OpenAI GPT-o1 or GPT-o3 (latest reasoning models).
- **Workflow**: Recursive search, multi-step planning, and cross-referencing between sources.
- **Output**: Long-form structured reports with citations.

### 5.2 Multi-Source Search Integration
Sid 2.0 aggregates data from:
- **SerpAPI**: General web, Google Scholar, and Google News.
- **Apify**: Specialized scraping for Amazon (products), LinkedIn (profiles), and custom domains.
- **X API**: Real-time news trends and social sentiment.
- **Reddit API**: Community-driven discussions and "honest" reviews.

---

## 6. Functional Requirements

| ID | Requirement | Detail |
|:---|:---|:---|
| **FR-01** | Legacy Removal | Delete all "Sass Level," "Annoying Mode," and legacy roast templates. |
| **FR-02** | Voice Processing | Real-time STT (Speech-to-Text) and TTS (Text-to-Speech) via OpenAI Whisper/V3. |
| **FR-03** | Visual Link Cards | Generate automated screenshots for every top-tier research result. |
| **FR-04** | Tool Reliability | Implement "Chain-of-Verification" for tool calls to prevent accidental tab closing. |
| **FR-05** | Backend Sync | Automatic reconnection logic for WebSocket with exponential backoff. |

---

## 7. Edge Cases & Error Handling

### 7.1 Networking
- **Backend Offline**: Visualizer shows a "Disconnected" state (grey pulse); provides a local fallback for basic navigation commands.
- **API Rate Limits**: Sid informs the user if X/Reddit APIs are throttled and suggests switching to general web search.

### 7.2 UI/UX
- **Small Screens**: Sidebar gadgets collapse into a "compact mode" visualizer if height is restricted.
- **Input Conflict**: Voice listening auto-pauses if the user starts typing in the URL bar to prevent command collision.

---

## 8. Implementation Roadmap (Planning)

### Phase 1: The Great Cleanup
- Strip legacy Sid code from `sid-service.ts`, `sid-memory.ts`, and `extension-service.ts`.
- Remove Sid from the built-in extension registry.

### Phase 2: The Infrastructure
- Setup standalone Fastify backend.
- Establish WSS protocol for state sync and tool calling.

### Phase 3: The Sidebar & Gadget UI
- Build the React components for the new Sidebar Tab.
- Implement the Canvas-based Audio Visualizer.
- Add keyboard navigation logic to `App.tsx`.

### Phase 4: The Agent Core
- Integrate OpenAI Tool-Calling.
- Connect SerpAPI, Apify, X, and Reddit.
- Build the "Screenshot Service" for link card previews.

---

## 9. Success Metrics
- **CPU Impact**: <2% total overhead for visualizer.
- **Command Accuracy**: >95% success rate for browser control tools.
- **Latency**: <500ms from voice end to AI thinking visualization.
