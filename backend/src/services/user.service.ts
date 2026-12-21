import { RoleCode } from '../generated/prisma';
import { isFeatureEnabled } from '../config/features';
import { prisma } from '../config/prisma';
import { AuthContext } from '../types/express';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../utils/errors';
import { hashPassword } from '../utils/password';
import { CreateUserInput, ListUsersQuery } from '../validators/user.validator';
import { recordAuditLog } from './audit.service';
import { ensureRole, RequestMeta } from './auth.service';
import {
  assertCanCreateStaff,
  assertSubscriptionAllowsWrite,
} from './subscription.service';

function sanitizeOfficeUser(user: {
  id: string;
  officeId: string;
  fullName: string;
  email: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  role: { code: RoleCode; name: string };
}) {
  return {
    id: user.id,
    officeId: user.officeId,
    fullName: user.fullName,
    email: user.email,
    role: user.role.code,
    roleName: user.role.name,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function assertOwner(authContext: AuthContext): void {
  if (authContext.role !== RoleCode.OWNER) {
    throw new ForbiddenError('Only office owners can manage users');
  }
}

export async function createOfficeUser(
  authContext: AuthContext,
  input: CreateUserInput,
  meta: RequestMeta
) {
  assertOwner(authContext);

  const targetRoleCode =
    input.role === 'ACCOUNTANT' ? RoleCode.ACCOUNTANT : RoleCode.STAFF;
  if (targetRoleCode === RoleCode.STAFF && !isFeatureEnabled('staffManagement')) {
    throw new ForbiddenError(
      'Staff account management is temporarily disabled in private office mode.',
      'FEATURE_DISABLED'
    );
  }

  await assertCanCreateStaff(authContext.officeId);

  const existing = await prisma.user.findUnique({
    where: { email: input.email },
    select: { id: true },
  });
  if (existing) {
    throw new ConflictError('A user with this email already exists');
  }

  const passwordHash = await hashPassword(input.password);

  const createdUser = await prisma.$transaction(async (tx) => {
    const role = await ensureRole(tx, targetRoleCode);

    // officeId is derived strictly from authenticated OWNER context
    const user = await tx.user.create({
      data: {
        officeId: authContext.officeId,
        roleId: role.id,
        fullName: input.fullName,
        email: input.email,
        passwordHash,
      },
      include: {
        role: true,
      },
    });

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'USER_CREATED',
      targetType: 'User',
      targetId: user.id,
      metadata: { role: targetRoleCode },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return user;
  });

  return sanitizeOfficeUser(createdUser);
}

export async function listOfficeUsers(
  authContext: AuthContext,
  query: ListUsersQuery
) {
  assertOwner(authContext);

  const staffEnabled = isFeatureEnabled('staffManagement');
  if (!staffEnabled && query.role === 'STAFF') {
    throw new ForbiddenError(
      'Staff management is temporarily disabled in private office mode.',
      'FEATURE_DISABLED'
    );
  }

  const users = await prisma.user.findMany({
    where: {
      officeId: authContext.officeId,
      ...(typeof query.isActive === 'boolean' ? { isActive: query.isActive } : {}),
      ...(query.role
        ? { role: { code: query.role as RoleCode } }
        : staffEnabled
          ? {}
          : { role: { code: { in: [RoleCode.OWNER, RoleCode.ACCOUNTANT] } } }),
    },
    include: {
      role: true,
    },
    orderBy: [{ createdAt: 'asc' }],
  });

  return users.map(sanitizeOfficeUser);
}

export async function updateOfficeUserStatus(
  authContext: AuthContext,
  targetUserId: string,
  isActive: boolean,
  meta: RequestMeta
) {
  assertOwner(authContext);

  if (targetUserId === authContext.userId) {
    throw new BadRequestError('You cannot change your own active status');
  }

  if (isActive) {
    await assertCanCreateStaff(authContext.officeId);
  } else {
    await assertSubscriptionAllowsWrite(
      authContext.officeId,
      'updating office user status'
    );
  }

  // Strictly scope lookup by authenticated user's officeId to prevent IDOR
  const targetUser = await prisma.user.findFirst({
    where: {
      id: targetUserId,
      officeId: authContext.officeId,
    },
    include: {
      role: true,
    },
  });

  if (!targetUser) {
    throw new NotFoundError('User not found in your office');
  }

  if (targetUser.role.code === RoleCode.OWNER) {
    throw new ForbiddenError('Owner accounts cannot be modified via this endpoint');
  }

  if (
    targetUser.role.code === RoleCode.STAFF &&
    !isFeatureEnabled('staffManagement')
  ) {
    throw new ForbiddenError(
      'Staff management is temporarily disabled in private office mode.',
      'FEATURE_DISABLED'
    );
  }

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.user.updateMany({
      where: {
        id: targetUser.id,
        officeId: authContext.officeId,
      },
      data: { isActive },
    });

    if (result.count === 0) {
      throw new NotFoundError('User not found in your office');
    }

    // Revoke active refresh tokens immediately on deactivation
    if (!isActive) {
      await tx.refreshToken.updateMany({
        where: {
          userId: targetUser.id,
          officeId: authContext.officeId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
    }

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'USER_STATUS_UPDATED',
      targetType: 'User',
      targetId: targetUser.id,
      metadata: { isActive },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return tx.user.findFirstOrThrow({
      where: {
        id: targetUser.id,
        officeId: authContext.officeId,
      },
      include: {
        role: true,
      },
    });
  });

  return sanitizeOfficeUser(updated);
}
