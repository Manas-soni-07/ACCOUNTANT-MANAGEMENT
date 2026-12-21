import crypto from 'crypto';
import {
  BillingCycle,
  BillingProviderCode,
  Prisma,
  PrismaClient,
  RoleCode,
  SubscriptionPaymentStatus,
  SubscriptionPlanCode,
  SubscriptionStatus,
} from '../generated/prisma';
import { getBillingProvider } from '../billing/billingProvider';
import { env } from '../config/env';
import { isFeatureEnabled } from '../config/features';
import { prisma } from '../config/prisma';
import { AuthContext } from '../types/express';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  PaymentRequiredError,
  UnauthorizedError,
} from '../utils/errors';
import { decimalToPaise, formatInrFromPaise, paiseToNumber } from '../utils/money';
import { recordAuditLog } from './audit.service';
import { RequestMeta } from './auth.service';

type DbClient = PrismaClient | Prisma.TransactionClient;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface DefaultPlanSeed {
  code: SubscriptionPlanCode;
  name: string;
  description: string;
  monthlyPriceInr: string;
  annualPriceInr: string;
  trialDays: number;
  gracePeriodDays: number;
  maxClients: number;
  maxStaff: number;
  maxStorageBytes: bigint;
  allowAdvancedReports: boolean;
  allowCsvExport: boolean;
  isDefaultTrial: boolean;
  sortOrder: number;
}

export const DEFAULT_SUBSCRIPTION_PLANS: readonly DefaultPlanSeed[] = [
  {
    code: SubscriptionPlanCode.FREE,
    name: 'Free Trial / Basic',
    description: 'Entry plan for solo practitioners starting out',
    monthlyPriceInr: '0.00',
    annualPriceInr: '0.00',
    trialDays: 0,
    gracePeriodDays: 3,
    maxClients: 5,
    maxStaff: 2,
    maxStorageBytes: BigInt(50 * 1024 * 1024), // 50 MB
    allowAdvancedReports: false,
    allowCsvExport: false,
    isDefaultTrial: false,
    sortOrder: 1,
  },
  {
    code: SubscriptionPlanCode.STARTER,
    name: 'Starter Office',
    description: 'Essential practice management for small accountant offices',
    monthlyPriceInr: '999.00',
    annualPriceInr: '9990.00',
    trialDays: 14,
    gracePeriodDays: 7,
    maxClients: 50,
    maxStaff: 5,
    maxStorageBytes: BigInt(500 * 1024 * 1024), // 500 MB
    allowAdvancedReports: true,
    allowCsvExport: true,
    isDefaultTrial: false,
    sortOrder: 2,
  },
  {
    code: SubscriptionPlanCode.PROFESSIONAL,
    name: 'Professional Firm',
    description: 'Growing accountant offices with multi-staff compliance workflows',
    monthlyPriceInr: '2499.00',
    annualPriceInr: '24990.00',
    trialDays: 14,
    gracePeriodDays: 7,
    maxClients: 250,
    maxStaff: 20,
    maxStorageBytes: BigInt(2 * 1024 * 1024 * 1024), // 2 GB
    allowAdvancedReports: true,
    allowCsvExport: true,
    isDefaultTrial: true,
    sortOrder: 3,
  },
  {
    code: SubscriptionPlanCode.BUSINESS,
    name: 'Business Enterprise',
    description: 'High-capacity plan for large multi-team accounting practices',
    monthlyPriceInr: '4999.00',
    annualPriceInr: '49990.00',
    trialDays: 14,
    gracePeriodDays: 14,
    maxClients: 2000,
    maxStaff: 100,
    maxStorageBytes: BigInt(10 * 1024 * 1024 * 1024), // 10 GB
    allowAdvancedReports: true,
    allowCsvExport: true,
    isDefaultTrial: false,
    sortOrder: 4,
  },
];

export function sanitizePlan(plan: {
  id: string;
  code: SubscriptionPlanCode;
  name: string;
  description: string | null;
  monthlyPriceInr: Prisma.Decimal | string | number;
  annualPriceInr: Prisma.Decimal | string | number;
  trialDays: number;
  gracePeriodDays: number;
  maxClients: number;
  maxStaff: number;
  maxStorageBytes: bigint | number;
  allowAdvancedReports: boolean;
  allowCsvExport: boolean;
  featuresJson?: unknown;
  isActive: boolean;
  isDefaultTrial: boolean;
  sortOrder: number;
}) {
  const monthlyPaise = decimalToPaise(plan.monthlyPriceInr);
  const annualPaise = decimalToPaise(plan.annualPriceInr);
  const maxStorageBytes = Number(plan.maxStorageBytes);
  return {
    id: plan.id,
    code: plan.code,
    name: plan.name,
    description: plan.description,
    monthlyPriceInr: paiseToNumber(monthlyPaise),
    monthlyPriceFormatted: formatInrFromPaise(monthlyPaise),
    annualPriceInr: paiseToNumber(annualPaise),
    annualPriceFormatted: formatInrFromPaise(annualPaise),
    trialDays: plan.trialDays,
    gracePeriodDays: plan.gracePeriodDays,
    limits: {
      maxClients: plan.maxClients,
      maxStaff: plan.maxStaff,
      maxStorageBytes,
      maxStorageMb: Math.round(maxStorageBytes / (1024 * 1024)),
      allowAdvancedReports: plan.allowAdvancedReports,
      allowCsvExport: plan.allowCsvExport,
    },
    featuresJson: plan.featuresJson ?? null,
    isActive: plan.isActive,
    isDefaultTrial: plan.isDefaultTrial,
    sortOrder: plan.sortOrder,
  };
}

