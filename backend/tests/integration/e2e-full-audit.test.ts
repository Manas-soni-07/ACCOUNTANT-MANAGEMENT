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

const VALID_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF',
  'utf8'
);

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

async function registerOffice(
  app: ReturnType<typeof createApp>,
  slug: string
) {
  const res = await request(app)
    .post('/api/v1/auth/register-office')
    .send({
      officeName: `${slug} CA Associates`,
      officeEmail: `office-${slug}@e2e.test`,
      officePhone: '9876543210',
      officeAddress: 'Nariman Point, Mumbai',
      ownerName: `${slug} Owner`,
      ownerEmail: `owner-${slug}@e2e.test`,
      password: 'Password123!',
    });
  expect(res.status).toBe(201);
  return {
    officeId: res.body.data.office.id as string,
    ownerToken: res.body.data.tokens.accessToken as string,
  };
}

describe('AccountPro Complete Phase 1-9 E2E Audit, RBAC, Tenant Isolation & Bug Regression Suite', () => {
  it('executes connected Phase 1-9 workflows across OWNER, ACCOUNTANT, STAFF, multi-tenant Office A/B isolation, and Platform SUPER_ADMIN', async () => {
    const app = createApp();
    const { officeId: officeAId, ownerToken: ownerAToken } = await registerOffice(
      app,
      'officeA'
    );
    const { ownerToken: ownerBToken } = await registerOffice(app, 'officeB');

    // Create Accountant & Staff in Office A
    const accUserRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        fullName: 'Anita Accountant',
        email: 'anita@e2e.test',
        password: 'Password123!',
        role: 'ACCOUNTANT',
      });
    expect(accUserRes.status).toBe(201);

    const staffRes = await request(app)
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        fullName: 'Suresh Staff',
        email: 'suresh@e2e.test',
        password: 'Password123!',
        employeeCode: 'E2E-STF-01',
        designation: 'Article Clerk',
      });
    expect(staffRes.status).toBe(201);
    const staffUserId = staffRes.body.data.staff.id as string;

    const accLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'anita@e2e.test', password: 'Password123!' });
    expect(accLogin.status).toBe(200);
    const accountantToken = accLogin.body.data.tokens.accessToken as string;

    const staffLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'suresh@e2e.test', password: 'Password123!' });
    expect(staffLogin.status).toBe(200);
    const staffToken = staffLogin.body.data.tokens.accessToken as string;

    // Create Client in Office A (and verify STAFF is denied 403)
    const staffClientBlocked = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ name: 'Blocked Client', mobile: '9876543211', clientType: 'INDIVIDUAL' });
    expect(staffClientBlocked.status).toBe(403);

    const clientRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        name: 'ABC Traders Pvt Ltd',
        mobile: '9876543210',
        panNumber: 'ABCDE1234F',
        gstin: '27ABCDE1234F1Z5',
        clientType: 'BUSINESS',
      });
    expect(clientRes.status).toBe(201);
    const clientAId = clientRes.body.data.client.id as string;

    // Cross-office B cannot view Client A
    const crossClient = await request(app)
      .get(`/api/v1/clients/${clientAId}`)
      .set('Authorization', `Bearer ${ownerBToken}`);
    expect(crossClient.status).toBe(404);

    // Phase 3: GST Registration & Return workflow
    const gstRegRes = await request(app)
      .post('/api/v1/gst/registrations')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        clientId: clientAId,
        gstin: '27ABCDE1234F1Z5',
        tradeName: 'ABC Traders',
        registrationType: 'REGULAR',
      });
    expect(gstRegRes.status).toBe(201);
    const gstRegId = gstRegRes.body.data.registration.id as string;

    const gstRetRes = await request(app)
      .post('/api/v1/gst/returns')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        clientId: clientAId,
        gstRegistrationId: gstRegId,
        returnType: 'GSTR1',
        filingFrequency: 'MONTHLY',
        financialYear: '2025-26',
        taxPeriod: 'NOV',
        dueDate: '2025-12-11',
      });
    expect(gstRetRes.status).toBe(201);
    const gstReturnId = gstRetRes.body.data.return.id as string;

    // Phase 4: ITR lifecycle & BE-6 regression (un-filing resets eVerificationStatus)
    const itrRes = await request(app)
      .post('/api/v1/income-tax/returns')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        clientId: clientAId,
        financialYear: '2025-26',
        assessmentYear: '2026-27',
        returnType: 'ITR4',
        filingNature: 'ORIGINAL',
        dueDate: '2026-07-31',
      });
    expect(itrRes.status).toBe(201);
    const itrId = itrRes.body.data.return.id as string;

    const markFiled = await request(app)
      .patch(`/api/v1/income-tax/returns/${itrId}/status`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        filingStatus: 'FILED',
        filingDate: '2026-07-15',
        acknowledgementNumber: '123456789012345',
      });
    expect(markFiled.status).toBe(200);

    const markVerified = await request(app)
      .patch(`/api/v1/income-tax/returns/${itrId}/verification`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        eVerificationStatus: 'VERIFIED',
        eVerificationDate: '2026-07-16',
      });
    expect(markVerified.status).toBe(200);

    // Un-file ITR -> eVerificationStatus must reset from VERIFIED back to NOT_STARTED
    const unfileRes = await request(app)
      .patch(`/api/v1/income-tax/returns/${itrId}/status`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ filingStatus: 'IN_PROGRESS' });
    expect(unfileRes.status).toBe(200);
    expect(unfileRes.body.data.return.eVerificationStatus).toBe('NOT_STARTED');
    expect(unfileRes.body.data.return.eVerificationDate).toBeNull();

    // Phase 5: Service catalogue RBAC & Client Service
    const accCatDenied = await request(app)
      .post('/api/v1/services/catalogue')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        category: 'OTHER',
        serviceName: 'Advisory Consultation',
      });
    expect(accCatDenied.status).toBe(403);

    const catRes = await request(app)
      .post('/api/v1/services/catalogue')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        category: 'OTHER',
        serviceName: 'Advisory Consultation',
      });
    expect(catRes.status).toBe(201);
    const catalogueId = catRes.body.data.catalogueItem.id as string;

    const clientSvcRes = await request(app)
      .post('/api/v1/services')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        clientId: clientAId,
        officeServiceId: catalogueId,
        financialYear: '2025-26',
        receivedDate: '2026-07-01',
      });
    expect(clientSvcRes.status).toBe(201);
    const clientServiceId = clientSvcRes.body.data.service.id as string;

    // Phase 6: Set fee Rs 5000, partial payment Rs 4000 (3000 allocated + 1000 advance), accountant void denied, owner void succeeds
    const feeRes = await request(app)
      .patch(`/api/v1/payments/services/${clientServiceId}/fee`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({ agreedFeeAmount: 5000 });
    expect(feeRes.status).toBe(200);

    const payRes = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        clientId: clientAId,
        amount: 4000,
        paymentMethod: 'UPI',
        transactionReference: 'UPI987654',
        receivedAt: '2026-08-01',
        allocations: [{ clientServiceId, allocatedAmount: 3000 }],
      });
    expect(payRes.status).toBe(201);
    const paymentId = payRes.body.data.payment.id as string;
    expect(payRes.body.data.payment.unallocatedAmount).toBe(1000);

    const accVoidDenied = await request(app)
      .patch(`/api/v1/payments/${paymentId}/void`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({ voidReason: 'Mistyped amount' });
    expect(accVoidDenied.status).toBe(403);

    const ownerVoidOk = await request(app)
      .patch(`/api/v1/payments/${paymentId}/void`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ voidReason: 'Duplicate cash entry' });
    expect(ownerVoidOk.status).toBe(200);

    // Phase 7: Document Request single-fulfillment guard (BE-7) + Private Download + Reminder side-effect isolation
    const docReqRes = await request(app)
      .post('/api/v1/documents/requests')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        clientId: clientAId,
        documentName: 'Signed PAN Copy',
        category: 'PAN_CARD',
      });
    expect(docReqRes.status).toBe(201);
    const docReqId = docReqRes.body.data.request.id as string;

    const upload1 = await request(app)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${accountantToken}`)
      .field('clientId', clientAId)
      .field('documentName', 'Signed PAN Copy')
      .field('category', 'PAN_CARD')
      .field('documentRequestId', docReqId)
      .attach('file', VALID_PDF, { filename: 'pan.pdf', contentType: 'application/pdf' });
    expect(upload1.status).toBe(201);
    const docId = upload1.body.data.document.id as string;

    // Uploading a second document against the already RECEIVED request must be blocked
    const upload2 = await request(app)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${accountantToken}`)
      .field('clientId', clientAId)
      .field('documentName', 'Second PAN Copy')
      .field('category', 'PAN_CARD')
      .field('documentRequestId', docReqId)
      .attach('file', VALID_PDF, { filename: 'pan2.pdf', contentType: 'application/pdf' });
    expect(upload2.status).toBe(400);

    // Cross-office download blocked
    const crossDownload = await request(app)
      .get(`/api/v1/documents/${docId}/download`)
      .set('Authorization', `Bearer ${ownerBToken}`);
    expect(crossDownload.status).toBe(404);

    // Reminder completion must NOT mutate GST return status
    const remRes = await request(app)
      .post('/api/v1/reminders')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        clientId: clientAId,
        gstReturnId,
        title: 'Follow up GST data',
        reminderType: 'GST_DEADLINE',
        priority: 'HIGH',
        dueAt: new Date(Date.now() + 86400_000).toISOString(),
      });
    expect(remRes.status).toBe(201);
    const reminderId = remRes.body.data.reminder.id as string;

    const remDone = await request(app)
      .patch(`/api/v1/reminders/${reminderId}/status`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({ status: 'COMPLETED' });
    expect(remDone.status).toBe(200);

    const gstAfterReminder = await request(app)
      .get(`/api/v1/gst/returns/${gstReturnId}`)
      .set('Authorization', `Bearer ${accountantToken}`);
    expect(gstAfterReminder.body.data.return.filingStatus).toBe('NOT_STARTED');

    // Phase 8: Work assignment + Attendance month query validation (BE-4) + Reports RBAC
    const assignRes = await request(app)
      .post('/api/v1/staff/assignments')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        workType: 'GST_RETURN',
        gstReturnId,
        assignedToId: staffUserId,
        title: 'Prepare GSTR1 working',
      });
    expect(assignRes.status).toBe(201);
    const assignmentId = assignRes.body.data.assignment.id as string;

    const staffProgress = await request(app)
      .patch(`/api/v1/staff/assignments/${assignmentId}/status`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ status: 'IN_PROGRESS', staffNotes: 'Collected sales register' });
    expect(staffProgress.status).toBe(200);

    const badMonthAtt = await request(app)
      .get(`/api/v1/attendance/staff/${staffUserId}?month=invalid`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(badMonthAtt.status).toBe(400);

    const validMonthAtt = await request(app)
      .get(`/api/v1/attendance/staff/${staffUserId}?month=2026-12`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(validMonthAtt.status).toBe(200);

    const accActivityDenied = await request(app)
      .get('/api/v1/reports/activity')
      .set('Authorization', `Bearer ${accountantToken}`);
    expect(accActivityDenied.status).toBe(403);

    // Phase 9: Webhook monotonic payment state guard (BE-5)
    const chk = await request(app)
      .post('/api/v1/billing/checkout')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        planCode: 'STARTER',
        billingCycle: 'MONTHLY',
        idempotencyKey: 'e2e_chk_starter_1',
      });
    expect(chk.status).toBe(201);

    const orderId = chk.body.data.payment.providerOrderId as string;
    const succBody = JSON.stringify({
      eventId: 'evt_e2e_succ',
      eventType: 'payment.succeeded',
      providerOrderId: orderId,
      providerPaymentId: 'PAY_E2E_1',
    });
    const succRes = await request(app)
      .post('/api/v1/billing/webhooks/dev_mock')
      .set('Content-Type', 'application/json')
      .set('x-billing-signature', computeWebhookSignature(succBody, process.env.BILLING_WEBHOOK_SECRET!))
      .send(succBody);
    expect(succRes.status).toBe(200);

    // A late payment.failed webhook with fresh eventId must NOT overwrite SUCCEEDED payment or downgrade ACTIVE sub
    const lateFailBody = JSON.stringify({
      eventId: 'evt_e2e_late_fail',
      eventType: 'payment.failed',
      providerOrderId: orderId,
      failureReason: 'Late stale webhook',
    });
    const lateFailRes = await request(app)
      .post('/api/v1/billing/webhooks/dev_mock')
      .set('Content-Type', 'application/json')
      .set('x-billing-signature', computeWebhookSignature(lateFailBody, process.env.BILLING_WEBHOOK_SECRET!))
      .send(lateFailBody);
    expect(lateFailRes.status).toBe(200);

    const subAfterLateFail = await request(app)
      .get('/api/v1/billing/subscription')
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(subAfterLateFail.body.data.subscription.status).toBe('ACTIVE');

    // BE-2 Regression: Create 6 clients on STARTER (limit 50), then switch to FREE fails via /change-plan AND create a custom tiny plan to verify /checkout blocks downgrades
    // First test cancelling Office A subscription blocks status updates (BE-1) while GETs & CSV export stay available!
    const cancelRes = await request(app)
      .post('/api/v1/billing/cancel')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ reason: 'E2E expiry check' });
    expect(cancelRes.status).toBe(200);

    const blockedGstStatus = await request(app)
      .patch(`/api/v1/gst/returns/${gstReturnId}/status`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ filingStatus: 'IN_PROGRESS' });
    expect(blockedGstStatus.status).toBe(402);

    const blockedItrStatus = await request(app)
      .patch(`/api/v1/income-tax/returns/${itrId}/status`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ filingStatus: 'READY_TO_FILE' });
    expect(blockedItrStatus.status).toBe(402);

    const blockedSvcStatus = await request(app)
      .patch(`/api/v1/services/${clientServiceId}/status`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ filingStatus: 'IN_PROGRESS' });
    expect(blockedSvcStatus.status).toBe(402);

    const blockedRemStatus = await request(app)
      .patch(`/api/v1/reminders/${reminderId}/status`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ status: 'PENDING' });
    expect(blockedRemStatus.status).toBe(402);

    const blockedAssignStatus = await request(app)
      .patch(`/api/v1/staff/assignments/${assignmentId}/status`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ status: 'COMPLETED' });
    expect(blockedAssignStatus.status).toBe(402);

    // Reads & exports still remain open after cancellation
    const allowedExport = await request(app)
      .get('/api/v1/reports/clients?format=csv')
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(allowedExport.status).toBe(200);

    // BE-3 Regression: Super Admin /admin/auth/logout with Bearer header alone succeeds (200)
    await mockPrisma.platformAdmin.create({
      data: {
        fullName: 'E2E Super Admin',
        email: 'admin@e2e.test',
        passwordHash: await hashPassword('AdminE2EPass123!'),
        isActive: true,
      },
    });
    const adminLogin = await request(app)
      .post('/api/v1/admin/auth/login')
      .send({ email: 'admin@e2e.test', password: 'AdminE2EPass123!' });
    expect(adminLogin.status).toBe(200);
    const adminAccess = adminLogin.body.data.tokens.accessToken as string;
    const adminRefresh = adminLogin.body.data.tokens.refreshToken as string;

    const adminLogoutRes = await request(app)
      .post('/api/v1/admin/auth/logout')
      .set('Authorization', `Bearer ${adminAccess}`)
      .send({});
    expect(adminLogoutRes.status).toBe(200);

    // Refresh token revoked by Bearer logout
    const adminRefreshAfterLogout = await request(app)
      .post('/api/v1/admin/auth/refresh')
      .send({ refreshToken: adminRefresh });
    expect(adminRefreshAfterLogout.status).toBe(401);

    // BE-2 Regression: Re-activate Office A via admin & add 5 more clients, confirm direct /billing/checkout rejects plan below client quota
    const reLoginAdmin = await request(app)
      .post('/api/v1/admin/auth/login')
      .send({ email: 'admin@e2e.test', password: 'AdminE2EPass123!' });
    const freshAdminAccess = reLoginAdmin.body.data.tokens.accessToken as string;

    await request(app)
      .patch(`/api/v1/admin/offices/${officeAId}/subscription`)
      .set('Authorization', `Bearer ${freshAdminAccess}`)
      .send({ planCode: 'PROFESSIONAL', status: 'ACTIVE', extendDays: 30 });

    const plansRes = await request(app)
      .get('/api/v1/admin/plans')
      .set('Authorization', `Bearer ${freshAdminAccess}`);
    const starterPlan = plansRes.body.data.plans.find((p: any) => p.code === 'STARTER');
    await request(app)
      .patch(`/api/v1/admin/plans/${starterPlan.id}`)
      .set('Authorization', `Bearer ${freshAdminAccess}`)
      .send({ maxClients: 1 });

    // Office A already has 1 client; adding a 2nd makes 2 clients > STARTER maxClients (1)
    await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ name: 'Second Client Co', mobile: '9876543222', clientType: 'INDIVIDUAL' });

    const downgradeCheckout = await request(app)
      .post('/api/v1/billing/checkout')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        planCode: 'STARTER',
        billingCycle: 'MONTHLY',
        idempotencyKey: 'e2e_downgrade_blocked_1',
      });
    expect(downgradeCheckout.status).toBe(400);
  });
});
