import { Router } from 'express';
import {
  adminAuditLogsHandler,
  adminDashboardHandler,
  adminGetOfficeDetailsHandler,
  adminListOfficesHandler,
  adminListPlansHandler,
  adminLoginHandler,
  adminLogoutHandler,
  adminMeHandler,
  adminRefreshHandler,
  adminUpdateOfficeStatusHandler,
  adminUpdateOfficeSubscriptionHandler,
  adminUpdatePlanHandler,
} from '../controllers/admin.controller';
import {
  authenticatePlatformAdmin,
  optionalAuthenticatePlatformAdmin,
} from '../middleware/auth';
import { authRateLimiter } from '../middleware/rateLimit';
import { requireFeature } from '../middleware/requireFeature';
import { validate } from '../middleware/validate';
import {
  adminIdParamSchema,
  adminLoginSchema,
  adminLogoutSchema,
  adminRefreshSchema,
  listAdminAuditLogsQuerySchema,
  listAdminOfficesQuerySchema,
  updateOfficeSubscriptionAdminSchema,
  updateOfficeSuspensionSchema,
  updatePlanAdminSchema,
} from '../validators/admin.validator';

const router = Router();

// All Platform Super Admin endpoints are disabled in private single-office mode unless FEATURE_SUPER_ADMIN=true
router.use(requireFeature('superAdmin', 'Platform Super Admin'));

// Separate Platform Admin Auth
router.post(
  '/auth/login',
  authRateLimiter,
  validate({ body: adminLoginSchema }),
  adminLoginHandler
);
router.post(
  '/auth/refresh',
  authRateLimiter,
  validate({ body: adminRefreshSchema }),
  adminRefreshHandler
);
router.post(
  '/auth/logout',
  optionalAuthenticatePlatformAdmin,
  validate({ body: adminLogoutSchema }),
  adminLogoutHandler
);

// Protected Platform Super Admin routes (tenant JWTs are always rejected)
router.use(authenticatePlatformAdmin);

router.get('/auth/me', adminMeHandler);
router.get('/dashboard', adminDashboardHandler);
router.get(
  '/offices',
  validate({ query: listAdminOfficesQuerySchema }),
  adminListOfficesHandler
);
router.get(
  '/offices/:id',
  validate({ params: adminIdParamSchema }),
  adminGetOfficeDetailsHandler
);
router.patch(
  '/offices/:id/status',
  validate({ params: adminIdParamSchema, body: updateOfficeSuspensionSchema }),
  adminUpdateOfficeStatusHandler
);
router.patch(
  '/offices/:id/subscription',
  validate({
    params: adminIdParamSchema,
    body: updateOfficeSubscriptionAdminSchema,
  }),
  adminUpdateOfficeSubscriptionHandler
);
router.get('/plans', adminListPlansHandler);
router.patch(
  '/plans/:id',
  validate({ params: adminIdParamSchema, body: updatePlanAdminSchema }),
  adminUpdatePlanHandler
);
router.get(
  '/audit-logs',
  validate({ query: listAdminAuditLogsQuerySchema }),
  adminAuditLogsHandler
);

export default router;
