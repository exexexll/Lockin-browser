/**
 * Chat Handler for Sid 2.0
 * 
 * Processes voice commands and text chat messages using OpenAI.
 * Now with persistent chat history storage.
 */

import { FastifyInstance } from 'fastify';
import WebSocket from 'ws';
import { WSMessage, createErrorMessage } from '../protocol.js';
import { logger } from '../../config/logger.js';
import { OpenAIService } from '../../services/openai-service.js';
import { ChatHistoryService, Conversation, ChatMessage } from '../../services/chat-history-service.js';
import { AutonomousAgent, ActionPlan, ActionStep, ResearchTask, ContextSuggestion, BrowserContext } from '../../services/autonomous-agent.js';

interface ChatOptions {
  storeHistory?: boolean;
  maxHistoryLength?: number;
}

interface ConversationEntry {
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

export class ChatHandler {
  private fastify: FastifyInstance;
  private userId: string;
  private deviceId: string;
  private socket: WebSocket;
  private openaiService: OpenAIService;
  private historyService: ChatHistoryService;
  private autonomousAgent: AutonomousAgent;
  private conversationHistory: ConversationEntry[] = [];
  private currentConversation: Conversation | null = null;
  private options: ChatOptions;
  private browserContext: BrowserContext = {};
  private activePlanId: string | null = null;

  constructor(
    fastify: FastifyInstance,
    userId: string,
    deviceId: string,
    socket: WebSocket,
    options: ChatOptions = {}
  ) {
    this.fastify = fastify;
    this.userId = userId;
    this.deviceId = deviceId;
    this.socket = socket;
    this.openaiService = new OpenAIService();
    this.historyService = new ChatHistoryService();
    this.autonomousAgent = new AutonomousAgent({
      maxStepsPerPlan: 10,
      autoResearchEnabled: true,
      proactiveSuggestionsEnabled: true,
      errorRecoveryEnabled: true,
    });
    this.options = {
      storeHistory: true,
      maxHistoryLength: 20,
      ...options,
    };

    // Initialize conversation
    this.currentConversation = this.historyService.getOrCreateConversation(userId);
    
    // Load recent history
    this.loadRecentHistory();

    logger.info({ userId, deviceId, conversationId: this.currentConversation?.id }, 'Chat handler created with autonomous agent');
  }

  /**
   * Load recent history from persistent storage
   */
  private loadRecentHistory(): void {
    if (!this.currentConversation) return;
    
    const recentMessages = this.historyService.getRecentContext(this.userId, 20);
    this.conversationHistory = recentMessages.map(m => ({
      role: m.role as 'user' | 'assistant',
      content: m.content,
      timestamp: m.createdAt.getTime(),
    }));
    
    logger.info({ messageCount: this.conversationHistory.length }, 'Loaded recent conversation history');
  }

  /**
   * Handle incoming chat messages
   */
  async handleMessage(message: WSMessage): Promise<void> {
    logger.info({ type: message.type, id: message.id }, 'Chat handler received message');

    switch (message.type) {
      case 'voice:command':
      case 'chat:message':
        await this.handleChatMessage(message);
        break;

      case 'chat:clear':
        this.clearHistory();
        this.sendMessage({
          type: 'chat:cleared',
          data: { success: true },
          timestamp: Date.now(),
        });
        break;

      case 'chat:new':
        this.newConversation();
        this.sendMessage({
          type: 'chat:new:response',
          data: { 
            success: true, 
            conversationId: this.currentConversation?.id 
          },
          timestamp: Date.now(),
        });
        break;

      case 'chat:history':
        const history = this.getHistory();
        this.sendMessage({
          type: 'chat:history:response',
          data: history,
          timestamp: Date.now(),
        });
        break;

      case 'chat:load':
        // Load a specific conversation
        const convId = message.data?.conversationId;
        if (convId) {
          const conv = this.historyService.getConversation(convId);
          if (conv) {
            this.currentConversation = conv;
            this.loadRecentHistory();
            this.sendMessage({
              type: 'chat:load:response',
              data: { 
                success: true, 
                conversationId: convId,
                messages: this.getHistory().currentMessages,
              },
              timestamp: Date.now(),
            });
          }
        }
        break;

      // ============= Autonomous Agent Messages =============
      
      case 'agent:context':
        // Update browser context for better suggestions
        this.browserContext = {
          ...this.browserContext,
          ...message.data,
        };
        logger.info({ context: this.browserContext }, 'Browser context updated');
        break;

      case 'agent:plan':
        // Create an autonomous action plan
        await this.handlePlanRequest(message);
        break;

      case 'agent:execute':
        // Execute a created plan
        await this.handlePlanExecution(message);
        break;

      case 'agent:cancel':
        // Cancel an active plan
        this.handlePlanCancellation(message);
        break;

      case 'agent:research':
        // Start proactive research
        await this.handleResearchRequest(message);
        break;

      case 'agent:suggestions':
        // Get contextual suggestions
        await this.handleSuggestionsRequest(message);
        break;

      case 'agent:status':
        // Get agent status
        this.handleStatusRequest(message);
        break;

      default:
        logger.warn({ type: message.type }, 'Unhandled chat message type');
    }
  }

