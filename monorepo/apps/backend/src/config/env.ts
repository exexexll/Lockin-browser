import { z } from 'zod';
import { config } from 'dotenv';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

// Load .env files FIRST before reading process.env
const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, '../../../../../.env') }); // Root Lockin Browser
config({ path: resolve(__dirname, '../../../../.env') }); // Monorepo root
config({ path: resolve(__dirname, '../../../.env') }); // Apps level
config({ path: resolve(__dirname, '../../.env') }); // Backend level
config(); // Default .env

// Check for alternate API key names (support both SERPAPI_KEY and SERPAPI_API_KEY)
// Set SERPAPI_KEY from SERPAPI_API_KEY if not already set
if (process.env.SERPAPI_API_KEY) {
  process.env.SERPAPI_KEY = process.env.SERPAPI_API_KEY;
}

// Debug: log what we found
console.log('[ENV] Loading environment variables...');
console.log('[ENV] OPENAI_API_KEY found:', !!process.env.OPENAI_API_KEY);
console.log('[ENV] SERPAPI_API_KEY found:', !!process.env.SERPAPI_API_KEY);
console.log('[ENV] SERPAPI_KEY set to:', !!process.env.SERPAPI_KEY);

const envSchema = z.object({
  // Server
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3001),
  HOST: z.string().default('0.0.0.0'),

  // Database
  DATABASE_URL: z.string().default('./data/lockin.db'),
  DATABASE_TYPE: z.enum(['sqlite', 'postgres']).default('sqlite'),

  // Redis (optional)
  REDIS_URL: z.string().optional(),

  // JWT
  JWT_SECRET: z.string().default('lockin-dev-secret-change-in-production'),
  JWT_EXPIRES_IN: z.string().default('15m'),

  // CORS
  CORS_ORIGIN: z.string().default('http://localhost:3000,http://localhost:8081'),

  // OpenAI
  OPENAI_API_KEY: z.string().default(''),

  // SerpAPI - checks both SERPAPI_KEY and SERPAPI_API_KEY
  SERPAPI_KEY: z.string().default(''),

  // Push notifications (optional)
  APNS_KEY_ID: z.string().optional(),
  APNS_TEAM_ID: z.string().optional(),
  FCM_SERVER_KEY: z.string().optional(),
});

// Parse environment variables
const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment variables:');
  console.error(parsed.error.format());
  process.exit(1);
}

export const env = parsed.data;
export const isDevelopment = env.NODE_ENV === 'development';
export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
