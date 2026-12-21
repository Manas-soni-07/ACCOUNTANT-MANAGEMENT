import { Router } from 'express';
import { RoleCode } from '../generated/prisma';
import {
  createCatalogueServiceHandler,
  createClientServiceHandler,
  getCatalogueServiceByIdHandler,
  getClientServiceByIdHandler,
  getOverdueServicesHandler,
  getServiceStatsHandler,
  getUpcomingServicesHandler,
  listCatalogueServicesHandler,
  listClientServicesHandler,
  listServiceAssigneesHandler,
  updateCatalogueServiceHandler,
  updateCatalogueServiceStatusHandler,
  updateClientServiceHandler,
  updateClientServiceStatusHandler,
} from '../controllers/services.controller';
import { authenticate, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import {
  createCatalogueServiceSchema,
  createClientServiceSchema,
  listCatalogueQuerySchema,
  listClientServicesQuerySchema,
  overdueServicesQuerySchema,
  serviceIdParamSchema,
  upcomingServicesQuerySchema,
  updateCatalogueServiceSchema,
  updateCatalogueStatusSchema,
  updateClientServiceSchema,
  updateClientServiceStatusSchema,
} from '../validators/services.validator';

const router = Router();

// All Other Services endpoints require authenticated OWNER or ACCOUNTANT (STAFF receives 403)
router.use(authenticate, requireRole(RoleCode.OWNER, RoleCode.ACCOUNTANT));

// Static utility / dashboard paths BEFORE /:id
router.get('/assignees', listServiceAssigneesHandler);
router.get('/stats', getServiceStatsHandler);
router.get(
  '/upcoming',
  validate({ query: upcomingServicesQuerySchema }),
  getUpcomingServicesHandler
);
router.get(
  '/overdue',
  validate({ query: overdueServicesQuerySchema }),
  getOverdueServicesHandler
);

// Service catalogue routes (mutations restricted to OWNER)
router.post(
  '/catalogue',
  requireRole(RoleCode.OWNER),
  validate({ body: createCatalogueServiceSchema }),
  createCatalogueServiceHandler
);
router.get(
  '/catalogue',
  validate({ query: listCatalogueQuerySchema }),
  listCatalogueServicesHandler
);
router.get(
  '/catalogue/:id',
  validate({ params: serviceIdParamSchema }),
  getCatalogueServiceByIdHandler
);
router.patch(
  '/catalogue/:id',
  requireRole(RoleCode.OWNER),
  validate({ params: serviceIdParamSchema, body: updateCatalogueServiceSchema }),
  updateCatalogueServiceHandler
);
router.patch(
  '/catalogue/:id/status',
  requireRole(RoleCode.OWNER),
  validate({ params: serviceIdParamSchema, body: updateCatalogueStatusSchema }),
  updateCatalogueServiceStatusHandler
);

// Client service records (OWNER and ACCOUNTANT)
router.post(
  '/',
  validate({ body: createClientServiceSchema }),
  createClientServiceHandler
);
router.get(
  '/',
  validate({ query: listClientServicesQuerySchema }),
  listClientServicesHandler
);
router.get(
  '/:id',
  validate({ params: serviceIdParamSchema }),
  getClientServiceByIdHandler
);
router.patch(
  '/:id',
  validate({ params: serviceIdParamSchema, body: updateClientServiceSchema }),
  updateClientServiceHandler
);
router.patch(
  '/:id/status',
  validate({
    params: serviceIdParamSchema,
    body: updateClientServiceStatusSchema,
  }),
  updateClientServiceStatusHandler
);

export default router;
