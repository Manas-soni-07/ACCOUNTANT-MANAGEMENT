import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDateKeyInTimezone } from '../../src/utils/timezone';
import { enableAllFeaturesForLegacyTest } from '../helpers/featureFlags';
import { createInMemoryPrisma } from '../helpers/inMemoryPrisma';

const mockPrisma = createInMemoryPrisma();

vi.mock('../../src/config/prisma', () => ({
  prisma: mockPrisma,
  checkDatabaseHealth: async () => true,
  disconnectDatabase: async () => {},
}));

let createApp: typeof import('../../src/app').createApp;

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  enableAllFeaturesForLegacyTest();
  process.env.DATABASE_URL = 'mysql://test:test@localhost:4000/accountpro';
  process.env.JWT_ACCESS_SECRET =
    'test-access-secret-must-be-at-least-32-characters-long';
  process.env.JWT_REFRESH_SECRET =
    'test-refresh-secret-must-be-at-least-32-characters-long';
  process.env.BCRYPT_ROUNDS = '4';

  const mod = await import('../../src/app');
  createApp = mod.createApp;
});

beforeEach(() => {
  mockPrisma._reset();
});

async function setupOffice(app: ReturnType<typeof createApp>, slug: string) {
  const regRes = await request(app)
    .post('/api/v1/auth/register-office')
    .send({
      officeName: `${slug} Firm`,
      officeEmail: `office-${slug}@rep.test`,
      ownerName: `${slug} Owner`,
      ownerEmail: `owner-${slug}@rep.test`,
      password: 'StrongPass1',
    });

  const ownerToken = regRes.body.data.tokens.accessToken as string;
  const ownerId = regRes.body.data.user.id as string;

  const accRes = await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      fullName: `${slug} Accountant`,
      email: `acc-${slug}@rep.test`,
      password: 'UserPass1',
      role: 'ACCOUNTANT',
    });
  expect(accRes.status).toBe(201);

  const staffRes = await request(app)
    .post('/api/v1/staff')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      fullName: `${slug} Staff`,
      email: `staff-${slug}@rep.test`,
      password: 'UserPass1',
      employeeCode: 'STF-01',
    });
  const staffId = staffRes.body.data.staff.id as string;

  const accLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `acc-${slug}@rep.test`, password: 'UserPass1' });
  const staffLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `staff-${slug}@rep.test`, password: 'UserPass1' });

  return {
    ownerId,
    ownerToken,
    accountantToken: accLogin.body.data.tokens.accessToken as string,
    staffId,
    staffToken: staffLogin.body.data.tokens.accessToken as string,
  };
}

