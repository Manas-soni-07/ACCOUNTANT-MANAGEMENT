import crypto from 'crypto';
import { Prisma, RoleCode } from '../generated/prisma';
import { prisma } from '../config/prisma';
import { AuthContext } from '../types/express';
import {
  BadRequestError,
  ConflictError,
  UnauthorizedError,
} from '../utils/errors';
import {
  hashPassword,
  verifyDummyPassword,
  verifyPassword,
} from '../utils/password';
import {
  generateRefreshToken,
  hashRefreshToken,
  signAccessToken,
} from '../utils/tokens';
import { LoginInput, RegisterOfficeInput } from '../validators/auth.validator';
import { recordAuditLog } from './audit.service';

export interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
}

const ROLE_DEFINITIONS: Record<RoleCode, { name: string; description: string }> = {
  OWNER: {
    name: 'Owner',
    description: 'Full office administration and user management',
  },
  ACCOUNTANT: {
    name: 'Accountant',
    description: 'Authenticated office access without user or office administration',
  },
  STAFF: {
    name: 'Staff',
    description: 'Restricted authenticated office access',
  },
};

export async function ensureRole(
  tx: Prisma.TransactionClient,
  code: RoleCode
) {
  const def = ROLE_DEFINITIONS[code];
  return tx.role.upsert({
    where: { code },
    update: {},
    create: {
      code,
      name: def.name,
      description: def.description,
    },
  });
}

