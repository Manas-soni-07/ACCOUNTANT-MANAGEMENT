import { Request, Response } from 'express';
import * as officeService from '../services/office.service';
import { UnauthorizedError } from '../utils/errors';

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
