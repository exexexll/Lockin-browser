/**
 * Multi-Agent System Direct Test Runner
 * Tests 100 use cases through the entire pipeline
 * Run with: node test-multi-agent.mjs
 */

import { config } from 'dotenv';
config();

// We need to compile first, then run from dist
console.log('='.repeat(80));
console.log('MULTI-AGENT SYSTEM TEST RUNNER');
console.log('Testing 100 use cases through the entire pipeline');
console.log('='.repeat(80));
console.log('');

// Check API key
const apiKey = process.env.OPENAI_API_KEY;
if (!apiKey) {
  console.error('❌ ERROR: OPENAI_API_KEY not set in .env');
  process.exit(1);
}
console.log('✅ API Key found');

// Import from compiled dist
let initMultiAgentService, getMultiAgentService, getToolRegistry, getTotalEdgeCaseCount;

try {
  const serviceModule = await import('./dist/main/services/multi-agent/services/multi-agent-service.js');
  initMultiAgentService = serviceModule.initMultiAgentService;
  getMultiAgentService = serviceModule.getMultiAgentService;
  
  const toolModule = await import('./dist/main/services/multi-agent/tools/tool-registry.js');
  getToolRegistry = toolModule.getToolRegistry;
  
  // Edge cases are in edge-cases/index.js
  const edgeModule = await import('./dist/main/services/multi-agent/edge-cases/index.js');
  getTotalEdgeCaseCount = edgeModule.getTotalEdgeCaseCount;
  
  console.log('✅ Modules loaded from dist/');
} catch (e) {
  console.error('❌ Failed to load modules from dist/:', e.message);
  console.log('');
  console.log('Make sure to compile first with: npm run build:main');
  process.exit(1);
}

// Mock WebContents for testing
const mockWebContents = {
  id: 1,
  getURL: () => 'https://example.com',
  getTitle: () => 'Test Page',
  loadURL: async (url) => {
    console.log(`    [MockBrowser] → ${url}`);
    return true;
  },
  executeJavaScript: async (script) => {
    if (script.includes('querySelectorAll')) {
      return [{ text: 'Product 1', href: '/product/1' }, { text: 'Product 2', href: '/product/2' }];
    }
    if (script.includes('textContent')) {
      return 'Mock page content';
    }
    return null;
  },
  canGoBack: () => true,
  canGoForward: () => false,
  goBack: () => {},
  goForward: () => {},
  reload: () => {},
  stop: () => {},
  isLoading: () => false,
  once: () => {},
  on: () => {},
  removeListener: () => {},
};

