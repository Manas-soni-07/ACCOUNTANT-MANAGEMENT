import crypto from 'crypto';
import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../config/env';
import { UnauthorizedError } from './errors';

export interface PlatformAccessTokenPayload {
  sub: string;
  role: 'SUPER_ADMIN';
  type: 'platform_admin';
}

function getPlatformAdminSecret(): string {
  if (env.PLATFORM_ADMIN_JWT_SECRET) {
    return env.PLATFORM_ADMIN_JWT_SECRET;
  }
  return crypto
    .createHmac('sha256', env.JWT_ACCESS_SECRET)
    .update('accountpro-platform-super-admin-domain')
    .digest('hex');
}

export function signPlatformAdminAccessToken(adminId: string): string {
  const payload: PlatformAccessTokenPayload = {
    sub: adminId,
    role: 'SUPER_ADMIN',
    type: 'platform_admin',
  };

  const options: SignOptions = {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'],
    algorithm: 'HS256',
  };

  return jwt.sign(payload, getPlatformAdminSecret(), options);
}

export function verifyPlatformAdminAccessToken(
  token: string
): PlatformAccessTokenPayload {
  try {
    const decoded = jwt.verify(token, getPlatformAdminSecret(), {
      algorithms: ['HS256'],
    }) as Partial<PlatformAccessTokenPayload>;

    if (
      !decoded ||
      decoded.type !== 'platform_admin' ||
      decoded.role !== 'SUPER_ADMIN' ||
      typeof decoded.sub !== 'string'
    ) {
      throw new UnauthorizedError('Invalid platform admin access token');
    }

    return decoded as PlatformAccessTokenPayload;
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      throw error;
    }
    if (error instanceof jwt.TokenExpiredError) {
      throw new UnauthorizedError('Platform admin token expired', 'TOKEN_EXPIRED');
    }
    throw new UnauthorizedError('Invalid platform admin access token');
  }
}
