import crypto from 'crypto';
import {
  Prisma,
  RoleCode,
  SubscriptionStatus,
} from '../generated/prisma';
import { prisma } from '../config/prisma';
import { PlatformAuthContext } from '../types/express';
import {
  BadRequestError,
  NotFoundError,
  UnauthorizedError,
} from '../utils/errors';
import { decimalToPaise, formatInrFromPaise, paiseToNumber } from '../utils/money';
import { verifyDummyPassword, verifyPassword } from '../utils/password';
import { signPlatformAdminAccessToken } from '../utils/platformTokens';
import { generateRefreshToken, hashRefreshToken } from '../utils/tokens';
import {
  ListAdminAuditLogsQuery,
  ListAdminOfficesQuery,
  UpdateOfficeSubscriptionAdminInput,
  UpdatePlanAdminInput,
} from '../validators/admin.validator';
import { RequestMeta } from './auth.service';
import {
  ensureDefaultPlans,
  ensureOfficeSubscription,
  evaluateSubscriptionLifecycle,
  getOfficeUsage,
  sanitizePlan,
} from './subscription.service';

const DAY_MS = 24 * 60 * 60 * 1000;

async function recordPlatformAuditLog(
  tx: Prisma.TransactionClient | typeof prisma,
  input: {
    adminId?: string | null;
    action: string;
    targetType?: string;
    targetId?: string;
    targetOfficeId?: string;
    metadata?: Prisma.InputJsonValue;
    ipAddress?: string;
    userAgent?: string;
  }
) {
  await tx.platformAuditLog.create({
    data: {
      adminId: input.adminId ?? null,
      action: input.action,
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      targetOfficeId: input.targetOfficeId ?? null,
      metadata: input.metadata ?? undefined,
      ipAddress: input.ipAddress ? input.ipAddress.slice(0, 64) : null,
      userAgent: input.userAgent ? input.userAgent.slice(0, 255) : null,
    },
  });
}

function sanitizePlatformAdmin(admin: {
  id: string;
  fullName: string;
  email: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: admin.id,
    fullName: admin.fullName,
    email: admin.email,
    role: 'SUPER_ADMIN' as const,
    roleName: 'Platform Super Admin',
    isActive: admin.isActive,
    lastLoginAt: admin.lastLoginAt,
    createdAt: admin.createdAt,
  };
}

