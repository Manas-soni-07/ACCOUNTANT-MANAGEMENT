import { z } from 'zod';
import {
  BillingCycle,
  BillingProviderCode,
  SubscriptionPlanCode,
} from '../generated/prisma';

export const changePlanSchema = z
  .object({
    planCode: z.nativeEnum(SubscriptionPlanCode),
    billingCycle: z.nativeEnum(BillingCycle).default(BillingCycle.MONTHLY),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const createCheckoutSchema = z
  .object({
    planCode: z.nativeEnum(SubscriptionPlanCode),
    billingCycle: z.nativeEnum(BillingCycle).default(BillingCycle.MONTHLY),
    idempotencyKey: z.string().trim().min(8).max(120),
  })
  .strict();

export const confirmDevPaymentSchema = z
  .object({
    paymentId: z.string().trim().min(1).max(64),
    outcome: z.enum(['SUCCEEDED', 'FAILED']),
    failureReason: z.string().trim().max(300).optional(),
  })
  .strict();

export const cancelSubscriptionSchema = z
  .object({
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const billingWebhookParamSchema = z
  .object({
    provider: z.enum(['dev_mock', 'razorpay', 'DEV_MOCK', 'RAZORPAY']).transform(
      (v): BillingProviderCode =>
        v.toUpperCase() === 'RAZORPAY'
          ? BillingProviderCode.RAZORPAY
          : BillingProviderCode.DEV_MOCK
    ),
  })
  .strict();

export const billingWebhookBodySchema = z
  .object({
    eventId: z.string().trim().min(2).max(120),
    eventType: z.enum([
      'payment.succeeded',
      'subscription.renewed',
      'payment.failed',
      'payment.refunded',
    ]),
    providerOrderId: z.string().trim().min(2).max(120),
    providerPaymentId: z.string().trim().max(120).optional(),
    failureReason: z.string().trim().max(300).optional(),
  })
  .strict();
