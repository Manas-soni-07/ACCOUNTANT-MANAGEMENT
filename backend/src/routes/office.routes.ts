import { Router } from 'express';
import { z } from 'zod';
import { RoleCode } from '../generated/prisma';
import {
  getOnboardingStatusHandler,
  getOwnOfficeHandler,
  updateOwnOfficeProfileHandler,
} from '../controllers/office.controller';
import { authenticate, requireRole } from '../middleware/auth';
import { requireFeature } from '../middleware/requireFeature';
import { validate } from '../middleware/validate';

const updateOfficeProfileSchema = z
  .object({
    name: z.string().trim().min(2).max(150).optional(),
    phone: z.union([z.string().trim().min(6).max(30), z.null()]).optional(),
    address: z.union([z.string().trim().max(500), z.null()]).optional(),
  })
  .strict();

const router = Router();

router.use(authenticate);

// Derives officeId strictly from authenticated user context
router.get('/me', getOwnOfficeHandler);
router.patch(
  '/me',
  requireRole(RoleCode.OWNER),
  validate({ body: updateOfficeProfileSchema }),
  updateOwnOfficeProfileHandler
);
router.get(
  '/onboarding',
  requireFeature('saasBilling', 'SaaS onboarding'),
  getOnboardingStatusHandler
);

export default router;
