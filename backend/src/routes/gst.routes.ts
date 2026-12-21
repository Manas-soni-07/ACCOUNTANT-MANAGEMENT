import { Router } from 'express';
import { RoleCode } from '../generated/prisma';
import {
  createGSTRegistrationHandler,
  createGSTReturnHandler,
  getGSTRegistrationByIdHandler,
  getGSTReturnByIdHandler,
  getGSTStatsHandler,
  getOverdueGSTReturnsHandler,
  getUpcomingGSTReturnsHandler,
  listGSTAssigneesHandler,
  listGSTRegistrationsHandler,
  listGSTReturnsHandler,
  updateGSTRegistrationHandler,
  updateGSTRegistrationStatusHandler,
  updateGSTReturnHandler,
  updateGSTReturnStatusHandler,
} from '../controllers/gst.controller';
import { authenticate, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import {
  createGSTRegistrationSchema,
  createGSTReturnSchema,
  gstIdParamSchema,
  listGSTRegistrationsQuerySchema,
  listGSTReturnsQuerySchema,
  overdueGSTReturnsQuerySchema,
  upcomingGSTReturnsQuerySchema,
  updateGSTRegistrationSchema,
  updateGSTRegistrationStatusSchema,
  updateGSTReturnSchema,
  updateGSTReturnStatusSchema,
} from '../validators/gst.validator';

const router = Router();

// All GST management endpoints require authenticated OWNER or ACCOUNTANT
router.use(authenticate, requireRole(RoleCode.OWNER, RoleCode.ACCOUNTANT));

// Helper & Dashboard endpoints
router.get('/assignees', listGSTAssigneesHandler);
router.get('/stats', getGSTStatsHandler);

// GST Registrations
router.post(
  '/registrations',
  validate({ body: createGSTRegistrationSchema }),
  createGSTRegistrationHandler
);
router.get(
  '/registrations',
  validate({ query: listGSTRegistrationsQuerySchema }),
  listGSTRegistrationsHandler
);
router.get(
  '/registrations/:id',
  validate({ params: gstIdParamSchema }),
  getGSTRegistrationByIdHandler
);
router.patch(
  '/registrations/:id',
  validate({ params: gstIdParamSchema, body: updateGSTRegistrationSchema }),
  updateGSTRegistrationHandler
);
router.patch(
  '/registrations/:id/status',
  validate({ params: gstIdParamSchema, body: updateGSTRegistrationStatusSchema }),
  updateGSTRegistrationStatusHandler
);

// GST Returns (upcoming & overdue placed before /:id)
router.get(
  '/returns/upcoming',
  validate({ query: upcomingGSTReturnsQuerySchema }),
  getUpcomingGSTReturnsHandler
);
router.get(
  '/returns/overdue',
  validate({ query: overdueGSTReturnsQuerySchema }),
  getOverdueGSTReturnsHandler
);
router.post(
  '/returns',
  validate({ body: createGSTReturnSchema }),
  createGSTReturnHandler
);
router.get(
  '/returns',
  validate({ query: listGSTReturnsQuerySchema }),
  listGSTReturnsHandler
);
router.get(
  '/returns/:id',
  validate({ params: gstIdParamSchema }),
  getGSTReturnByIdHandler
);
router.patch(
  '/returns/:id',
  validate({ params: gstIdParamSchema, body: updateGSTReturnSchema }),
  updateGSTReturnHandler
);
router.patch(
  '/returns/:id/status',
  validate({ params: gstIdParamSchema, body: updateGSTReturnStatusSchema }),
  updateGSTReturnStatusHandler
);

export default router;
