import { Request, Response } from 'express';
import { BillingProviderCode } from '../generated/prisma';
import * as subscriptionService from '../services/subscription.service';
import { UnauthorizedError } from '../utils/errors';
import { getRequestMeta } from '../utils/requestMeta';

export async function listPlansHandler(
  _req: Request,
  res: Response
): Promise<void> {
  const plans = await subscriptionService.listActiveSubscriptionPlans();
  res.status(200).json({
    success: true,
    data: { plans },
  });
}

export async function getSubscriptionHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const data = await subscriptionService.getOfficeSubscriptionSummary(req.auth);
  res.status(200).json({
    success: true,
    data,
  });
}

export async function listBillingPaymentsHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const payments = await subscriptionService.listOfficeBillingPayments(req.auth);
  res.status(200).json({
    success: true,
    data: { payments },
  });
}

export async function changePlanHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const result = await subscriptionService.changeOfficePlan(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function createCheckoutHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const result = await subscriptionService.createBillingCheckout(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(201).json({
    success: true,
    data: result,
  });
}

export async function confirmDevPaymentHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const result = await subscriptionService.confirmDevMockPayment(
    req.auth,
    req.body,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function cancelSubscriptionHandler(
  req: Request,
  res: Response
): Promise<void> {
  if (!req.auth) throw new UnauthorizedError('Authentication required');
  const subscription = await subscriptionService.cancelOfficeSubscription(
    req.auth,
    req.body?.reason,
    getRequestMeta(req)
  );
  res.status(200).json({
    success: true,
    data: { subscription },
  });
}

export async function billingWebhookHandler(
  req: Request,
  res: Response
): Promise<void> {
  const providerRaw = String(req.params.provider ?? 'dev_mock').toUpperCase();
  const provider =
    providerRaw === 'RAZORPAY'
      ? BillingProviderCode.RAZORPAY
      : BillingProviderCode.DEV_MOCK;

  const signatureHeader =
    typeof req.headers['x-billing-signature'] === 'string'
      ? req.headers['x-billing-signature']
      : typeof req.headers['x-razorpay-signature'] === 'string'
        ? req.headers['x-razorpay-signature']
        : undefined;

  const rawBody = req.rawBody ?? JSON.stringify(req.body ?? {});

  const result = await subscriptionService.processBillingWebhook({
    provider,
    rawBody,
    signatureHeader,
    body: req.body,
  });

  res.status(200).json({
    success: true,
    data: result,
  });
}