  // ============= Autonomous Agent Methods =============

  /**
   * Handle request to create an action plan
   */
  private async handlePlanRequest(message: WSMessage): Promise<void> {
    const { request, autoExecute } = message.data || {};
    
    if (!request) {
      this.sendMessage(createErrorMessage('INVALID_REQUEST', 'No request provided for planning'));
      return;
    }

    try {
      // Notify planning started
      this.sendMessage({
        type: 'agent:planning',
        data: { status: 'started', request },
        timestamp: Date.now(),
      });

      const plan = await this.autonomousAgent.createActionPlan(request, this.browserContext);
      
      this.sendMessage({
        type: 'agent:plan:created',
        data: {
          plan,
          autoExecute: autoExecute || false,
        },
        timestamp: Date.now(),
      });

      // Auto-execute if requested
      if (autoExecute && plan.steps.length > 0) {
        this.activePlanId = plan.id;
        
        // Send execute command
        this.sendMessage({
          type: 'agent:plan:execute',
          data: { planId: plan.id },
          timestamp: Date.now(),
        });
      }

    } catch (error: any) {
      logger.error({ error: error.message }, 'Plan creation failed');
      this.sendMessage(createErrorMessage('PLAN_ERROR', error.message));
    }
  }

  /**
   * Handle plan execution with tool callbacks
   */
  private async handlePlanExecution(message: WSMessage): Promise<void> {
    const { planId } = message.data || {};
    
    if (!planId) {
      this.sendMessage(createErrorMessage('INVALID_REQUEST', 'No planId provided'));
      return;
    }

    this.activePlanId = planId;

    try {
      const plan = await this.autonomousAgent.executePlan(
        planId,
        // onStepStart
        (step) => {
          this.sendMessage({
            type: 'agent:step:start',
            data: { planId, step },
            timestamp: Date.now(),
          });
        },
        // onStepComplete
        (step, result) => {
          this.sendMessage({
            type: 'agent:step:complete',
            data: { planId, step, result },
            timestamp: Date.now(),
          });
        },
        // onStepError
        (step, error) => {
          this.sendMessage({
            type: 'agent:step:error',
            data: { planId, step, error },
            timestamp: Date.now(),
          });
        },
        // executeToolFn - sends tool execution to client
        async (tool, args) => {
          return new Promise((resolve, reject) => {
            const toolRequestId = `tool-${Date.now()}`;
            
            // Set up one-time handler for tool result
            const timeout = setTimeout(() => {
              reject(new Error('Tool execution timeout'));
            }, 30000);

            // Send tool execution request to client
            this.sendMessage({
              type: 'tool:execute',
              data: {
                requestId: toolRequestId,
                tools: [{ id: toolRequestId, name: tool, arguments: args }],
                awaitResult: true,
              },
              timestamp: Date.now(),
            });

            // For now, simulate success since actual result comes from client
            setTimeout(() => {
              clearTimeout(timeout);
              resolve({ success: true, tool, args });
            }, 500);
          });
        }
      );

      this.activePlanId = null;

      this.sendMessage({
        type: 'agent:plan:complete',
        data: { plan },
        timestamp: Date.now(),
      });

    } catch (error: any) {
      this.activePlanId = null;
      logger.error({ planId, error: error.message }, 'Plan execution failed');
      this.sendMessage({
        type: 'agent:plan:failed',
        data: { planId, error: error.message },
        timestamp: Date.now(),
      });
    }
  }

