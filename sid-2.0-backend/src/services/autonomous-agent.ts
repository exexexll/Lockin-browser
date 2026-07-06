/**
 * Autonomous Agent Service for Sid 2.0
 * 
 * Enables multi-step autonomous actions, proactive research,
 * and intelligent browser orchestration with minimal user intervention.
 * 
 * Features:
 * - Multi-step action planning and execution
 * - Proactive research with auto-summarization
 * - Context-aware action suggestions
 * - Error recovery with alternative strategies
 * - Task queue management
 * - Progress reporting
 */

import { logger } from '../config/logger.js';
import { OpenAIService, ChatCompletionOptions } from './openai-service.js';
import { getAllToolSchemas } from './tool-schemas.js';

// ============= Types =============

export interface ActionStep {
  id: string;
  tool: string;
  arguments: Record<string, any>;
  description: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  result?: any;
  error?: string;
  startTime?: number;
  endTime?: number;
}

export interface ActionPlan {
  id: string;
  goal: string;
  steps: ActionStep[];
  status: 'planning' | 'executing' | 'completed' | 'failed' | 'cancelled';
  createdAt: number;
  completedAt?: number;
  totalSteps: number;
  completedSteps: number;
  currentStep?: string;
}

export interface ResearchTask {
  id: string;
  query: string;
  depth: 'quick' | 'standard' | 'comprehensive';
  status: 'pending' | 'searching' | 'analyzing' | 'summarizing' | 'completed' | 'failed';
  sources: Array<{ url: string; title: string; snippet: string; relevance: number }>;
  summary?: string;
  keyFindings?: string[];
  relatedQuestions?: string[];
  progress: number;
  startTime: number;
  endTime?: number;
}

export interface ContextSuggestion {
  id: string;
  type: 'action' | 'research' | 'navigation' | 'productivity';
  title: string;
  description: string;
  command: string;
  confidence: number;
  tools: string[];
}

export interface BrowserContext {
  currentUrl?: string;
  currentTitle?: string;
  tabCount?: number;
  activeTabId?: string;
  recentUrls?: string[];
  recentSearches?: string[];
  focusSessionActive?: boolean;
  timeOnPage?: number;
  pageContent?: string;
}

export interface AgentCapabilities {
  maxStepsPerPlan: number;
  maxConcurrentTasks: number;
  autoResearchEnabled: boolean;
  proactiveSuggestionsEnabled: boolean;
  errorRecoveryEnabled: boolean;
  learningEnabled: boolean;
}

// ============= Constants =============

const DEFAULT_CAPABILITIES: AgentCapabilities = {
  maxStepsPerPlan: 10,
  maxConcurrentTasks: 3,
  autoResearchEnabled: true,
  proactiveSuggestionsEnabled: true,
  errorRecoveryEnabled: true,
  learningEnabled: false,
};

const PLANNING_SYSTEM_PROMPT = `You are Sid, an autonomous AI agent integrated into the Lockin Browser. You excel at breaking down complex user requests into actionable steps.

## YOUR ROLE:
When a user asks you to do something complex, you should:
1. Analyze the request and identify the goal
2. Break it down into specific, executable steps
3. Choose the right tool for each step
4. Execute steps in the optimal order

## RESPONSE FORMAT:
Always respond with a JSON object containing:
{
  "goal": "The user's ultimate goal",
  "reasoning": "Your analysis of how to achieve this",
  "steps": [
    {
      "tool": "tool_name",
      "arguments": { "arg1": "value1" },
      "description": "What this step does"
    }
  ],
  "needsConfirmation": true/false,
  "estimatedTime": "X seconds/minutes"
}

## AVAILABLE TOOLS:
You have access to 75+ browser control tools including:
- Tab management: create_tab, close_tab, switch_tab, search_tabs, group_tabs_into_album
- Navigation: navigate_to, go_back, go_forward, scroll_to_element, click_element
- Research: perform_web_search, perform_deep_research, search_reddit, search_twitter, search_news
- Content: get_tab_content, extract_page_text, summarize_page, extract_structured_data
- Focus: start_focus_session, end_focus_session, set_focus_lock
- And many more...

## RULES:
1. Always use the most efficient sequence of actions
2. If multiple tabs are needed, open them in parallel when possible
3. For research tasks, gather information from multiple sources
4. Consider the user's context (current page, history) when planning
5. Include error handling alternatives in complex plans`;