export async function loginPlatformAdmin(
  input: { email: string; password: string },
  meta: RequestMeta
) {
  const admin = await prisma.platformAdmin.findUnique({
    where: { email: input.email },
  });

  if (!admin) {
    await verifyDummyPassword(input.password);
    throw new UnauthorizedError('Invalid platform admin credentials', 'INVALID_CREDENTIALS');
  }

  const valid = await verifyPassword(input.password, admin.passwordHash);
  if (!valid) {
    await recordPlatformAuditLog(prisma, {
      adminId: admin.id,
      action: 'ADMIN_LOGIN_FAILED',
      targetType: 'PlatformAdmin',
      targetId: admin.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw new UnauthorizedError('Invalid platform admin credentials', 'INVALID_CREDENTIALS');
  }

  if (!admin.isActive) {
    throw new UnauthorizedError(
      'Platform administrator account is inactive',
      'ACCOUNT_INACTIVE'
    );
  }

  const refresh = generateRefreshToken();
  const familyId = crypto.randomUUID();

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.platformAdmin.update({
      where: { id: admin.id },
      data: { lastLoginAt: new Date() },
    });

    await tx.platformRefreshToken.create({
      data: {
        adminId: row.id,
        tokenHash: refresh.tokenHash,
        familyId,
        expiresAt: refresh.expiresAt,
        ipAddress: meta.ipAddress?.slice(0, 64) ?? null,
        userAgent: meta.userAgent?.slice(0, 255) ?? null,
      },
    });

    await recordPlatformAuditLog(tx, {
      adminId: row.id,
      action: 'ADMIN_LOGIN',
      targetType: 'PlatformAdmin',
      targetId: row.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return row;
  });

  const accessToken = signPlatformAdminAccessToken(updated.id);

  return {
    admin: sanitizePlatformAdmin(updated),
    tokens: {
      accessToken,
      refreshToken: refresh.rawToken,
      expiresAt: refresh.expiresAt,
    },
  };
}

export async function refreshPlatformAdminSession(
  rawRefreshToken: string,
  meta: RequestMeta
) {
  const tokenHash = hashRefreshToken(rawRefreshToken);
  const existing = await prisma.platformRefreshToken.findUnique({
    where: { tokenHash },
    include: { admin: true },
  });

  if (!existing) {
    throw new UnauthorizedError('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
  }

  if (existing.revokedAt !== null) {
    await prisma.$transaction(async (tx) => {
      await tx.platformRefreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await recordPlatformAuditLog(tx, {
        adminId: existing.adminId,
        action: 'ADMIN_TOKEN_REUSE_DETECTED',
        targetType: 'PlatformRefreshToken',
        targetId: existing.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    });
    throw new UnauthorizedError('Refresh token has been revoked', 'TOKEN_REVOKED');
  }

  if (existing.expiresAt <= new Date() || !existing.admin.isActive) {
    await prisma.platformRefreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });
    throw new UnauthorizedError('Platform admin session expired', 'REFRESH_TOKEN_EXPIRED');
  }

  const nextRefresh = generateRefreshToken();
  await prisma.$transaction(async (tx) => {
    const created = await tx.platformRefreshToken.create({
      data: {
        adminId: existing.adminId,
        tokenHash: nextRefresh.tokenHash,
        familyId: existing.familyId,
        expiresAt: nextRefresh.expiresAt,
        ipAddress: meta.ipAddress?.slice(0, 64) ?? null,
        userAgent: meta.userAgent?.slice(0, 255) ?? null,
      },
    });
    await tx.platformRefreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date(), replacedByTokenId: created.id },
    });
  });

  return {
    admin: sanitizePlatformAdmin(existing.admin),
    tokens: {
      accessToken: signPlatformAdminAccessToken(existing.adminId),
      refreshToken: nextRefresh.rawToken,
      expiresAt: nextRefresh.expiresAt,
    },
  };
}