export async function ensureDefaultPlans(db: DbClient = prisma): Promise<void> {
  const existing = await db.subscriptionPlan.findMany({
    select: { code: true },
  });
  const existingCodes = new Set(existing.map((p) => p.code));

  for (const seed of DEFAULT_SUBSCRIPTION_PLANS) {
    if (!existingCodes.has(seed.code)) {
      await db.subscriptionPlan.upsert({
        where: { code: seed.code },
        update: {},
        create: {
          code: seed.code,
          name: seed.name,
          description: seed.description,
          monthlyPriceInr: seed.monthlyPriceInr,
          annualPriceInr: seed.annualPriceInr,
          trialDays: seed.trialDays,
          gracePeriodDays: seed.gracePeriodDays,
          maxClients: seed.maxClients,
          maxStaff: seed.maxStaff,
          maxStorageBytes: seed.maxStorageBytes,
          allowAdvancedReports: seed.allowAdvancedReports,
          allowCsvExport: seed.allowCsvExport,
          isActive: true,
          isDefaultTrial: seed.isDefaultTrial,
          sortOrder: seed.sortOrder,
        },
      });
    }
  }
}

export async function initializeOfficeTrialSubscription(
  tx: DbClient,
  officeId: string,
  planCode?: SubscriptionPlanCode,
  actorId?: string | null
) {
  await ensureDefaultPlans(tx);

  const requestedPlan = planCode
    ? await tx.subscriptionPlan.findFirst({
        where: { code: planCode, isActive: true },
      })
    : null;

  const defaultPlan =
    requestedPlan ??
    (await tx.subscriptionPlan.findFirst({
      where: { isDefaultTrial: true, isActive: true },
    })) ??
    (await tx.subscriptionPlan.findFirstOrThrow({
      where: { code: SubscriptionPlanCode.PROFESSIONAL },
    }));

  const now = new Date();
  const isFreeImmediate = defaultPlan.code === SubscriptionPlanCode.FREE;
  const trialDays = isFreeImmediate ? 0 : Math.max(defaultPlan.trialDays, 14);
  const periodEnd = isFreeImmediate
    ? new Date(now.getTime() + 3650 * DAY_MS)
    : new Date(now.getTime() + trialDays * DAY_MS);
  const graceEnd = new Date(
    periodEnd.getTime() + defaultPlan.gracePeriodDays * DAY_MS
  );

  const subscription = await tx.officeSubscription.create({
    data: {
      officeId,
      planId: defaultPlan.id,
      status: isFreeImmediate ? SubscriptionStatus.ACTIVE : SubscriptionStatus.TRIAL,
      billingCycle: BillingCycle.MONTHLY,
      trialStartsAt: isFreeImmediate ? null : now,
      trialEndsAt: isFreeImmediate ? null : periodEnd,
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
      graceEndsAt: graceEnd,
      autoRenew: false,
      renewalCount: 0,
    },
    include: { plan: true },
  });

  await tx.subscriptionHistory.create({
    data: {
      officeId,
      subscriptionId: subscription.id,
      eventType: isFreeImmediate ? 'CREATED_FREE' : 'CREATED_TRIAL',
      toPlanCode: defaultPlan.code,
      toStatus: subscription.status,
      actorType: actorId ? 'OWNER' : 'SYSTEM',
      actorId: actorId ?? null,
      reason: isFreeImmediate
        ? 'Initialized on Free plan'
        : `Initialized ${trialDays}-day trial on ${defaultPlan.name}`,
    },
  });

  return subscription;
}

export async function ensureOfficeSubscription(officeId: string) {
  const existing = await prisma.officeSubscription.findUnique({
    where: { officeId },
    include: {
      plan: true,
      office: {
        select: {
          id: true,
          isActive: true,
          isSuspended: true,
          suspendedReason: true,
        },
      },
    },
  });

  if (existing) {
    return existing;
  }

  // Lazy initialization for legacy offices created in Phases 1–8
  await initializeOfficeTrialSubscription(prisma, officeId);
  return prisma.officeSubscription.findUniqueOrThrow({
    where: { officeId },
    include: {
      plan: true,
      office: {
        select: {
          id: true,
          isActive: true,
          isSuspended: true,
          suspendedReason: true,
        },
      },
    },
  });
}

