import { Request, Response } from 'express';
import * as adminService from '../services/admin.service';
import { UnauthorizedError } from '../utils/errors';
import { getRequestMeta } from '../utils/requestMeta';
import {
  ListAdminAuditLogsQuery,
  ListAdminOfficesQuery,
} from '../validators/admin.validator';

export async function adminLoginHandler(req: Request, res: Response): Promise<void> {
  const result = await adminService.loginPlatformAdmin(req.body, getRequestMeta(req));
  res.status(200).json({ success: true, data: result });
}

export async function adminRefreshHandler(req: Request, res: Response): Promise<void> {
  const result = await adminService.refreshPlatformAdminSession(
    req.body.refreshToken,
    getRequestMeta(req)
  );
  res.status(200).json({ success: true, data: result });
}

export async function adminLogoutHandler(req: Request, res: Response): Promise<void> {
  await adminService.logoutPlatformAdmin(
    req.body?.refreshToken,
    req.platformAuth,
    getRequestMeta(req)
  );
  res.status(200).json({ success: true, data: { message: 'Signed out' } });
}

export async function adminMeHandler(req: Request, res: Response): Promise<void> {
  if (!req.platformAuth) throw new UnauthorizedError('Authentication required');
  const admin = await adminService.getPlatformAdminProfile(req.platformAuth);
  res.status(200).json({ success: true, data: { admin } });
}

export async function adminDashboardHandler(req: Request, res: Response): Promise<void> {
  if (!req.platformAuth) throw new UnauthorizedError('Authentication required');
  const dashboard = await adminService.getPlatformDashboard();
  res.status(200).json({ success: true, data: dashboard });
}

export async function adminListOfficesHandler(req: Request, res: Response): Promise<void> {
  if (!req.platformAuth) throw new UnauthorizedError('Authentication required');
  const query =
    (res.locals.validatedQuery as ListAdminOfficesQuery | undefined) ?? {
      page: 1,
      limit: 20,
    };
  const result = await adminService.listOfficesForAdmin(query);
  res.status(200).json({ success: true, data: result });
}

export async function adminGetOfficeDetailsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.platformAuth) throw new UnauthorizedError('Authentication required');
  const result = await adminService.getOfficeDetailsForAdmin(
    req.platformAuth,
    String(req.params.id),
    getRequestMeta(req)
  );
  res.status(200).json({ success: true, data: result });
}

export async function adminUpdateOfficeStatusHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.platformAuth) throw new UnauthorizedError('Authentication required');
  const office = await adminService.updateOfficeSuspensionByAdmin(
    req.platformAuth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({ success: true, data: { office } });
}

export async function adminListPlansHandler(req: Request, res: Response): Promise<void> {
  if (!req.platformAuth) throw new UnauthorizedError('Authentication required');
  const plans = await adminService.listPlansForAdmin();
  res.status(200).json({ success: true, data: { plans } });
}

export async function adminUpdatePlanHandler(req: Request, res: Response): Promise<void> {
  if (!req.platformAuth) throw new UnauthorizedError('Authentication required');
  const plan = await adminService.updatePlanByAdmin(
    req.platformAuth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({ success: true, data: { plan } });
}

export async function adminUpdateOfficeSubscriptionHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.platformAuth) throw new UnauthorizedError('Authentication required');
  const result = await adminService.updateOfficeSubscriptionByAdmin(
    req.platformAuth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({ success: true, data: result });
}

export async function adminAuditLogsHandler(req: Request, res: Response): Promise<void> {
  if (!req.platformAuth) throw new UnauthorizedError('Authentication required');
  const query =
    (res.locals.validatedQuery as ListAdminAuditLogsQuery | undefined) ?? {
      page: 1,
      limit: 25,
    };
  const result = await adminService.listPlatformAuditLogs(query);
  res.status(200).json({ success: true, data: result });
}
