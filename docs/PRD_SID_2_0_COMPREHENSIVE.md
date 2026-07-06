# PRD: Sid 2.0 - The Voice AI Browser Orchestrator

## 1. Document Control & Vision
- **Version**: 2.0.0
- **Status**: Final Specification
- **Mandate**: 200% Effort / Zero Slop / Comprehensive Coverage
- **Core Vision**: Transform Sid from a "sassy companion extension" into a **standalone voice-enabled browser agency**. Sid 2.0 is the brain of the Lockin Browser, capable of observing, planning, and executing any browser action through a high-performance standalone backend.

---

## 2. Executive Summary
Sid 2.0 replaces the legacy "Sid" extension and the "Research Concierge" feature. It introduces a separate backend server connected via WebSockets, a dedicated Sidebar Tab (The Cockpit), a real-time low-CPU circular audio visualizer, and a robust tool-calling system. Users can switch between "Regular" and "Deep Research" (GPT-o1/o3) modes, with multi-source search integration (SerpAPI, Apify, X, Reddit) and visual search result cards featuring real-time screenshot previews and drag-to-viewport interactions.

---

## 3. The "Great Cleanup": Legacy Eradication Plan
All legacy "Sid" code associated with "sass levels," "roasting," and "annoying mode" must be purged to make way for the professional-grade orchestrator.

### 3.1 Code Purge List
- **`src/main/services/sid-service.ts`**:
    - REMOVE: `ROAST_TEMPLATES` constant.
    - REMOVE: `EXCUSE_RESPONSES` constant.
    - REMOVE: `sassLevel` property from `SidConfig`.
    - REMOVE: `generateRoast()`, `generateAIRoast()`, and all related sarcasm logic.
- **`src/renderer/components/Sidebar.tsx`**:
    - REMOVE: Legacy Sid settings toggle and "Sass" sliders.
- **Extension Script Registry**:
    - REMOVE: Sid from the "built-in extensions" list in `extension-service.ts`.
- **Database**:
    - MIGRATION: Delete `sid_roasts` or `sid_memory` tables that store sarcasm history.

---

## 4. System Architecture

### 4.1 Standalone AI Backend (The Brain)
- **Framework**: Fastify (Node.js) for high-throughput, low-latency API handling.
- **Communication**: WebSockets (Secure WSS) for real-time bidirectional audio and state sync.
- **Independence**: The backend is built to be deployable on AWS Lambda, Google Cloud Run, or a dedicated VPS. It is decoupled from the Electron lifecycle.
- **State Shadowing**: The backend maintains a "State Shadow" of the browser (active tabs, session status, URL history) to provide context to the LLM without constant querying.

### 4.2 Browser Agency (The Muscle)
Sid 2.0 interacts with the browser via a **Tool-Calling IPC Bridge**. 
- **Main Process Handler**: `sid-orchestrator-service.ts`.
- **Capabilities**:
    - **Tab Agency**: Open, close, move, group, and rename tabs.
    - **Content Agency**: Read DOM, extract text, detect interactive elements.
    - **Feature Agency**: Trigger Cleanse, modify Boost CSS, start/stop Focus Sessions, activate Focus Lock.
    - **Navigation Agency**: Deep-link to URLs, handle form filling, automated search.

---

## 5. Feature Deep-Dive: Sid 2.0 "The Cockpit" (Sidebar Tab 2)

### 5.1 The View Switcher (Global UI)
- **Component**: A high-fidelity toggle gadget.
- **Location**: Top Bar (Horizontal center) or Sidebar top (Configurable).
- **Toggles**: `BROWSE` (Standard View) | `AGENT` (The Cockpit).
- **Keyboard Shortcut**: 
    - Focused Sidebar + `ArrowRight` -> Slide to Agent.
    - Focused Sidebar + `ArrowLeft` -> Slide to Browse.
- **Animation**: 300ms horizontal translation with `ease-in-out` quintic curve.

### 5.2 The Circular Audio Visualizer (The Gadget)
The visualizer is the focal point of the Agent view. It must be high-fidelity yet consume <1% CPU.