// 100 Test Cases
const TEST_CASES = [
  // NAVIGATION (1-15)
  { id: 1, cat: 'nav', cmd: 'Go to Google' },
  { id: 2, cat: 'nav', cmd: 'Open Amazon' },
  { id: 3, cat: 'nav', cmd: 'Navigate to https://github.com' },
  { id: 4, cat: 'nav', cmd: 'Take me to YouTube' },
  { id: 5, cat: 'nav', cmd: 'Go back to the previous page' },
  { id: 6, cat: 'nav', cmd: 'Go forward' },
  { id: 7, cat: 'nav', cmd: 'Refresh this page' },
  { id: 8, cat: 'nav', cmd: 'Open a new tab' },
  { id: 9, cat: 'nav', cmd: 'Close this tab' },
  { id: 10, cat: 'nav', cmd: 'Switch to the second tab' },
  { id: 11, cat: 'nav', cmd: 'Open Twitter in a new tab' },
  { id: 12, cat: 'nav', cmd: 'Go to my bookmarks' },
  { id: 13, cat: 'nav', cmd: 'Open the settings page' },
  { id: 14, cat: 'nav', cmd: 'Navigate to reddit.com/r/programming' },
  { id: 15, cat: 'nav', cmd: 'Open LinkedIn' },

  // SEARCH (16-30)
  { id: 16, cat: 'search', cmd: 'Search for best laptops 2024' },
  { id: 17, cat: 'search', cmd: 'Google search TypeScript tutorials' },
  { id: 18, cat: 'search', cmd: 'Find restaurants near me' },
  { id: 19, cat: 'search', cmd: 'Look up the weather in New York' },
  { id: 20, cat: 'search', cmd: 'Search Amazon for wireless headphones' },
  { id: 21, cat: 'search', cmd: 'Find cheap flights to Paris' },
  { id: 22, cat: 'search', cmd: 'Search for Python documentation' },
  { id: 23, cat: 'search', cmd: 'Look up React hooks tutorial' },
  { id: 24, cat: 'search', cmd: 'Find the best coffee shops in Seattle' },
  { id: 25, cat: 'search', cmd: 'Search for machine learning courses' },
  { id: 26, cat: 'search', cmd: 'Google how to fix npm errors' },
  { id: 27, cat: 'search', cmd: 'Find GitHub repos for todo apps' },
  { id: 28, cat: 'search', cmd: 'Search eBay for vintage watches' },
  { id: 29, cat: 'search', cmd: 'Look up stock price of Apple' },
  { id: 30, cat: 'search', cmd: 'Find news about AI' },

  // DATA EXTRACTION (31-50)
  { id: 31, cat: 'extract', cmd: 'Extract all the links from this page' },
  { id: 32, cat: 'extract', cmd: 'Get the main content of this article' },
  { id: 33, cat: 'extract', cmd: 'Find all images on this page' },
  { id: 34, cat: 'extract', cmd: 'Extract the product prices from this page' },
  { id: 35, cat: 'extract', cmd: 'Get all headings from this article' },
  { id: 36, cat: 'extract', cmd: 'Extract the table data' },
  { id: 37, cat: 'extract', cmd: 'Get the author name from this blog post' },
  { id: 38, cat: 'extract', cmd: 'Find all email addresses on this page' },
  { id: 39, cat: 'extract', cmd: 'Extract the publication date' },
  { id: 40, cat: 'extract', cmd: 'Get the comments from this post' },
  { id: 41, cat: 'extract', cmd: 'Find the top 5 products on Amazon' },
  { id: 42, cat: 'extract', cmd: 'Extract all video links from YouTube' },
  { id: 43, cat: 'extract', cmd: 'Get the recipe ingredients from this page' },
  { id: 44, cat: 'extract', cmd: 'Find all social media links' },
  { id: 45, cat: 'extract', cmd: 'Extract the price and rating of this product' },
  { id: 46, cat: 'extract', cmd: 'Get the list of features from this page' },
  { id: 47, cat: 'extract', cmd: 'Find all downloadable files' },
  { id: 48, cat: 'extract', cmd: 'Extract the FAQ section' },
  { id: 49, cat: 'extract', cmd: 'Get all phone numbers on this page' },
  { id: 50, cat: 'extract', cmd: 'Find the shipping information' },

  // FORM FILLING (51-65)
  { id: 51, cat: 'forms', cmd: 'Fill in the search box with "laptop"' },
  { id: 52, cat: 'forms', cmd: 'Enter my email in the login form' },
  { id: 53, cat: 'forms', cmd: 'Type "Hello World" in the text area' },
  { id: 54, cat: 'forms', cmd: 'Select "Large" from the size dropdown' },
  { id: 55, cat: 'forms', cmd: 'Check the "Remember me" checkbox' },
  { id: 56, cat: 'forms', cmd: 'Fill out the contact form with my details' },
  { id: 57, cat: 'forms', cmd: 'Enter the shipping address' },
  { id: 58, cat: 'forms', cmd: 'Type my username in the field' },
  { id: 59, cat: 'forms', cmd: 'Select today\'s date in the date picker' },
  { id: 60, cat: 'forms', cmd: 'Choose the "Express" shipping option' },
  { id: 61, cat: 'forms', cmd: 'Fill in the credit card number' },
  { id: 62, cat: 'forms', cmd: 'Enter the coupon code SAVE20' },
  { id: 63, cat: 'forms', cmd: 'Type a message in the chat box' },
  { id: 64, cat: 'forms', cmd: 'Select quantity 3 from dropdown' },
  { id: 65, cat: 'forms', cmd: 'Fill the registration form' },

  // CLICKING/INTERACTION (66-80)
  { id: 66, cat: 'click', cmd: 'Click the login button' },
  { id: 67, cat: 'click', cmd: 'Click on the first search result' },
  { id: 68, cat: 'click', cmd: 'Press the submit button' },
  { id: 69, cat: 'click', cmd: 'Click "Add to Cart"' },
  { id: 70, cat: 'click', cmd: 'Open the menu' },
  { id: 71, cat: 'click', cmd: 'Close the popup' },
  { id: 72, cat: 'click', cmd: 'Click the next page button' },
  { id: 73, cat: 'click', cmd: 'Expand the dropdown' },
  { id: 74, cat: 'click', cmd: 'Click on the profile icon' },
  { id: 75, cat: 'click', cmd: 'Press the play button on the video' },
  { id: 76, cat: 'click', cmd: 'Click the download link' },
  { id: 77, cat: 'click', cmd: 'Open the settings menu' },
  { id: 78, cat: 'click', cmd: 'Click accept on the cookie banner' },
  { id: 79, cat: 'click', cmd: 'Press the like button' },
  { id: 80, cat: 'click', cmd: 'Click share' },

  // MULTI-STEP WORKFLOWS (81-100)
  { id: 81, cat: 'multi', cmd: 'Go to Amazon and find the top 5 best selling products' },
  { id: 82, cat: 'multi', cmd: 'Search Google for laptops, click the first result, and get the price' },
  { id: 83, cat: 'multi', cmd: 'Open YouTube, search for coding tutorials, and list the top 10 videos' },
  { id: 84, cat: 'multi', cmd: 'Go to Twitter and find trending topics' },
  { id: 85, cat: 'multi', cmd: 'Navigate to GitHub, search for React projects, and get stars count' },
  { id: 86, cat: 'multi', cmd: 'Open Reddit, go to r/programming, and extract top posts' },
  { id: 87, cat: 'multi', cmd: 'Search for flights on Google Flights from NYC to LA' },
  { id: 88, cat: 'multi', cmd: 'Go to LinkedIn and search for software engineer jobs' },
  { id: 89, cat: 'multi', cmd: 'Open Netflix and find trending movies' },
  { id: 90, cat: 'multi', cmd: 'Search Amazon for headphones, filter by rating, get top 5' },
  { id: 91, cat: 'multi', cmd: 'Go to Wikipedia, search for AI, and summarize the article' },
  { id: 92, cat: 'multi', cmd: 'Open ESPN and get today\'s scores' },
  { id: 93, cat: 'multi', cmd: 'Navigate to Hacker News and extract the top 10 stories' },
  { id: 94, cat: 'multi', cmd: 'Search for restaurants on Yelp, filter by rating, list top 5' },
  { id: 95, cat: 'multi', cmd: 'Go to eBay, search for iPhone, sort by price, get cheapest 3' },
  { id: 96, cat: 'multi', cmd: 'Open CNN and get the latest headlines' },
  { id: 97, cat: 'multi', cmd: 'Navigate to Stack Overflow, search for React errors, get solutions' },
  { id: 98, cat: 'multi', cmd: 'Go to Spotify web player and find my playlists' },
  { id: 99, cat: 'multi', cmd: 'Search Google Maps for coffee shops, get addresses and ratings' },
  { id: 100, cat: 'multi', cmd: 'Open Product Hunt and get today\'s top products with descriptions' },
];

