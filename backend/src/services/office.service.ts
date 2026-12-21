import { RoleCode } from '../generated/prisma';
import { isFeatureEnabled } from '../config/features';
import { prisma } from '../config/prisma';
import { AuthContext } from '../types/express';
import { ForbiddenError, NotFoundError } from '../utils/errors';
import { recordAuditLog } from './audit.service';
import { RequestMeta } from './auth.service';
import {
  ensureOfficeSubscription,
  evaluateSubscriptionLifecycle,
  sanitizePlan,
} from './subscription.service';

export async function getOwnOfficeSummary(authContext: AuthContext) {
  const office = await prisma.office.findUnique({
    where: { id: authContext.officeId },
    include: {
      _count: {
        select: {
          users: true,
        },
      },
    },
  });

  if (!office || !office.isActive || office.isSuspended) {
    throw new NotFoundError('Office not found');
  }

  const billingEnabled = isFeatureEnabled('saasBilling');
  const [activeUsersCount, sub] = await Promise.all([
    prisma.user.count({
      where: {
        officeId: authContext.officeId,
        isActive: true,
        ...(isFeatureEnabled('staffManagement')
          ? {}
          : { role: { code: { in: [RoleCode.OWNER, RoleCode.ACCOUNTANT] } } }),
      },
    }),
    billingEnabled ? ensureOfficeSubscription(authContext.officeId) : Promise.resolve(null),
  ]);

  const life = sub ? evaluateSubscriptionLifecycle(sub) : null;

  return {
    id: office.id,
    name: office.name,
    code: office.code,
    email: office.email,
    phone: office.phone,
    address: office.address,
    isActive: office.isActive,
    isSuspended: office.isSuspended,
    onboardingStep: office.onboardingStep,
    onboardingCompletedAt: office.onboardingCompletedAt,
    createdAt: office.createdAt,
    ...(sub && life
      ? {
          subscription: {
            planCode: sub.plan.code,
            planName: sub.plan.name,
            status: life.effectiveStatus,
            daysRemaining: life.daysRemaining,
            isExpiringSoon: life.isExpiringSoon,
            isRestricted: life.isRestricted,
            expiryNotification: life.expiryNotification,
          },
        }
      : {}),
    stats:
      authContext.role === 'OWNER'
        ? {
            totalUsers: isFeatureEnabled('staffManagement')
              ? office._count.users
              : await prisma.user.count({
                  where: {
                    officeId: authContext.officeId,
                    role: { code: { in: [RoleCode.OWNER, RoleCode.ACCOUNTANT] } },
                  },
                }),
            activeUsers: activeUsersCount,
          }
        : undefined,
  };
}

export async function updateOwnOfficeProfile(
  authContext: AuthContext,
  input: { name?: string; phone?: string | null; address?: string | null },
  meta: RequestMeta
) {
  if (authContext.role !== RoleCode.OWNER) {
    throw new ForbiddenError('Only office owners can update office profile details');
  }

  const office = await prisma.office.findUnique({
    where: { id: authContext.officeId },
  });
  if (!office || !office.isActive || office.isSuspended) {
    throw new NotFoundError('Office not found');
  }

  const nextPhone = input.phone !== undefined ? input.phone : office.phone;
  const nextAddress =
    input.address !== undefined ? input.address : office.address;
  const profileComplete = Boolean(nextPhone || nextAddress);

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.office.update({
      where: { id: office.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        onboardingStep: Math.max(office.onboardingStep, profileComplete ? 3 : 2),
      },
    });

    await recordAuditLog(tx, {
      officeId: office.id,
      actorUserId: authContext.userId,
      action: 'OFFICE_PROFILE_UPDATED',
      targetType: 'Office',
      targetId: office.id,
      metadata: { updatedFields: Object.keys(input) },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return row;
  });

  return updated;
}

export async function getOnboardingStatus(authContext: AuthContext) {
  if (
    authContext.role !== RoleCode.OWNER &&
    authContext.role !== RoleCode.ACCOUNTANT
  ) {
    throw new ForbiddenError('Only office owners and accountants can view onboarding status');
  }

  const office = await prisma.office.findUnique({
    where: { id: authContext.officeId },
  });
  if (!office) {
    throw new NotFoundError('Office not found');
  }

  const [sub, teamCount, clientCount] = await Promise.all([
    ensureOfficeSubscription(authContext.officeId),
    prisma.user.count({
      where: {
        officeId: authContext.officeId,
        role: { code: { in: [RoleCode.ACCOUNTANT, RoleCode.STAFF] } },
      },
    }),
    prisma.client.count({ where: { officeId: authContext.officeId } }),
  ]);

  const profileCompleted = Boolean(office.phone || office.address);
  const planInitialized = true;
  const staffAdded = teamCount > 0;
  const firstClientAdded = clientCount > 0;

  const steps = [
    { key: 'officeRegistered', label: 'Register office & owner account', completed: true },
    { key: 'profileCompleted', label: 'Configure office phone or address', completed: profileCompleted },
    { key: 'planInitialized', label: 'Initialize subscription / trial plan', completed: planInitialized },
    { key: 'staffAdded', label: 'Invite Accountant or create Staff member', completed: staffAdded },
    { key: 'firstClientAdded', label: 'Add your first client record', completed: firstClientAdded },
  ];

  const completedCount = steps.filter((s) => s.completed).length;
  const isComplete = completedCount === steps.length;

  if (isComplete && !office.onboardingCompletedAt) {
    await prisma.office.update({
      where: { id: office.id },
      data: { onboardingStep: 5, onboardingCompletedAt: new Date() },
    });
  }

  return {
    officeId: office.id,
    officeCode: office.code,
    officeName: office.name,
    onboardingStep: Math.max(office.onboardingStep, completedCount),
    isComplete,
    completionPercent: Math.round((completedCount / steps.length) * 100),
    steps,
    plan: sanitizePlan(sub.plan),
    subscriptionStatus: sub.status,
  };
}