#### 5.2.1 Mathematical & Performance Specification
- **Engine**: HTML5 Canvas with `OffscreenCanvas` rendered in a Web Worker.
- **Analysis**: Web Audio API `AnalyserNode`.
- **Visual Logic**:
    - **Center Circle**: Radius `R`. Color pulses based on Volume RMS.
    - **Outer Ring**: `N` frequency bars arranged in a circle. Height `H = f(frequency_bin)`.
    - **Glow Effect**: Layered radial gradients with `globalCompositeOperation = 'screen'`.
- **States**:
    - `IDLE`: Subtle, slow breathing pulse (indigo/blue).
    - `LISTENING`: Active frequency bars (cyan/purple).
    - `THINKING`: Rotating "loading" orbiters around the core (violet).
    - `SPEAKING`: Visualizer pulses in sync with the AI's TTS output (white/gold).

### 5.3 Multi-Source Research Engine
Sid 2.0 does not just search Google; it synthesizes the entire web.

#### 5.3.1 Search Tiers
1. **Regular Mode**: Fast, efficient search using GPT-4o-mini / GPT-4o.
2. **Deep Research Mode**: High-reasoning search using GPT-o1 or GPT-o3. Performs recursive planning (e.g., "Step 1: Find competitors. Step 2: Compare pricing. Step 3: Check Reddit for honest reviews").

#### 5.3.2 Integrated APIs
- **SerpAPI**: Organic Google results, Knowledge Graph, News, and Scholar.
- **Apify**: For site-specific deep-scraping.
    - *Amazon*: Extract price history, reviews, and specs.
    - *LinkedIn*: Extract professional background/company data.
- **X API**: Real-time social trends and breaking news.
- **Reddit API**: Extracting "The Human Perspective" (pros/cons from subreddits).

### 5.4 Search Results Visualization (Link Cards)
Results are displayed as rich "Link Cards" in the Agent sidebar.

- **Link Card Spec**:
    - **Favicon + Domain**: Top-left branding.
    - **Title**: Clean, bolded typography.
    - **AI Snippet**: A 2-sentence summary of *why* this result matters to the user's specific query.
    - **Screenshot Preview**: A high-quality thumbnail of the page.
- **Interaction**:
    - **Hover**: Card expands to show "Key Insights" (3 bullet points).
    - **Drag-to-Viewport**: User drags card into the center browser area -> Tab opens instantly.
    - **Agent Orchestration**: "Sid, open the Reddit results and close all existing tabs."

---

## 6. Functional Requirements (FR)

| ID | Requirement | Detail |
|:---|:---|:---|
| **FR-01** | Real-Time Voice | Latency between user silence and AI processing < 200ms using VAD (Voice Activity Detection). |
| **FR-02** | Contextual Awareness | Sid 2.0 must know what the user is currently looking at (URL, active text selection, focused field). |
| **FR-03** | Autonomous Planning | In Deep Research, Sid must generate a "Research Plan" visible to the user before executing. |
| **FR-04** | Tool-Call Confirmation | High-impact actions (e.g., "Close all tabs") require a voice/visual confirmation. |
| **FR-05** | Persistent Memory | Sid must remember previous research goals across sessions via the standalone backend database. |

---

## 7. Non-Functional Requirements (NFR)

| ID | Requirement | Detail |
|:---|:---|:---|
| **NFR-01** | Performance | Sidebar Agent View must not exceed 50MB RAM or 2% CPU during idle. |
| **NFR-02** | Reliability | WebSocket must implement exponential backoff reconnection (1s, 2s, 4s, 8s, 16s). |
| **NFR-03** | Accessibility | High-contrast visualizer modes for users with visual impairments. |
| **NFR-04** | Portability | Standalone backend must be deployable via Docker Compose in under 5 minutes. |

---

## 8. Browser Control Domain (The Tool-Calling Map)

Sid 2.0 has agency over the following domains:

### 8.1 Tab Domain
- `create_tab(url)`
- `close_tab(id)`
- `duplicate_tab(id)`
- `group_tabs(ids, album_name)`
- `summarize_all_tabs()`

