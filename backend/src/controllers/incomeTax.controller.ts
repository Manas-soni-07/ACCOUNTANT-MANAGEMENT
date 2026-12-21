import { Request, Response } from 'express';
import * as incomeTaxService from '../services/incomeTax.service';
import { UnauthorizedError } from '../utils/errors';
import { getRequestMeta } from '../utils/requestMeta';
import {
  ListITRQuery,
  OverdueITRQuery,
  UpcomingITRQuery,
} from '../validators/incomeTax.validator';

export async function listITRAssigneesHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const assignees = await incomeTaxService.listITRAssignees(req.auth);
  res.status(200).json({
    success: true,
    data: { assignees },
  });
}

export async function createITRHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const record = await incomeTaxService.createITR(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(201).json({
    success: true,
    data: { return: record },
  });
}

export async function listITRsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as ListITRQuery | undefined) ?? {
    page: 1,
    limit: 20,
  };
  const result = await incomeTaxService.listITRs(req.auth, query);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getITRByIdHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const record = await incomeTaxService.getITRById(
    req.auth,
    String(req.params.id)
  );
  res.status(200).json({
    success: true,
    data: { return: record },
  });
}

export async function updateITRHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const record = await incomeTaxService.updateITR(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { return: record },
  });
}

export async function updateITRStatusHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const record = await incomeTaxService.updateITRStatus(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { return: record },
  });
}

export async function updateITRVerificationHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const record = await incomeTaxService.updateITRVerification(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { return: record },
  });
}

export async function getITRStatsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const stats = await incomeTaxService.getITRStats(req.auth);
  res.status(200).json({
    success: true,
    data: { stats },
  });
}

export async function getUpcomingITRsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as UpcomingITRQuery | undefined) ?? {
    days: 14,
    limit: 20,
  };
  const returns = await incomeTaxService.getUpcomingITRs(req.auth, query);
  res.status(200).json({
    success: true,
    data: { returns },
  });
}

export async function getOverdueITRsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as OverdueITRQuery | undefined) ?? {
    limit: 20,
  };
  const returns = await incomeTaxService.getOverdueITRs(req.auth, query);
  res.status(200).json({
    success: true,
    data: { returns },
  });
}
