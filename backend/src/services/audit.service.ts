import { Prisma, PrismaClient } from '../generated/prisma';

type DbClient = PrismaClient | Prisma.TransactionClient;

export interface AuditLogInput {
  officeId: string;
  actorUserId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  metadata?: Prisma.InputJsonValue;
  ipAddress?: string;
  userAgent?: string;
}

export async function recordAuditLog(
  db: DbClient,
  input: AuditLogInput
): Promise<void> {
  await db.auditLog.create({
    data: {
      officeId: input.officeId,
      actorUserId: input.actorUserId ?? null,
      action: input.action,
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      metadata: input.metadata ?? undefined,
      ipAddress: input.ipAddress ? input.ipAddress.slice(0, 64) : null,
      userAgent: input.userAgent ? input.userAgent.slice(0, 255) : null,
    },
  });
}