### 8.2 Navigation Domain
- `navigate_to(url)`
- `go_back()`
- `go_forward()`
- `scroll_to_element(selector)`
- `click_element(selector)`

### 8.3 Browser Feature Domain
- `activate_cleanse(mode)`
- `apply_boost_theme(theme_json)`
- `start_focus_session(goal, duration)`
- `set_focus_lock(enabled)`

### 8.4 Search & Research Domain
- `perform_web_search(query, engines[])`
- `perform_deep_research(complex_query)`
- `generate_report(format: 'markdown' | 'pdf')`

---

## 9. Edge Case Matrix & Error Recovery

| Scenario | Sid 2.0 Behavior |
|:---|:---|
| **User starts typing during voice listening** | Sid automatically pauses microphone; UI shows "Keyboard input detected - Voice paused." |
| **Backend becomes unreachable** | Visualizer turns grey; Sid provides a text-only "Local Mode" for basic navigation tools. |
| **API Key exhaustion (OpenAI/SerpAPI)** | Sid informs the user via voice: "I'm experiencing a high volume of requests, switching to basic mode." |
| **Conflicting commands** | "Sid, open Google and close all tabs." Sid executes sequentially: 1. Close tabs, 2. Open Google (to ensure the new tab stays open). |
| **Deep Research finds no relevant sources** | Sid doesn't hallucinate; it informs the user and asks for a query refinement. |

---

## 10. Security & Privacy Model
- **Local-First Processing**: Sensitive data (passwords, cookies) are NEVER sent to the AI backend.
- **Redaction Engine**: The IPC bridge strips sensitive patterns from page content before sending it to the LLM.
- **Opt-In Listening**: Microphone is only active when the "Agent" tab is visible or a global hotkey is pressed.
- **Audio Disposal**: No voice recordings are stored on the standalone backend; only text transcripts for context.

---

## 11. User Case Scenarios (End-to-End)

### 11.1 The "Market Researcher"
1. User switches to **Agent View**.
2. **Action**: "Sid, find me the top 5 competitors for high-end mechanical keyboards. Use Reddit for reviews and Apify for Amazon pricing."
3. **Execution**: Sid plans the search -> hits SerpAPI for domains -> hits Reddit for sentiment -> hits Apify for price data.
4. **Result**: A grid of Link Cards appears. Sid provides a voice summary: "The Keychron Q series is the crowd favorite on Reddit, but GMMK Pro has better pricing on Amazon today."
5. **Final**: User drags the top 3 cards into the viewport to compare details.

### 11.2 The "Distracted Worker"
1. User is in a **Focus Session**.
2. **Detection**: Sid detects the user has been scrolling YouTube for 10 minutes.
3. **Voice Action**: Sid (voice only): "Hey, you're 20 minutes into your 'Write Q1 Report' goal. Want me to summarize that YouTube video so you can get back to it?"
4. **User Action**: "Yeah, thanks Sid."
5. **Execution**: Sid summarizes the video in the sidebar and prompts the user to close the tab.

---

## 12. Implementation Roadmap

### Phase 1: The Great Cleanup (Week 1)
- Delete all legacy Sid service code and registry entries.
- Implement the "View Switcher" gadget and keyboard navigation.

### Phase 2: The Core Infrastructure (Week 2)
- Build the **Fastify Backend** with WebSocket support.
- Implement the **State Shadowing** logic in Electron main process.
- Build the **Worker-based Audio Visualizer** gadget.

### Phase 3: Intelligence & Agency (Week 3)
- Integrate OpenAI Function Calling.
- Map the "Browser Control Domain" to IPC calls.
- Connect SerpAPI, Apify, X, and Reddit.

### Phase 4: Visual Research (Week 4)
- Build the "Link Card" UI with drag-and-drop support.
- Implement the "Screenshot Service" on the backend.
- Replace the old Research Concierge UI with the new Agent Cockpit.

---

## 13. Verifiable Success Metrics
- **Latency**: Voice-to-Action lag < 800ms.
- **CPU**: Chrome Task Manager shows < 1.5% CPU for the visualizer worker.
- **Accuracy**: 100% success rate on "Deterministic Tools" (e.g., `create_tab`).
- **Satisfaction**: 0% legacy sass code remaining in the repository.

