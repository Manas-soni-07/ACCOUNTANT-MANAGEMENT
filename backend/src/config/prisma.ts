import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../generated/prisma';
import { env } from './env';
import { logger } from '../utils/logger';

function buildAdapter(databaseUrl: string): PrismaMariaDb {
  const url = new URL(databaseUrl);
  const database = url.pathname.replace(/^\//, '');

  return new PrismaMariaDb(
    {
      host: url.hostname,
      port: url.port ? Number(url.port) : 4000,
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: database || undefined,
      connectTimeout: env.DB_CONNECT_TIMEOUT_MS,
      acquireTimeout: env.DB_CONNECT_TIMEOUT_MS,
      connectionLimit: env.DB_CONNECTION_LIMIT,
      ssl: {
        rejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED,
      },
    },
    database ? { database } : undefined
  );
}

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

export const prisma: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter: buildAdapter(env.DATABASE_URL),
    transactionOptions: {
      maxWait: env.DB_CONNECT_TIMEOUT_MS,
      timeout: Math.max(env.DB_CONNECT_TIMEOUT_MS, 20000),
    },
  });

if (env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch (error) {
    logger.error('Database health check failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return false;
  }
}

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
}
