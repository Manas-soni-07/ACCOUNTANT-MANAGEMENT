import { Request, Response } from 'express';
import * as authService from '../services/auth.service';
import { UnauthorizedError } from '../utils/errors';
import { getRequestMeta } from '../utils/requestMeta';

export async function registerOfficeHandler(req: Request, res: Response): Promise<void> {
  const result = await authService.registerOffice(req.body, getRequestMeta(req));
  res.status(201).json({
    success: true,
    data: result,
  });
}

export async function loginHandler(req: Request, res: Response): Promise<void> {
  const result = await authService.login(req.body, getRequestMeta(req));
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function refreshHandler(req: Request, res: Response): Promise<void> {
  const result = await authService.refreshSession(
    req.body.refreshToken,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function logoutHandler(req: Request, res: Response): Promise<void> {
  await authService.logout(req.body?.refreshToken, req.auth, getRequestMeta(req));
  res.status(200).json({
    success: true,
    data: { message: 'Logged out successfully' },
  });
}

export async function meHandler(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const profile = await authService.getCurrentProfile(req.auth);
  res.status(200).json({
    success: true,
    data: profile,
  });
}

export async function updateMeHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const profile = await authService.updateOwnProfile(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: profile,
  });
}

export async function requestOtpHandler(
  req: Request,
  res: Response
): Promise<void> {
  const result = await authService.requestLoginOtp(req.body, getRequestMeta(req));
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function verifyOtpHandler(
  req: Request,
  res: Response
): Promise<void> {
  const result = await authService.verifyLoginOtp(req.body, getRequestMeta(req));
  res.status(200).json({
    success: true,
    data: result,
  });
}