# PRD: Sid 2.0 - The Voice AI Browser Orchestrator

## 1. Document Control & Vision
- **Version**: 2.0.0
- **Status**: Final Specification
- **Mandate**: 200% Effort / Zero Slop / Comprehensive Coverage
- **Core Vision**: Transform Sid from a "sassy companion extension" into a **standalone voice-enabled browser agency**. Sid 2.0 is the brain of the Lockin Browser, capable of observing, planning, and executing any browser action through a high-performance standalone backend.

---

## 2. Executive Summary
Sid 2.0 replaces the legacy "Sid" extension and the "Research Concierge" feature. It introduces a separate backend server connected via WebSockets, a dedicated Sidebar Tab (The Cockpit), a real-time low-CPU circular audio visualizer, and a robust tool-calling system. Users can switch between "Regular" and "Deep Research" (GPT-o1/o3) modes, with multi-source search integration (SerpAPI, Apify, X, Reddit) and visual search result cards featuring real-time screenshot previews and drag-to-viewport interactions.

---

## 3. The "Great Cleanup": Legacy Eradication Plan
All legacy "Sid" code associated with "sass levels," "roasting," and "annoying mode" must be purged to make way for the professional-grade orchestrator.

### 3.1 Code Purge List
- **`src/main/services/sid-service.ts`**:
    - REMOVE: `ROAST_TEMPLATES` constant.
    - REMOVE: `EXCUSE_RESPONSES` constant.
    - REMOVE: `sassLevel` property from `SidConfig`.
    - REMOVE: `generateRoast()`, `generateAIRoast()`, and all related sarcasm logic.
- **`src/renderer/components/Sidebar.tsx`**:
    - REMOVE: Legacy Sid settings toggle and "Sass" sliders.
- **Extension Script Registry**:
    - REMOVE: Sid from the "built-in extensions" list in `extension-service.ts`.
- **Database**:
    - MIGRATION: Delete `sid_roasts` or `sid_memory` tables that store sarcasm history.

---

## 4. System Architecture

### 4.1 Standalone AI Backend (The Brain)
- **Framework**: Fastify (Node.js) for high-throughput, low-latency API handling.
- **Communication**: WebSockets (Secure WSS) for real-time bidirectional audio and state sync.
- **Independence**: The backend is built to be deployable on AWS Lambda, Google Cloud Run, or a dedicated VPS. It is decoupled from the Electron lifecycle.
- **State Shadowing**: The backend maintains a "State Shadow" of the browser (active tabs, session status, URL history) to provide context to the LLM without constant querying.

### 4.2 Browser Agency (The Muscle)
Sid 2.0 interacts with the browser via a **Tool-Calling IPC Bridge**. 
- **Main Process Handler**: `sid-orchestrator-service.ts`.
- **Capabilities**:
    - **Tab Agency**: Open, close, move, group, and rename tabs.
    - **Content Agency**: Read DOM, extract text, detect interactive elements.
    - **Feature Agency**: Trigger Cleanse, modify Boost CSS, start/stop Focus Sessions, activate Focus Lock.
    - **Navigation Agency**: Deep-link to URLs, handle form filling, automated search.

---

## 5. Feature Deep-Dive: Sid 2.0 "The Cockpit" (Sidebar Tab 2)

### 5.1 The View Switcher (Global UI)
- **Component**: A high-fidelity toggle gadget.
- **Location**: Top Bar (Horizontal center) or Sidebar top (Configurable).
- **Toggles**: `BROWSE` (Standard View) | `AGENT` (The Cockpit).
- **Keyboard Shortcut**: 
    - Focused Sidebar + `ArrowRight` -> Slide to Agent.
    - Focused Sidebar + `ArrowLeft` -> Slide to Browse.
- **Animation**: 300ms horizontal translation with `ease-in-out` quintic curve.

### 5.2 The Circular Audio Visualizer (The Gadget)
The visualizer is the focal point of the Agent view. It must be high-fidelity yet consume <1% CPU.