export function evaluateSubscriptionLifecycle(sub: {
  status: SubscriptionStatus;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date;
  graceEndsAt: Date | null;
  office: { isActive: boolean; isSuspended: boolean; suspendedReason: string | null };
  plan: { gracePeriodDays: number; code: SubscriptionPlanCode; name: string };
}) {
  const now = new Date();
  let effectiveStatus: SubscriptionStatus = sub.status;
  let isSuspended = !sub.office.isActive || sub.office.isSuspended;

  if (sub.status === SubscriptionStatus.SUSPENDED || isSuspended) {
    effectiveStatus = SubscriptionStatus.SUSPENDED;
    isSuspended = true;
  } else if (
    sub.status === SubscriptionStatus.CANCELLED ||
    sub.status === SubscriptionStatus.EXPIRED
  ) {
    effectiveStatus = sub.status;
  } else {
    const deadline =
      sub.status === SubscriptionStatus.TRIAL && sub.trialEndsAt
        ? sub.trialEndsAt
        : sub.currentPeriodEnd;

    if (now > deadline) {
      const graceLimit =
        sub.graceEndsAt ??
        new Date(deadline.getTime() + sub.plan.gracePeriodDays * DAY_MS);
      effectiveStatus =
        now <= graceLimit
          ? SubscriptionStatus.PAST_DUE
          : SubscriptionStatus.EXPIRED;
    }
  }

  const deadline =
    sub.status === SubscriptionStatus.TRIAL && sub.trialEndsAt
      ? sub.trialEndsAt
      : sub.currentPeriodEnd;

  const daysRemaining = Math.ceil((deadline.getTime() - now.getTime()) / DAY_MS);
  const inGracePeriod = effectiveStatus === SubscriptionStatus.PAST_DUE;
  const isRestricted =
    effectiveStatus === SubscriptionStatus.EXPIRED ||
    effectiveStatus === SubscriptionStatus.CANCELLED ||
    effectiveStatus === SubscriptionStatus.SUSPENDED;
  const isExpiringSoon =
    !isRestricted && daysRemaining >= 0 && daysRemaining <= 7;

  let expiryNotification: string | null = null;
  if (effectiveStatus === SubscriptionStatus.SUSPENDED) {
    expiryNotification =
      sub.office.suspendedReason ??
      'Office account is suspended. Contact platform administrator.';
  } else if (effectiveStatus === SubscriptionStatus.EXPIRED) {
    expiryNotification =
      'Subscription has expired. Existing records remain viewable and exportable, but creating new records or uploading documents is restricted until renewed.';
  } else if (effectiveStatus === SubscriptionStatus.CANCELLED) {
    expiryNotification =
      'Subscription is cancelled. Existing records remain viewable and exportable; select or renew a plan to resume full access.';
  } else if (inGracePeriod) {
    expiryNotification =
      'Subscription is past due and currently in grace period. Please complete renewal to avoid write restrictions.';
  } else if (isExpiringSoon) {
    expiryNotification =
      daysRemaining === 0
        ? `Your ${sub.plan.name} period expires today.`
        : `Your ${sub.plan.name} period expires in ${daysRemaining} day(s).`;
  }

  return {
    effectiveStatus,
    isSuspended,
    inGracePeriod,
    isRestricted,
    canWriteOperations: !isRestricted,
    canReadAndExport: !isSuspended,
    canAccessBilling: !isSuspended,
    daysRemaining,
    isExpiringSoon,
    expiryNotification,
  };
}

async function assertOfficeActiveAndNotSuspended(officeId: string): Promise<void> {
  const office = await prisma.office.findUnique({
    where: { id: officeId },
    select: { id: true, isActive: true, isSuspended: true },
  });
  if (!office || !office.isActive || office.isSuspended) {
    throw new ForbiddenError(
      'This office account is suspended.',
      'OFFICE_SUSPENDED'
    );
  }
}

export async function assertSubscriptionAllowsWrite(
  officeId: string,
  actionLabel = 'create or modify records'
) {
  if (!isFeatureEnabled('subscriptionEnforcement')) {
    await assertOfficeActiveAndNotSuspended(officeId);
    return null;
  }

  const sub = await ensureOfficeSubscription(officeId);
  const life = evaluateSubscriptionLifecycle(sub);

  if (life.isSuspended) {
    throw new ForbiddenError(
      'This office account is suspended.',
      'OFFICE_SUSPENDED'
    );
  }
  if (!life.canWriteOperations) {
    throw new PaymentRequiredError(
      `Subscription is ${life.effectiveStatus.toLowerCase()}. You cannot ${actionLabel}. Viewing existing data and exporting reports remain available while you renew.`,
      'SUBSCRIPTION_RESTRICTED'
    );
  }

  return sub;
}

