import { Request, Response } from 'express';
import * as officeService from '../services/office.service';
import { UnauthorizedError } from '../utils/errors';
import { getRequestMeta } from '../utils/requestMeta';

export async function getOwnOfficeHandler(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const office = await officeService.getOwnOfficeSummary(req.auth);
  res.status(200).json({
    success: true,
    data: { office },
  });
}

export async function updateOwnOfficeProfileHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const office = await officeService.updateOwnOfficeProfile(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { office },
  });
}

export async function getOnboardingStatusHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const onboarding = await officeService.getOnboardingStatus(req.auth);
  res.status(200).json({
    success: true,
    data: { onboarding },
  });
}
