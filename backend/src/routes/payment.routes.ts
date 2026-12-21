import { Router } from 'express';
import { RoleCode } from '../generated/prisma';
import {
  createPaymentHandler,
  getClientPaymentHistoryHandler,
  getClientPaymentSummaryHandler,
  getOutstandingClientsHandler,
  getPaymentByIdHandler,
  getPaymentReceiptHandler,
  getPaymentStatsHandler,
  getRecentPaymentsHandler,
  listPaymentsHandler,
  updateClientServiceFeeHandler,
  voidPaymentHandler,
} from '../controllers/payment.controller';
import { authenticate, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import {
  clientPaymentHistoryQuerySchema,
  createPaymentSchema,
  listPaymentsQuerySchema,
  outstandingClientsQuerySchema,
  paymentClientIdParamSchema,
  paymentIdParamSchema,
  paymentServiceIdParamSchema,
  paymentStatsQuerySchema,
  recentPaymentsQuerySchema,
  updateServiceFeeSchema,
  voidPaymentSchema,
} from '../validators/payment.validator';

const router = Router();

// All Client Payments endpoints require authenticated OWNER or ACCOUNTANT (STAFF receives 403)
router.use(authenticate, requireRole(RoleCode.OWNER, RoleCode.ACCOUNTANT));

// Dashboard / summary / service fee routes BEFORE /:id
router.get(
  '/stats',
  validate({ query: paymentStatsQuerySchema }),
  getPaymentStatsHandler
);
router.get(
  '/outstanding',
  validate({ query: outstandingClientsQuerySchema }),
  getOutstandingClientsHandler
);
router.get(
  '/recent',
  validate({ query: recentPaymentsQuerySchema }),
  getRecentPaymentsHandler
);
router.get(
  '/clients/:clientId/summary',
  validate({ params: paymentClientIdParamSchema }),
  getClientPaymentSummaryHandler
);
router.get(
  '/clients/:clientId/history',
  validate({
    params: paymentClientIdParamSchema,
    query: clientPaymentHistoryQuerySchema,
  }),
  getClientPaymentHistoryHandler
);
router.patch(
  '/services/:serviceId/fee',
  validate({
    params: paymentServiceIdParamSchema,
    body: updateServiceFeeSchema,
  }),
  updateClientServiceFeeHandler
);

// Payment CRUD & Receipts
router.post(
  '/',
  validate({ body: createPaymentSchema }),
  createPaymentHandler
);
router.get(
  '/',
  validate({ query: listPaymentsQuerySchema }),
  listPaymentsHandler
);
router.get(
  '/:id',
  validate({ params: paymentIdParamSchema }),
  getPaymentByIdHandler
);
router.get(
  '/:id/receipt',
  validate({ params: paymentIdParamSchema }),
  getPaymentReceiptHandler
);

// Voiding a payment is strictly restricted to OWNER
router.patch(
  '/:id/void',
  requireRole(RoleCode.OWNER),
  validate({ params: paymentIdParamSchema, body: voidPaymentSchema }),
  voidPaymentHandler
);

export default router;
