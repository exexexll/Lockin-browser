import type { Config } from 'drizzle-kit';
import { config } from 'dotenv';

config({ path: '.env' });

const isPostgres = process.env.DATABASE_URL?.startsWith('postgres');

export default {
  schema: './src/database/schema.ts',
  out: './src/database/migrations',
  driver: isPostgres ? 'pg' : 'better-sqlite',
  dbCredentials: isPostgres 
    ? { connectionString: process.env.DATABASE_URL! }
    : { url: process.env.DATABASE_URL || './data/lockin.db' },
} satisfies Config;

