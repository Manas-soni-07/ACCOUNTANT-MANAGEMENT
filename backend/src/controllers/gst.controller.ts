import { Request, Response } from 'express';
import * as gstService from '../services/gst.service';
import { UnauthorizedError } from '../utils/errors';
import { getRequestMeta } from '../utils/requestMeta';
import {
  ListGSTRegistrationsQuery,
  ListGSTReturnsQuery,
  OverdueGSTReturnsQuery,
  UpcomingGSTReturnsQuery,
} from '../validators/gst.validator';

export async function listGSTAssigneesHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const assignees = await gstService.listGSTAssignees(req.auth);
  res.status(200).json({
    success: true,
    data: { assignees },
  });
}

export async function createGSTRegistrationHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const registration = await gstService.createGSTRegistration(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(201).json({
    success: true,
    data: { registration },
  });
}

export async function listGSTRegistrationsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query =
    (res.locals.validatedQuery as ListGSTRegistrationsQuery | undefined) ?? {
      page: 1,
      limit: 20,
    };
  const result = await gstService.listGSTRegistrations(req.auth, query);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getGSTRegistrationByIdHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const registration = await gstService.getGSTRegistrationById(
    req.auth,
    String(req.params.id)
  );
  res.status(200).json({
    success: true,
    data: { registration },
  });
}

export async function updateGSTRegistrationHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const registration = await gstService.updateGSTRegistration(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { registration },
  });
}

export async function updateGSTRegistrationStatusHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const registration = await gstService.updateGSTRegistrationStatus(
    req.auth,
    String(req.params.id),
    req.body.status,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { registration },
  });
}

export async function createGSTReturnHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const gstReturn = await gstService.createGSTReturn(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(201).json({
    success: true,
    data: { return: gstReturn },
  });
}

export async function listGSTReturnsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query =
    (res.locals.validatedQuery as ListGSTReturnsQuery | undefined) ?? {
      page: 1,
      limit: 20,
    };
  const result = await gstService.listGSTReturns(req.auth, query);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getGSTReturnByIdHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const gstReturn = await gstService.getGSTReturnById(
    req.auth,
    String(req.params.id)
  );
  res.status(200).json({
    success: true,
    data: { return: gstReturn },
  });
}

export async function updateGSTReturnHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const gstReturn = await gstService.updateGSTReturn(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { return: gstReturn },
  });
}

export async function updateGSTReturnStatusHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const gstReturn = await gstService.updateGSTReturnStatus(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { return: gstReturn },
  });
}

export async function getGSTStatsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const stats = await gstService.getGSTStats(req.auth);
  res.status(200).json({
    success: true,
    data: { stats },
  });
}

export async function getUpcomingGSTReturnsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query =
    (res.locals.validatedQuery as UpcomingGSTReturnsQuery | undefined) ?? {
      days: 14,
      limit: 20,
    };
  const returns = await gstService.getUpcomingGSTReturns(req.auth, query);
  res.status(200).json({
    success: true,
    data: { returns },
  });
}

export async function getOverdueGSTReturnsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query =
    (res.locals.validatedQuery as OverdueGSTReturnsQuery | undefined) ?? {
      limit: 20,
    };
  const returns = await gstService.getOverdueGSTReturns(req.auth, query);
  res.status(200).json({
    success: true,
    data: { returns },
  });
}
