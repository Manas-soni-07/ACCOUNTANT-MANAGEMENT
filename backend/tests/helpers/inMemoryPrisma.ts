import crypto from 'crypto';
import { RoleCode } from '../../src/generated/prisma';

interface RoleRecord {
  id: string;
  code: RoleCode;
  name: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface OfficeRecord {
  id: string;
  name: string;
  code: string;
  email: string;
  phone: string | null;
  address: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface UserRecord {
  id: string;
  officeId: string;
  roleId: string;
  fullName: string;
  email: string;
  passwordHash: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface RefreshTokenRecord {
  id: string;
  officeId: string;
  userId: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByTokenId: string | null;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: Date;
}

interface AuditLogRecord {
  id: string;
  officeId: string;
  actorUserId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

export function createInMemoryPrisma() {
  const state = {
    roles: [] as RoleRecord[],
    offices: [] as OfficeRecord[],
    users: [] as UserRecord[],
    refreshTokens: [] as RefreshTokenRecord[],
    auditLogs: [] as AuditLogRecord[],
  };

  const reset = () => {
    state.roles = [];
    state.offices = [];
    state.users = [];
    state.refreshTokens = [];
    state.auditLogs = [];
  };

  const hydrateUser = (
    user: UserRecord,
    include?: { role?: boolean; office?: boolean }
  ) => {
    const out: Record<string, unknown> = { ...user };
    if (include?.role) {
      out.role = state.roles.find((r) => r.id === user.roleId) ?? null;
    }
    if (include?.office) {
      out.office = state.offices.find((o) => o.id === user.officeId) ?? null;
    }
    return out;
  };

  const matchesUserWhere = (
    user: UserRecord,
    where: Record<string, unknown> = {}
  ): boolean => {
    if (where.id !== undefined && user.id !== where.id) return false;
    if (where.officeId !== undefined && user.officeId !== where.officeId) return false;
    if (where.email !== undefined && user.email !== where.email) return false;
    if (where.isActive !== undefined && user.isActive !== where.isActive) return false;
    if (where.role && typeof where.role === 'object') {
      const roleFilter = where.role as { code?: RoleCode };
      const role = state.roles.find((r) => r.id === user.roleId);
      if (roleFilter.code && role?.code !== roleFilter.code) return false;
    }
    return true;
  };

  const client: any = {
    _state: state,
    _reset: reset,
    $queryRaw: async () => [{ 1: 1 }],
    $disconnect: async () => {},
    $transaction: async (fn: (tx: any) => Promise<any>) => fn(client),

    role: {
      upsert: async ({
        where,
        create,
      }: {
        where: { code: RoleCode };
        create: { code: RoleCode; name: string; description?: string };
      }) => {
        const existing = state.roles.find((r) => r.code === where.code);
        if (existing) return existing;
        const now = new Date();
        const created: RoleRecord = {
          id: crypto.randomUUID(),
          code: create.code,
          name: create.name,
          description: create.description ?? null,
          createdAt: now,
          updatedAt: now,
        };
        state.roles.push(created);
        return created;
      },
    },

    office: {
      findUnique: async ({
        where,
        include,
      }: {
        where: { id?: string; email?: string; code?: string };
        include?: { _count?: { select?: { users?: boolean } } };
      }) => {
        const office = state.offices.find(
          (o) =>
            (where.id !== undefined && o.id === where.id) ||
            (where.email !== undefined && o.email === where.email) ||
            (where.code !== undefined && o.code === where.code)
        );
        if (!office) return null;
        if (include?._count?.select?.users) {
          return {
            ...office,
            _count: {
              users: state.users.filter((u) => u.officeId === office.id).length,
            },
          };
        }
        return { ...office };
      },
      create: async ({ data }: { data: Omit<OfficeRecord, 'id' | 'isActive' | 'createdAt' | 'updatedAt'> & { isActive?: boolean } }) => {
        const now = new Date();
        const created: OfficeRecord = {
          id: crypto.randomUUID(),
          name: data.name,
          code: data.code,
          email: data.email,
          phone: data.phone ?? null,
          address: data.address ?? null,
          isActive: data.isActive ?? true,
          createdAt: now,
          updatedAt: now,
        };
        state.offices.push(created);
        return { ...created };
      },
    },

    user: {
      findUnique: async ({
        where,
        include,
      }: {
        where: { id?: string; email?: string };
        include?: { role?: boolean; office?: boolean };
      }) => {
        const user = state.users.find(
          (u) =>
            (where.id !== undefined && u.id === where.id) ||
            (where.email !== undefined && u.email === where.email)
        );
        return user ? hydrateUser(user, include) : null;
      },
      findFirst: async ({
        where,
        include,
      }: {
        where: Record<string, unknown>;
        include?: { role?: boolean; office?: boolean };
      }) => {
        const user = state.users.find((u) => matchesUserWhere(u, where));
        return user ? hydrateUser(user, include) : null;
      },
      findFirstOrThrow: async (args: any) => {
        const found = await client.user.findFirst(args);
        if (!found) throw new Error('User not found');
        return found;
      },
      findMany: async ({
        where,
        include,
      }: {
        where?: Record<string, unknown>;
        include?: { role?: boolean; office?: boolean };
      }) => {
        return state.users
          .filter((u) => matchesUserWhere(u, where))
          .map((u) => hydrateUser(u, include));
      },
      count: async ({ where }: { where?: Record<string, unknown> }) => {
        return state.users.filter((u) => matchesUserWhere(u, where)).length;
      },
      create: async ({
        data,
        include,
      }: {
        data: {
          officeId: string;
          roleId: string;
          fullName: string;
          email: string;
          passwordHash: string;
          isActive?: boolean;
          lastLoginAt?: Date | null;
        };
        include?: { role?: boolean; office?: boolean };
      }) => {
        const now = new Date();
        const created: UserRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          roleId: data.roleId,
          fullName: data.fullName,
          email: data.email,
          passwordHash: data.passwordHash,
          isActive: data.isActive ?? true,
          lastLoginAt: data.lastLoginAt ?? null,
          createdAt: now,
          updatedAt: now,
        };
        state.users.push(created);
        return hydrateUser(created, include);
      },
      update: async ({
        where,
        data,
        include,
      }: {
        where: { id: string };
        data: Partial<UserRecord>;
        include?: { role?: boolean; office?: boolean };
      }) => {
        const user = state.users.find((u) => u.id === where.id);
        if (!user) throw new Error('User not found');
        Object.assign(user, data, { updatedAt: new Date() });
        return hydrateUser(user, include);
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Partial<UserRecord>;
      }) => {
        let count = 0;
        for (const user of state.users) {
          if (matchesUserWhere(user, where)) {
            Object.assign(user, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },

    refreshToken: {
      findUnique: async ({
        where,
        include,
      }: {
        where: { id?: string; tokenHash?: string };
        include?: { user?: { include?: { role?: boolean; office?: boolean } } };
      }) => {
        const rt = state.refreshTokens.find(
          (t) =>
            (where.id !== undefined && t.id === where.id) ||
            (where.tokenHash !== undefined && t.tokenHash === where.tokenHash)
        );
        if (!rt) return null;
        const out: Record<string, unknown> = { ...rt };
        if (include?.user) {
          const user = state.users.find((u) => u.id === rt.userId);
          out.user = user ? hydrateUser(user, include.user.include) : null;
        }
        return out;
      },
      create: async ({
        data,
      }: {
        data: Omit<RefreshTokenRecord, 'id' | 'revokedAt' | 'replacedByTokenId' | 'createdAt'>;
      }) => {
        const created: RefreshTokenRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          userId: data.userId,
          tokenHash: data.tokenHash,
          familyId: data.familyId,
          expiresAt: data.expiresAt,
          revokedAt: null,
          replacedByTokenId: null,
          userAgent: data.userAgent ?? null,
          ipAddress: data.ipAddress ?? null,
          createdAt: new Date(),
        };
        state.refreshTokens.push(created);
        return { ...created };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<RefreshTokenRecord>;
      }) => {
        const rt = state.refreshTokens.find((t) => t.id === where.id);
        if (!rt) throw new Error('RefreshToken not found');
        Object.assign(rt, data);
        return { ...rt };
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: {
          id?: string;
          userId?: string;
          officeId?: string;
          familyId?: string;
          revokedAt?: null;
        };
        data: Partial<RefreshTokenRecord>;
      }) => {
        let count = 0;
        for (const rt of state.refreshTokens) {
          if (where.id !== undefined && rt.id !== where.id) continue;
          if (where.userId !== undefined && rt.userId !== where.userId) continue;
          if (where.officeId !== undefined && rt.officeId !== where.officeId) continue;
          if (where.familyId !== undefined && rt.familyId !== where.familyId) continue;
          if (where.revokedAt === null && rt.revokedAt !== null) continue;
          Object.assign(rt, data);
          count += 1;
        }
        return { count };
      },
    },

    auditLog: {
      create: async ({ data }: { data: Omit<AuditLogRecord, 'id' | 'createdAt'> }) => {
        const created: AuditLogRecord = {
          id: crypto.randomUUID(),
          officeId: data.officeId,
          actorUserId: data.actorUserId ?? null,
          action: data.action,
          targetType: data.targetType ?? null,
          targetId: data.targetId ?? null,
          metadata: data.metadata ?? null,
          ipAddress: data.ipAddress ?? null,
          userAgent: data.userAgent ?? null,
          createdAt: new Date(),
        };
        state.auditLogs.push(created);
        return { ...created };
      },
    },
  };

  return client;
}
