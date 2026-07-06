# Browser Automation (Director-Style)

AI-powered browser automation inspired by Browserbase Director/Stagehand. Enables natural language control of browser interactions.

## Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│ VOICE ASSISTANT (Sid 2.0)                                               │
│ "Click the login button" / "Fill in my email" / "Search for laptops"    │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ BROWSER AUTOMATION SERVICE                                              │
│ src/main/services/browser-automation/browser-automation-service.ts      │
│                                                                         │
│ Core Methods:                                                           │
│ • act() - Execute actions via natural language                          │
│ • extract() - Extract structured data from pages                        │
│ • observe() - Discover interactive elements                             │
│ • executeTask() - Multi-step task execution with AI planning            │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ ELECTRON WEBCONTENTS API                                                │
│ • executeJavaScript() - DOM manipulation                                │
│ • findInPage() - Text search                                            │
│ • loadURL() - Navigation                                                │
│ • Event listeners - Page load, navigation                               │
└─────────────────────────────────────────────────────────────────────────┘
```

## API Reference

### act(options)
Execute a browser action using natural language.

```typescript
// Examples:
await window.lockin.autoAct({ instruction: "Click the login button" });
await window.lockin.autoAct({ instruction: "Fill in the email field with test@example.com" });
await window.lockin.autoAct({ instruction: "Select 'United States' from the country dropdown" });
await window.lockin.autoAct({ instruction: "Check the 'Remember me' checkbox" });
```

**Options:**
- `instruction` (string, required): Natural language description of the action
- `tabId` (string, optional): Target tab ID (defaults to active tab)
- `waitForNavigation` (boolean, default: true): Wait for page navigation after action
- `timeout` (number, default: 10000): Action timeout in ms

**Returns:**
```typescript
{
  success: boolean;
  action?: string;      // Description of action taken
  element?: {           // Element that was interacted with
    selector: string;
    tagName: string;
    text?: string;
  };
  error?: string;
}
```

### extract(options)
Extract structured data from the page using natural language.

```typescript
// Examples:
const { data } = await window.lockin.autoExtract({ 
  instruction: "Extract the product name and price" 
});

const { data } = await window.lockin.autoExtract({ 
  instruction: "Get all article titles on this page",
  schema: { titles: ["string"] }
});
```

**Options:**
- `instruction` (string, required): What data to extract
- `schema` (object, optional): Expected data structure (Zod-like)
- `tabId` (string, optional): Target tab ID

**Returns:**
```typescript
{
  success: boolean;
  data?: any;     // Extracted data matching instruction/schema
  error?: string;
}
```

### observe(options)
Discover interactive elements on the current page.

```typescript
// Example:
const { elements, suggestedActions } = await window.lockin.autoObserve({
  instruction: "Find the login form"
});

// Returns elements like:
// [{ type: "button", text: "Sign In", selector: "#login-btn" }]
// And suggested actions:
// [{ action: "click", description: "Click Sign In button", confidence: 0.95 }]
```

**Options:**
- `instruction` (string, optional): Filter/focus on specific elements
- `tabId` (string, optional): Target tab ID
- `maxElements` (number, default: 30): Maximum elements to return

**Returns:**
```typescript
{
  success: boolean;
  elements?: Array<{
    type: string;       // tagName (button, input, a, etc.)
    text?: string;      // Visible text
    selector: string;   // CSS selector
    role?: string;      // ARIA role
  }>;
  suggestedActions?: Array<{
    action: string;       // click, type, select, etc.
    description: string;  // Human-readable description
    confidence: number;   // 0-1 confidence score
  }>;
  error?: string;
}
```

### executeTask(options)
Execute a multi-step task using AI planning.

```typescript
// Examples:
const result = await window.lockin.autoExecuteTask({
  goal: "Log into my account with email test@example.com and password secret123"
});

const result = await window.lockin.autoExecuteTask({
  goal: "Search for 'laptop' on Amazon and add the first result to cart"
});

