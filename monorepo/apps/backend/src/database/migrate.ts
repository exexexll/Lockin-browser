import { createDatabaseClient } from '../config/database.js';

async function migrate() {
  console.log('Running migrations...');
  
  // Initialize DB connection to ensure tables exist
  createDatabaseClient();
  
  // For SQLite, we just ensure all tables are created via schema
  // Drizzle-kit handles the actual migration generation
  
  console.log('Migrations complete');
  process.exit(0);
}

migrate().catch((error) => {
  console.error('Migration failed:', error);
  process.exit(1);
});