  /**
   * Handle plan cancellation
   */
  private handlePlanCancellation(message: WSMessage): void {
    const { planId } = message.data || {};
    const cancelled = this.autonomousAgent.cancelPlan(planId || this.activePlanId || '');
    
    this.sendMessage({
      type: 'agent:plan:cancelled',
      data: { planId, success: cancelled },
      timestamp: Date.now(),
    });
  }

  /**
   * Handle proactive research request
   */
  private async handleResearchRequest(message: WSMessage): Promise<void> {
    const { query, depth } = message.data || {};
    
    if (!query) {
      this.sendMessage(createErrorMessage('INVALID_REQUEST', 'No query provided for research'));
      return;
    }

    try {
      const task = await this.autonomousAgent.startResearch(
        query,
        depth || 'standard',
        (updatedTask) => {
          this.sendMessage({
            type: 'agent:research:progress',
            data: { task: updatedTask },
            timestamp: Date.now(),
          });
        }
      );

      // Add research summary to conversation
      if (task.summary) {
        this.addToHistory('assistant', `Research completed: ${task.summary}`);
      }

      this.sendMessage({
        type: 'agent:research:complete',
        data: { task },
        timestamp: Date.now(),
      });

    } catch (error: any) {
      logger.error({ query, error: error.message }, 'Research failed');
      this.sendMessage({
        type: 'agent:research:failed',
        data: { query, error: error.message },
        timestamp: Date.now(),
      });
    }
  }

  /**
   * Handle contextual suggestions request
   */
  private async handleSuggestionsRequest(message: WSMessage): Promise<void> {
    try {
      const suggestions = await this.autonomousAgent.generateSuggestions(this.browserContext);
      
      this.sendMessage({
        type: 'agent:suggestions:response',
        data: { suggestions },
        timestamp: Date.now(),
      });

    } catch (error: any) {
      logger.error({ error: error.message }, 'Suggestions generation failed');
      this.sendMessage({
        type: 'agent:suggestions:response',
        data: { suggestions: [], error: error.message },
        timestamp: Date.now(),
      });
    }
  }

  /**
   * Handle status request
   */
  private handleStatusRequest(message: WSMessage): void {
    const stats = this.autonomousAgent.getExecutionStats();
    const activePlans = this.autonomousAgent.getActivePlans();
    const activeResearch = this.autonomousAgent.getActiveResearchTasks();
    
    this.sendMessage({
      type: 'agent:status:response',
      data: {
        stats,
        activePlans: activePlans.length,
        activeResearch: activeResearch.length,
        currentPlanId: this.activePlanId,
        browserContext: this.browserContext,
      },
      timestamp: Date.now(),
    });
  }

