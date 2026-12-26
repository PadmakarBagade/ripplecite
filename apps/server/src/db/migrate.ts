import '../load-dotenv.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDb } from './client.js';
import { createLogger } from '../logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const logger = createLogger(process.env.LOG_LEVEL ?? 'info');
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to run database migrations.');
  }

  const handle = createDb(databaseUrl);
  try {
    logger.info('Ensuring PostgreSQL extensions (pgvector, pg_trgm)');
    await handle.pool.query('CREATE EXTENSION IF NOT EXISTS vector');
    await handle.pool.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');

    const migrationsFolder = path.resolve(__dirname, '../../drizzle');
    logger.info({ migrationsFolder }, 'Running Drizzle migrations');
    await migrate(handle.db, { migrationsFolder });
    logger.info('Database migrations completed');
  } finally {
    await handle.close();
  }
}

void main().catch((err: unknown) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