#### 5.2.1 Mathematical & Performance Specification
- **Engine**: HTML5 Canvas with `OffscreenCanvas` rendered in a Web Worker.
- **Analysis**: Web Audio API `AnalyserNode`.
- **Visual Logic**:
    - **Center Circle**: Radius `R`. Color pulses based on Volume RMS.
    - **Outer Ring**: `N` frequency bars arranged in a circle. Height `H = f(frequency_bin)`.
    - **Glow Effect**: Layered radial gradients with `globalCompositeOperation = 'screen'`.
- **States**:
    - `IDLE`: Subtle, slow breathing pulse (indigo/blue).
    - `LISTENING`: Active frequency bars (cyan/purple).
    - `THINKING`: Rotating "loading" orbiters around the core (violet).
    - `SPEAKING`: Visualizer pulses in sync with the AI's TTS output (white/gold).

### 5.3 Multi-Source Research Engine
Sid 2.0 does not just search Google; it synthesizes the entire web.

#### 5.3.1 Search Tiers
1. **Regular Mode**: Fast, efficient search using GPT-4o-mini / GPT-4o.
2. **Deep Research Mode**: High-reasoning search using GPT-o1 or GPT-o3. Performs recursive planning (e.g., "Step 1: Find competitors. Step 2: Compare pricing. Step 3: Check Reddit for honest reviews").

#### 5.3.2 Integrated APIs
- **SerpAPI**: Organic Google results, Knowledge Graph, News, and Scholar.
- **Apify**: For site-specific deep-scraping.
    - *Amazon*: Extract price history, reviews, and specs.
    - *LinkedIn*: Extract professional background/company data.
- **X API**: Real-time social trends and breaking news.
- **Reddit API**: Extracting "The Human Perspective" (pros/cons from subreddits).

### 5.4 Search Results Visualization (Link Cards)
Results are displayed as rich "Link Cards" in the Agent sidebar.

- **Link Card Spec**:
    - **Favicon + Domain**: Top-left branding.
    - **Title**: Clean, bolded typography.
    - **AI Snippet**: A 2-sentence summary of *why* this result matters to the user's specific query.
    - **Screenshot Preview**: A high-quality thumbnail of the page.
- **Interaction**:
    - **Hover**: Card expands to show "Key Insights" (3 bullet points).
    - **Drag-to-Viewport**: User drags card into the center browser area -> Tab opens instantly.
    - **Agent Orchestration**: "Sid, open the Reddit results and close all existing tabs."

---

## 6. Functional Requirements (FR)

| ID | Requirement | Detail |
|:---|:---|:---|
| **FR-01** | Real-Time Voice | Latency between user silence and AI processing < 200ms using VAD (Voice Activity Detection). |
| **FR-02** | Contextual Awareness | Sid 2.0 must know what the user is currently looking at (URL, active text selection, focused field). |
| **FR-03** | Autonomous Planning | In Deep Research, Sid must generate a "Research Plan" visible to the user before executing. |
| **FR-04** | Tool-Call Confirmation | High-impact actions (e.g., "Close all tabs") require a voice/visual confirmation. |
| **FR-05** | Persistent Memory | Sid must remember previous research goals across sessions via the standalone backend database. |

---

## 7. Non-Functional Requirements (NFR)

| ID | Requirement | Detail |
|:---|:---|:---|
| **NFR-01** | Performance | Sidebar Agent View must not exceed 50MB RAM or 2% CPU during idle. |
| **NFR-02** | Reliability | WebSocket must implement exponential backoff reconnection (1s, 2s, 4s, 8s, 16s). |
| **NFR-03** | Accessibility | High-contrast visualizer modes for users with visual impairments. |
| **NFR-04** | Portability | Standalone backend must be deployable via Docker Compose in under 5 minutes. |

---

## 8. Browser Control Domain (The Tool-Calling Map)

Sid 2.0 has agency over the following domains:

### 8.1 Tab Domain
- `create_tab(url)`
- `close_tab(id)`
- `duplicate_tab(id)`
- `group_tabs(ids, album_name)`
- `summarize_all_tabs()`

### 8.2 Navigation Domain
- `navigate_to(url)`
- `go_back()`
- `go_forward()`
- `scroll_to_element(selector)`
- `click_element(selector)`

