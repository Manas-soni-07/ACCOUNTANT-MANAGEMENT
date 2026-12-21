import { RoleCode } from '../generated/prisma';

export interface AuthContext {
  userId: string;
  officeId: string;
  role: RoleCode;
  email: string;
  fullName: string;
}

export interface PlatformAuthContext {
  adminId: string;
  role: 'SUPER_ADMIN';
  email: string;
  fullName: string;
}

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      rawBody?: string;
      auth?: AuthContext;
      platformAuth?: PlatformAuthContext;
    }
  }
}