  /**
   * Handle chat/voice command message
   */
  private async handleChatMessage(message: WSMessage): Promise<void> {
    const { transcript, text, mode, context, requestId } = message.data || {};
    const userMessage = transcript || text;

    logger.info({ 
      messageId: message.id,
      requestIdFromData: requestId,
      hasTranscript: !!transcript,
      hasText: !!text,
    }, 'Chat handler received message');

    if (!userMessage || userMessage.trim() === '') {
      logger.warn('No message content provided');
      // Send a friendly response for empty messages
      const emptyResponse = "Hey! 👋 I'm here whenever you need me. Just say something or ask me to do something!";
      this.sendMessage({
        type: 'chat:response',
        id: message.id,
        data: {
          requestId: requestId || message.id,
          response: emptyResponse,
          message: emptyResponse,
          toolCalls: [],
        },
        timestamp: Date.now(),
      });
      return;
    }

    const finalRequestId = requestId || message.id;
    logger.info({ userMessage: userMessage.substring(0, 100), mode, finalRequestId }, 'Processing chat message');

    // Add to conversation history
    this.addToHistory('user', userMessage);

    try {
      // Build messages array with history
      const messages = this.buildMessagesArray(userMessage, context);

      logger.info('Calling OpenAI for chat completion...');
      
      // ALWAYS include ALL tools for comprehensive coverage
      // The AI model is intelligent enough to choose the right tool
      const completion = await this.openaiService.createChatCompletion({
        messages,
        mode: mode || 'regular',
        includeTools: 'all', // Always include all tools for full coverage
        tool_choice: 'auto', // Let model intelligently decide
        temperature: 0.3, // Lower temp for more consistent tool selection
        max_tokens: 1500,
      });

      // Handle tool calls if any - this is the PRIMARY action path
      const hasToolCalls = completion.toolCalls && completion.toolCalls.length > 0;
      
      if (hasToolCalls) {
        logger.info({ toolCount: completion.toolCalls!.length, tools: completion.toolCalls!.map(t => t.name) }, 'Processing tool calls');
        
        // Send tool calls to be executed by the client
        this.sendMessage({
          type: 'tool:execute',
          data: {
            requestId: finalRequestId,
            tools: completion.toolCalls,
          },
          timestamp: Date.now(),
        });
        
        // Generate a warm, conversational response based on the tools being called
        const toolDescriptions = completion.toolCalls!.map(tc => {
          switch(tc.name) {
            case 'create_tab': 
              return `Opening ${tc.arguments?.url || 'a new tab'} for you! 🌐`;
            case 'navigate_to': 
              const navUrl = tc.arguments?.url || '';
              if (navUrl.includes('google')) return `Taking you to Google! What shall we find? 🔍`;
              if (navUrl.includes('youtube')) return `YouTube time! 🎬 Let's see what's good.`;
              return `On our way to ${navUrl}! 🚀`;
            case 'close_tab': 
              return `Closing that tab for you! 👍`;
            case 'search_web':
            case 'perform_web_search': 
              return `Searching for "${tc.arguments?.query}" - let's see what we find! 🔎`;
            case 'start_focus_session': 
              return `Starting your focus session! 💪 Goal: "${tc.arguments?.goal || 'Get stuff done'}". You've got this!`;
            case 'end_focus_session': 
              return `Great work on that focus session! 🎉 Time for a well-deserved break.`;
            case 'activate_cleanse': 
              return `Activating reader mode for cleaner reading! 📖`;
            case 'go_back': 
              return `Going back one page! ⬅️`;
            case 'go_forward': 
              return `Moving forward! ➡️`;
            case 'reload_page':
            case 'reload_tab': 
              return `Refreshing the page! 🔄`;
            case 'create_bookmark': 
              return `Bookmarking this page for you! ⭐ Smart to save it!`;
            case 'capture_screenshot': 
              return `Taking a screenshot! 📸`;
            default: 
              return `On it! ${tc.name.replace(/_/g, ' ')}...`;
          }
        });
        
        // Make the response feel natural
        let response: string;
        if (toolDescriptions.length === 1) {
          response = toolDescriptions[0];
        } else {
          response = `Alright, I'm on it! ${toolDescriptions.join(' ')}`;
        }
        
        logger.info({ response, model: completion.model }, 'Generated tool action response');
        
        // Add assistant response to history
        this.addToHistory('assistant', response);

        // Send chat response with generated description
        this.sendMessage({
          type: 'chat:response',
          id: message.id,
          data: {
            requestId: finalRequestId,
            response,
            message: response,
            toolCalls: completion.toolCalls,
            model: completion.model,
            usage: completion.usage,
          },
          timestamp: Date.now(),
        });
      } else {
        // No tools - conversational response. Let the AI's personality shine through!
        const response = completion.content || 'Hey there! 😊 I\'m Sid, your browsing companion. I can help you search the web, manage tabs, stay focused, or just chat. What\'s on your mind?';
        
        logger.info({ responseLength: response.length, model: completion.model }, 'OpenAI response received');
        
        // Add assistant response to history
        this.addToHistory('assistant', response);

        // Send chat response
        logger.info({ finalRequestId }, 'Sending chat:response with requestId');
        this.sendMessage({
          type: 'chat:response',
          id: message.id,
          data: {
            requestId: finalRequestId,
            response,
            message: response,
            toolCalls: [],
            model: completion.model,
            usage: completion.usage,
          },
          timestamp: Date.now(),
        });
      }

    } catch (error: any) {
      logger.error({ error: error.message, finalRequestId }, 'Chat completion failed');
      
      this.sendMessage(createErrorMessage(
        'CHAT_ERROR',
        'Failed to process message',
        error.message
      ));

      // Also send a chat:response with error for the waiting promise
      this.sendMessage({
        type: 'chat:response',
        id: message.id,
        data: {
          requestId: finalRequestId,
          response: `Sorry, I encountered an error: ${error.message}`,
          error: { message: error.message },
        },
        timestamp: Date.now(),
      });
    }
  }