async function runTest(testCase, service) {
  const start = Date.now();
  const result = {
    id: testCase.id,
    cat: testCase.cat,
    cmd: testCase.cmd,
    passed: false,
    intent: null,
    plan: null,
    steps: 0,
    error: null,
    ms: 0,
  };

  try {
    const execResult = await service.execute(testCase.cmd, {
      timeout: 15000,
      verbose: false,
    });

    result.intent = execResult.intent;
    result.plan = execResult.planId;
    result.steps = (execResult.stepsCompleted || 0) + (execResult.stepsFailed || 0);
    
    // Pass if intent analyzed and plan created
    result.passed = !!result.intent && !!result.plan;
    
  } catch (e) {
    result.error = e.message;
  }

  result.ms = Date.now() - start;
  return result;
}

async function main() {
  console.log('');
  console.log('Initializing multi-agent service (this registers tools)...');

  try {
    await initMultiAgentService({
      openaiApiKey: apiKey,
      verbose: false,
      timeout: 30000,
    });
  } catch (e) {
    console.error('❌ Init failed:', e.message);
    console.error(e.stack);
    process.exit(1);
  }

  const service = getMultiAgentService();
  if (!service) {
    console.error('❌ Service null after init');
    process.exit(1);
  }

  // Check tools AFTER initialization (tools are registered during init)
  const toolRegistry = getToolRegistry();
  const toolCount = toolRegistry.getToolCount();
  const edgeCaseCount = getTotalEdgeCaseCount();

  console.log(`📦 Tools registered: ${toolCount}`);
  console.log(`🔧 Edge case handlers: ${edgeCaseCount}`);

  if (toolCount === 0) {
    console.error('❌ ERROR: No tools registered after init!');
    process.exit(1);
  }

  // Set mock tab accessors
  service.setTabAccessors(
    (tabId) => mockWebContents,
    () => ({ id: 'mock-tab', webContents: mockWebContents })
  );

  // Also set on orchestrator directly (the fix we just made)
  if (service.orchestrator && service.orchestrator.setTabAccessors) {
    service.orchestrator.setTabAccessors(
      (tabId) => mockWebContents,
      () => ({ id: 'mock-tab', webContents: mockWebContents })
    );
  }

  console.log('✅ Service ready');
  console.log('');
  console.log('Running 100 tests...');
  console.log('-'.repeat(80));

  const results = [];
  const cats = new Map();

  for (const tc of TEST_CASES) {
    const padId = tc.id.toString().padStart(3);
    const padCmd = tc.cmd.substring(0, 50).padEnd(52);
    process.stdout.write(`#${padId} ${padCmd}`);

    const r = await runTest(tc, service);
    results.push(r);

    // Track category
    if (!cats.has(tc.cat)) cats.set(tc.cat, { p: 0, t: 0 });
    cats.get(tc.cat).t++;
    if (r.passed) cats.get(tc.cat).p++;

    // Print result
    if (r.passed) {
      console.log(`✅ ${r.ms}ms (${r.steps} steps)`);
    } else {
      console.log(`❌ ${r.error || 'no plan'}`);
    }
  }

  // Summary
  console.log('');
  console.log('='.repeat(80));
  console.log('RESULTS');
  console.log('='.repeat(80));
  console.log('');

  const passed = results.filter(r => r.passed).length;
  const failed = results.filter(r => !r.passed).length;
  const avgMs = Math.round(results.reduce((s, r) => s + r.ms, 0) / results.length);

  console.log('By Category:');
  for (const [cat, s] of cats) {
    const pct = ((s.p / s.t) * 100).toFixed(0);
    const icon = s.p === s.t ? '✅' : s.p > 0 ? '⚠️' : '❌';
    console.log(`  ${icon} ${cat.padEnd(10)}: ${s.p}/${s.t} (${pct}%)`);
  }

  console.log('');
  console.log('Overall:');
  console.log(`  Total:   ${TEST_CASES.length}`);
  console.log(`  Passed:  ${passed} (${((passed/TEST_CASES.length)*100).toFixed(1)}%)`);
  console.log(`  Failed:  ${failed}`);
  console.log(`  Avg ms:  ${avgMs}`);
  console.log('');

  // Show failures
  const failures = results.filter(r => !r.passed);
  if (failures.length > 0 && failures.length <= 20) {
    console.log('Failed:');
    for (const f of failures) {
      console.log(`  #${f.id}: ${f.error || 'pipeline incomplete'}`);
    }
    console.log('');
  }

  // Final verdict
  console.log('='.repeat(80));
  if (passed === TEST_CASES.length) {
    console.log('🎉 ALL 100 TESTS PASSED!');
  } else if (passed >= 90) {
    console.log(`✅ ${passed}/100 PASSED (${((passed/100)*100).toFixed(0)}%)`);
  } else if (passed >= 50) {
    console.log(`⚠️ ${passed}/100 PASSED - NEEDS WORK`);
  } else {
    console.log(`❌ ${passed}/100 PASSED - MAJOR ISSUES`);
  }
  console.log('='.repeat(80));

  process.exit(failed > 0 ? 1 : 0);
}

main().catch(e => {
  console.error('Fatal:', e);
  process.exit(1);
});