export async function getOfficeUsage(officeId: string) {
  const staffRole = await prisma.role.findUnique({
    where: { code: RoleCode.STAFF },
    select: { id: true },
  });

  const [clientsUsed, staffUsed, docAgg] = await Promise.all([
    prisma.client.count({ where: { officeId } }),
    staffRole
      ? prisma.user.count({ where: { officeId, roleId: staffRole.id } })
      : Promise.resolve(0),
    prisma.clientDocument.aggregate({
      where: { officeId },
      _sum: { fileSize: true },
    }),
  ]);

  const storageBytesUsed = Number(docAgg._sum.fileSize ?? 0);
  return { clientsUsed, staffUsed, storageBytesUsed };
}

export async function assertCanCreateClient(officeId: string): Promise<void> {
  if (!isFeatureEnabled('subscriptionEnforcement')) {
    await assertOfficeActiveAndNotSuspended(officeId);
    return;
  }

  const sub = await assertSubscriptionAllowsWrite(officeId, 'create new clients');
  if (!sub) return;
  const currentClients = await prisma.client.count({ where: { officeId } });
  if (currentClients >= sub.plan.maxClients) {
    throw new ForbiddenError(
      `Plan limit reached: your ${sub.plan.name} plan allows up to ${sub.plan.maxClients} clients. Upgrade your subscription to add more clients.`,
      'PLAN_LIMIT_REACHED'
    );
  }
}

export async function assertCanCreateStaff(officeId: string): Promise<void> {
  if (!isFeatureEnabled('subscriptionEnforcement')) {
    await assertOfficeActiveAndNotSuspended(officeId);
    return;
  }

  const sub = await assertSubscriptionAllowsWrite(officeId, 'add staff members');
  if (!sub) return;
  const staffRole = await prisma.role.findUnique({
    where: { code: RoleCode.STAFF },
    select: { id: true },
  });
  const currentStaff = staffRole
    ? await prisma.user.count({ where: { officeId, roleId: staffRole.id } })
    : 0;
  if (currentStaff >= sub.plan.maxStaff) {
    throw new ForbiddenError(
      `Plan limit reached: your ${sub.plan.name} plan allows up to ${sub.plan.maxStaff} staff members. Upgrade your subscription to add more staff.`,
      'PLAN_LIMIT_REACHED'
    );
  }
}

export async function assertCanUploadDocument(
  officeId: string,
  incomingFileSize: number
): Promise<void> {
  if (!isFeatureEnabled('subscriptionEnforcement')) {
    await assertOfficeActiveAndNotSuspended(officeId);
    return;
  }

  const sub = await assertSubscriptionAllowsWrite(officeId, 'upload documents');
  if (!sub) return;
  const docAgg = await prisma.clientDocument.aggregate({
    where: { officeId },
    _sum: { fileSize: true },
  });
  const usedBytes = Number(docAgg._sum.fileSize ?? 0);
  const maxBytes = Number(sub.plan.maxStorageBytes);
  if (usedBytes + incomingFileSize > maxBytes) {
    throw new ForbiddenError(
      `Storage limit reached: your ${sub.plan.name} plan includes ${Math.round(
        maxBytes / (1024 * 1024)
      )} MB of document storage. Upgrade your plan to upload more documents.`,
      'PLAN_LIMIT_REACHED'
    );
  }
}

export async function assertCanAccessAdvancedReports(
  officeId: string
): Promise<void> {
  if (!isFeatureEnabled('subscriptionEnforcement')) {
    await assertOfficeActiveAndNotSuspended(officeId);
    return;
  }

  const sub = await ensureOfficeSubscription(officeId);
  const life = evaluateSubscriptionLifecycle(sub);
  if (life.isSuspended) {
    throw new ForbiddenError(
      'This office account is suspended.',
      'OFFICE_SUSPENDED'
    );
  }
  if (!sub.plan.allowAdvancedReports) {
    throw new ForbiddenError(
      `Your ${sub.plan.name} plan does not include advanced reports. Upgrade to Starter or higher to unlock full office reports.`,
      'PLAN_FEATURE_LOCKED'
    );
  }
}

export async function assertCanExportCsv(officeId: string): Promise<void> {
  if (!isFeatureEnabled('subscriptionEnforcement')) {
    await assertOfficeActiveAndNotSuspended(officeId);
    return;
  }

  const sub = await ensureOfficeSubscription(officeId);
  const life = evaluateSubscriptionLifecycle(sub);
  if (life.isSuspended) {
    throw new ForbiddenError(
      'This office account is suspended.',
      'OFFICE_SUSPENDED'
    );
  }
  // Keep data export available if the office's plan allows exports OR if subscription expired (per Phase 9 data portability policy)
  if (!sub.plan.allowCsvExport && !life.isRestricted) {
    throw new ForbiddenError(
      `Your ${sub.plan.name} plan does not include CSV exports. Upgrade your plan to export reports.`,
      'PLAN_FEATURE_LOCKED'
    );
  }
}

export async function listActiveSubscriptionPlans() {
  await ensureDefaultPlans();
  const plans = await prisma.subscriptionPlan.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: 'asc' }],
  });
  return plans.map(sanitizePlan);
}

