import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { enableAllFeaturesForLegacyTest } from '../helpers/featureFlags';
import { createInMemoryPrisma } from '../helpers/inMemoryPrisma';

const mockPrisma = createInMemoryPrisma();

vi.mock('../../src/config/prisma', () => ({
  prisma: mockPrisma,
  checkDatabaseHealth: async () => true,
  disconnectDatabase: async () => {},
}));

let createApp: typeof import('../../src/app').createApp;
let computeWebhookSignature: typeof import('../../src/billing/billingProvider').computeWebhookSignature;
let hashPassword: typeof import('../../src/utils/password').hashPassword;

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  enableAllFeaturesForLegacyTest();
  process.env.DATABASE_URL = 'mysql://test:test@localhost:4000/accountpro';
  process.env.JWT_ACCESS_SECRET =
    'test-access-secret-must-be-at-least-32-characters-long';
  process.env.JWT_REFRESH_SECRET =
    'test-refresh-secret-must-be-at-least-32-characters-long';
  process.env.PLATFORM_ADMIN_JWT_SECRET =
    'test-platform-admin-secret-at-least-32-chars-long';
  process.env.BILLING_WEBHOOK_SECRET = 'test-webhook-secret-32-characters-min';
  process.env.BCRYPT_ROUNDS = '4';

  const appMod = await import('../../src/app');
  createApp = appMod.createApp;
  const billingMod = await import('../../src/billing/billingProvider');
  computeWebhookSignature = billingMod.computeWebhookSignature;
  const pwdMod = await import('../../src/utils/password');
  hashPassword = pwdMod.hashPassword;
});

beforeEach(() => {
  mockPrisma._reset();
});

async function seedPlatformAdmin(email = 'superadmin@platform.test') {
  return mockPrisma.platformAdmin.create({
    data: {
      fullName: 'Root Platform Admin',
      email,
      passwordHash: await hashPassword('SuperAdminPass123!'),
      isActive: true,
    },
  });
}

async function registerSampleOffice(
  app: ReturnType<typeof createApp>,
  slug: string,
  planCode?: 'FREE' | 'STARTER' | 'PROFESSIONAL' | 'BUSINESS'
) {
  return request(app)
    .post('/api/v1/auth/register-office')
    .send({
      officeName: `${slug} Chartered Accountants`,
      officeEmail: `office-${slug}@firm.test`,
      officePhone: '9876543210',
      officeAddress: 'Mumbai, MH',
      ownerName: `${slug} Owner`,
      ownerEmail: `owner-${slug}@firm.test`,
      password: 'Password123!',
      ...(planCode ? { planCode } : {}),
    });
}

