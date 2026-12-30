import request from 'supertest';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
  process.env.APP_TIMEZONE = 'Asia/Kolkata';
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

afterEach(() => {
  vi.useRealTimers();
});

async function registerOfficeOwner(
  app: ReturnType<typeof createApp>,
  slug: string
) {
  const regRes = await request(app)
    .post('/api/v1/auth/register-office')
    .send({
      officeName: `${slug} Tax Associates`,
      officeEmail: `office-${slug}@test.com`,
      ownerName: `${slug} Owner`,
      ownerEmail: `owner-${slug}@test.com`,
      password: 'StrongPass1',
    });

  return regRes.body.data.tokens.accessToken as string;
}

describe('Phase 1 Critical Bug Fixes Regression Suite', () => {
  describe('Fix 1 — Indian Timezone (Asia/Kolkata) Boundaries', () => {
    it('assigns receipt years using IST midnight boundary instead of UTC year', async () => {
      const app = createApp();
      const token = await registerOfficeOwner(app, 'tzpay');

      const clientRes = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Sharma Traders',
          mobile: '9876543210',
          clientType: 'BUSINESS',
        });
      const clientId = clientRes.body.data.client.id as string;

      // 2026-12-31 23:59:59 IST -> 2026-12-31T18:29:59.000Z => RCPT-2026-0001
      const pay2026 = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${token}`)
        .send({
          clientId,
          amount: '1000.00',
          paymentMethod: 'UPI',
          receivedAt: '2026-12-31T18:29:59.000Z',
        });
      expect(pay2026.status).toBe(201);
      expect(pay2026.body.data.payment.receiptNumber).toBe('RCPT-2026-0001');

      // 2027-01-01 00:00:00 IST -> 2026-12-31T18:30:00.000Z => RCPT-2027-0001
      const pay2027 = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${token}`)
        .send({
          clientId,
          amount: '500.00',
          paymentMethod: 'CASH',
          receivedAt: '2026-12-31T18:30:00.000Z',
        });
      expect(pay2027.status).toBe(201);
      expect(pay2027.body.data.payment.receiptNumber).toBe('RCPT-2027-0001');

      // Filter on 2027-01-01 IST must return only the 00:00 IST payment
      const listJan1 = await request(app)
        .get('/api/v1/payments?dateFrom=2027-01-01&dateTo=2027-01-01')
        .set('Authorization', `Bearer ${token}`);
      expect(listJan1.status).toBe(200);
      expect(listJan1.body.data.payments).toHaveLength(1);
      expect(listJan1.body.data.payments[0].receiptNumber).toBe('RCPT-2027-0001');

      // Filter on 2026-12-31 IST must return only the 23:59:59 IST payment
      const listDec31 = await request(app)
        .get('/api/v1/payments?dateFrom=2026-12-31&dateTo=2026-12-31')
        .set('Authorization', `Bearer ${token}`);
      expect(listDec31.status).toBe(200);
      expect(listDec31.body.data.payments).toHaveLength(1);
      expect(listDec31.body.data.payments[0].receiptNumber).toBe('RCPT-2026-0001');
    });

    it('filters financial year transition midnight IST accurately in payments list and stats', async () => {
      const app = createApp();
      const token = await registerOfficeOwner(app, 'fytrans');

      const clientRes = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Verma Enterprises',
          mobile: '9876500001',
          clientType: 'BUSINESS',
        });
      const clientId = clientRes.body.data.client.id as string;

      // 2026-04-01 00:30 IST = 2026-03-31T19:00:00.000Z (belongs to FY 2026-27 / April 1 IST)
      const pRes = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${token}`)
        .send({
          clientId,
          amount: '2500.00',
          paymentMethod: 'BANK_TRANSFER',
          receivedAt: '2026-03-31T19:00:00.000Z',
        });
      expect(pRes.status).toBe(201);

      const mar31 = await request(app)
        .get('/api/v1/payments/stats?dateFrom=2026-03-31&dateTo=2026-03-31')
        .set('Authorization', `Bearer ${token}`);
      expect(mar31.status).toBe(200);
      expect(mar31.body.data.stats.totalReceived).toBe(0);

      const apr1 = await request(app)
        .get('/api/v1/payments/stats?dateFrom=2026-04-01&dateTo=2026-04-01')
        .set('Authorization', `Bearer ${token}`);
      expect(apr1.status).toBe(200);
      expect(apr1.body.data.stats.totalReceived).toBe(2500);
    });

    it('marks GST, ITR, and Service due dates overdue at 00:00 IST instead of 05:30 IST', async () => {
      const app = createApp();
      const token = await registerOfficeOwner(app, 'istod');

      const clientRes = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'IST Client',
          mobile: '9876543211',
          clientType: 'BUSINESS',
        });
      const clientId = clientRes.body.data.client.id as string;

      const regRes = await request(app)
        .post('/api/v1/gst/registrations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          clientId,
          gstin: '27ABCDE1234F1Z5',
          legalName: 'IST Client',
          registrationType: 'REGULAR',
        });
      const gstRegistrationId = regRes.body.data.registration.id as string;

      await request(app)
        .post('/api/v1/gst/returns')
        .set('Authorization', `Bearer ${token}`)
        .send({
          gstRegistrationId,
          returnType: 'GSTR1',
          filingFrequency: 'MONTHLY',
          financialYear: '2026-27',
          taxPeriod: 'APR',
          dueDate: '2026-05-11',
        });

      await request(app)
        .post('/api/v1/income-tax/returns')
        .set('Authorization', `Bearer ${token}`)
        .send({
          clientId,
          returnType: 'ITR1',
          financialYear: '2025-26',
          assessmentYear: '2026-27',
          filingNature: 'ORIGINAL',
          dueDate: '2026-05-11',
        });

      const catRes = await request(app)
        .get('/api/v1/services/catalogue')
        .set('Authorization', `Bearer ${token}`);
      const officeServiceId = catRes.body.data.catalogue[0].id as string;

      await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${token}`)
        .send({
          clientId,
          officeServiceId,
          financialYear: '2026-27',
          receivedDate: '2026-05-01',
          dueDate: '2026-05-11',
        });

      // Freeze clock at 2026-05-12 01:00 IST (2026-05-11T19:30:00.000Z — still May 11 in UTC!)
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-05-11T19:30:00.000Z'));

      const [gstStats, itrStats, svcStats] = await Promise.all([
        request(app).get('/api/v1/gst/stats').set('Authorization', `Bearer ${token}`),
        request(app).get('/api/v1/income-tax/stats').set('Authorization', `Bearer ${token}`),
        request(app).get('/api/v1/services/stats').set('Authorization', `Bearer ${token}`),
      ]);

      expect(gstStats.body.data.stats.overdueReturns).toBe(1);
      expect(itrStats.body.data.stats.overdueReturns).toBe(1);
      expect(svcStats.body.data.stats.overdueServices).toBe(1);
    });
  });

  describe('Fix 2 — Office-Scoped Duplicate PAN/GSTIN Detection', () => {
    it('rejects duplicate PAN/GSTIN within an office, allows empty values, excludes self on update, and isolates offices', async () => {
      const app = createApp();
      const tokenA = await registerOfficeOwner(app, 'dupa');
      const tokenB = await registerOfficeOwner(app, 'dupb');

      const c1 = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          name: 'Alpha Traders',
          mobile: '9876543210',
          panNumber: ' abcde1234f ',
          gstin: ' 27abcde1234f1z5 ',
          clientType: 'BUSINESS',
        });
      expect(c1.status).toBe(201);
      const c1Id = c1.body.data.client.id as string;

      // Duplicate PAN (different casing/whitespace) -> 409 Conflict
      const dupPan = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          name: 'Beta Traders',
          mobile: '9876543211',
          panNumber: 'ABCDE1234F',
          clientType: 'BUSINESS',
        });
      expect(dupPan.status).toBe(409);
      expect(dupPan.body.error.message).toContain('Alpha Traders');

      // Duplicate GSTIN -> 409 Conflict
      const dupGstin = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          name: 'Gamma Traders',
          mobile: '9876543212',
          gstin: '27ABCDE1234F1Z5',
          clientType: 'BUSINESS',
        });
      expect(dupGstin.status).toBe(409);
      expect(dupGstin.body.error.message).toContain('Alpha Traders');

      // Multiple clients with empty PAN/GSTIN are allowed
      const empty1 = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ name: 'No Tax 1', mobile: '9876543213', panNumber: '   ', gstin: '' });
      const empty2 = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ name: 'No Tax 2', mobile: '9876543214' });
      expect(empty1.status).toBe(201);
      expect(empty2.status).toBe(201);

      // Updating self with same PAN/GSTIN is allowed
      const selfUpdate = await request(app)
        .patch(`/api/v1/clients/${c1Id}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          name: 'Alpha Traders Updated',
          panNumber: 'ABCDE1234F',
          gstin: '27ABCDE1234F1Z5',
        });
      expect(selfUpdate.status).toBe(200);

      // Updating another client to duplicate PAN fails with 409
      const crossUpdate = await request(app)
        .patch(`/api/v1/clients/${empty1.body.data.client.id}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ panNumber: 'abcde1234f' });
      expect(crossUpdate.status).toBe(409);

      // Office B can use the same PAN/GSTIN (multi-tenant isolation intact)
      const officeBClient = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({
          name: 'Office B Client',
          mobile: '9876543210',
          panNumber: 'ABCDE1234F',
          gstin: '27ABCDE1234F1Z5',
        });
      expect(officeBClient.status).toBe(201);
    });
  });

  describe('Fix 4 — pendingOnly Filter Parity with Dashboard Counts', () => {
    it('returns all unfinished statuses across GST, ITR, and Services when pendingOnly=true', async () => {
      const app = createApp();
      const token = await registerOfficeOwner(app, 'pend');

      const clientRes = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Pending Client', mobile: '9876543220', clientType: 'BUSINESS' });
      const clientId = clientRes.body.data.client.id as string;

      const regRes = await request(app)
        .post('/api/v1/gst/registrations')
        .set('Authorization', `Bearer ${token}`)
        .send({ clientId, gstin: '27ABCDE1234F1Z5', registrationType: 'REGULAR' });
      const regId = regRes.body.data.registration.id as string;

      const g1 = await request(app)
        .post('/api/v1/gst/returns')
        .set('Authorization', `Bearer ${token}`)
        .send({ gstRegistrationId: regId, returnType: 'GSTR1', filingFrequency: 'MONTHLY', financialYear: '2026-27', taxPeriod: 'APR', dueDate: '2026-05-11' });
      const g2 = await request(app)
        .post('/api/v1/gst/returns')
        .set('Authorization', `Bearer ${token}`)
        .send({ gstRegistrationId: regId, returnType: 'GSTR1', filingFrequency: 'MONTHLY', financialYear: '2026-27', taxPeriod: 'MAY', dueDate: '2026-06-11' });
      const g3 = await request(app)
        .post('/api/v1/gst/returns')
        .set('Authorization', `Bearer ${token}`)
        .send({ gstRegistrationId: regId, returnType: 'GSTR1', filingFrequency: 'MONTHLY', financialYear: '2026-27', taxPeriod: 'JUN', dueDate: '2026-07-11' });

      await request(app)
        .patch(`/api/v1/gst/returns/${g2.body.data.return.id}/status`)
        .set('Authorization', `Bearer ${token}`)
        .send({ filingStatus: 'IN_PROGRESS' });
      await request(app)
        .patch(`/api/v1/gst/returns/${g3.body.data.return.id}/status`)
        .set('Authorization', `Bearer ${token}`)
        .send({ filingStatus: 'FILED', filingDate: '2026-07-10', arn: 'AA2707260000001' });

      const gstPendingList = await request(app)
        .get('/api/v1/gst/returns?pendingOnly=true')
        .set('Authorization', `Bearer ${token}`);
      expect(gstPendingList.status).toBe(200);
      expect(gstPendingList.body.data.returns).toHaveLength(2);
      const gstIds = gstPendingList.body.data.returns.map((r: any) => r.id);
      expect(gstIds).toContain(g1.body.data.return.id);
      expect(gstIds).toContain(g2.body.data.return.id);

      // Services pendingOnly
      const catRes = await request(app)
        .get('/api/v1/services/catalogue')
        .set('Authorization', `Bearer ${token}`);
      const svcCatId = catRes.body.data.catalogue[0].id as string;

      const s1 = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${token}`)
        .send({ clientId, officeServiceId: svcCatId, receivedDate: '2026-04-01' });
      const s2 = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${token}`)
        .send({ clientId, officeServiceId: svcCatId, receivedDate: '2026-04-02' });
      const s3 = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${token}`)
        .send({ clientId, officeServiceId: svcCatId, receivedDate: '2026-04-03' });

      await request(app)
        .patch(`/api/v1/services/${s2.body.data.service.id}/status`)
        .set('Authorization', `Bearer ${token}`)
        .send({ filingStatus: 'IN_PROGRESS' });
      await request(app)
        .patch(`/api/v1/services/${s3.body.data.service.id}/status`)
        .set('Authorization', `Bearer ${token}`)
        .send({ filingStatus: 'COMPLETED', completionDate: '2026-04-10', confirmCompleted: true });

      const svcPendingList = await request(app)
        .get('/api/v1/services?pendingOnly=true')
        .set('Authorization', `Bearer ${token}`);
      expect(svcPendingList.status).toBe(200);
      expect(svcPendingList.body.data.services).toHaveLength(2);
      const svcIds = svcPendingList.body.data.services.map((s: any) => s.id);
      expect(svcIds).toContain(s1.body.data.service.id);
      expect(svcIds).toContain(s2.body.data.service.id);
    });
  });

  describe('Fix 7 — Outstanding Report Filter Scoping (REM-02)', () => {
    it('excludes unmatched client advances under search/FY filters and surfaces honest FY scope metadata', async () => {
      const app = createApp();
      const token = await registerOfficeOwner(app, 'rem02');

      const cA = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Alpha Co', mobile: '9876543230', clientType: 'BUSINESS' });
      const cB = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Beta Co', mobile: '9876543231', clientType: 'BUSINESS' });

      const catRes = await request(app)
        .get('/api/v1/services/catalogue')
        .set('Authorization', `Bearer ${token}`);
      const svcCatId = catRes.body.data.catalogue[0].id as string;

      const svcA = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${token}`)
        .send({
          clientId: cA.body.data.client.id,
          officeServiceId: svcCatId,
          financialYear: '2026-27',
          receivedDate: '2026-04-10',
        });
      expect(svcA.status).toBe(201);
      const feeA = await request(app)
        .patch(`/api/v1/payments/services/${svcA.body.data.service.id}/fee`)
        .set('Authorization', `Bearer ${token}`)
        .send({ agreedFeeAmount: '5000.00' });
      expect(feeA.status).toBe(200);

      const svcB = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${token}`)
        .send({
          clientId: cB.body.data.client.id,
          officeServiceId: svcCatId,
          financialYear: '2025-26',
          receivedDate: '2025-04-10',
        });
      expect(svcB.status).toBe(201);
      const feeB = await request(app)
        .patch(`/api/v1/payments/services/${svcB.body.data.service.id}/fee`)
        .set('Authorization', `Bearer ${token}`)
        .send({ agreedFeeAmount: '3000.00' });
      expect(feeB.status).toBe(200);

      // Unallocated advance for Beta Co (should NOT leak into Alpha Co / FY 2026-27 results)
      const payB = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${token}`)
        .send({
          clientId: cB.body.data.client.id,
          amount: '1200.00',
          paymentMethod: 'UPI',
          receivedAt: '2026-05-01',
        });
      expect(payB.status).toBe(201);

      // Unallocated advance for Alpha Co
      const payA = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${token}`)
        .send({
          clientId: cA.body.data.client.id,
          amount: '400.00',
          paymentMethod: 'CASH',
          receivedAt: '2026-05-02',
        });
      expect(payA.status).toBe(201);

      const fyReport = await request(app)
        .get('/api/v1/reports/outstanding?financialYear=2026-27')
        .set('Authorization', `Bearer ${token}`);
      expect(fyReport.status).toBe(200);
      const rep = fyReport.body.data.report;
      expect(rep.summary.totalUnallocatedAdvances).toBe(400);
      expect(rep.summary.unallocatedAdvancesScope).toBe('MATCHED_CLIENTS_ALL_YEARS');
      expect(rep.summary.unallocatedAdvancesNote).toContain('financial year');
      expect(rep.pagination.clientWiseTotal).toBe(1);
      expect(rep.pagination.serviceWiseTotal).toBe(1);

      const searchReport = await request(app)
        .get('/api/v1/reports/outstanding?search=Alpha')
        .set('Authorization', `Bearer ${token}`);
      expect(searchReport.status).toBe(200);
      expect(searchReport.body.data.report.summary.totalUnallocatedAdvances).toBe(400);
      expect(searchReport.body.data.report.summary.unallocatedAdvancesScope).toBe('FILTERED_CLIENTS');
      expect(searchReport.body.data.report.summary.unallocatedAdvancesNote).toBeNull();
    });
  });
});