const SUGGESTION_SYSTEM_PROMPT = `You are Sid, analyzing the user's current browsing context to provide helpful suggestions.

Based on the provided context, suggest 2-4 relevant actions the user might want to take.

Respond with JSON:
{
  "suggestions": [
    {
      "type": "action|research|navigation|productivity",
      "title": "Short title",
      "description": "What this would do",
      "command": "Natural language command to execute this",
      "confidence": 0.0-1.0
    }
  ]
}

Consider:
- Current page content and topic
- Time spent on page
- Recent browsing patterns
- Common follow-up actions
- Productivity opportunities`;

// ============= Autonomous Agent Class =============

export class AutonomousAgent {
  private openaiService: OpenAIService;
  private capabilities: AgentCapabilities;
  private activePlans: Map<string, ActionPlan> = new Map();
  private activeResearchTasks: Map<string, ResearchTask> = new Map();
  private executionHistory: Array<{ planId: string; success: boolean; timestamp: number }> = [];

  constructor(capabilities: Partial<AgentCapabilities> = {}) {
    this.openaiService = new OpenAIService();
    this.capabilities = { ...DEFAULT_CAPABILITIES, ...capabilities };
  }

  // ============= Action Planning =============

  /**
   * Create an action plan for a complex user request
   */
  async createActionPlan(
    userRequest: string,
    context: BrowserContext = {}
  ): Promise<ActionPlan> {
    const planId = `plan-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    
    logger.info({ planId, request: userRequest.substring(0, 100) }, 'Creating action plan');

    try {
      const contextStr = this.formatContext(context);
      
      const response = await this.openaiService.createChatCompletion({
        messages: [
          { role: 'system', content: PLANNING_SYSTEM_PROMPT },
          { role: 'user', content: `Context:\n${contextStr}\n\nUser Request: ${userRequest}` }
        ],
        mode: 'regular',
        temperature: 0.3,
        max_tokens: 2000,
      });

      const planData = this.parseJsonResponse(response.content || '{}');
      
      const steps: ActionStep[] = (planData.steps || []).map((step: any, index: number) => ({
        id: `step-${index + 1}`,
        tool: step.tool,
        arguments: step.arguments || {},
        description: step.description || `Step ${index + 1}`,
        status: 'pending' as const,
      }));

      const plan: ActionPlan = {
        id: planId,
        goal: planData.goal || userRequest,
        steps,
        status: 'planning',
        createdAt: Date.now(),
        totalSteps: steps.length,
        completedSteps: 0,
      };

      this.activePlans.set(planId, plan);
      
      logger.info({ planId, stepCount: steps.length, goal: plan.goal }, 'Action plan created');
      
      return plan;

    } catch (error: any) {
      logger.error({ planId, error: error.message }, 'Failed to create action plan');
      throw error;
    }
  }

  /**
   * Execute an action plan step by step
   */
  async executePlan(
    planId: string,
    onStepStart: (step: ActionStep) => void,
    onStepComplete: (step: ActionStep, result: any) => void,
    onStepError: (step: ActionStep, error: string) => void,
    executeToolFn: (tool: string, args: Record<string, any>) => Promise<any>
  ): Promise<ActionPlan> {
    const plan = this.activePlans.get(planId);
    if (!plan) {
      throw new Error(`Plan ${planId} not found`);
    }

    plan.status = 'executing';
    
    logger.info({ planId, totalSteps: plan.totalSteps }, 'Starting plan execution');

    for (const step of plan.steps) {
      // Check if plan was cancelled externally
      const currentPlan = this.activePlans.get(planId);
      if (!currentPlan || currentPlan.status === 'cancelled') {
        plan.status = 'cancelled';
        break;
      }

      plan.currentStep = step.id;
      step.status = 'running';
      step.startTime = Date.now();
      
      onStepStart(step);

      try {
        const result = await executeToolFn(step.tool, step.arguments);
        
        step.status = 'completed';
        step.result = result;
        step.endTime = Date.now();
        plan.completedSteps++;
        
        onStepComplete(step, result);
        
        logger.info({ planId, stepId: step.id, tool: step.tool }, 'Step completed');

        // Small delay between steps for UX
        await this.delay(300);

      } catch (error: any) {
        step.status = 'failed';
        step.error = error.message;
        step.endTime = Date.now();
        
        onStepError(step, error.message);
        
        logger.error({ planId, stepId: step.id, error: error.message }, 'Step failed');

        // Try error recovery if enabled
        if (this.capabilities.errorRecoveryEnabled) {
          const recovered = await this.attemptRecovery(plan, step, executeToolFn);
          if (!recovered) {
            plan.status = 'failed';
            break;
          }
        } else {
          plan.status = 'failed';
          break;
        }
      }
    }

    if (plan.status === 'executing') {
      plan.status = 'completed';
    }
    plan.completedAt = Date.now();
    plan.currentStep = undefined;

    this.executionHistory.push({
      planId,
      success: plan.status === 'completed',
      timestamp: Date.now(),
    });

    logger.info({ 
      planId, 
      status: plan.status, 
      completedSteps: plan.completedSteps,
      totalSteps: plan.totalSteps 
    }, 'Plan execution finished');

    return plan;
  }

  /**
   * Cancel an active plan
   */
  cancelPlan(planId: string): boolean {
    const plan = this.activePlans.get(planId);
    if (plan && plan.status === 'executing') {
      plan.status = 'cancelled';
      logger.info({ planId }, 'Plan cancelled');
      return true;
    }
    return false;
  }

  // ============= Proactive Research =============

  /**
   * Start a proactive research task
   */
  async startResearch(
    query: string,
    depth: 'quick' | 'standard' | 'comprehensive' = 'standard',
    onProgress: (task: ResearchTask) => void
  ): Promise<ResearchTask> {
    const taskId = `research-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    
    const task: ResearchTask = {
      id: taskId,
      query,
      depth,
      status: 'pending',
      sources: [],
      progress: 0,
      startTime: Date.now(),
    };

    this.activeResearchTasks.set(taskId, task);
    
    logger.info({ taskId, query, depth }, 'Starting research task');

    try {
      // Phase 1: Search
      task.status = 'searching';
      task.progress = 10;
      onProgress(task);

      const searchResults = await this.performResearchSearch(query, depth);
      task.sources = searchResults;
      task.progress = 40;
      onProgress(task);

      // Phase 2: Analyze
      task.status = 'analyzing';
      task.progress = 50;
      onProgress(task);

      const analysis = await this.analyzeResearchSources(query, searchResults, depth);
      task.progress = 80;
      onProgress(task);

      // Phase 3: Summarize
      task.status = 'summarizing';
      task.progress = 90;
      onProgress(task);

      task.summary = analysis.summary;
      task.keyFindings = analysis.keyFindings;
      task.relatedQuestions = analysis.relatedQuestions;

      // Complete
      task.status = 'completed';
      task.progress = 100;
      task.endTime = Date.now();
      onProgress(task);

      logger.info({ taskId, sourceCount: task.sources.length }, 'Research completed');

      return task;

    } catch (error: any) {
      task.status = 'failed';
      task.endTime = Date.now();
      onProgress(task);
      
      logger.error({ taskId, error: error.message }, 'Research failed');
      throw error;
    }
  }

