import { NextFunction, Request, Response } from 'express';
import { RoleCode } from '../generated/prisma';
import { isFeatureEnabled } from '../config/features';
import { prisma } from '../config/prisma';
import { ForbiddenError, UnauthorizedError } from '../utils/errors';
import { verifyPlatformAdminAccessToken } from '../utils/platformTokens';
import { verifyAccessToken } from '../utils/tokens';

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) {
    return null;
  }
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return null;
  }
  return token.trim();
}

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    throw new UnauthorizedError('Missing or invalid authorization header');
  }

  const payload = verifyAccessToken(token);

  // Always re-verify active user and active office scoped strictly by payload sub + officeId
  const user = await prisma.user.findFirst({
    where: {
      id: payload.sub,
      officeId: payload.officeId,
    },
    include: {
      role: true,
      office: true,
    },
  });

  if (!user || !user.isActive || !user.office.isActive || user.office.isSuspended) {
    throw new UnauthorizedError(
      user?.office.isSuspended
        ? 'Office account is suspended by platform administration'
        : 'Session is no longer active',
      user?.office.isSuspended ? 'OFFICE_SUSPENDED' : 'UNAUTHORIZED'
    );
  }

  if (user.role.code === RoleCode.STAFF && !isFeatureEnabled('staffManagement')) {
    throw new ForbiddenError(
      'Staff account access is temporarily disabled for this private office.',
      'FEATURE_DISABLED'
    );
  }

  req.auth = {
    userId: user.id,
    officeId: user.officeId,
    role: user.role.code,
    email: user.email,
    fullName: user.fullName,
  };

  next();
}

export async function optionalAuthenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    next();
    return;
  }

  try {
    const payload = verifyAccessToken(token);
    const user = await prisma.user.findFirst({
      where: {
        id: payload.sub,
        officeId: payload.officeId,
      },
      include: {
        role: true,
        office: true,
      },
    });
    if (
      user &&
      user.isActive &&
      user.office.isActive &&
      !user.office.isSuspended &&
      (user.role.code !== RoleCode.STAFF || isFeatureEnabled('staffManagement'))
    ) {
      req.auth = {
        userId: user.id,
        officeId: user.officeId,
        role: user.role.code,
        email: user.email,
        fullName: user.fullName,
      };
    }
  } catch {
    // Ignore invalid optional access token on logout
  }

  next();
}

export function requireRole(...allowedRoles: RoleCode[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      throw new UnauthorizedError('Authentication required');
    }
    if (!allowedRoles.includes(req.auth.role)) {
      throw new ForbiddenError('You do not have permission to perform this action');
    }
    next();
  };
}

export async function authenticatePlatformAdmin(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  if (!isFeatureEnabled('superAdmin')) {
    throw new ForbiddenError(
      'Platform Super Admin is temporarily disabled in private office mode.',
      'FEATURE_DISABLED'
    );
  }

  const token = extractBearerToken(req);
  if (!token) {
    throw new UnauthorizedError('Missing or invalid platform admin authorization header');
  }

  const payload = verifyPlatformAdminAccessToken(token);

  const admin = await prisma.platformAdmin.findUnique({
    where: { id: payload.sub },
  });

  if (!admin || !admin.isActive) {
    throw new UnauthorizedError('Platform administrator session is inactive');
  }

  req.platformAuth = {
    adminId: admin.id,
    role: 'SUPER_ADMIN',
    email: admin.email,
    fullName: admin.fullName,
  };

  next();
}

export async function optionalAuthenticatePlatformAdmin(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  if (!isFeatureEnabled('superAdmin')) {
    next();
    return;
  }

  const token = extractBearerToken(req);
  if (!token) {
    next();
    return;
  }

  try {
    const payload = verifyPlatformAdminAccessToken(token);
    const admin = await prisma.platformAdmin.findUnique({
      where: { id: payload.sub },
    });
    if (admin && admin.isActive) {
      req.platformAuth = {
        adminId: admin.id,
        role: 'SUPER_ADMIN',
        email: admin.email,
        fullName: admin.fullName,
      };
    }
  } catch {
    // Ignore invalid optional platform token on logout
  }

  next();
}
