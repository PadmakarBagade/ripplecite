import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { loadEnv } from './env.js';
import { createLogger } from './logger.js';
import { startWorker, type WorkerHandle } from './worker.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultStaticDir = path.resolve(__dirname, '../../web/dist');

async function main() {
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL);

  const app = createApp({
    logger,
    staticDir: env.NODE_ENV === 'production' ? defaultStaticDir : undefined,
  });

  let worker: WorkerHandle | undefined;
  if (env.RUN_WORKER_IN_API) {
    worker = await startWorker(logger);
  }

  const server = app.listen(env.PORT, () => {
    logger.info(
      { port: env.PORT, env: env.NODE_ENV, runWorkerInApi: env.RUN_WORKER_IN_API },
      'API server listening',
    );
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down API server');
    server.close(async () => {
      if (worker) {
        await worker.stop();
      }
      process.exit(0);
    });
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

void main();