export async function getOfficeSubscriptionSummary(authContext: AuthContext) {
  if (
    authContext.role !== RoleCode.OWNER &&
    authContext.role !== RoleCode.ACCOUNTANT
  ) {
    throw new ForbiddenError(
      'Only owners and accountants can view office subscription details'
    );
  }

  const sub = await ensureOfficeSubscription(authContext.officeId);
  const life = evaluateSubscriptionLifecycle(sub);
  const [usage, recentPayments, history] = await Promise.all([
    getOfficeUsage(authContext.officeId),
    prisma.subscriptionPayment.findMany({
      where: { officeId: authContext.officeId },
      include: { plan: { select: { code: true, name: true } } },
      orderBy: [{ createdAt: 'desc' }],
      take: 10,
    }),
    prisma.subscriptionHistory.findMany({
      where: { officeId: authContext.officeId },
      orderBy: [{ createdAt: 'desc' }],
      take: 15,
    }),
  ]);

  return {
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
      cancelledAt: sub.cancelledAt,
      autoRenew: sub.autoRenew,
      renewalCount: sub.renewalCount,
      lastPaymentAt: sub.lastPaymentAt,
      daysRemaining: life.daysRemaining,
      isExpiringSoon: life.isExpiringSoon,
      inGracePeriod: life.inGracePeriod,
      isRestricted: life.isRestricted,
      canWriteOperations: life.canWriteOperations,
      canReadAndExport: life.canReadAndExport,
      expiryNotification: life.expiryNotification,
    },
    plan: sanitizePlan(sub.plan),
    usage,
    recentPayments: recentPayments.map((p) => ({
      id: p.id,
      planCode: p.plan.code,
      planName: p.plan.name,
      provider: p.provider,
      providerOrderId: p.providerOrderId,
      providerPaymentId: p.providerPaymentId,
      amount: paiseToNumber(decimalToPaise(p.amount)),
      amountFormatted: formatInrFromPaise(decimalToPaise(p.amount)),
      currency: p.currency,
      billingCycle: p.billingCycle,
      status: p.status,
      paidAt: p.paidAt,
      refundedAt: p.refundedAt,
      createdAt: p.createdAt,
    })),
    history,
  };
}

export async function listOfficeBillingPayments(authContext: AuthContext) {
  if (authContext.role !== RoleCode.OWNER) {
    throw new ForbiddenError('Only office owners can view subscription billing payments');
  }
  const payments = await prisma.subscriptionPayment.findMany({
    where: { officeId: authContext.officeId },
    include: { plan: { select: { code: true, name: true } } },
    orderBy: [{ createdAt: 'desc' }],
    take: 50,
  });

  return payments.map((p) => ({
    id: p.id,
    planCode: p.plan.code,
    planName: p.plan.name,
    provider: p.provider,
    providerOrderId: p.providerOrderId,
    providerPaymentId: p.providerPaymentId,
    amount: paiseToNumber(decimalToPaise(p.amount)),
    amountFormatted: formatInrFromPaise(decimalToPaise(p.amount)),
    currency: p.currency,
    billingCycle: p.billingCycle,
    status: p.status,
    paidAt: p.paidAt,
    refundedAt: p.refundedAt,
    failureReason: p.failureReason,
    createdAt: p.createdAt,
  }));
}

async function assertPlanQuotasAllowSwitch(
  officeId: string,
  targetPlan: { name: string; maxClients: number; maxStaff: number }
): Promise<void> {
  const usage = await getOfficeUsage(officeId);
  if (usage.clientsUsed > targetPlan.maxClients) {
    throw new BadRequestError(
      `Cannot switch to ${targetPlan.name}: you currently have ${usage.clientsUsed} clients (limit ${targetPlan.maxClients})`
    );
  }
  if (usage.staffUsed > targetPlan.maxStaff) {
    throw new BadRequestError(
      `Cannot switch to ${targetPlan.name}: you currently have ${usage.staffUsed} staff members (limit ${targetPlan.maxStaff})`
    );
  }
}

