import { Router } from 'express';
import { RoleCode } from '../generated/prisma';
import {
  billingWebhookHandler,
  cancelSubscriptionHandler,
  changePlanHandler,
  confirmDevPaymentHandler,
  createCheckoutHandler,
  getSubscriptionHandler,
  listBillingPaymentsHandler,
  listPlansHandler,
} from '../controllers/billing.controller';
import { authenticate, requireRole } from '../middleware/auth';
import { requireFeature } from '../middleware/requireFeature';
import { validate } from '../middleware/validate';
import {
  billingWebhookBodySchema,
  billingWebhookParamSchema,
  cancelSubscriptionSchema,
  changePlanSchema,
  confirmDevPaymentSchema,
  createCheckoutSchema,
} from '../validators/billing.validator';

const router = Router();

// All SaaS billing endpoints are disabled in private single-office mode unless FEATURE_SAAS_BILLING=true
router.use(requireFeature('saasBilling', 'Subscription billing'));

// Public configurable plan catalog (safe non-tenant pricing/limits)
router.get('/plans', listPlansHandler);

// Authenticated gateway webhook (protected by HMAC signature + idempotency, NOT JWT)
router.post(
  '/webhooks/:provider',
  validate({ params: billingWebhookParamSchema, body: billingWebhookBodySchema }),
  billingWebhookHandler
);

// Authenticated tenant billing endpoints
router.use(authenticate);

router.get(
  '/subscription',
  requireRole(RoleCode.OWNER, RoleCode.ACCOUNTANT),
  getSubscriptionHandler
);
router.get(
  '/payments',
  requireRole(RoleCode.OWNER),
  listBillingPaymentsHandler
);
router.post(
  '/change-plan',
  requireRole(RoleCode.OWNER),
  validate({ body: changePlanSchema }),
  changePlanHandler
);
router.post(
  '/checkout',
  requireRole(RoleCode.OWNER),
  validate({ body: createCheckoutSchema }),
  createCheckoutHandler
);
router.post(
  '/dev-confirm',
  requireRole(RoleCode.OWNER),
  validate({ body: confirmDevPaymentSchema }),
  confirmDevPaymentHandler
);
router.post(
  '/cancel',
  requireRole(RoleCode.OWNER),
  validate({ body: cancelSubscriptionSchema }),
  cancelSubscriptionHandler
);

export default router;
