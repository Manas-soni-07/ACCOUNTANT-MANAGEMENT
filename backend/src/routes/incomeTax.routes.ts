import { Router } from 'express';
import { RoleCode } from '../generated/prisma';
import {
  createITRHandler,
  getITRByIdHandler,
  getITRStatsHandler,
  getOverdueITRsHandler,
  getUpcomingITRsHandler,
  listITRAssigneesHandler,
  listITRsHandler,
  updateITRHandler,
  updateITRStatusHandler,
  updateITRVerificationHandler,
} from '../controllers/incomeTax.controller';
import { authenticate, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import {
  createITRSchema,
  itrIdParamSchema,
  listITRQuerySchema,
  overdueITRQuerySchema,
  upcomingITRQuerySchema,
  updateITRSchema,
  updateITRStatusSchema,
  updateITRVerificationSchema,
} from '../validators/incomeTax.validator';

const router = Router();

// All Income Tax endpoints require authenticated OWNER or ACCOUNTANT
router.use(authenticate, requireRole(RoleCode.OWNER, RoleCode.ACCOUNTANT));

router.get('/assignees', listITRAssigneesHandler);
router.get('/stats', getITRStatsHandler);

// Static subpaths before /:id
router.get(
  '/returns/upcoming',
  validate({ query: upcomingITRQuerySchema }),
  getUpcomingITRsHandler
);
router.get(
  '/returns/overdue',
  validate({ query: overdueITRQuerySchema }),
  getOverdueITRsHandler
);

router.post('/returns', validate({ body: createITRSchema }), createITRHandler);
router.get(
  '/returns',
  validate({ query: listITRQuerySchema }),
  listITRsHandler
);
router.get(
  '/returns/:id',
  validate({ params: itrIdParamSchema }),
  getITRByIdHandler
);
router.patch(
  '/returns/:id',
  validate({ params: itrIdParamSchema, body: updateITRSchema }),
  updateITRHandler
);
router.patch(
  '/returns/:id/status',
  validate({ params: itrIdParamSchema, body: updateITRStatusSchema }),
  updateITRStatusHandler
);
router.patch(
  '/returns/:id/verification',
  validate({ params: itrIdParamSchema, body: updateITRVerificationSchema }),
  updateITRVerificationHandler
);

export default router;
