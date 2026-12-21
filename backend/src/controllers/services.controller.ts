import { Request, Response } from 'express';
import * as servicesService from '../services/services.service';
import { UnauthorizedError } from '../utils/errors';
import { getRequestMeta } from '../utils/requestMeta';
import {
  ListCatalogueQuery,
  ListClientServicesQuery,
  OverdueServicesQuery,
  UpcomingServicesQuery,
} from '../validators/services.validator';

export async function listServiceAssigneesHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const assignees = await servicesService.listServiceAssignees(req.auth);
  res.status(200).json({
    success: true,
    data: { assignees },
  });
}

// ---------- Service Catalogue ----------

export async function listCatalogueServicesHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as ListCatalogueQuery | undefined) ?? {
    includeInactive: true,
  };
  const catalogue = await servicesService.listCatalogueServices(req.auth, query);
  res.status(200).json({
    success: true,
    data: { catalogue },
  });
}

export async function getCatalogueServiceByIdHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const item = await servicesService.getCatalogueServiceById(
    req.auth,
    String(req.params.id)
  );
  res.status(200).json({
    success: true,
    data: { catalogueItem: item },
  });
}

export async function createCatalogueServiceHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const item = await servicesService.createCatalogueService(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(201).json({
    success: true,
    data: { catalogueItem: item },
  });
}

export async function updateCatalogueServiceHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const item = await servicesService.updateCatalogueService(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { catalogueItem: item },
  });
}

export async function updateCatalogueServiceStatusHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const item = await servicesService.updateCatalogueServiceStatus(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { catalogueItem: item },
  });
}

// ---------- Client Services ----------

export async function createClientServiceHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const service = await servicesService.createClientService(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(201).json({
    success: true,
    data: { service },
  });
}

export async function listClientServicesHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as
    | ListClientServicesQuery
    | undefined) ?? {
    page: 1,
    limit: 20,
  };
  const result = await servicesService.listClientServices(req.auth, query);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getClientServiceByIdHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const service = await servicesService.getClientServiceById(
    req.auth,
    String(req.params.id)
  );
  res.status(200).json({
    success: true,
    data: { service },
  });
}

export async function updateClientServiceHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const service = await servicesService.updateClientService(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { service },
  });
}

export async function updateClientServiceStatusHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const service = await servicesService.updateClientServiceStatus(
    req.auth,
    String(req.params.id),
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { service },
  });
}

// ---------- Dashboard Stats, Upcoming & Overdue ----------

export async function getServiceStatsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const stats = await servicesService.getServiceStats(req.auth);
  res.status(200).json({
    success: true,
    data: { stats },
  });
}

export async function getUpcomingServicesHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as
    | UpcomingServicesQuery
    | undefined) ?? {
    days: 14,
    limit: 20,
  };
  const services = await servicesService.getUpcomingServices(req.auth, query);
  res.status(200).json({
    success: true,
    data: { services },
  });
}

export async function getOverdueServicesHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const query = (res.locals.validatedQuery as
    | OverdueServicesQuery
    | undefined) ?? {
    limit: 20,
  };
  const services = await servicesService.getOverdueServices(req.auth, query);
  res.status(200).json({
    success: true,
    data: { services },
  });
}
