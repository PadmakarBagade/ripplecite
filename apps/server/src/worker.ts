import './load-dotenv.js';
import { pathToFileURL } from 'node:url';
import { ANALYZER_VERSION } from '@ripplecite/analyzer';
import { loadEnv } from './env.js';
import { createLogger, type Logger } from './logger.js';

export interface WorkerHandle {
  stop(): Promise<void>;
}

export async function startWorker(logger: Logger): Promise<WorkerHandle> {
  // pg-boss job registration and stalled-job sweep are added in Phase 4.
  logger.info({ analyzerVersion: ANALYZER_VERSION }, 'Worker initialized (no jobs registered yet)');

  return {
    async stop() {
      logger.info('Worker stopped');
    },
  };
}

async function main() {
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL);
  const worker = await startWorker(logger);

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down worker');
    await worker.stop();
    process.exit(0);
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

const isEntryPoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntryPoint) {
  void main();
}
