import crypto from 'crypto';
import { BillingCycle, BillingProviderCode } from '../generated/prisma';
import { env } from '../config/env';
import { isFeatureEnabled } from '../config/features';
import { BadRequestError, ForbiddenError } from '../utils/errors';

export interface CheckoutOrderInput {
  officeId: string;
  planCode: string;
  billingCycle: BillingCycle;
  amountInr: string;
  idempotencyKey: string;
}

export interface CheckoutOrderResult {
  provider: BillingProviderCode;
  providerOrderId: string;
  checkoutMode: 'DEV_MOCK' | 'GATEWAY_READY';
  instructions: string;
}

export interface BillingPaymentProvider {
  readonly code: BillingProviderCode;
  createCheckoutOrder(input: CheckoutOrderInput): Promise<CheckoutOrderResult>;
  verifyWebhookSignature(rawPayload: string, signatureHeader: string | undefined): boolean;
}

function timingSafeHexEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a.trim().toLowerCase(), 'utf8');
  const bufB = Buffer.from(b.trim().toLowerCase(), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export class DevMockBillingProvider implements BillingPaymentProvider {
  public readonly code = BillingProviderCode.DEV_MOCK;

  async createCheckoutOrder(input: CheckoutOrderInput): Promise<CheckoutOrderResult> {
    if (
      !isFeatureEnabled('saasBilling') ||
      env.BILLING_PROVIDER !== 'dev_mock' ||
      env.NODE_ENV === 'production'
    ) {
      throw new ForbiddenError(
        'Development mock billing is disabled.',
        'FEATURE_DISABLED'
      );
    }

    const suffix = crypto.randomBytes(5).toString('hex').toUpperCase();
    return {
      provider: BillingProviderCode.DEV_MOCK,
      providerOrderId: `MOCK_ORD_${input.planCode}_${suffix}`,
      checkoutMode: 'DEV_MOCK',
      instructions:
        'Safe development/test billing mode. Trigger webhook or dev confirmation endpoint to simulate payment completion.',
    };
  }

  verifyWebhookSignature(rawPayload: string, signatureHeader: string | undefined): boolean {
    if (!signatureHeader || !rawPayload) {
      return false;
    }
    const expected = crypto
      .createHmac('sha256', env.BILLING_WEBHOOK_SECRET)
      .update(rawPayload)
      .digest('hex');
    return timingSafeHexEquals(signatureHeader, expected);
  }
}

export class RazorpayScaffoldProvider implements BillingPaymentProvider {
  public readonly code = BillingProviderCode.RAZORPAY;

  async createCheckoutOrder(input: CheckoutOrderInput): Promise<CheckoutOrderResult> {
    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
      throw new BadRequestError(
        'Live Razorpay payment gateway is not configured. Supply valid RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET credentials.'
      );
    }

    // Gateway order creation integration point (no card/CVV stored on AccountPro)
    const suffix = crypto.randomBytes(5).toString('hex').toUpperCase();
    return {
      provider: BillingProviderCode.RAZORPAY,
      providerOrderId: `rzp_ord_${input.idempotencyKey.slice(0, 8)}_${suffix}`,
      checkoutMode: 'GATEWAY_READY',
      instructions: 'Complete checkout using Razorpay order token.',
    };
  }

  verifyWebhookSignature(rawPayload: string, signatureHeader: string | undefined): boolean {
    const secret = env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret || !signatureHeader || !rawPayload) {
      return false;
    }
    const expected = crypto
      .createHmac('sha256', secret)
      .update(rawPayload)
      .digest('hex');
    return timingSafeHexEquals(signatureHeader, expected);
  }
}

export function getBillingProvider(
  requested?: BillingProviderCode
): BillingPaymentProvider {
  if (!isFeatureEnabled('saasBilling') || env.BILLING_PROVIDER === 'disabled') {
    throw new ForbiddenError(
      'Subscription billing is temporarily disabled in private office mode.',
      'FEATURE_DISABLED'
    );
  }

  const effective =
    requested ??
    (env.BILLING_PROVIDER === 'razorpay'
      ? BillingProviderCode.RAZORPAY
      : BillingProviderCode.DEV_MOCK);

  if (effective === BillingProviderCode.RAZORPAY) {
    return new RazorpayScaffoldProvider();
  }
  return new DevMockBillingProvider();
}

export function computeWebhookSignature(rawPayload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawPayload).digest('hex');
}