describe('AccountPro Phase 8 API - Office Reports & CSV Exports', () => {
  it('denies STAFF on all reports (403), restricts attendance/activity to OWNER, and isolates offices cleanly', async () => {
    const app = createApp();
    const officeA = await setupOffice(app, 'repa');
    const officeB = await setupOffice(app, 'repb');

    const reportPaths = [
      '/api/v1/reports/overview',
      '/api/v1/reports/clients',
      '/api/v1/reports/gst',
      '/api/v1/reports/income-tax',
      '/api/v1/reports/services',
      '/api/v1/reports/payments',
      '/api/v1/reports/outstanding',
      '/api/v1/reports/documents',
      '/api/v1/reports/reminders',
      '/api/v1/reports/staff-workload',
      '/api/v1/reports/attendance',
      '/api/v1/reports/activity',
      '/api/v1/reports/payments/export',
    ];

    for (const p of reportPaths) {
      expect((await request(app).get(p)).status).toBe(401);
      expect(
        (await request(app).get(p).set('Authorization', `Bearer ${officeA.staffToken}`)).status
      ).toBe(403);
    }

    // ACCOUNTANT denied attendance & activity, allowed overview/payments
    expect(
      (
        await request(app)
          .get('/api/v1/reports/attendance')
          .set('Authorization', `Bearer ${officeA.accountantToken}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get('/api/v1/reports/activity')
          .set('Authorization', `Bearer ${officeA.accountantToken}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get('/api/v1/reports/overview')
          .set('Authorization', `Bearer ${officeA.accountantToken}`)
      ).status
    ).toBe(200);

    // Empty dataset in Office B returns zeros cleanly without Office A bleed
    const ovB = await request(app)
      .get('/api/v1/reports/overview')
      .set('Authorization', `Bearer ${officeB.ownerToken}`);
    expect(ovB.status).toBe(200);
    expect(ovB.body.data.report.clients.totalClients).toBe(0);
    expect(ovB.body.data.report.payments.paymentsCollected).toBe(0);
    expect(ovB.body.data.report.payments.outstandingServiceFees).toBe(0);
  });

  it('computes accurate financial, compliance, workload, attendance & activity aggregations and defends CSV exports', async () => {
    const app = createApp();
    const officeA = await setupOffice(app, 'calcA');
    const officeB = await setupOffice(app, 'calcB');

    // Create a client with CSV formula-trigger name in Office A to test injection defense
    const clientA = (
      await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          name: '=SUM(1+1) Traders',
          mobile: '9876500001',
          clientType: 'BUSINESS',
        })
    ).body.data.client;

    // Create unrelated client & payment in Office B
    const clientB = (
      await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${officeB.ownerToken}`)
        .send({ name: 'Office B Only', mobile: '9876500002', clientType: 'INDIVIDUAL' })
    ).body.data.client;

    // Seed catalogue in Office A and create 2 services with agreed fees 5000 & 3000 (total 8000)
    const catRes = await request(app)
      .get('/api/v1/services/catalogue')
      .set('Authorization', `Bearer ${officeA.ownerToken}`);
    const tdsCat = catRes.body.data.catalogue.find((c: any) => c.category === 'TDS');
    const panCat = catRes.body.data.catalogue.find((c: any) => c.category === 'PAN');

    const svc1Res = await request(app)
      .post('/api/v1/services')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        clientId: clientA.id,
        officeServiceId: tdsCat.id,
        financialYear: '2025-26',
        quarter: 'Q1',
        receivedDate: '2019-06-01',
        dueDate: '2020-01-01',
      });
    expect(svc1Res.status).toBe(201);
    const svc1 = svc1Res.body.data.service;

    const svc2 = (
      await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          clientId: clientA.id,
          officeServiceId: panCat.id,
          receivedDate: '2026-06-02',
        })
    ).body.data.service;

    await request(app)
      .patch(`/api/v1/payments/services/${svc1.id}/fee`)
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({ agreedFeeAmount: 5000 });
    await request(app)
      .patch(`/api/v1/payments/services/${svc2.id}/fee`)
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({ agreedFeeAmount: 3000 });

    // Partial payments:
    // 1) Cash 2000 allocated 2000 to svc1
    // 2) UPI 4000 allocated 1000 to svc1 + 3000 remaining unallocated advance
    // 3) Cheque 1500 -> VOIDED (must be excluded!)
    await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        clientId: clientA.id,
        amount: 2000,
        paymentMethod: 'CASH',
        receivedAt: '2026-06-05',
        allocations: [{ clientServiceId: svc1.id, allocatedAmount: 2000 }],
      });

    await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        clientId: clientA.id,
        amount: 4000,
        paymentMethod: 'UPI',
        receivedAt: '2026-06-10',
        allocations: [{ clientServiceId: svc1.id, allocatedAmount: 1000 }],
      });

    const voidPay = (
      await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          clientId: clientA.id,
          amount: 1500,
          paymentMethod: 'CHEQUE',
          receivedAt: '2026-06-12',
          allocations: [{ clientServiceId: svc2.id, allocatedAmount: 1500 }],
        })
    ).body.data.payment;

    await request(app)
      .patch(`/api/v1/payments/${voidPay.id}/void`)
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({ voidReason: 'Cheque bounced' });

    // Create GST & ITR + DocReq + Reminder + Assignment + Attendance in Office A
    const gstReg = (
      await request(app)
        .post('/api/v1/gst/registrations')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          clientId: clientA.id,
          gstin: '27ABCDE1234F1Z5',
          legalName: 'Traders Legal',
        })
    ).body.data.registration;

    await request(app)
      .post('/api/v1/gst/returns')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        gstRegistrationId: gstReg.id,
        returnType: 'GSTR1',
        filingFrequency: 'MONTHLY',
        financialYear: '2025-26',
        taxPeriod: 'APR',
        dueDate: '2020-05-11',
      });

    await request(app)
      .post('/api/v1/income-tax/returns')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        clientId: clientA.id,
        returnType: 'ITR3',
        financialYear: '2024-25',
        assessmentYear: '2025-26',
        filingNature: 'ORIGINAL',
        dueDate: '2020-07-31',
      });

    await request(app)
      .post('/api/v1/documents/requests')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        clientId: clientA.id,
        documentName: 'Bank Statement FY25',
        category: 'BANK_STATEMENT',
      });

    await request(app)
      .post('/api/v1/reminders')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        title: 'Call client for GST',
        dueAt: new Date(Date.now() + 2 * 86400000).toISOString(),
        clientId: clientA.id,
      });

    await request(app)
      .post('/api/v1/staff/assignments')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        assignedToId: officeA.staffId,
        workType: 'CLIENT_SERVICE',
        clientServiceId: svc1.id,
      });

    const todayKey = getDateKeyInTimezone(new Date());
    await request(app)
      .post('/api/v1/attendance')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        staffUserId: officeA.staffId,
        attendanceDate: todayKey,
        status: 'PRESENT',
      });

    // Ensure Office B client doesn't pollute Office A
    expect(clientB.id).toBeDefined();

    // Verify Overview report
    const ov = (
      await request(app)
        .get('/api/v1/reports/overview')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
    ).body.data.report;
    expect(ov.clients.totalClients).toBe(1);
    expect(ov.gstReturnsByStatus.total).toBe(1);
    expect(ov.itrReturnsByStatus.total).toBe(1);
    expect(ov.clientServicesByStatus.total).toBe(2);
    // Active collections = 2000 + 4000 = 6000 (1500 VOIDED excluded!)
    expect(ov.payments.paymentsCollected).toBe(6000);
    // Total fees = 8000; allocated = 2000 + 1000 = 3000; outstanding = 5000 (3000 unallocated advance NOT subtracted!)
    expect(ov.payments.outstandingServiceFees).toBe(5000);
    expect(ov.payments.unallocatedAdvances).toBe(3000);
    expect(ov.documentsAndReminders.pendingDocumentRequests).toBe(1);
    expect(ov.documentsAndReminders.upcomingReminders).toBe(1);
    expect(ov.assignments.pendingAssignments).toBe(1);

    // Verify Payments, Outstanding, GST, ITR, Services, Workload, Attendance, Activity reports
    const [payRep, outRep, gstRep, itrRep, svcRep, docRep, remRep, wlRep, attRep, actRep] =
      await Promise.all([
        request(app)
          .get('/api/v1/reports/payments?dateFrom=2026-06-01&dateTo=2026-06-08')
          .set('Authorization', `Bearer ${officeA.ownerToken}`),
        request(app)
          .get('/api/v1/reports/outstanding')
          .set('Authorization', `Bearer ${officeA.ownerToken}`),
        request(app)
          .get('/api/v1/reports/gst?financialYear=2025-26')
          .set('Authorization', `Bearer ${officeA.ownerToken}`),
        request(app)
          .get('/api/v1/reports/income-tax?financialYear=2024-25')
          .set('Authorization', `Bearer ${officeA.ownerToken}`),
        request(app)
          .get('/api/v1/reports/services?category=TDS')
          .set('Authorization', `Bearer ${officeA.ownerToken}`),
        request(app)
          .get('/api/v1/reports/documents')
          .set('Authorization', `Bearer ${officeA.ownerToken}`),
        request(app)
          .get('/api/v1/reports/reminders')
          .set('Authorization', `Bearer ${officeA.ownerToken}`),
        request(app)
          .get('/api/v1/reports/staff-workload')
          .set('Authorization', `Bearer ${officeA.ownerToken}`),
        request(app)
          .get(`/api/v1/reports/attendance?month=${todayKey.slice(0, 7)}`)
          .set('Authorization', `Bearer ${officeA.ownerToken}`),
        request(app)
          .get('/api/v1/reports/activity')
          .set('Authorization', `Bearer ${officeA.ownerToken}`),
      ]);

    // Date filter in payments captures only 2026-06-05 (2000 Cash)
    expect(payRep.body.data.report.summary.totalActiveCollections).toBe(2000);
    expect(payRep.body.data.report.summary.byMethod.CASH.amount).toBe(2000);

    // Outstanding summary exact checks
    expect(outRep.body.data.report.summary.totalAgreedFees).toBe(8000);
    expect(outRep.body.data.report.summary.totalAllocatedPayments).toBe(3000);
    expect(outRep.body.data.report.summary.totalOutstandingFees).toBe(5000);
    expect(outRep.body.data.report.summary.totalUnallocatedAdvances).toBe(3000);

    expect(gstRep.body.data.report.summary.overdue).toBe(1);
    expect(itrRep.body.data.report.summary.overdue).toBe(1);
    expect(svcRep.body.data.report.summary.totalServices).toBe(1);
    expect(docRep.body.data.report.summary.pendingDocumentRequests).toBe(1);
    expect(remRep.body.data.report.summary.upcoming).toBe(1);
    expect(wlRep.body.data.report.summary.assignedWork).toBe(1);
    expect(attRep.body.data.report.summary.present).toBe(1);
    expect(actRep.body.data.report.summary.totalEvents).toBeGreaterThan(5);

    // CSV export sanitizes client name '=SUM(1+1) Traders' -> "'=SUM(1+1) Traders"
    const csvRes = await request(app)
      .get('/api/v1/reports/clients/export')
      .set('Authorization', `Bearer ${officeA.ownerToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain("'=SUM(1+1) Traders");
  });
});