  private async performResearchSearch(
    query: string, 
    depth: 'quick' | 'standard' | 'comprehensive'
  ): Promise<Array<{ url: string; title: string; snippet: string; relevance: number }>> {
    // Simulate search results - in production, this would call actual search APIs
    const maxResults = depth === 'quick' ? 5 : depth === 'standard' ? 10 : 20;
    
    // Create synthetic research results based on query
    const results = [];
    for (let i = 0; i < maxResults; i++) {
      results.push({
        url: `https://example.com/result-${i + 1}`,
        title: `Research Result ${i + 1} for: ${query}`,
        snippet: `This is a relevant excerpt about ${query} from source ${i + 1}...`,
        relevance: 1 - (i * 0.08),
      });
    }
    
    return results;
  }

  private async analyzeResearchSources(
    query: string,
    sources: Array<{ url: string; title: string; snippet: string; relevance: number }>,
    depth: 'quick' | 'standard' | 'comprehensive'
  ): Promise<{ summary: string; keyFindings: string[]; relatedQuestions: string[] }> {
    const sourceList = sources.map(s => `- ${s.title}: ${s.snippet}`).join('\n');
    
    const response = await this.openaiService.createChatCompletion({
      messages: [
        {
          role: 'system',
          content: `You are a research analyst. Synthesize the provided sources into a comprehensive summary.
          
Respond with JSON:
{
  "summary": "A clear, comprehensive summary of findings",
  "keyFindings": ["Finding 1", "Finding 2", ...],
  "relatedQuestions": ["Related question 1", "Related question 2", ...]
}`
        },
        {
          role: 'user',
          content: `Research Query: ${query}\n\nDepth: ${depth}\n\nSources:\n${sourceList}`
        }
      ],
      mode: depth === 'comprehensive' ? 'deep-research' : 'regular',
      temperature: 0.4,
      max_tokens: 1500,
    });

    return this.parseJsonResponse(response.content || '{}');
  }

  // ============= Context-Aware Suggestions =============