export async function changeOfficePlan(
  authContext: AuthContext,
  input: {
    planCode: SubscriptionPlanCode;
    billingCycle: BillingCycle;
    reason?: string;
  },
  meta: RequestMeta
) {
  if (authContext.role !== RoleCode.OWNER) {
    throw new ForbiddenError('Only office owners can change the office subscription plan');
  }

  await ensureDefaultPlans();
  const current = await ensureOfficeSubscription(authContext.officeId);
  const life = evaluateSubscriptionLifecycle(current);
  if (life.isSuspended) {
    throw new ForbiddenError('Suspended offices cannot modify plans');
  }

  const targetPlan = await prisma.subscriptionPlan.findFirst({
    where: { code: input.planCode, isActive: true },
  });
  if (!targetPlan) {
    throw new NotFoundError('Requested subscription plan is not available');
  }

  await assertPlanQuotasAllowSwitch(authContext.officeId, targetPlan);

  const pricePaise =
    input.billingCycle === BillingCycle.ANNUAL
      ? decimalToPaise(targetPlan.annualPriceInr)
      : decimalToPaise(targetPlan.monthlyPriceInr);

  if (pricePaise > 0) {
    // Paid plans must go through checkout/payment authorization instead of silent free activation
    return createBillingCheckout(
      authContext,
      {
        planCode: targetPlan.code,
        billingCycle: input.billingCycle,
        idempotencyKey: `plan_${authContext.officeId}_${targetPlan.code}_${crypto.randomBytes(4).toString('hex')}`,
      },
      meta
    );
  }

  // FREE plan switch takes effect immediately
  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.officeSubscription.update({
      where: { id: current.id },
      data: {
        planId: targetPlan.id,
        status: SubscriptionStatus.ACTIVE,
        billingCycle: input.billingCycle,
        currentPeriodStart: now,
        currentPeriodEnd: new Date(now.getTime() + 3650 * DAY_MS),
        graceEndsAt: null,
        cancelledAt: null,
      },
      include: { plan: true },
    });

    await tx.subscriptionHistory.create({
      data: {
        officeId: authContext.officeId,
        subscriptionId: row.id,
        eventType: 'PLAN_CHANGED',
        fromPlanCode: current.plan.code,
        toPlanCode: targetPlan.code,
        fromStatus: current.status,
        toStatus: SubscriptionStatus.ACTIVE,
        actorType: 'OWNER',
        actorId: authContext.userId,
        reason: input.reason ?? `Switched to ${targetPlan.name}`,
      },
    });

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'SUBSCRIPTION_PLAN_CHANGED',
      targetType: 'OfficeSubscription',
      targetId: row.id,
      metadata: { fromPlan: current.plan.code, toPlan: targetPlan.code },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return row;
  });

  const sanitizedPlan = sanitizePlan(updated.plan);
  return {
    requiresPayment: false,
    subscription: { ...updated, plan: sanitizedPlan },
    plan: sanitizedPlan,
  };
}

export async function createBillingCheckout(
  authContext: AuthContext,
  input: {
    planCode: SubscriptionPlanCode;
    billingCycle: BillingCycle;
    idempotencyKey: string;
  },
  meta: RequestMeta
) {
  if (authContext.role !== RoleCode.OWNER) {
    throw new ForbiddenError('Only office owners can initiate subscription checkout');
  }

  await ensureDefaultPlans();
  const sub = await ensureOfficeSubscription(authContext.officeId);
  const targetPlan = await prisma.subscriptionPlan.findFirst({
    where: { code: input.planCode, isActive: true },
  });
  if (!targetPlan) {
    throw new NotFoundError('Subscription plan not found');
  }

  await assertPlanQuotasAllowSwitch(authContext.officeId, targetPlan);

  const existingByKey = await prisma.subscriptionPayment.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existingByKey) {
    if (existingByKey.officeId !== authContext.officeId) {
      throw new ForbiddenError('Idempotency key belongs to another office');
    }
    return {
      requiresPayment: true,
      idempotentReplay: true,
      payment: existingByKey,
      checkoutMode:
        existingByKey.provider === BillingProviderCode.DEV_MOCK
          ? 'DEV_MOCK'
          : 'GATEWAY_READY',
    };
  }

  const amountDecimal =
    input.billingCycle === BillingCycle.ANNUAL
      ? targetPlan.annualPriceInr
      : targetPlan.monthlyPriceInr;

  const provider = getBillingProvider();
  const order = await provider.createCheckoutOrder({
    officeId: authContext.officeId,
    planCode: targetPlan.code,
    billingCycle: input.billingCycle,
    amountInr: String(amountDecimal),
    idempotencyKey: input.idempotencyKey,
  });

  const payment = await prisma.$transaction(async (tx) => {
    const created = await tx.subscriptionPayment.create({
      data: {
        officeId: authContext.officeId,
        subscriptionId: sub.id,
        planId: targetPlan.id,
        provider: order.provider,
        providerOrderId: order.providerOrderId,
        idempotencyKey: input.idempotencyKey,
        amount: amountDecimal,
        currency: 'INR',
        billingCycle: input.billingCycle,
        status: SubscriptionPaymentStatus.PENDING,
      },
    });

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'BILLING_CHECKOUT_INITIATED',
      targetType: 'SubscriptionPayment',
      targetId: created.id,
      metadata: {
        planCode: targetPlan.code,
        billingCycle: input.billingCycle,
        provider: order.provider,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return created;
  });

  return {
    requiresPayment: true,
    idempotentReplay: false,
    payment,
    checkoutMode: order.checkoutMode,
    instructions: order.instructions,
  };
}

