import crypto from 'crypto';
import { RoleCode, Prisma, PrismaClient } from '../generated/prisma';
import { env } from '../config/env';
import { isFeatureEnabled } from '../config/features';
import { prisma } from '../config/prisma';
import { AuthContext } from '../types/express';
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  TooManyRequestsError,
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
import {
  LoginInput,
  RegisterOfficeInput,
  RequestOtpInput,
  UpdateOwnProfileInput,
  VerifyOtpInput,
} from '../validators/auth.validator';
import { recordAuditLog } from './audit.service';
import { isEmailDeliveryConfigured, sendLoginOtpEmail } from './email.service';
import { ensureDefaultPlans, initializeOfficeTrialSubscription } from './subscription.service';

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

type DbClient = PrismaClient | Prisma.TransactionClient;

export async function ensureRole(db: DbClient, code: RoleCode) {
  const def = ROLE_DEFINITIONS[code];
  return db.role.upsert({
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
  phone?: string | null;
  designation?: string | null;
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
    isSuspended?: boolean;
    onboardingStep?: number;
    onboardingCompletedAt?: Date | null;
  };
}) {
  return {
    user: {
      id: user.id,
      officeId: user.officeId,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone ?? null,
      designation: user.designation ?? null,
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
      isSuspended: user.office.isSuspended ?? false,
      onboardingStep: user.office.onboardingStep ?? 1,
      onboardingCompletedAt: user.office.onboardingCompletedAt ?? null,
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

  // Ensure catalog roles and SaaS plans (only when SaaS/enforcement is enabled) outside the tenant transaction
  const shouldInitSubscription =
    isFeatureEnabled('saasBilling') || isFeatureEnabled('subscriptionEnforcement');
  const [ownerRole] = await Promise.all([
    ensureRole(prisma, RoleCode.OWNER),
    ensureRole(prisma, RoleCode.ACCOUNTANT),
    ensureRole(prisma, RoleCode.STAFF),
    shouldInitSubscription ? ensureDefaultPlans(prisma) : Promise.resolve(),
  ]);

  let result;
  try {
    result = await prisma.$transaction(
      async (tx) => {
        const office = await tx.office.create({
          data: {
            name: input.officeName,
            code: generateOfficeCode(input.officeName),
            email: input.officeEmail,
            phone: input.officePhone ?? null,
            address: input.officeAddress ?? null,
            onboardingStep: input.officePhone || input.officeAddress ? 2 : 1,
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

        if (shouldInitSubscription) {
          await initializeOfficeTrialSubscription(
            tx,
            office.id,
            input.planCode,
            user.id
          );
        }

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
          metadata: {
            officeCode: office.code,
            ownerRole: RoleCode.OWNER,
            planCode: input.planCode ?? 'PROFESSIONAL',
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        return user;
      },
      {
        maxWait: 15000,
        timeout: 20000,
      }
    );
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === 'P2002'
    ) {
      throw new ConflictError('Office email or owner email is already registered');
    }
    throw err;
  }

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

  if (!user.isActive || !user.office.isActive || user.office.isSuspended) {
    throw new UnauthorizedError(
      user.office.isSuspended
        ? 'Your office account is suspended. Contact platform support.'
        : 'Your account or office is currently inactive. Contact your office owner.',
      user.office.isSuspended ? 'OFFICE_SUSPENDED' : 'ACCOUNT_INACTIVE'
    );
  }

  if (user.role.code === RoleCode.STAFF && !isFeatureEnabled('staffManagement')) {
    throw new ForbiddenError(
      'Only Owner and Accountant accounts can access this private office.',
      'FEATURE_DISABLED'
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
  if (!user.isActive || !user.office.isActive || user.office.isSuspended) {
    await prisma.refreshToken.update({
      where: { id: existingToken.id },
      data: { revokedAt: new Date() },
    });
    throw new UnauthorizedError(
      user.office.isSuspended ? 'Office account is suspended' : 'Account or office is inactive',
      user.office.isSuspended ? 'OFFICE_SUSPENDED' : 'ACCOUNT_INACTIVE'
    );
  }

  if (user.role.code === RoleCode.STAFF && !isFeatureEnabled('staffManagement')) {
    await prisma.refreshToken.update({
      where: { id: existingToken.id },
      data: { revokedAt: new Date() },
    });
    throw new ForbiddenError(
      'Only Owner and Accountant accounts can access this private office.',
      'FEATURE_DISABLED'
    );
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

  if (!user || !user.isActive || !user.office.isActive || user.office.isSuspended) {
    throw new UnauthorizedError('Session is no longer active');
  }

  if (user.role.code === RoleCode.STAFF && !isFeatureEnabled('staffManagement')) {
    throw new ForbiddenError(
      'Only Owner and Accountant accounts can access this private office.',
      'FEATURE_DISABLED'
    );
  }

  return sanitizeAuthUser(user);
}

export async function updateOwnProfile(
  authContext: AuthContext,
  input: UpdateOwnProfileInput,
  meta: RequestMeta
) {
  const existing = await prisma.user.findFirst({
    where: {
      id: authContext.userId,
      officeId: authContext.officeId,
    },
    include: {
      role: true,
      office: true,
    },
  });

  if (
    !existing ||
    !existing.isActive ||
    !existing.office.isActive ||
    existing.office.isSuspended
  ) {
    throw new UnauthorizedError('Session is no longer active');
  }

  if (existing.role.code === RoleCode.STAFF && !isFeatureEnabled('staffManagement')) {
    throw new ForbiddenError(
      'Only Owner and Accountant accounts can access this private office.',
      'FEATURE_DISABLED'
    );
  }

  const updateData: Prisma.UserUncheckedUpdateInput = {};
  if (input.fullName !== undefined) updateData.fullName = input.fullName;
  if (input.phone !== undefined) updateData.phone = input.phone;
  if (input.designation !== undefined) updateData.designation = input.designation;

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.user.update({
      where: { id: existing.id },
      data: updateData,
      include: {
        role: true,
        office: true,
      },
    });

    await recordAuditLog(tx, {
      officeId: authContext.officeId,
      actorUserId: authContext.userId,
      action: 'USER_PROFILE_UPDATED',
      targetType: 'User',
      targetId: existing.id,
      metadata: {
        updatedFields: Object.keys(updateData),
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return row;
  });

  return sanitizeAuthUser(updated);
}

function computeOtpHash(email: string, otp: string): string {
  const secret = env.OTP_HMAC_SECRET ?? env.JWT_ACCESS_SECRET;
  return crypto
    .createHmac('sha256', secret)
    .update(`${email.toLowerCase()}:${otp}`)
    .digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function requestLoginOtp(input: RequestOtpInput, meta: RequestMeta) {
  if (!isEmailDeliveryConfigured()) {
    throw new AppError(
      'Email OTP is not configured on the server yet. Please sign in using Email & Password, or configure SMTP_USER and SMTP_PASS.',
      503,
      'EMAIL_NOT_CONFIGURED'
    );
  }

  const expiresInSeconds = env.OTP_EXPIRES_MINUTES * 60;
  const resendAfterSeconds = env.OTP_RESEND_COOLDOWN_SECONDS;
  const genericResponse = {
    message:
      'If an active account exists for this email, a 6-digit OTP has been sent.',
    expiresInSeconds,
    resendAfterSeconds,
  };

  const user = await prisma.user.findUnique({
    where: { email: input.email },
    include: { role: true, office: true },
  });

  if (
    !user ||
    !user.isActive ||
    !user.office.isActive ||
    user.office.isSuspended ||
    (user.role.code === RoleCode.STAFF && !isFeatureEnabled('staffManagement'))
  ) {
    return genericResponse;
  }

  // Enforce resend cooldown per user
  if (resendAfterSeconds > 0) {
    const cooldownCutoff = new Date(Date.now() - resendAfterSeconds * 1000);
    const recentOtp = await prisma.emailOtp.findFirst({
      where: {
        userId: user.id,
        createdAt: { gte: cooldownCutoff },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true },
    });
    if (recentOtp) {
      throw new TooManyRequestsError(
        `Please wait ${resendAfterSeconds} seconds before requesting another OTP.`
      );
    }
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const otpHash = computeOtpHash(input.email, otp);
  const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);

  const createdOtp = await prisma.$transaction(async (tx) => {
    await tx.emailOtp.updateMany({
      where: {
        userId: user.id,
        consumedAt: null,
      },
      data: { consumedAt: new Date() },
    });

    const row = await tx.emailOtp.create({
      data: {
        officeId: user.officeId,
        userId: user.id,
        email: input.email,
        otpHash,
        expiresAt,
        ipAddress: meta.ipAddress?.slice(0, 64) ?? null,
      },
    });

    await recordAuditLog(tx, {
      officeId: user.officeId,
      actorUserId: user.id,
      action: 'OTP_REQUESTED',
      targetType: 'EmailOtp',
      targetId: row.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return row;
  });

  try {
    await sendLoginOtpEmail({
      to: user.email,
      recipientName: user.fullName,
      otp,
      expiresMinutes: env.OTP_EXPIRES_MINUTES,
    });
  } catch {
    // Invalidate OTP if email dispatch failed so it can never be guessed/reused
    await prisma.emailOtp.update({
      where: { id: createdOtp.id },
      data: { consumedAt: new Date() },
    });
    throw new AppError(
      'Unable to send OTP email right now. Please try again or sign in with password.',
      502,
      'EMAIL_SEND_FAILED'
    );
  }

  return genericResponse;
}

export async function verifyLoginOtp(input: VerifyOtpInput, meta: RequestMeta) {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
    include: { role: true, office: true },
  });

  if (!user) {
    throw new UnauthorizedError('Invalid or expired OTP', 'INVALID_OTP');
  }

  if (!user.isActive || !user.office.isActive || user.office.isSuspended) {
    throw new UnauthorizedError(
      user.office.isSuspended
        ? 'Your office account is suspended. Contact platform support.'
        : 'Your account or office is currently inactive. Contact your office owner.',
      user.office.isSuspended ? 'OFFICE_SUSPENDED' : 'ACCOUNT_INACTIVE'
    );
  }

  if (user.role.code === RoleCode.STAFF && !isFeatureEnabled('staffManagement')) {
    throw new ForbiddenError(
      'Only Owner and Accountant accounts can access this private office.',
      'FEATURE_DISABLED'
    );
  }

  const latestOtp = await prisma.emailOtp.findFirst({
    where: {
      userId: user.id,
      email: input.email,
      consumedAt: null,
    },
    orderBy: { createdAt: 'desc' },
  });

  const now = new Date();
  if (
    !latestOtp ||
    latestOtp.expiresAt <= now ||
    latestOtp.attempts >= env.OTP_MAX_ATTEMPTS
  ) {
    await recordAuditLog(prisma, {
      officeId: user.officeId,
      actorUserId: user.id,
      action: 'OTP_LOGIN_FAILED',
      targetType: 'User',
      targetId: user.id,
      metadata: { reason: 'missing_or_expired' },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw new UnauthorizedError('Invalid or expired OTP', 'INVALID_OTP');
  }

  const expectedHash = computeOtpHash(input.email, input.otp);
  const matches = timingSafeHexEqual(latestOtp.otpHash, expectedHash);

  if (!matches) {
    const nextAttempts = latestOtp.attempts + 1;
    const exhausted = nextAttempts >= env.OTP_MAX_ATTEMPTS;
    await prisma.$transaction(async (tx) => {
      await tx.emailOtp.update({
        where: { id: latestOtp.id },
        data: {
          attempts: nextAttempts,
          ...(exhausted ? { consumedAt: now } : {}),
        },
      });
      await recordAuditLog(tx, {
        officeId: user.officeId,
        actorUserId: user.id,
        action: 'OTP_LOGIN_FAILED',
        targetType: 'EmailOtp',
        targetId: latestOtp.id,
        metadata: { attempts: nextAttempts, exhausted },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    });
    throw new UnauthorizedError(
      exhausted
        ? 'Too many wrong attempts. Please request a new OTP.'
        : 'Invalid or expired OTP',
      'INVALID_OTP'
    );
  }

  const refresh = generateRefreshToken();
  const familyId = crypto.randomUUID();

  const updatedUser = await prisma.$transaction(async (tx) => {
    const consumed = await tx.emailOtp.updateMany({
      where: {
        id: latestOtp.id,
        consumedAt: null,
      },
      data: { consumedAt: now },
    });

    if (consumed.count === 0) {
      throw new UnauthorizedError('Invalid or expired OTP', 'INVALID_OTP');
    }

    const u = await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: now },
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
      action: 'OTP_LOGIN',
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