### 8.3 Browser Feature Domain
- `activate_cleanse(mode)`
- `apply_boost_theme(theme_json)`
- `start_focus_session(goal, duration)`
- `set_focus_lock(enabled)`

### 8.4 Search & Research Domain
- `perform_web_search(query, engines[])`
- `perform_deep_research(complex_query)`
- `generate_report(format: 'markdown' | 'pdf')`

---

## 9. Edge Case Matrix & Error Recovery

| Scenario | Sid 2.0 Behavior |
|:---|:---|
| **User starts typing during voice listening** | Sid automatically pauses microphone; UI shows "Keyboard input detected - Voice paused." |
| **Backend becomes unreachable** | Visualizer turns grey; Sid provides a text-only "Local Mode" for basic navigation tools. |
| **API Key exhaustion (OpenAI/SerpAPI)** | Sid informs the user via voice: "I'm experiencing a high volume of requests, switching to basic mode." |
| **Conflicting commands** | "Sid, open Google and close all tabs." Sid executes sequentially: 1. Close tabs, 2. Open Google (to ensure the new tab stays open). |
| **Deep Research finds no relevant sources** | Sid doesn't hallucinate; it informs the user and asks for a query refinement. |

---

## 10. Security & Privacy Model
- **Local-First Processing**: Sensitive data (passwords, cookies) are NEVER sent to the AI backend.
- **Redaction Engine**: The IPC bridge strips sensitive patterns from page content before sending it to the LLM.
- **Opt-In Listening**: Microphone is only active when the "Agent" tab is visible or a global hotkey is pressed.
- **Audio Disposal**: No voice recordings are stored on the standalone backend; only text transcripts for context.

---

## 11. User Case Scenarios (End-to-End)

### 11.1 The "Market Researcher"
1. User switches to **Agent View**.
2. **Action**: "Sid, find me the top 5 competitors for high-end mechanical keyboards. Use Reddit for reviews and Apify for Amazon pricing."
3. **Execution**: Sid plans the search -> hits SerpAPI for domains -> hits Reddit for sentiment -> hits Apify for price data.
4. **Result**: A grid of Link Cards appears. Sid provides a voice summary: "The Keychron Q series is the crowd favorite on Reddit, but GMMK Pro has better pricing on Amazon today."
5. **Final**: User drags the top 3 cards into the viewport to compare details.

### 11.2 The "Distracted Worker"
1. User is in a **Focus Session**.
2. **Detection**: Sid detects the user has been scrolling YouTube for 10 minutes.
3. **Voice Action**: Sid (voice only): "Hey, you're 20 minutes into your 'Write Q1 Report' goal. Want me to summarize that YouTube video so you can get back to it?"
4. **User Action**: "Yeah, thanks Sid."
5. **Execution**: Sid summarizes the video in the sidebar and prompts the user to close the tab.

---

## 12. Implementation Roadmap

### Phase 1: The Great Cleanup (Week 1)
- Delete all legacy Sid service code and registry entries.
- Implement the "View Switcher" gadget and keyboard navigation.

### Phase 2: The Core Infrastructure (Week 2)
- Build the **Fastify Backend** with WebSocket support.
- Implement the **State Shadowing** logic in Electron main process.
- Build the **Worker-based Audio Visualizer** gadget.

### Phase 3: Intelligence & Agency (Week 3)
- Integrate OpenAI Function Calling.
- Map the "Browser Control Domain" to IPC calls.
- Connect SerpAPI, Apify, X, and Reddit.

### Phase 4: Visual Research (Week 4)
- Build the "Link Card" UI with drag-and-drop support.
- Implement the "Screenshot Service" on the backend.
- Replace the old Research Concierge UI with the new Agent Cockpit.

---

## 13. Verifiable Success Metrics
- **Latency**: Voice-to-Action lag < 800ms.
- **CPU**: Chrome Task Manager shows < 1.5% CPU for the visualizer worker.
- **Accuracy**: 100% success rate on "Deterministic Tools" (e.g., `create_tab`).
- **Satisfaction**: 0% legacy sass code remaining in the repository.