async function applySuccessfulSubscriptionPayment(
  tx: Prisma.TransactionClient,
  payment: {
    id: string;
    officeId: string;
    subscriptionId: string;
    planId: string;
    billingCycle: BillingCycle;
  },
  providerPaymentId: string,
  actorType: string,
  actorId: string | null
) {
  const [sub, targetPlan] = await Promise.all([
    tx.officeSubscription.findFirstOrThrow({
      where: { id: payment.subscriptionId, officeId: payment.officeId },
      include: { plan: true },
    }),
    tx.subscriptionPlan.findUniqueOrThrow({
      where: { id: payment.planId },
    }),
  ]);

  const now = new Date();
  const durationDays = payment.billingCycle === BillingCycle.ANNUAL ? 365 : 30;
  const baseStart =
    sub.status === SubscriptionStatus.ACTIVE && sub.currentPeriodEnd > now
      ? sub.currentPeriodEnd
      : now;
  const periodEnd = new Date(baseStart.getTime() + durationDays * DAY_MS);
  const graceEnd = new Date(
    periodEnd.getTime() + targetPlan.gracePeriodDays * DAY_MS
  );

  await tx.subscriptionPayment.update({
    where: { id: payment.id },
    data: {
      status: SubscriptionPaymentStatus.SUCCEEDED,
      providerPaymentId,
      paidAt: now,
    },
  });

  const updatedSub = await tx.officeSubscription.update({
    where: { id: sub.id },
    data: {
      planId: targetPlan.id,
      status: SubscriptionStatus.ACTIVE,
      billingCycle: payment.billingCycle,
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
      graceEndsAt: graceEnd,
      cancelledAt: null,
      lastPaymentAt: now,
      renewalCount: sub.renewalCount + 1,
    },
    include: { plan: true },
  });

  await tx.subscriptionHistory.create({
    data: {
      officeId: payment.officeId,
      subscriptionId: sub.id,
      eventType:
        sub.planId === targetPlan.id
          ? 'RENEWED'
          : sub.plan.sortOrder <= targetPlan.sortOrder
            ? 'PLAN_UPGRADED'
            : 'PLAN_DOWNGRADED',
      fromPlanCode: sub.plan.code,
      toPlanCode: targetPlan.code,
      fromStatus: sub.status,
      toStatus: SubscriptionStatus.ACTIVE,
      actorType,
      actorId,
      reason: `Payment ${providerPaymentId} succeeded`,
    },
  });

  return updatedSub;
}

