import { Request, Response } from 'express';
import { checkDatabaseHealth } from '../config/prisma';

export async function getHealth(_req: Request, res: Response): Promise<void> {
  const dbHealthy = await checkDatabaseHealth();
  const statusCode = dbHealthy ? 200 : 503;

  res.status(statusCode).json({
    success: dbHealthy,
    data: {
      service: 'accountpro-backend',
      status: dbHealthy ? 'ok' : 'degraded',
      database: dbHealthy ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString(),
    },
  });
}
