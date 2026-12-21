import { beforeAll, describe, expect, it } from 'vitest';
import { SubscriptionPlanCode, SubscriptionStatus } from '../../src/generated/prisma';

describe('AccountPro Phase 9 Unit - SaaS Billing, Lifecycle & Token Isolation', () => {
  beforeAll(() => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = 'mysql://test:test@localhost:4000/accountpro';
    process.env.JWT_ACCESS_SECRET =
      'test-access-secret-must-be-at-least-32-characters-long';
    process.env.JWT_REFRESH_SECRET =
      'test-refresh-secret-must-be-at-least-32-characters-long';
    process.env.PLATFORM_ADMIN_JWT_SECRET =
      'test-platform-admin-secret-at-least-32-chars-long';
    process.env.BILLING_WEBHOOK_SECRET = 'test-webhook-secret-32-characters-min';
  });

  it('verifies dev-mock webhook signatures timing-safely and rejects Razorpay without credentials', async () => {
    const {
      DevMockBillingProvider,
      RazorpayScaffoldProvider,
      computeWebhookSignature,
    } = await import('../../src/billing/billingProvider');

    const dev = new DevMockBillingProvider();
    const rawPayload = JSON.stringify({ eventId: 'evt_1', eventType: 'payment.succeeded' });
    const sig = computeWebhookSignature(rawPayload, process.env.BILLING_WEBHOOK_SECRET!);

    expect(dev.verifyWebhookSignature(rawPayload, sig)).toBe(true);
    expect(dev.verifyWebhookSignature(rawPayload, 'deadbeef')).toBe(false);
    expect(dev.verifyWebhookSignature(`${rawPayload} `, sig)).toBe(false);
    expect(dev.verifyWebhookSignature(rawPayload, undefined)).toBe(false);

    const razorpay = new RazorpayScaffoldProvider();
    await expect(
      razorpay.createCheckoutOrder({
        officeId: 'off_1',
        planCode: 'STARTER',
        billingCycle: 'MONTHLY',
        amountInr: '999.00',
        idempotencyKey: 'idem_12345678',
      })
    ).rejects.toThrow(/credentials/i);
  });

  it('sanitizes BigInt plan limits cleanly without JSON serialization errors', async () => {
    const { sanitizePlan } = await import('../../src/services/subscription.service');

    const sanitized = sanitizePlan({
      id: 'plan_1',
      code: SubscriptionPlanCode.PROFESSIONAL,
      name: 'Professional',
      description: 'Multi-user tier',
      monthlyPriceInr: '2499.00',
      annualPriceInr: '24990.00',
      trialDays: 14,
      gracePeriodDays: 7,
      maxClients: 250,
      maxStaff: 20,
      maxStorageBytes: BigInt(2 * 1024 * 1024 * 1024),
      allowAdvancedReports: true,
      allowCsvExport: true,
      isActive: true,
      isDefaultTrial: true,
      sortOrder: 3,
    });

    expect(sanitized.limits.maxStorageBytes).toBe(2147483648);
    expect(sanitized.limits.maxStorageMb).toBe(2048);
    expect(sanitized.monthlyPriceInr).toBe(2499);
    expect(() => JSON.stringify(sanitized)).not.toThrow();
  });

  it('strictly isolates tenant JWTs from Platform SUPER_ADMIN JWTs', async () => {
    const { signAccessToken, verifyAccessToken } = await import('../../src/utils/tokens');
    const { signPlatformAdminAccessToken, verifyPlatformAdminAccessToken } = await import(
      '../../src/utils/platformTokens'
    );

    const tenantToken = signAccessToken({
      sub: 'user_1',
      officeId: 'office_1',
      role: 'OWNER',
    });
    const adminToken = signPlatformAdminAccessToken('admin_1');

    expect(verifyAccessToken(tenantToken).sub).toBe('user_1');
    expect(verifyPlatformAdminAccessToken(adminToken).sub).toBe('admin_1');
    expect(() => verifyPlatformAdminAccessToken(tenantToken)).toThrow();
    expect(() => verifyAccessToken(adminToken)).toThrow();
  });

  it('evaluates TRIAL -> PAST_DUE -> EXPIRED -> SUSPENDED lifecycle boundaries accurately', async () => {
    const { evaluateSubscriptionLifecycle } = await import(
      '../../src/services/subscription.service'
    );

    const now = Date.now();
    const basePlan = {
      gracePeriodDays: 7,
      code: SubscriptionPlanCode.STARTER,
      name: 'Starter',
    };
    const healthyOffice = { isActive: true, isSuspended: false, suspendedReason: null };

    const activeTrial = evaluateSubscriptionLifecycle({
      status: SubscriptionStatus.TRIAL,
      trialEndsAt: new Date(now + 5 * 86400_000),
      currentPeriodStart: new Date(now - 9 * 86400_000),
      currentPeriodEnd: new Date(now + 5 * 86400_000),
      graceEndsAt: null,
      office: healthyOffice,
      plan: basePlan,
    } as any);
    expect(activeTrial.effectiveStatus).toBe(SubscriptionStatus.TRIAL);
    expect(activeTrial.isRestricted).toBe(false);

    const inGrace = evaluateSubscriptionLifecycle({
      status: SubscriptionStatus.ACTIVE,
      trialEndsAt: null,
      currentPeriodEnd: new Date(now - 2 * 86400_000),
      graceEndsAt: new Date(now + 5 * 86400_000),
      office: healthyOffice,
      plan: basePlan,
    });
    expect(inGrace.effectiveStatus).toBe(SubscriptionStatus.PAST_DUE);
    expect(inGrace.inGracePeriod).toBe(true);
    expect(inGrace.isRestricted).toBe(false);

    const expired = evaluateSubscriptionLifecycle({
      status: SubscriptionStatus.ACTIVE,
      trialEndsAt: null,
      currentPeriodEnd: new Date(now - 10 * 86400_000),
      graceEndsAt: new Date(now - 3 * 86400_000),
      office: healthyOffice,
      plan: basePlan,
    });
    expect(expired.effectiveStatus).toBe(SubscriptionStatus.EXPIRED);
    expect(expired.isRestricted).toBe(true);

    const suspended = evaluateSubscriptionLifecycle({
      status: SubscriptionStatus.ACTIVE,
      trialEndsAt: null,
      currentPeriodEnd: new Date(now + 30 * 86400_000),
      graceEndsAt: null,
      office: { isActive: true, isSuspended: true, suspendedReason: 'Abuse hold' },
      plan: basePlan,
    });
    expect(suspended.effectiveStatus).toBe(SubscriptionStatus.SUSPENDED);
    expect(suspended.isSuspended).toBe(true);
    expect(suspended.isRestricted).toBe(true);
  });
});