export async function confirmDevMockPayment(
  authContext: AuthContext,
  input: {
    paymentId: string;
    outcome: 'SUCCEEDED' | 'FAILED';
    failureReason?: string;
  },
  meta: RequestMeta
) {
  if (
    !isFeatureEnabled('saasBilling') ||
    env.NODE_ENV === 'production' ||
    env.BILLING_PROVIDER !== 'dev_mock'
  ) {
    throw new BadRequestError(
      'Simulated payment confirmation is disabled in production or live provider mode'
    );
  }
  if (authContext.role !== RoleCode.OWNER) {
    throw new ForbiddenError('Only office owners can confirm dev billing tests');
  }

  const payment = await prisma.subscriptionPayment.findFirst({
    where: { id: input.paymentId, officeId: authContext.officeId },
  });
  if (!payment) {
    throw new NotFoundError('Subscription payment record not found');
  }
  if (payment.status === SubscriptionPaymentStatus.SUCCEEDED) {
    throw new BadRequestError('Payment is already completed');
  }

  if (input.outcome === 'FAILED') {
    const failed = await prisma.subscriptionPayment.update({
      where: { id: payment.id },
      data: {
        status: SubscriptionPaymentStatus.FAILED,
        failureReason: input.failureReason ?? 'Simulated payment failure',
      },
    });
    return { payment: failed, subscription: null };
  }

  const providerPayId = `MOCK_PAY_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const updatedSub = await prisma.$transaction(async (tx) => {
    const sub = await applySuccessfulSubscriptionPayment(
      tx,
      payment,
      providerPayId,
      'OWNER',
      authContext.userId
    );
    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'SUBSCRIPTION_PAYMENT_SUCCEEDED',
      targetType: 'SubscriptionPayment',
      targetId: payment.id,
      metadata: { providerPaymentId: providerPayId, mode: 'DEV_MOCK' },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return sub;
  });

  return {
    payment: await prisma.subscriptionPayment.findUnique({
      where: { id: payment.id },
    }),
    subscription: updatedSub ? { ...updatedSub, plan: sanitizePlan(updatedSub.plan) } : null,
  };
}

export async function cancelOfficeSubscription(
  authContext: AuthContext,
  reason?: string,
  meta?: RequestMeta
) {
  if (authContext.role !== RoleCode.OWNER) {
    throw new ForbiddenError('Only office owners can cancel subscription');
  }

  const sub = await ensureOfficeSubscription(authContext.officeId);
  if (sub.status === SubscriptionStatus.CANCELLED) {
    throw new BadRequestError('Subscription is already cancelled');
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.officeSubscription.update({
      where: { id: sub.id },
      data: {
        status: SubscriptionStatus.CANCELLED,
        autoRenew: false,
        cancelledAt: now,
      },
      include: { plan: true },
    });

    await tx.subscriptionHistory.create({
      data: {
        officeId: authContext.officeId,
        subscriptionId: sub.id,
        eventType: 'CANCELLED',
        fromPlanCode: sub.plan.code,
        toPlanCode: sub.plan.code,
        fromStatus: sub.status,
        toStatus: SubscriptionStatus.CANCELLED,
        actorType: 'OWNER',
        actorId: authContext.userId,
        reason: reason ?? 'Cancelled by Office Owner',
      },
    });

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'SUBSCRIPTION_CANCELLED',
      targetType: 'OfficeSubscription',
      targetId: row.id,
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    return row;
  });

  return { ...updated, plan: sanitizePlan(updated.plan) };
}

export async function processBillingWebhook(params: {
  provider: BillingProviderCode;
  rawBody: string;
  signatureHeader: string | undefined;
  body: {
    eventId: string;
    eventType:
      | 'payment.succeeded'
      | 'subscription.renewed'
      | 'payment.failed'
      | 'payment.refunded';
    providerOrderId: string;
    providerPaymentId?: string;
    failureReason?: string;
  };
}) {
  const providerAdapter = getBillingProvider(params.provider);
  const signatureValid = providerAdapter.verifyWebhookSignature(
    params.rawBody,
    params.signatureHeader
  );

  const payloadHash = crypto
    .createHash('sha256')
    .update(params.rawBody)
    .digest('hex');

  if (!signatureValid) {
    throw new UnauthorizedError('Invalid billing webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
  }

  const existingEvent = await prisma.billingWebhookEvent.findFirst({
    where: {
      provider: params.provider,
      externalEventId: params.body.eventId,
    },
  });

  if (existingEvent?.processed) {
    return { duplicate: true, processed: true, eventId: params.body.eventId };
  }

  const payment = await prisma.subscriptionPayment.findFirst({
    where: {
      provider: params.provider,
      providerOrderId: params.body.providerOrderId,
    },
  });

  if (!payment) {
    throw new NotFoundError('Referenced subscription payment order not found');
  }

  await prisma.$transaction(async (tx) => {
    const evtRecord =
      existingEvent ??
      (await tx.billingWebhookEvent.create({
        data: {
          provider: params.provider,
          externalEventId: params.body.eventId,
          eventType: params.body.eventType,
          payloadHash,
          signatureValid: true,
          processed: false,
        },
      }));

    if (
      params.body.eventType === 'payment.succeeded' ||
      params.body.eventType === 'subscription.renewed'
    ) {
      if (payment.status !== SubscriptionPaymentStatus.SUCCEEDED) {
        const payId =
          params.body.providerPaymentId ??
          `WH_PAY_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        await applySuccessfulSubscriptionPayment(
          tx,
          payment,
          payId,
          'BILLING_WEBHOOK',
          null
        );
      }
    } else if (params.body.eventType === 'payment.failed') {
      if (
        payment.status !== SubscriptionPaymentStatus.SUCCEEDED &&
        payment.status !== SubscriptionPaymentStatus.REFUNDED
      ) {
        await tx.subscriptionPayment.update({
          where: { id: payment.id },
          data: {
            status: SubscriptionPaymentStatus.FAILED,
            failureReason: params.body.failureReason ?? 'Payment failed at gateway',
          },
        });
        await tx.officeSubscription.updateMany({
          where: { id: payment.subscriptionId, officeId: payment.officeId },
          data: { status: SubscriptionStatus.PAST_DUE },
        });
        await tx.subscriptionHistory.create({
          data: {
            officeId: payment.officeId,
            subscriptionId: payment.subscriptionId,
            eventType: 'PAYMENT_FAILED',
            toStatus: SubscriptionStatus.PAST_DUE,
            actorType: 'BILLING_WEBHOOK',
            reason: params.body.failureReason ?? 'Webhook payment failed',
          },
        });
      }
    } else if (params.body.eventType === 'payment.refunded') {
      if (payment.status === SubscriptionPaymentStatus.SUCCEEDED) {
        await tx.subscriptionPayment.update({
          where: { id: payment.id },
          data: {
            status: SubscriptionPaymentStatus.REFUNDED,
            refundedAt: new Date(),
          },
        });
        await tx.officeSubscription.updateMany({
          where: { id: payment.subscriptionId, officeId: payment.officeId },
          data: { status: SubscriptionStatus.CANCELLED, cancelledAt: new Date() },
        });
        await tx.subscriptionHistory.create({
          data: {
            officeId: payment.officeId,
            subscriptionId: payment.subscriptionId,
            eventType: 'PAYMENT_REFUNDED',
            toStatus: SubscriptionStatus.CANCELLED,
            actorType: 'BILLING_WEBHOOK',
            reason: 'Refund webhook received',
          },
        });
      }
    }

    await tx.billingWebhookEvent.update({
      where: { id: evtRecord.id },
      data: { processed: true, processedAt: new Date(), signatureValid: true },
    });
  });

  return { duplicate: false, processed: true, eventId: params.body.eventId };
}
