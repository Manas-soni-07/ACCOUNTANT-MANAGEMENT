import { NextFunction, Request, Response } from 'express';
import { RoleCode } from '../generated/prisma';
import { prisma } from '../config/prisma';
import { ForbiddenError, UnauthorizedError } from '../utils/errors';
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

  if (!user || !user.isActive || !user.office.isActive) {
    throw new UnauthorizedError('Session is no longer active');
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
    if (user && user.isActive && user.office.isActive) {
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