const result = await window.lockin.autoExecuteTask({
  goal: "Fill out the contact form with my information",
  maxSteps: 15
});
```

**Options:**
- `goal` (string, required): The task to accomplish
- `tabId` (string, optional): Target tab ID
- `maxSteps` (number, default: 10): Maximum steps in the plan

**Returns:**
```typescript
{
  success: boolean;
  taskId?: string;
  goal?: string;
  status?: 'planning' | 'executing' | 'completed' | 'failed' | 'cancelled';
  totalSteps?: number;
  completedSteps?: number;
  steps?: Array<{
    instruction: string;
    status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
    error?: string;
  }>;
  duration?: number;      // Total execution time in ms
  error?: string;
}
```

## Voice Assistant Integration

The automation tools are integrated with the Sid 2.0 voice assistant. You can:

1. **Speak commands directly:**
   - "Click the search button"
   - "Type 'hello world' in the text box"
   - "Fill out the login form with my email"

2. **Multi-step tasks via voice:**
   - "Search for laptops on Amazon and add the cheapest one to cart"
   - "Go to Settings and change the theme to dark mode"

3. **Extract information:**
   - "What's the price of this product?"
   - "Get all the links on this page"

## Tool Schema (for AI Backend)

The following tools are available for the AI to call:

```typescript
// auto_act - Execute single action
{
  name: "auto_act",
  parameters: {
    instruction: string,  // Required: natural language action
    tabId?: string,
    waitForNavigation?: boolean,
    timeout?: number
  }
}

// auto_extract - Extract data
{
  name: "auto_extract",
  parameters: {
    instruction: string,  // Required: what to extract
    schema?: object,
    tabId?: string
  }
}

// auto_observe - Discover elements
{
  name: "auto_observe",
  parameters: {
    instruction?: string,
    tabId?: string,
    maxElements?: number
  }
}

// auto_execute_task - Multi-step task
{
  name: "auto_execute_task",
  parameters: {
    goal: string,  // Required: task description
    tabId?: string,
    maxSteps?: number
  }
}
```

## Event Listeners

Listen for automation progress in the renderer:

```typescript
// Task progress
window.lockin.onAutomationProgress?.((data) => {
  console.log(`Step ${data.step}/${data.totalSteps}: ${data.instruction}`);
});

// Task complete
window.lockin.onAutomationComplete?.((data) => {
  console.log(`Task ${data.taskId} completed: ${data.success}`);
});

// Task error
window.lockin.onAutomationError?.((data) => {
  console.error(`Task ${data.taskId} failed: ${data.error}`);
});
```

## Implementation Details

### Element Selection Strategy

The `observe()` method uses multiple strategies to find unique selectors:

1. **ID selector**: `#element-id`
2. **Class combination**: `button.btn.primary`
3. **Data attributes**: `[data-testid="login-btn"]`
4. **Text content**: `button:contains("Sign In")`
5. **Position fallback**: `button:nth-of-type(2)`

### Action Execution

Actions are executed via `webContents.executeJavaScript()`:

```javascript
// Click
element.scrollIntoView({ behavior: 'smooth', block: 'center' });
element.click();

// Type
element.focus();
element.value = 'text';
element.dispatchEvent(new Event('input', { bubbles: true }));
element.dispatchEvent(new Event('change', { bubbles: true }));

// Select
const option = Array.from(el.options).find(o => 
  o.text.toLowerCase().includes(value.toLowerCase())
);
el.value = option.value;
el.dispatchEvent(new Event('change', { bubbles: true }));
```

### Task Planning

Multi-step tasks use GPT-4o-mini for planning:

1. **Observe** current page state
2. **Generate** step-by-step plan based on goal
3. **Execute** each step sequentially
4. **Retry** failed steps (up to 3 times)
5. **Skip** non-critical failures

## Comparison with Stagehand

| Feature | Stagehand | Lockin Automation |
|---------|-----------|-------------------|
| Runtime | Playwright | Electron WebContents |
| AI Model | OpenAI GPT-4 | OpenAI GPT-4o-mini |
| `act()` | ✅ | ✅ |
| `extract()` | ✅ | ✅ |
| `observe()` | ✅ | ✅ |
| Multi-step tasks | Via Director | `executeTask()` |
| Voice control | ❌ | ✅ Via Sid 2.0 |
| Browser instance | Cloud/Local | Embedded Electron |

## Error Handling

All methods return `{ success: false, error: string }` on failure.

Common errors:
- "No active tab available" - No tab with content
- "Could not find elements matching: X" - Element not found
- "Action failed" - JavaScript execution error
- "Task execution timeout" - Task took too long

## Performance

- `act()`: ~500-2000ms (includes AI planning)
- `extract()`: ~1000-3000ms (includes AI extraction)
- `observe()`: ~100-500ms (DOM analysis only)
- `executeTask()`: Variable (depends on step count)

## Future Enhancements

1. **Screenshot-based element detection** - Use vision models
2. **Caching** - Cache element selectors for repeat actions
3. **Recording** - Record manual actions as automation scripts
4. **Templates** - Save common tasks as templates