describe('AccountPro Phase 9 Integration - SaaS Subscriptions, Onboarding, Billing & Super Admin', () => {
  it('initializes default trial subscription on registration, prevents concurrent duplicates, and tracks onboarding', async () => {
    const app = createApp();

    const publicPlans = await request(app).get('/api/v1/billing/plans');
    expect(publicPlans.status).toBe(200);
    expect(publicPlans.body.data.plans.map((p: any) => p.code)).toEqual([
      'FREE',
      'STARTER',
      'PROFESSIONAL',
      'BUSINESS',
    ]);

    const [res1, res2] = await Promise.all([
      registerSampleOffice(app, 'alpha'),
      registerSampleOffice(app, 'alpha'),
    ]);
    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const regSuccess = res1.status === 201 ? res1 : res2;
    const ownerToken = regSuccess.body.data.tokens.accessToken as string;

    const subRes = await request(app)
      .get('/api/v1/billing/subscription')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(subRes.status).toBe(200);
    expect(subRes.body.data.subscription.status).toBe('TRIAL');
    expect(subRes.body.data.plan.code).toBe('PROFESSIONAL');

    const onb1 = await request(app)
      .get('/api/v1/office/onboarding')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(onb1.status).toBe(200);
    expect(onb1.body.data.onboarding.completionPercent).toBe(60);

    const patchOffice = await request(app)
      .patch('/api/v1/office/me')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Alpha & Co Chartered Accountants', phone: '9898989898' });
    expect(patchOffice.status).toBe(200);
    expect(patchOffice.body.data.office.name).toBe('Alpha & Co Chartered Accountants');
  });

  it('enforces FREE plan client/staff/report/CSV limits cleanly while keeping core views accessible', async () => {
    const app = createApp();
    const reg = await registerSampleOffice(app, 'freefirm', 'FREE');
    expect(reg.status).toBe(201);
    const ownerToken = reg.body.data.tokens.accessToken as string;

    const subRes = await request(app)
      .get('/api/v1/billing/subscription')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(subRes.body.data.plan.code).toBe('FREE');
    expect(subRes.body.data.plan.limits.maxClients).toBe(5);
    expect(subRes.body.data.plan.limits.maxStaff).toBe(2);

    // Create 5 allowed clients, 6th should fail with 403 PLAN_LIMIT_REACHED
    for (let i = 1; i <= 5; i += 1) {
      const c = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: `Client ${i}`, mobile: `987654321${i}`, clientType: 'INDIVIDUAL' });
      expect(c.status).toBe(201);
    }
    const c6 = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Client 6', mobile: '9876543299', clientType: 'INDIVIDUAL' });
    expect(c6.status).toBe(403);
    expect(c6.body.error.code).toBe('PLAN_LIMIT_REACHED');

    // Create 2 allowed staff, 3rd should fail with 403 PLAN_LIMIT_REACHED
    for (let s = 1; s <= 2; s += 1) {
      const st = await request(app)
        .post('/api/v1/staff')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          fullName: `Staff ${s}`,
          email: `staff-${s}@firm.test`,
          password: 'Password123!',
          employeeCode: `STF-00${s}`,
        });
      expect(st.status).toBe(201);
    }
    const st3 = await request(app)
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fullName: 'Staff 3',
        email: 'staff-3@firm.test',
        password: 'Password123!',
        employeeCode: 'STF-003',
      });
    expect(st3.status).toBe(403);
    expect(st3.body.error.code).toBe('PLAN_LIMIT_REACHED');

    // Basic reports allowed; advanced reports & CSV export gated on FREE
    const basicReport = await request(app)
      .get('/api/v1/reports/clients')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(basicReport.status).toBe(200);

    const advReport = await request(app)
      .get('/api/v1/reports/gst')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(advReport.status).toBe(403);
    expect(advReport.body.error.code).toBe('PLAN_FEATURE_LOCKED');

    const csvReport = await request(app)
      .get('/api/v1/reports/clients?format=csv')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(csvReport.status).toBe(403);
    expect(csvReport.body.error.code).toBe('PLAN_FEATURE_LOCKED');
  });

  it('handles checkout idempotency, HMAC webhook verification, duplicate webhook replay, and expiry restrictions', async () => {
    const app = createApp();
    const reg = await registerSampleOffice(app, 'billingfirm');
    expect(reg.status).toBe(201);
    const ownerToken = reg.body.data.tokens.accessToken as string;

    const c1 = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Beta Client', mobile: '9876543200', clientType: 'BUSINESS' });
    expect(c1.status).toBe(201);

    // Idempotent checkout with identical idempotencyKey
    const checkoutPayload = {
      planCode: 'STARTER',
      billingCycle: 'MONTHLY',
      idempotencyKey: 'chk_order_alpha_001',
    };
    const chk1 = await request(app)
      .post('/api/v1/billing/checkout')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(checkoutPayload);
    expect(chk1.status).toBe(201);
    const chk2 = await request(app)
      .post('/api/v1/billing/checkout')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(checkoutPayload);
    expect(chk2.status).toBe(201);
    expect(chk2.body.data.payment.id).toBe(chk1.body.data.payment.id);
    expect(chk2.body.data.payment.providerOrderId).toBe(
      chk1.body.data.payment.providerOrderId
    );

    const webhookBody = {
      eventId: 'evt_dev_001',
      eventType: 'payment.succeeded',
      providerOrderId: chk1.body.data.payment.providerOrderId,
      providerPaymentId: 'MOCK_PAY_001',
    };

    // Invalid webhook signature -> 401
    const badSig = await request(app)
      .post('/api/v1/billing/webhooks/dev_mock')
      .set('x-billing-signature', 'invalid-sig')
      .send(webhookBody);
    expect(badSig.status).toBe(401);

    // Valid signature -> processes payment & activates subscription
    const rawJson = JSON.stringify(webhookBody);
    const validSig = computeWebhookSignature(rawJson, process.env.BILLING_WEBHOOK_SECRET!);
    const okHook = await request(app)
      .post('/api/v1/billing/webhooks/dev_mock')
      .set('Content-Type', 'application/json')
      .set('x-billing-signature', validSig)
      .send(rawJson);
    expect(okHook.status).toBe(200);
    expect(okHook.body.data.duplicate).toBe(false);
    expect(okHook.body.data.processed).toBe(true);

    // Duplicate replay -> idempotent no-op
    const replayHook = await request(app)
      .post('/api/v1/billing/webhooks/dev_mock')
      .set('Content-Type', 'application/json')
      .set('x-billing-signature', validSig)
      .send(rawJson);
    expect(replayHook.status).toBe(200);
    expect(replayHook.body.data.duplicate).toBe(true);

    const subAfter = await request(app)
      .get('/api/v1/billing/subscription')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(subAfter.body.data.subscription.status).toBe('ACTIVE');
    expect(subAfter.body.data.subscription.renewalCount).toBe(1);
    expect(subAfter.body.data.plan.code).toBe('STARTER');

    // Cancel subscription -> restricts new writes (402) while preserving read access and CSV exports
    const cancelRes = await request(app)
      .post('/api/v1/billing/cancel')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reason: 'Closing seasonal billing' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.subscription.status).toBe('CANCELLED');

    const blockedWrite = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Should Be Blocked', mobile: '9876543288', clientType: 'INDIVIDUAL' });
    expect(blockedWrite.status).toBe(402);
    expect(blockedWrite.body.error.code).toBe('SUBSCRIPTION_RESTRICTED');

    const readClients = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(readClients.status).toBe(200);
    expect(readClients.body.data.clients).toHaveLength(1);

    const exportCsv = await request(app)
      .get('/api/v1/reports/clients?format=csv')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(exportCsv.status).toBe(200);
    expect(exportCsv.headers['content-type']).toContain('text/csv');
  });

  it('enforces Platform SUPER_ADMIN auth separation, office suspension isolation, and platform audit logs', async () => {
    const app = createApp();
    await seedPlatformAdmin('root@accountpro.test');

    const regA = await registerSampleOffice(app, 'tenantA');
    const regB = await registerSampleOffice(app, 'tenantB');
    expect(regA.status).toBe(201);
    expect(regB.status).toBe(201);

    const officeAId = regA.body.data.office.id as string;
    const ownerAToken = regA.body.data.tokens.accessToken as string;
    const ownerARefresh = regA.body.data.tokens.refreshToken as string;
    const ownerBToken = regB.body.data.tokens.accessToken as string;

    // 1. Unauthenticated /admin/* -> 401
    const unauthAdmin = await request(app).get('/api/v1/admin/dashboard');
    expect(unauthAdmin.status).toBe(401);

    // 2. Tenant OWNER token rejected on /admin/*
    const tenantOnAdmin = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(tenantOnAdmin.status).toBe(401);

    // 3. Login as Platform SUPER_ADMIN
    const adminLogin = await request(app)
      .post('/api/v1/admin/auth/login')
      .send({ email: 'root@accountpro.test', password: 'SuperAdminPass123!' });
    expect(adminLogin.status).toBe(200);
    const adminToken = adminLogin.body.data.tokens.accessToken as string;
    const adminRefresh = adminLogin.body.data.tokens.refreshToken as string;

    // 4. Platform SUPER_ADMIN token cannot hit tenant endpoints (private files/payments)
    const adminOnClients = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminOnClients.status).toBe(401);
    const adminOnDocs = await request(app)
      .get('/api/v1/documents')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminOnDocs.status).toBe(401);

    // 5. Refresh rotation & reuse detection on admin tokens
    const adminRefreshRes = await request(app)
      .post('/api/v1/admin/auth/refresh')
      .send({ refreshToken: adminRefresh });
    expect(adminRefreshRes.status).toBe(200);
    const newAdminToken = adminRefreshRes.body.data.tokens.accessToken as string;
    const reuseRes = await request(app)
      .post('/api/v1/admin/auth/refresh')
      .send({ refreshToken: adminRefresh });
    expect(reuseRes.status).toBe(401);

    // Re-login after token family revocation
    const adminLogin2 = await request(app)
      .post('/api/v1/admin/auth/login')
      .send({ email: 'root@accountpro.test', password: 'SuperAdminPass123!' });
    expect(adminLogin2.status).toBe(200);
    const freshAdminToken = adminLogin2.body.data.tokens.accessToken as string;
    expect(newAdminToken).toBeTruthy();

    // 6. Platform dashboard, office details, subscription override & office suspension
    const dash = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${freshAdminToken}`);
    expect(dash.status).toBe(200);
    expect(dash.body.data.summary.totalRegisteredOffices).toBe(2);
    expect(dash.body.data.summary.trialOffices).toBe(2);

    const suspendRes = await request(app)
      .patch(`/api/v1/admin/offices/${officeAId}/status`)
      .set('Authorization', `Bearer ${freshAdminToken}`)
      .send({ isSuspended: true, reason: 'Compliance hold review' });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.office.isSuspended).toBe(true);

    // Suspended Office A blocked from API, refresh, and login
    const suspendedApi = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(suspendedApi.status).toBe(401);
    expect(suspendedApi.body.error.code).toBe('OFFICE_SUSPENDED');

    const suspendedRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: ownerARefresh });
    expect(suspendedRefresh.status).toBe(401);

    const suspendedLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner-tenantA@firm.test'.toLowerCase(), password: 'Password123!' });
    expect(suspendedLogin.status).toBe(401);
    expect(suspendedLogin.body.error.code).toBe('OFFICE_SUSPENDED');

    // Office B remains completely unaffected
    const healthyOfficeB = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${ownerBToken}`);
    expect(healthyOfficeB.status).toBe(200);

    // Platform audit logs recorded admin actions
    const logs = await request(app)
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${freshAdminToken}`);
    expect(logs.status).toBe(200);
    const actions = logs.body.data.auditLogs.map((l: any) => l.action);
    expect(actions).toContain('ADMIN_OFFICE_SUSPENDED');
  });
});