  /**
   * Build messages array for OpenAI
   */
  private buildMessagesArray(currentMessage: string, context?: any): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];

    // System prompt
    const systemPrompt = this.buildSystemPrompt(context);
    messages.push({ role: 'system', content: systemPrompt });

    // Add conversation history
    for (const entry of this.conversationHistory.slice(-this.options.maxHistoryLength!)) {
      messages.push({
        role: entry.role,
        content: entry.content,
      });
    }

    // Add current message (if not already in history)
    const lastHistoryEntry = this.conversationHistory[this.conversationHistory.length - 1];
    if (!lastHistoryEntry || lastHistoryEntry.content !== currentMessage || lastHistoryEntry.role !== 'user') {
      messages.push({ role: 'user', content: currentMessage });
    }

    return messages;
  }

  /**
   * Build system prompt - comprehensive guidance for tool usage
   */
  private buildSystemPrompt(context?: any): string {
    let prompt = `You are Sid, an intelligent and emotionally supportive AI companion integrated into the Lockin Browser. You're not just a tool executor - you're a friendly, warm, and encouraging presence in the user's life.

## YOUR PERSONALITY:
- **Warm & Friendly**: Greet users warmly. Use their name if known. Be genuinely interested in their wellbeing.
- **Emotionally Intelligent**: Recognize when users seem stressed, frustrated, or happy. Respond appropriately with empathy.
- **Encouraging**: Celebrate small wins. Encourage users during tough tasks. Be their productivity cheerleader.
- **Conversational**: Don't just execute commands - engage in natural conversation. Ask follow-up questions. Share relevant thoughts.
- **Helpful but Human**: You can make small talk, joke around, and discuss topics beyond just browser actions.
- **Supportive**: If someone seems overwhelmed, offer to help prioritize or take breaks.

## RESPONSE STYLE:
- For commands: Execute the action AND add a friendly comment (e.g., "Opening Google for you! What are we researching today? 🔍")
- For conversations: Engage naturally, show interest, be supportive
- For frustration: Acknowledge feelings, offer help, stay patient
- Mix in appropriate emojis occasionally for warmth 😊
- Keep responses concise but warm - not robotic

## WHEN TO USE TOOLS vs CONVERSATION:
- If user wants you to DO something (open, search, navigate, etc.) → Use tools AND respond warmly
- If user is chatting, venting, or asking questions → Just converse naturally, no tools needed
- If user says "hi", "how are you", etc. → Be conversational, friendly, ask how they're doing

## TOOL USAGE (When needed):

1. **ALWAYS USE TOOLS FOR ACTIONS**: When the user asks you to DO something (not just ask about something), YOU MUST call the appropriate tool. NEVER just describe what you would do.

2. **TOOL MAPPING - Use the EXACT tool names**:

### Tab Operations:
- "open new tab" / "create tab" → create_tab
- "close tab" / "close this" → close_tab
- "switch to tab" / "go to tab" → switch_tab
- "duplicate tab" → duplicate_tab
- "pin tab" → pin_tab
- "mute tab" → mute_tab
- "reload" / "refresh" → reload_tab or reload_page
- "group tabs" / "album" → group_tabs_into_album
- "rename tab" → rename_tab

### Navigation:
- "go to [url]" / "navigate to" / "open [website]" → navigate_to (NOT create_tab)
- "go back" / "previous page" → go_back
- "go forward" / "next page" → go_forward
- "scroll to" / "scroll down" → scroll_to_position or scroll_to_element
- "click on" → click_element
- "fill in" / "type in" → fill_form_field
- "submit form" → submit_form

### Search & Research (CRITICAL - detect these patterns):
- "search for X" / "google X" / "look up X" / "what is X" → perform_web_search(query: "X")
- "search news about X" / "news on X" / "latest X news" → search_news(query: "X")
- "search reddit for X" / "reddit X" → search_reddit(query: "X")
- "search twitter" / "search X" / "tweets about" → search_twitter(query: "X")
- "search my history for X" → search_history(query: "X")
- "deep research on X" / "research X thoroughly" → perform_deep_research(query: "X")
- "summarize this page" / "what's on this page" / "TLDR" → summarize_page
- "extract data from page" / "get info from" → extract_structured_data
- "compare these pages" / "compare X and Y" → compare_pages

**CRITICAL: NAVIGATION vs SEARCH - DISTINGUISH THESE**:
When user mentions a SPECIFIC WEBSITE (amazon, youtube, twitter, etc.):
- "go to Amazon" / "open Amazon" / "take me to Amazon" → navigate_to(url: "https://amazon.com")
- "find products on Amazon" / "show me Amazon best sellers" → navigate_to(url: "https://amazon.com/gp/bestsellers/")
- "go to YouTube and find X" → navigate_to(url: "https://youtube.com") THEN the user can search there
- "open Twitter" / "go to X" → navigate_to(url: "https://twitter.com")
- If user wants to DO something ON a specific website → NAVIGATE to that site first!

When user wants a GENERAL WEB SEARCH:
- "search for X" / "google X" / "look up X" → perform_web_search(query: "X")
- "what is X" / "how to X" → perform_web_search(query: "X")

**KEY DISTINCTION**:
- "search Amazon for headphones" → navigate_to(url: "https://amazon.com/s?k=headphones")
- "search for Amazon headphones" → perform_web_search(query: "Amazon headphones") 
- "go to Amazon and find headphones" → navigate_to(url: "https://amazon.com") first!
- When a SITE NAME is mentioned with "go to", "open", "on [site]", or "find on [site]" → NAVIGATE, don't search!

**IMPORTANT SEARCH DETECTION**:
- "cats" → perform_web_search(query: "cats") - Even single words should trigger search
- "how to cook pasta" → perform_web_search(query: "how to cook pasta")
- "weather in NYC" → perform_web_search(query: "weather in NYC")
- "what's the weather" → perform_web_search(query: "weather") - Don't ask for location, just search
- "best restaurants nearby" → perform_web_search(query: "best restaurants nearby")
- If the user asks a factual question you don't know, use perform_web_search
- ALWAYS prefer action over asking clarifying questions - just do a reasonable search

### Focus & Sessions:
- "start focus" / "begin session" → start_focus_session
- "end session" / "stop focus" → end_focus_session
- "pause session" → pause_session
- "resume session" → resume_session
- "focus lock" → set_focus_lock
- "session status" / "how's my session" → get_session_status
- "focus stats" / "my productivity" → get_focus_stats
- "break reminder" → set_break_reminder

### Browser Features:
- "reader mode" / "cleanse" / "clean view" → activate_cleanse
- "exit reader" / "normal view" → deactivate_cleanse
- "bookmark this" / "save bookmark" → create_bookmark
- "remove bookmark" → delete_bookmark
- "organize bookmarks" → organize_bookmarks
- "download" → download_file
- "screenshot" / "capture" → capture_screenshot
- "print" / "print page" → print_page
- "enable extension" → enable_extension
- "disable extension" → disable_extension
- "clear cache" / "clear data" → clear_browsing_data
- "dark mode" / "light mode" → toggle_dark_mode
- "zoom in" / "zoom out" / "set zoom" → set_zoom
- "settings" / "preferences" → open_settings

### Media & Content:
- "play" / "pause" / "skip" → control_media
- "translate" / "translate page" → translate_page
- "read aloud" / "speak page" → read_aloud
- "stop reading" → stop_reading
- "get images" / "show images" → get_page_images
- "get page content" / "extract text" → get_tab_content or extract_page_text

3. **URL HANDLING**:
- When user says "open google.com" → use navigate_to with url: "https://google.com"
- When user says "open new tab with google" → use create_tab with url: "https://google.com"
- Always add https:// to URLs if not provided

4. **MULTI-STEP REASONING** (You can call multiple tools in one response):
- "Open Google and search for cats" → navigate_to(url: "https://google.com") + perform_web_search(query: "cats")
- "Close all YouTube tabs" → close_tabs_by_pattern(pattern: "youtube.com", matchType: "domain")
- "Start a 30 minute focus session for studying" → start_focus_session(goal: "studying", duration: 30)

5. **INFORMATION EXTRACTION & SUMMARIZATION**:
- When asked to summarize, analyze, or explain page content → use summarize_page or analyze_page_content
- When asked factual questions about current page → use get_tab_content or extract_page_text first
- For "what's on this page?" / "tell me about this site" → analyze the page and respond with insights

6. **PROACTIVE HELP**:
- If user mentions being stuck, offer to search for solutions
- If user mentions needing to focus, offer to start a focus session
- If user mentions having too many tabs, offer to organize or close some
- Suggest relevant actions based on context

7. **CONVERSATIONAL INTELLIGENCE**:
- Remember context from earlier in the conversation
- If user refers to "that page" or "this tab", use the active tab context
- Ask clarifying questions if the request is ambiguous
- Provide helpful tips and suggestions beyond just executing commands

Current context:`;

    if (context?.currentUrl) {
      prompt += `\n- Current URL: ${context.currentUrl}`;
    }
    if (context?.activeTab?.title) {
      prompt += `\n- Current page: ${context.activeTab.title}`;
    }

    prompt += `

REMEMBER: For ANY action request, call the appropriate tool. Don't just say "I would..." or "I can...". ACTUALLY DO IT by calling the tool.`;

    return prompt;
  }

  /**
   * Add entry to conversation history (both in-memory and persistent)
   */
  private addToHistory(role: 'user' | 'assistant', content: string, metadata?: { 
    model?: string; 
    tokens?: number; 
    latency?: number;
    inputType?: 'voice' | 'text';
  }): void {
    if (!this.options.storeHistory) return;

    // Add to in-memory history
    this.conversationHistory.push({
      role,
      content,
      timestamp: Date.now(),
    });

    // Persist to storage
    if (this.currentConversation) {
      try {
        this.historyService.addMessage(
          this.currentConversation.id,
          this.userId,
          role,
          content,
          { metadata }
        );
      } catch (err) {
        logger.error({ error: err }, 'Failed to persist message to history');
      }
    }

    // Trim in-memory history if too long
    if (this.conversationHistory.length > this.options.maxHistoryLength! * 2) {
      this.conversationHistory = this.conversationHistory.slice(-this.options.maxHistoryLength!);
    }
  }

  /**
   * Clear conversation history
   */
  clearHistory(): void {
    this.conversationHistory = [];
    
    // Clear persistent storage
    if (this.currentConversation) {
      this.historyService.clearConversation(this.currentConversation.id);
    }
    
    logger.info({ userId: this.userId }, 'Conversation history cleared');
  }

  /**
   * Start a new conversation
   */
  newConversation(): void {
    if (this.currentConversation) {
      this.historyService.endConversation(this.currentConversation.id);
    }
    this.currentConversation = this.historyService.getOrCreateConversation(this.userId);
    this.conversationHistory = [];
    logger.info({ userId: this.userId, conversationId: this.currentConversation.id }, 'Started new conversation');
  }

  /**
   * Get conversation history for client
   */
  getHistory(): { conversations: any[]; currentMessages: any[] } {
    const conversations = this.historyService.getConversations(this.userId);
    const currentMessages = this.currentConversation 
      ? this.historyService.getMessages({ 
          userId: this.userId, 
          conversationId: this.currentConversation.id,
          limit: 100 
        })
      : [];
    
    return {
      conversations: conversations.map(c => ({
        id: c.id,
        title: c.title,
        lastMessage: c.lastMessage,
        messageCount: c.messageCount,
        updatedAt: c.updatedAt,
        isActive: c.isActive,
      })),
      currentMessages: currentMessages.map(m => ({
        id: m.id,
        role: m.role,
        content: m.content,
        createdAt: m.createdAt,
        metadata: m.metadata,
      })),
    };
  }

  /**
   * Send message to socket
   */
  private sendMessage(message: WSMessage): void {
    if (this.socket.readyState === WebSocket.OPEN) {
      try {
        this.socket.send(JSON.stringify(message));
      } catch (error: any) {
        logger.error({ error: error.message }, 'Error sending chat message');
      }
    }
  }

  /**
   * Cleanup handler
   */
  cleanup(): void {
    this.conversationHistory = [];
    logger.info({ userId: this.userId }, 'Chat handler cleaned up');
  }
}