function generateOfficeCode(officeName: string): string {
  const prefix = officeName
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6) || 'OFFICE';
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}-${suffix}`;
}

export function sanitizeAuthUser(user: {
  id: string;
  officeId: string;
  fullName: string;
  email: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  role: { code: RoleCode; name: string };
  office: {
    id: string;
    name: string;
    code: string;
    email: string;
    phone: string | null;
    address: string | null;
    isActive: boolean;
  };
}) {
  return {
    user: {
      id: user.id,
      officeId: user.officeId,
      fullName: user.fullName,
      email: user.email,
      role: user.role.code,
      roleName: user.role.name,
      isActive: user.isActive,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
    },
    office: {
      id: user.office.id,
      name: user.office.name,
      code: user.office.code,
      email: user.office.email,
      phone: user.office.phone,
      address: user.office.address,
      isActive: user.office.isActive,
    },
  };
}

export async function registerOffice(
  input: RegisterOfficeInput,
  meta: RequestMeta
) {
  const existingOffice = await prisma.office.findUnique({
    where: { email: input.officeEmail },
    select: { id: true },
  });
  if (existingOffice) {
    throw new ConflictError('An office with this email is already registered');
  }

  const existingUser = await prisma.user.findUnique({
    where: { email: input.ownerEmail },
    select: { id: true },
  });
  if (existingUser) {
    throw new ConflictError('A user with this email is already registered');
  }

  const passwordHash = await hashPassword(input.password);
  const refresh = generateRefreshToken();
  const familyId = crypto.randomUUID();

  const result = await prisma.$transaction(async (tx) => {
    const ownerRole = await ensureRole(tx, RoleCode.OWNER);
    await ensureRole(tx, RoleCode.ACCOUNTANT);
    await ensureRole(tx, RoleCode.STAFF);

    const office = await tx.office.create({
      data: {
        name: input.officeName,
        code: generateOfficeCode(input.officeName),
        email: input.officeEmail,
        phone: input.officePhone ?? null,
        address: input.officeAddress ?? null,
      },
    });

    const user = await tx.user.create({
      data: {
        officeId: office.id,
        roleId: ownerRole.id,
        fullName: input.ownerName,
        email: input.ownerEmail,
        passwordHash,
        lastLoginAt: new Date(),
      },
      include: {
        role: true,
        office: true,
      },
    });

    await tx.refreshToken.create({
      data: {
        officeId: office.id,
        userId: user.id,
        tokenHash: refresh.tokenHash,
        familyId,
        expiresAt: refresh.expiresAt,
        ipAddress: meta.ipAddress?.slice(0, 64) ?? null,
        userAgent: meta.userAgent?.slice(0, 255) ?? null,
      },
    });

    await recordAuditLog(tx, {
      officeId: office.id,
      actorUserId: user.id,
      action: 'OFFICE_REGISTERED',
      targetType: 'Office',
      targetId: office.id,
      metadata: { officeCode: office.code, ownerRole: RoleCode.OWNER },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return user;
  });

  const accessToken = signAccessToken({
    sub: result.id,
    officeId: result.officeId,
    role: result.role.code,
  });

  return {
    ...sanitizeAuthUser(result),
    tokens: {
      accessToken,
      refreshToken: refresh.rawToken,
      expiresAt: refresh.expiresAt,
    },
  };
}

export async function login(input: LoginInput, meta: RequestMeta) {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
    include: {
      role: true,
      office: true,
    },
  });

  if (!user) {
    await verifyDummyPassword(input.password);
    throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const isValidPassword = await verifyPassword(input.password, user.passwordHash);
  if (!isValidPassword) {
    await recordAuditLog(prisma, {
      officeId: user.officeId,
      actorUserId: user.id,
      action: 'USER_LOGIN_FAILED',
      targetType: 'User',
      targetId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (!user.isActive || !user.office.isActive) {
    throw new UnauthorizedError(
      'Your account or office is currently inactive. Contact your office owner.',
      'ACCOUNT_INACTIVE'
    );
  }

  const refresh = generateRefreshToken();
  const familyId = crypto.randomUUID();

  const updatedUser = await prisma.$transaction(async (tx) => {
    const u = await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
      include: {
        role: true,
        office: true,
      },
    });

    await tx.refreshToken.create({
      data: {
        officeId: u.officeId,
        userId: u.id,
        tokenHash: refresh.tokenHash,
        familyId,
        expiresAt: refresh.expiresAt,
        ipAddress: meta.ipAddress?.slice(0, 64) ?? null,
        userAgent: meta.userAgent?.slice(0, 255) ?? null,
      },
    });

    await recordAuditLog(tx, {
      officeId: u.officeId,
      actorUserId: u.id,
      action: 'USER_LOGIN',
      targetType: 'User',
      targetId: u.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return u;
  });

  const accessToken = signAccessToken({
    sub: updatedUser.id,
    officeId: updatedUser.officeId,
    role: updatedUser.role.code,
  });

  return {
    ...sanitizeAuthUser(updatedUser),
    tokens: {
      accessToken,
      refreshToken: refresh.rawToken,
      expiresAt: refresh.expiresAt,
    },
  };
}

export async function refreshSession(rawRefreshToken: string, meta: RequestMeta) {
  const tokenHash = hashRefreshToken(rawRefreshToken);

  const existingToken = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: {
      user: {
        include: {
          role: true,
          office: true,
        },
      },
    },
  });

  if (!existingToken) {
    throw new UnauthorizedError('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
  }

  // Reuse detection: if a previously rotated/revoked token is replayed, revoke entire token family
  if (existingToken.revokedAt !== null) {
    await prisma.$transaction(async (tx) => {
      await tx.refreshToken.updateMany({
        where: {
          familyId: existingToken.familyId,
          officeId: existingToken.officeId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });

      await recordAuditLog(tx, {
        officeId: existingToken.officeId,
        actorUserId: existingToken.userId,
        action: 'TOKEN_REUSE_DETECTED',
        targetType: 'RefreshToken',
        targetId: existingToken.id,
        metadata: { familyId: existingToken.familyId },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    });

    throw new UnauthorizedError('Refresh token has been revoked', 'TOKEN_REVOKED');
  }

  if (existingToken.expiresAt <= new Date()) {
    await prisma.refreshToken.update({
      where: { id: existingToken.id },
      data: { revokedAt: new Date() },
    });
    throw new UnauthorizedError('Refresh token has expired', 'REFRESH_TOKEN_EXPIRED');
  }

  const { user } = existingToken;
  if (!user.isActive || !user.office.isActive) {
    await prisma.refreshToken.update({
      where: { id: existingToken.id },
      data: { revokedAt: new Date() },
    });
    throw new UnauthorizedError('Account or office is inactive', 'ACCOUNT_INACTIVE');
  }

  const nextRefresh = generateRefreshToken();

  await prisma.$transaction(async (tx) => {
    const created = await tx.refreshToken.create({
      data: {
        officeId: user.officeId,
        userId: user.id,
        tokenHash: nextRefresh.tokenHash,
        familyId: existingToken.familyId,
        expiresAt: nextRefresh.expiresAt,
        ipAddress: meta.ipAddress?.slice(0, 64) ?? null,
        userAgent: meta.userAgent?.slice(0, 255) ?? null,
      },
    });

    await tx.refreshToken.update({
      where: { id: existingToken.id },
      data: {
        revokedAt: new Date(),
        replacedByTokenId: created.id,
      },
    });

    await recordAuditLog(tx, {
      officeId: user.officeId,
      actorUserId: user.id,
      action: 'TOKEN_REFRESHED',
      targetType: 'RefreshToken',
      targetId: created.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  });

  const accessToken = signAccessToken({
    sub: user.id,
    officeId: user.officeId,
    role: user.role.code,
  });

  return {
    ...sanitizeAuthUser(user),
    tokens: {
      accessToken,
      refreshToken: nextRefresh.rawToken,
      expiresAt: nextRefresh.expiresAt,
    },
  };
}

export async function logout(
  rawRefreshToken: string | undefined,
  authContext: AuthContext | undefined,
  meta: RequestMeta
): Promise<void> {
  if (!rawRefreshToken && !authContext) {
    throw new BadRequestError('Refresh token or authenticated session is required for logout');
  }

  if (rawRefreshToken) {
    const tokenHash = hashRefreshToken(rawRefreshToken);
    const tokenRecord = await prisma.refreshToken.findUnique({
      where: { tokenHash },
    });

    if (!tokenRecord) {
      return;
    }

    // If caller also provided an access token, prevent revoking another user/office token
    if (
      authContext &&
      (tokenRecord.userId !== authContext.userId ||
        tokenRecord.officeId !== authContext.officeId)
    ) {
      throw new UnauthorizedError('Token does not belong to current session');
    }

    await prisma.$transaction(async (tx) => {
      await tx.refreshToken.updateMany({
        where: {
          id: tokenRecord.id,
          officeId: tokenRecord.officeId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });

      await recordAuditLog(tx, {
        officeId: tokenRecord.officeId,
        actorUserId: tokenRecord.userId,
        action: 'USER_LOGOUT',
        targetType: 'RefreshToken',
        targetId: tokenRecord.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    });

    return;
  }

  if (authContext) {
    await prisma.$transaction(async (tx) => {
      await tx.refreshToken.updateMany({
        where: {
          userId: authContext.userId,
          officeId: authContext.officeId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });

      await recordAuditLog(tx, {
        officeId: authContext.officeId,
        actorUserId: authContext.userId,
        action: 'USER_LOGOUT',
        targetType: 'User',
        targetId: authContext.userId,
        metadata: { scope: 'all_sessions' },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    });
  }
}

export async function getCurrentProfile(authContext: AuthContext) {
  const user = await prisma.user.findFirst({
    where: {
      id: authContext.userId,
      officeId: authContext.officeId,
    },
    include: {
      role: true,
      office: true,
    },
  });

  if (!user || !user.isActive || !user.office.isActive) {
    throw new UnauthorizedError('Session is no longer active');
  }

  return sanitizeAuthUser(user);
}
