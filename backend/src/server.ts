import { createApp } from './app';
import { env, extractDatabaseName } from './config/env';
import { disconnectDatabase } from './config/prisma';
import { logger } from './utils/logger';

const app = createApp();

const HOST = '0.0.0.0';

const server = app.listen(env.PORT, HOST, () => {
  logger.info('AccountPro backend listening', {
    host: HOST,
    port: env.PORT,
    nodeEnv: env.NODE_ENV,
    qaMode: env.ACCOUNTPRO_ENV === 'qa' || env.QA_MODE,
    databaseName: extractDatabaseName(env.DATABASE_URL),
  });
});

let isShuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  logger.info('Graceful shutdown initiated', { signal });

  server.close(async (closeErr) => {
    if (closeErr) {
      logger.error('Error closing HTTP server', { error: closeErr.message });
    }

    try {
      await disconnectDatabase();
      logger.info('Database disconnected cleanly');
      process.exit(closeErr ? 1 : 0);
    } catch (dbErr) {
      logger.error('Error disconnecting database', {
        error: dbErr instanceof Error ? dbErr.message : 'Unknown error',
      });
      process.exit(1);
    }
  });

  // Force exit if connections hang beyond timeout
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