export async function logoutPlatformAdmin(
  rawRefreshToken: string | undefined,
  platformAuth: PlatformAuthContext | undefined,
  meta: RequestMeta
): Promise<void> {
  if (!rawRefreshToken && !platformAuth) {
    throw new BadRequestError('Refresh token or session required');
  }

  if (rawRefreshToken) {
    const tokenHash = hashRefreshToken(rawRefreshToken);
    const token = await prisma.platformRefreshToken.findUnique({
      where: { tokenHash },
    });
    if (token) {
      await prisma.platformRefreshToken.updateMany({
        where: { id: token.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await recordPlatformAuditLog(prisma, {
        adminId: token.adminId,
        action: 'ADMIN_LOGOUT',
        targetType: 'PlatformRefreshToken',
        targetId: token.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }
    return;
  }

  if (platformAuth) {
    await prisma.platformRefreshToken.updateMany({
      where: { adminId: platformAuth.adminId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await recordPlatformAuditLog(prisma, {
      adminId: platformAuth.adminId,
      action: 'ADMIN_LOGOUT',
      targetType: 'PlatformAdmin',
      targetId: platformAuth.adminId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }
}

export async function getPlatformAdminProfile(platformAuth: PlatformAuthContext) {
  const admin = await prisma.platformAdmin.findUnique({
    where: { id: platformAuth.adminId },
  });
  if (!admin || !admin.isActive) {
    throw new UnauthorizedError('Platform admin account is inactive');
  }
  return sanitizePlatformAdmin(admin);
}

export async function getPlatformDashboard() {
  await ensureDefaultPlans();

  const [offices, totalUsers, plans] = await Promise.all([
    prisma.office.findMany({
      include: {
        subscription: { include: { plan: true } },
        _count: { select: { users: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
    }),
    prisma.user.count({}),
    prisma.subscriptionPlan.findMany({ orderBy: [{ sortOrder: 'asc' }] }),
  ]);

  let activeOffices = 0;
  let trialOffices = 0;
  let activePaidSubscriptions = 0;
  let expiredSubscriptions = 0;
  let pastDueSubscriptions = 0;
  let suspendedOffices = 0;
  let upcomingRenewals14d = 0;

  const planDistribution: Record<string, number> = {};
  for (const p of plans) {
    planDistribution[p.code] = 0;
  }

  const now = new Date();
  const in14Days = new Date(now.getTime() + 14 * DAY_MS);

  for (const o of offices) {
    if (o.isSuspended || !o.isActive) {
      suspendedOffices += 1;
    } else {
      activeOffices += 1;
    }

    if (o.subscription) {
      planDistribution[o.subscription.plan.code] =
        (planDistribution[o.subscription.plan.code] ?? 0) + 1;

      const life = evaluateSubscriptionLifecycle({
        status: o.subscription.status,
        trialEndsAt: o.subscription.trialEndsAt,
        currentPeriodEnd: o.subscription.currentPeriodEnd,
        graceEndsAt: o.subscription.graceEndsAt,
        office: {
          isActive: o.isActive,
          isSuspended: o.isSuspended,
          suspendedReason: o.suspendedReason,
        },
        plan: o.subscription.plan,
      });

      if (life.effectiveStatus === SubscriptionStatus.TRIAL) {
        trialOffices += 1;
      } else if (life.effectiveStatus === SubscriptionStatus.ACTIVE) {
        activePaidSubscriptions += 1;
      } else if (life.effectiveStatus === SubscriptionStatus.PAST_DUE) {
        pastDueSubscriptions += 1;
      } else if (
        life.effectiveStatus === SubscriptionStatus.EXPIRED ||
        life.effectiveStatus === SubscriptionStatus.CANCELLED
      ) {
        expiredSubscriptions += 1;
      }

      if (
        !life.isRestricted &&
        o.subscription.currentPeriodEnd >= now &&
        o.subscription.currentPeriodEnd <= in14Days
      ) {
        upcomingRenewals14d += 1;
      }
    }
  }

  return {
    summary: {
      totalRegisteredOffices: offices.length,
      activeOffices,
      trialOffices,
      activeSubscriptions: activePaidSubscriptions,
      pastDueSubscriptions,
      expiredSubscriptions,
      suspendedOffices,
      totalRegisteredUsers: totalUsers,
      upcomingRenewals14d,
    },
    planDistribution,
    recentRegistrations: offices.slice(0, 10).map((o) => ({
      id: o.id,
      name: o.name,
      code: o.code,
      email: o.email,
      isActive: o.isActive,
      isSuspended: o.isSuspended,
      usersCount: o._count.users,
      planCode: o.subscription?.plan.code ?? null,
      subscriptionStatus: o.subscription?.status ?? null,
      createdAt: o.createdAt,
    })),
  };
}

export async function listOfficesForAdmin(query: ListAdminOfficesQuery) {
  await ensureDefaultPlans();

  const allOffices = await prisma.office.findMany({
    where: {
      ...(typeof query.isSuspended === 'boolean'
        ? { isSuspended: query.isSuspended }
        : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search } },
              { code: { contains: query.search } },
              { email: { contains: query.search } },
            ],
          }
        : {}),
    },
    include: {
      subscription: { include: { plan: true } },
      _count: { select: { users: true, clients: true } },
    },
    orderBy: [{ createdAt: 'desc' }],
  });

  const mapped = allOffices.map((o) => {
    const life = o.subscription
      ? evaluateSubscriptionLifecycle({
          status: o.subscription.status,
          trialEndsAt: o.subscription.trialEndsAt,
          currentPeriodEnd: o.subscription.currentPeriodEnd,
          graceEndsAt: o.subscription.graceEndsAt,
          office: {
            isActive: o.isActive,
            isSuspended: o.isSuspended,
            suspendedReason: o.suspendedReason,
          },
          plan: o.subscription.plan,
        })
      : null;

    return {
      id: o.id,
      name: o.name,
      code: o.code,
      email: o.email,
      phone: o.phone,
      isActive: o.isActive,
      isSuspended: o.isSuspended,
      suspendedReason: o.suspendedReason,
      usersCount: o._count.users,
      clientsCount: o._count.clients,
      planCode: o.subscription?.plan.code ?? null,
      planName: o.subscription?.plan.name ?? null,
      subscriptionStatus: life?.effectiveStatus ?? null,
      currentPeriodEnd: o.subscription?.currentPeriodEnd ?? null,
      createdAt: o.createdAt,
    };
  });

  const filtered = mapped.filter((row) => {
    if (query.planCode && row.planCode !== query.planCode) return false;
    if (query.status && row.subscriptionStatus !== query.status) return false;
    return true;
  });

  const total = filtered.length;
  const start = (query.page - 1) * query.limit;

  return {
    offices: filtered.slice(start, start + query.limit),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function getOfficeDetailsForAdmin(
  platformAuth: PlatformAuthContext,
  officeId: string,
  meta: RequestMeta
) {
  const office = await prisma.office.findUnique({
    where: { id: officeId },
    include: {
      _count: { select: { users: true, clients: true, clientDocuments: true } },
    },
  });

  if (!office) {
    throw new NotFoundError('Office not found');
  }

  // Explicitly expose aggregate metadata & owner contact only — never private client files or client payments
  const [owner, sub, usage, history, payments] = await Promise.all([
    prisma.user.findFirst({
      where: { officeId: office.id, role: { code: RoleCode.OWNER } },
      select: { id: true, fullName: true, email: true, lastLoginAt: true },
    }),
    ensureOfficeSubscription(office.id),
    getOfficeUsage(office.id),
    prisma.subscriptionHistory.findMany({
      where: { officeId: office.id },
      orderBy: [{ createdAt: 'desc' }],
      take: 20,
    }),
    prisma.subscriptionPayment.findMany({
      where: { officeId: office.id },
      include: { plan: { select: { code: true, name: true } } },
      orderBy: [{ createdAt: 'desc' }],
      take: 20,
    }),
  ]);

  const life = evaluateSubscriptionLifecycle(sub);

  await recordPlatformAuditLog(prisma, {
    adminId: platformAuth.adminId,
    action: 'ADMIN_VIEWED_OFFICE',
    targetType: 'Office',
    targetId: office.id,
    targetOfficeId: office.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return {
    office: {
      id: office.id,
      name: office.name,
      code: office.code,
      email: office.email,
      phone: office.phone,
      address: office.address,
      isActive: office.isActive,
      isSuspended: office.isSuspended,
      suspendedReason: office.suspendedReason,
      suspendedAt: office.suspendedAt,
      onboardingStep: office.onboardingStep,
      onboardingCompletedAt: office.onboardingCompletedAt,
      createdAt: office.createdAt,
      counts: {
        users: office._count.users,
        clients: office._count.clients,
        documents: office._count.clientDocuments,
      },
    },
    owner,
    subscription: {
      id: sub.id,
      status: life.effectiveStatus,
      storedStatus: sub.status,
      billingCycle: sub.billingCycle,
      trialStartsAt: sub.trialStartsAt,
      trialEndsAt: sub.trialEndsAt,
      currentPeriodStart: sub.currentPeriodStart,
      currentPeriodEnd: sub.currentPeriodEnd,
      graceEndsAt: sub.graceEndsAt,
      renewalCount: sub.renewalCount,
      notes: sub.notes,
      plan: sanitizePlan(sub.plan),
    },
    usage,
    history,
    payments: payments.map((p) => ({
      id: p.id,
      planCode: p.plan.code,
      provider: p.provider,
      providerOrderId: p.providerOrderId,
      amount: paiseToNumber(decimalToPaise(p.amount)),
      amountFormatted: formatInrFromPaise(decimalToPaise(p.amount)),
      status: p.status,
      paidAt: p.paidAt,
      createdAt: p.createdAt,
    })),
  };
}

export async function updateOfficeSuspensionByAdmin(
  platformAuth: PlatformAuthContext,
  officeId: string,
  input: { isSuspended: boolean; reason?: string },
  meta: RequestMeta
) {
  const office = await prisma.office.findUnique({
    where: { id: officeId },
  });
  if (!office) {
    throw new NotFoundError('Office not found');
  }

  const sub = await ensureOfficeSubscription(office.id);
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const nextOffice = await tx.office.update({
      where: { id: office.id },
      data: {
        isSuspended: input.isSuspended,
        isActive: !input.isSuspended,
        suspendedAt: input.isSuspended ? now : null,
        suspendedReason: input.isSuspended ? (input.reason ?? 'Suspended by admin') : null,
      },
    });

    if (input.isSuspended) {
      await tx.refreshToken.updateMany({
        where: { officeId: office.id, revokedAt: null },
        data: { revokedAt: now },
      });
    }

    const nextSubStatus = input.isSuspended
      ? SubscriptionStatus.SUSPENDED
      : SubscriptionStatus.ACTIVE;

    await tx.officeSubscription.update({
      where: { id: sub.id },
      data: { status: nextSubStatus },
    });

    await tx.subscriptionHistory.create({
      data: {
        officeId: office.id,
        subscriptionId: sub.id,
        eventType: input.isSuspended ? 'SUSPENDED_BY_ADMIN' : 'ACTIVATED_BY_ADMIN',
        fromPlanCode: sub.plan.code,
        toPlanCode: sub.plan.code,
        fromStatus: sub.status,
        toStatus: nextSubStatus,
        actorType: 'PLATFORM_ADMIN',
        actorId: platformAuth.adminId,
        reason:
          input.reason ??
          (input.isSuspended ? 'Office suspended' : 'Office reactivated'),
      },
    });

    await recordPlatformAuditLog(tx, {
      adminId: platformAuth.adminId,
      action: input.isSuspended ? 'ADMIN_OFFICE_SUSPENDED' : 'ADMIN_OFFICE_ACTIVATED',
      targetType: 'Office',
      targetId: office.id,
      targetOfficeId: office.id,
      metadata: { reason: input.reason ?? null },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return nextOffice;
  });

  return updated;
}

export async function listPlansForAdmin() {
  await ensureDefaultPlans();
  const plans = await prisma.subscriptionPlan.findMany({
    orderBy: [{ sortOrder: 'asc' }],
  });
  return plans.map(sanitizePlan);
}

export async function updatePlanByAdmin(
  platformAuth: PlatformAuthContext,
  planId: string,
  input: UpdatePlanAdminInput,
  meta: RequestMeta
) {
  await ensureDefaultPlans();
  const existing = await prisma.subscriptionPlan.findUnique({
    where: { id: planId },
  });
  if (!existing) {
    throw new NotFoundError('Subscription plan not found');
  }

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.subscriptionPlan.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.monthlyPriceInr !== undefined
          ? { monthlyPriceInr: input.monthlyPriceInr.toFixed(2) }
          : {}),
        ...(input.annualPriceInr !== undefined
          ? { annualPriceInr: input.annualPriceInr.toFixed(2) }
          : {}),
        ...(input.trialDays !== undefined ? { trialDays: input.trialDays } : {}),
        ...(input.gracePeriodDays !== undefined
          ? { gracePeriodDays: input.gracePeriodDays }
          : {}),
        ...(input.maxClients !== undefined ? { maxClients: input.maxClients } : {}),
        ...(input.maxStaff !== undefined ? { maxStaff: input.maxStaff } : {}),
        ...(input.maxStorageBytes !== undefined
          ? { maxStorageBytes: BigInt(input.maxStorageBytes) }
          : {}),
        ...(input.allowAdvancedReports !== undefined
          ? { allowAdvancedReports: input.allowAdvancedReports }
          : {}),
        ...(input.allowCsvExport !== undefined
          ? { allowCsvExport: input.allowCsvExport }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });

    await recordPlatformAuditLog(tx, {
      adminId: platformAuth.adminId,
      action: 'ADMIN_PLAN_UPDATED',
      targetType: 'SubscriptionPlan',
      targetId: row.id,
      metadata: {
        planCode: row.code,
        updatedFields: Object.keys(input),
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return row;
  });

  return sanitizePlan(updated);
}

export async function updateOfficeSubscriptionByAdmin(
  platformAuth: PlatformAuthContext,
  officeId: string,
  input: UpdateOfficeSubscriptionAdminInput,
  meta: RequestMeta
) {
  await ensureDefaultPlans();
  const office = await prisma.office.findUnique({ where: { id: officeId } });
  if (!office) {
    throw new NotFoundError('Office not found');
  }

  const sub = await ensureOfficeSubscription(office.id);
  const nextPlan = input.planCode
    ? await prisma.subscriptionPlan.findUnique({
        where: { code: input.planCode },
      })
    : sub.plan;

  if (!nextPlan) {
    throw new NotFoundError('Target subscription plan not found');
  }

  const now = new Date();
  let nextPeriodEnd = input.currentPeriodEnd ?? sub.currentPeriodEnd;
  let nextTrialEnd = sub.trialEndsAt;

  if (input.extendDays) {
    const baseEnd = nextPeriodEnd > now ? nextPeriodEnd : now;
    nextPeriodEnd = new Date(baseEnd.getTime() + input.extendDays * DAY_MS);
    if ((input.status ?? sub.status) === SubscriptionStatus.TRIAL) {
      const trialBase =
        sub.trialEndsAt && sub.trialEndsAt > now ? sub.trialEndsAt : now;
      nextTrialEnd = new Date(trialBase.getTime() + input.extendDays * DAY_MS);
    }
  }

  const nextStatus = input.status ?? sub.status;
  const nextGraceEnd = new Date(
    nextPeriodEnd.getTime() + nextPlan.gracePeriodDays * DAY_MS
  );

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.officeSubscription.update({
      where: { id: sub.id },
      data: {
        planId: nextPlan.id,
        status: nextStatus,
        ...(input.billingCycle ? { billingCycle: input.billingCycle } : {}),
        currentPeriodEnd: nextPeriodEnd,
        trialEndsAt: nextTrialEnd,
        graceEndsAt: nextGraceEnd,
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
      include: { plan: true },
    });

    await tx.subscriptionHistory.create({
      data: {
        officeId: office.id,
        subscriptionId: row.id,
        eventType: input.extendDays
          ? 'ADMIN_PERIOD_EXTENDED'
          : 'ADMIN_SUBSCRIPTION_UPDATED',
        fromPlanCode: sub.plan.code,
        toPlanCode: nextPlan.code,
        fromStatus: sub.status,
        toStatus: nextStatus,
        actorType: 'PLATFORM_ADMIN',
        actorId: platformAuth.adminId,
        reason: input.reason ?? 'Updated by Platform Super Admin',
      },
    });

    await recordPlatformAuditLog(tx, {
      adminId: platformAuth.adminId,
      action: 'ADMIN_SUBSCRIPTION_UPDATED',
      targetType: 'OfficeSubscription',
      targetId: row.id,
      targetOfficeId: office.id,
      metadata: {
        fromPlan: sub.plan.code,
        toPlan: nextPlan.code,
        fromStatus: sub.status,
        toStatus: nextStatus,
        extendDays: input.extendDays ?? null,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return row;
  });

  const sanitizedPlan = sanitizePlan(updated.plan);
  return {
    subscription: { ...updated, plan: sanitizedPlan },
    plan: sanitizedPlan,
  };
}

export async function listPlatformAuditLogs(query: ListAdminAuditLogsQuery) {
  const where: Prisma.PlatformAuditLogWhereInput = {
    ...(query.action ? { action: query.action } : {}),
    ...(query.targetOfficeId ? { targetOfficeId: query.targetOfficeId } : {}),
  };

  const skip = (query.page - 1) * query.limit;

  const [logs, total] = await Promise.all([
    prisma.platformAuditLog.findMany({
      where,
      include: {
        admin: { select: { id: true, fullName: true, email: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
      skip,
      take: query.limit,
    }),
    prisma.platformAuditLog.count({ where }),
  ]);

  return {
    auditLogs: logs,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}