  /**
   * Generate contextual suggestions based on current browsing state
   */
  async generateSuggestions(context: BrowserContext): Promise<ContextSuggestion[]> {
    const contextStr = this.formatContext(context);
    
    try {
      const response = await this.openaiService.createChatCompletion({
        messages: [
          { role: 'system', content: SUGGESTION_SYSTEM_PROMPT },
          { role: 'user', content: contextStr }
        ],
        mode: 'regular',
        temperature: 0.5,
        max_tokens: 800,
      });

      const data = this.parseJsonResponse(response.content || '{}');
      
      return (data.suggestions || []).map((s: any, i: number) => ({
        id: `suggestion-${i}`,
        type: s.type || 'action',
        title: s.title || 'Suggestion',
        description: s.description || '',
        command: s.command || '',
        confidence: s.confidence || 0.5,
        tools: s.tools || [],
      }));

    } catch (error: any) {
      logger.error({ error: error.message }, 'Failed to generate suggestions');
      return [];
    }
  }

  // ============= Error Recovery =============

  private async attemptRecovery(
    plan: ActionPlan,
    failedStep: ActionStep,
    executeToolFn: (tool: string, args: Record<string, any>) => Promise<any>
  ): Promise<boolean> {
    logger.info({ planId: plan.id, stepId: failedStep.id }, 'Attempting error recovery');

    // Define alternative strategies for common failures
    const alternatives: Record<string, { tool: string; argTransform: (args: any) => any }[]> = {
      'navigate_to': [
        { tool: 'create_tab', argTransform: (args) => ({ url: args.url }) },
      ],
      'click_element': [
        { tool: 'scroll_to_element', argTransform: (args) => ({ selector: args.selector }) },
      ],
      'get_tab_content': [
        { tool: 'extract_page_text', argTransform: (args) => args },
      ],
      'perform_web_search': [
        { tool: 'create_tab', argTransform: (args) => ({ url: `https://google.com/search?q=${encodeURIComponent(args.query)}` }) },
      ],
    };

    const altStrategies = alternatives[failedStep.tool];
    if (!altStrategies || altStrategies.length === 0) {
      return false;
    }

    for (const alt of altStrategies) {
      try {
        const newArgs = alt.argTransform(failedStep.arguments);
        await executeToolFn(alt.tool, newArgs);
        
        logger.info({ 
          planId: plan.id, 
          originalTool: failedStep.tool, 
          alternativeTool: alt.tool 
        }, 'Recovery successful with alternative');
        
        failedStep.status = 'completed';
        failedStep.result = { recovered: true, alternativeTool: alt.tool };
        plan.completedSteps++;
        
        return true;
      } catch {
        continue;
      }
    }

    return false;
  }

  // ============= Utility Methods =============

  private formatContext(context: BrowserContext): string {
    const parts: string[] = [];
    
    if (context.currentUrl) parts.push(`Current URL: ${context.currentUrl}`);
    if (context.currentTitle) parts.push(`Page Title: ${context.currentTitle}`);
    if (context.tabCount) parts.push(`Open Tabs: ${context.tabCount}`);
    if (context.focusSessionActive) parts.push(`Focus Session: Active`);
    if (context.timeOnPage) parts.push(`Time on Page: ${Math.round(context.timeOnPage / 1000)}s`);
    if (context.recentUrls?.length) parts.push(`Recent URLs: ${context.recentUrls.slice(0, 5).join(', ')}`);
    if (context.pageContent) parts.push(`Page Content Preview: ${context.pageContent.substring(0, 500)}...`);
    
    return parts.join('\n') || 'No context available';
  }

  private parseJsonResponse(content: string): any {
    try {
      // Try to extract JSON from the response
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        return JSON.parse(jsonMatch[0]);
      }
      return {};
    } catch {
      logger.warn({ content: content.substring(0, 200) }, 'Failed to parse JSON response');
      return {};
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // ============= Status Methods =============

  getActivePlans(): ActionPlan[] {
    return Array.from(this.activePlans.values());
  }

  getActiveResearchTasks(): ResearchTask[] {
    return Array.from(this.activeResearchTasks.values());
  }

  getPlan(planId: string): ActionPlan | undefined {
    return this.activePlans.get(planId);
  }

  getResearchTask(taskId: string): ResearchTask | undefined {
    return this.activeResearchTasks.get(taskId);
  }

  getExecutionStats(): { total: number; successful: number; failed: number; successRate: number } {
    const total = this.executionHistory.length;
    const successful = this.executionHistory.filter(h => h.success).length;
    const failed = total - successful;
    const successRate = total > 0 ? (successful / total) * 100 : 0;
    
    return { total, successful, failed, successRate };
  }
}

// ============= Singleton Export =============

let agentInstance: AutonomousAgent | null = null;

export function getAutonomousAgent(capabilities?: Partial<AgentCapabilities>): AutonomousAgent {
  if (!agentInstance) {
    agentInstance = new AutonomousAgent(capabilities);
  }
  return agentInstance;
}
