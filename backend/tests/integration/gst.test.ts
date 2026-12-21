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

async function setupOfficeWithTeam(
  app: ReturnType<typeof createApp>,
  slug: string
) {
  const regRes = await request(app)
    .post('/api/v1/auth/register-office')
    .send({
      officeName: `${slug} Tax Firm`,
      officeEmail: `office-${slug}@gst.test`,
      ownerName: `${slug} Owner`,
      ownerEmail: `owner-${slug}@gst.test`,
      password: 'StrongPass1',
    });

  const ownerToken = regRes.body.data.tokens.accessToken as string;
  const ownerId = regRes.body.data.user.id as string;
  const officeId = regRes.body.data.office.id as string;

  const accCreate = await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      fullName: `${slug} Accountant`,
      email: `acc-${slug}@gst.test`,
      password: 'UserPass1',
      role: 'ACCOUNTANT',
    });
  const accountantId = accCreate.body.data.user.id as string;

  const staffCreate = await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      fullName: `${slug} Staff`,
      email: `staff-${slug}@gst.test`,
      password: 'UserPass1',
      role: 'STAFF',
    });
  const staffId = staffCreate.body.data.user.id as string;

  const accLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `acc-${slug}@gst.test`, password: 'UserPass1' });
  const staffLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `staff-${slug}@gst.test`, password: 'UserPass1' });

  return {
    officeId,
    ownerId,
    ownerToken,
    accountantId,
    accountantToken: accLogin.body.data.tokens.accessToken as string,
    staffId,
    staffToken: staffLogin.body.data.tokens.accessToken as string,
  };
}

async function createSampleClient(
  app: ReturnType<typeof createApp>,
  token: string,
  name = 'Mehta Traders'
) {
  const res = await request(app)
    .post('/api/v1/clients')
    .set('Authorization', `Bearer ${token}`)
    .send({
      name,
      mobile: '9876543210',
      clientType: 'BUSINESS',
    });
  expect(res.status).toBe(201);
  return res.body.data.client;
}

function isoDateDaysFromToday(offsetDays: number): string {
  const now = new Date();
  const dt = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays)
  );
  return dt.toISOString().slice(0, 10);
}

describe('AccountPro Phase 3 API - GST Management & Multi-Tenant Security', () => {
  describe('Authentication & RBAC', () => {
    it('rejects unauthenticated requests across all GST endpoints with 401', async () => {
      const app = createApp();

      expect((await request(app).get('/api/v1/gst/assignees')).status).toBe(401);
      expect((await request(app).get('/api/v1/gst/stats')).status).toBe(401);
      expect((await request(app).get('/api/v1/gst/registrations')).status).toBe(401);
      expect((await request(app).post('/api/v1/gst/registrations').send({})).status).toBe(401);
      expect((await request(app).get('/api/v1/gst/registrations/id-1')).status).toBe(401);
      expect((await request(app).patch('/api/v1/gst/registrations/id-1').send({})).status).toBe(401);
      expect(
        (await request(app).patch('/api/v1/gst/registrations/id-1/status').send({ status: 'INACTIVE' })).status
      ).toBe(401);
      expect((await request(app).get('/api/v1/gst/returns')).status).toBe(401);
      expect((await request(app).get('/api/v1/gst/returns/upcoming')).status).toBe(401);
      expect((await request(app).get('/api/v1/gst/returns/overdue')).status).toBe(401);
      expect((await request(app).post('/api/v1/gst/returns').send({})).status).toBe(401);
      expect((await request(app).get('/api/v1/gst/returns/id-1')).status).toBe(401);
      expect((await request(app).patch('/api/v1/gst/returns/id-1').send({})).status).toBe(401);
      expect((await request(app).patch('/api/v1/gst/returns/id-1/status').send({})).status).toBe(401);
    });

    it('denies STAFF access to all GST endpoints with 403', async () => {
      const app = createApp();
      const { ownerToken, staffToken } = await setupOfficeWithTeam(app, 'rbac');
      const client = await createSampleClient(app, ownerToken);

      const regRes = await request(app)
        .post('/api/v1/gst/registrations')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          clientId: client.id,
          gstin: '27ABCDE1234F1Z5',
        });
      const regId = regRes.body.data.registration.id as string;

      const retRes = await request(app)
        .post('/api/v1/gst/returns')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          clientId: client.id,
          gstRegistrationId: regId,
          returnType: 'GSTR1',
          filingFrequency: 'MONTHLY',
          financialYear: '2025-26',
          taxPeriod: 'APR',
          dueDate: isoDateDaysFromToday(5),
        });
      const retId = retRes.body.data.return.id as string;

      expect(
        (await request(app).get('/api/v1/gst/assignees').set('Authorization', `Bearer ${staffToken}`)).status
      ).toBe(403);
      expect(
        (await request(app).get('/api/v1/gst/stats').set('Authorization', `Bearer ${staffToken}`)).status
      ).toBe(403);
      expect(
        (await request(app).get('/api/v1/gst/registrations').set('Authorization', `Bearer ${staffToken}`)).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .post('/api/v1/gst/registrations')
            .set('Authorization', `Bearer ${staffToken}`)
            .send({ clientId: client.id, gstin: '29ABCDE1234F1Z5' })
        ).status
      ).toBe(403);
      expect(
        (await request(app).get(`/api/v1/gst/registrations/${regId}`).set('Authorization', `Bearer ${staffToken}`)).status
      ).toBe(403);
      expect(
        (await request(app).get('/api/v1/gst/returns').set('Authorization', `Bearer ${staffToken}`)).status
      ).toBe(403);
      expect(
        (await request(app).get('/api/v1/gst/returns/upcoming').set('Authorization', `Bearer ${staffToken}`)).status
      ).toBe(403);
      expect(
        (await request(app).get('/api/v1/gst/returns/overdue').set('Authorization', `Bearer ${staffToken}`)).status
      ).toBe(403);
      expect(
        (await request(app).get(`/api/v1/gst/returns/${retId}`).set('Authorization', `Bearer ${staffToken}`)).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .patch(`/api/v1/gst/returns/${retId}/status`)
            .set('Authorization', `Bearer ${staffToken}`)
            .send({ filingStatus: 'IN_PROGRESS' })
        ).status
      ).toBe(403);
    });
  });

  describe('GST Registrations', () => {
    it('allows multiple GST registrations for one client and blocks duplicate GSTIN in same office', async () => {
      const app = createApp();
      const { ownerToken, accountantToken } = await setupOfficeWithTeam(app, 'reg');
      const client = await createSampleClient(app, ownerToken, 'Pan India Traders');

      const reg1 = await request(app)
        .post('/api/v1/gst/registrations')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          clientId: client.id,
          gstin: '27aabcm1234a1z5',
          legalName: 'Pan India Traders LLP',
          tradeName: 'Pan India MH',
          registrationType: 'REGULAR',
        });
      expect(reg1.status).toBe(201);
      expect(reg1.body.data.registration.gstin).toBe('27AABCM1234A1Z5');
      expect(reg1.body.data.registration.status).toBe('ACTIVE');

      // Second GSTIN for the same client (different state) succeeds
      const reg2 = await request(app)
        .post('/api/v1/gst/registrations')
        .set('Authorization', `Bearer ${accountantToken}`)
        .send({
          clientId: client.id,
          gstin: '29AABCM1234A1Z2',
          tradeName: 'Pan India KA',
          registrationType: 'QRMP',
        });
      expect(reg2.status).toBe(201);

      // Duplicate GSTIN within same office fails with 409
      const dup = await request(app)
        .post('/api/v1/gst/registrations')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          clientId: client.id,
          gstin: '27AABCM1234A1Z5',
        });
      expect(dup.status).toBe(409);

      // Update & deactivate registration
      const reg2Id = reg2.body.data.registration.id as string;
      const patchRes = await request(app)
        .patch(`/api/v1/gst/registrations/${reg2Id}`)
        .set('Authorization', `Bearer ${accountantToken}`)
        .send({ tradeName: 'Pan India Bengaluru' });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.data.registration.tradeName).toBe('Pan India Bengaluru');

      const statusRes = await request(app)
        .patch(`/api/v1/gst/registrations/${reg2Id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'INACTIVE' });
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.data.registration.status).toBe('INACTIVE');

      // Filter active registrations
      const activeList = await request(app)
        .get('/api/v1/gst/registrations?status=ACTIVE&search=27AABCM')
        .set('Authorization', `Bearer ${accountantToken}`);
      expect(activeList.status).toBe(200);
      expect(activeList.body.data.registrations).toHaveLength(1);
    });
  });

  describe('GST Returns Workflow, Validation, Search, Filters, Pagination & Dashboard', () => {
    it('prevents duplicate returns and invalid financial year / tax period', async () => {
      const app = createApp();
      const { ownerToken } = await setupOfficeWithTeam(app, 'retdup');
      const client = await createSampleClient(app, ownerToken);

      const regRes = await request(app)
        .post('/api/v1/gst/registrations')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ clientId: client.id, gstin: '27ABCDE1234F1Z5' });
      const regId = regRes.body.data.registration.id as string;

      // Invalid financial year
      const badFy = await request(app)
        .post('/api/v1/gst/returns')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          gstRegistrationId: regId,
          returnType: 'GSTR1',
          filingFrequency: 'MONTHLY',
          financialYear: '2025-27',
          taxPeriod: 'APR',
          dueDate: '2025-05-11',
        });
      expect(badFy.status).toBe(400);

      // Invalid tax period for frequency
      const badPeriod = await request(app)
        .post('/api/v1/gst/returns')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          gstRegistrationId: regId,
          returnType: 'GSTR1',
          filingFrequency: 'MONTHLY',
          financialYear: '2025-26',
          taxPeriod: 'Q1',
          dueDate: '2025-05-11',
        });
      expect(badPeriod.status).toBe(400);

      // Valid return
      const created = await request(app)
        .post('/api/v1/gst/returns')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          gstRegistrationId: regId,
          returnType: 'GSTR1',
          filingFrequency: 'MONTHLY',
          financialYear: '2025-26',
          taxPeriod: 'APR',
          dueDate: '2025-05-11',
        });
      expect(created.status).toBe(201);

      // Duplicate return for same registration, type, FY, and period
      const dup = await request(app)
        .post('/api/v1/gst/returns')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          gstRegistrationId: regId,
          returnType: 'GSTR1',
          filingFrequency: 'MONTHLY',
          financialYear: '2025-26',
          taxPeriod: 'APR',
          dueDate: '2025-05-11',
        });
      expect(dup.status).toBe(409);
    });

    it('updates status, enforces ARN & filing date when marking FILED, and serves stats/upcoming/overdue/pagination', async () => {
      const app = createApp();
      const { officeId, ownerToken, accountantId, accountantToken } =
        await setupOfficeWithTeam(app, 'workflow');

      const clientA = await createSampleClient(app, ownerToken, 'Sunrise Exports');
      const clientB = await createSampleClient(app, ownerToken, 'Horizon Retail');

      const regA = (
        await request(app)
          .post('/api/v1/gst/registrations')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ clientId: clientA.id, gstin: '27SUNRS1234A1Z5' })
      ).body.data.registration;

      const regB = (
        await request(app)
          .post('/api/v1/gst/registrations')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ clientId: clientB.id, gstin: '27HORIZ1234B1Z9', registrationType: 'COMPOSITION' })
      ).body.data.registration;

      // Return 1: Overdue (due 3 days ago, NOT_STARTED)
      const r1 = (
        await request(app)
          .post('/api/v1/gst/returns')
          .set('Authorization', `Bearer ${accountantToken}`)
          .send({
            clientId: clientA.id,
            gstRegistrationId: regA.id,
            returnType: 'GSTR1',
            filingFrequency: 'MONTHLY',
            financialYear: '2025-26',
            taxPeriod: 'APR',
            dueDate: isoDateDaysFromToday(-3),
            assignedToId: accountantId,
          })
      ).body.data.return;

      // Return 2: Upcoming (due in 4 days, updated to IN_PROGRESS)
      const r2 = (
        await request(app)
          .post('/api/v1/gst/returns')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({
            clientId: clientA.id,
            gstRegistrationId: regA.id,
            returnType: 'GSTR3B',
            filingFrequency: 'MONTHLY',
            financialYear: '2025-26',
            taxPeriod: 'APR',
            dueDate: isoDateDaysFromToday(4),
          })
      ).body.data.return;

      // Return 3: CMP08 due in 10 days, marked FILED
      const r3 = (
        await request(app)
          .post('/api/v1/gst/returns')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({
            clientId: clientB.id,
            gstRegistrationId: regB.id,
            returnType: 'CMP08',
            filingFrequency: 'QUARTERLY',
            financialYear: '2025-26',
            taxPeriod: 'Q1',
            dueDate: isoDateDaysFromToday(10),
          })
      ).body.data.return;

      // Update r2 to IN_PROGRESS
      const progressRes = await request(app)
        .patch(`/api/v1/gst/returns/${r2.id}/status`)
        .set('Authorization', `Bearer ${accountantToken}`)
        .send({ filingStatus: 'IN_PROGRESS' });
      expect(progressRes.status).toBe(200);
      expect(progressRes.body.data.return.filingStatus).toBe('IN_PROGRESS');

      // Attempt marking r3 FILED without ARN/filingDate -> 400
      const badFiled = await request(app)
        .patch(`/api/v1/gst/returns/${r3.id}/status`)
        .set('Authorization', `Bearer ${accountantToken}`)
        .send({ filingStatus: 'FILED' });
      expect(badFiled.status).toBe(400);

      // Attempt marking r3 FILED with invalid ARN -> 400
      const badArn = await request(app)
        .patch(`/api/v1/gst/returns/${r3.id}/status`)
        .set('Authorization', `Bearer ${accountantToken}`)
        .send({
          filingStatus: 'FILED',
          filingDate: isoDateDaysFromToday(0),
          arn: '123',
        });
      expect(badArn.status).toBe(400);

      // Mark r3 FILED with valid filingDate and ARN
      const filedRes = await request(app)
        .patch(`/api/v1/gst/returns/${r3.id}/status`)
        .set('Authorization', `Bearer ${accountantToken}`)
        .send({
          filingStatus: 'FILED',
          filingDate: isoDateDaysFromToday(0),
          arn: 'aa2705250123456',
          confirmFiled: true,
        });
      expect(filedRes.status).toBe(200);
      expect(filedRes.body.data.return.filingStatus).toBe('FILED');
      expect(filedRes.body.data.return.arn).toBe('AA2705250123456');

      // Search by ARN & client name
      const byArn = await request(app)
        .get('/api/v1/gst/returns?search=AA2705250123456')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(byArn.status).toBe(200);
      expect(byArn.body.data.returns).toHaveLength(1);
      expect(byArn.body.data.returns[0].id).toBe(r3.id);

      const byClientAndStatus = await request(app)
        .get(`/api/v1/gst/returns?financialYear=2025-26&taxPeriod=APR&assignedToId=${accountantId}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(byClientAndStatus.body.data.returns).toHaveLength(1);
      expect(byClientAndStatus.body.data.returns[0].id).toBe(r1.id);

      // Pagination
      const page1 = await request(app)
        .get('/api/v1/gst/returns?page=1&limit=2')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(page1.body.data.returns).toHaveLength(2);
      expect(page1.body.data.pagination).toEqual({
        page: 1,
        limit: 2,
        total: 3,
        totalPages: 2,
        hasMore: true,
      });

      // Upcoming & Overdue
      const upcomingRes = await request(app)
        .get('/api/v1/gst/returns/upcoming?days=14')
        .set('Authorization', `Bearer ${accountantToken}`);
      expect(upcomingRes.status).toBe(200);
      expect(upcomingRes.body.data.returns).toHaveLength(1);
      expect(upcomingRes.body.data.returns[0].id).toBe(r2.id);

      const overdueRes = await request(app)
        .get('/api/v1/gst/returns/overdue')
        .set('Authorization', `Bearer ${accountantToken}`);
      expect(overdueRes.status).toBe(200);
      expect(overdueRes.body.data.returns).toHaveLength(1);
      expect(overdueRes.body.data.returns[0].id).toBe(r1.id);
      expect(overdueRes.body.data.returns[0].isOverdue).toBe(true);

      // Stats
      const statsRes = await request(app)
        .get('/api/v1/gst/stats')
        .set('Authorization', `Bearer ${accountantToken}`);
      expect(statsRes.status).toBe(200);
      expect(statsRes.body.data.stats).toEqual({
        totalRegistrations: 2,
        activeRegistrations: 2,
        totalReturns: 3,
        pendingReturns: 1,
        inProgressReturns: 1,
        readyToFileReturns: 0,
        filedReturns: 1,
        overdueReturns: 1,
        upcomingDeadlinesCount: 1,
      });

      // Audit logs recorded
      const gstAudits = mockPrisma._state.auditLogs.filter(
        (a: { officeId: string; action: string }) =>
          a.officeId === officeId && a.action.startsWith('GST_')
      );
      expect(gstAudits.length).toBeGreaterThanOrEqual(6);
    });
  });

  describe('Multi-Tenant Cross-Office Isolation', () => {
    it('prevents cross-office GST access, cross-office client linking, and cross-office assignee injection', async () => {
      const app = createApp();
      const officeA = await setupOfficeWithTeam(app, 'alpha');
      const officeB = await setupOfficeWithTeam(app, 'beta');

      const clientA = await createSampleClient(app, officeA.ownerToken, 'Alpha Co');
      const clientB = await createSampleClient(app, officeB.ownerToken, 'Beta Co');

      // Same GSTIN allowed across different offices? Each office is isolated
      const regARes = await request(app)
        .post('/api/v1/gst/registrations')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({ clientId: clientA.id, gstin: '27ALPHA1234A1Z5' });
      expect(regARes.status).toBe(201);
      const regAId = regARes.body.data.registration.id as string;

      const regBRes = await request(app)
        .post('/api/v1/gst/registrations')
        .set('Authorization', `Bearer ${officeB.ownerToken}`)
        .send({ clientId: clientB.id, gstin: '29BETAA1234B1Z2' });
      expect(regBRes.status).toBe(201);
      const regBId = regBRes.body.data.registration.id as string;

      const retBRes = await request(app)
        .post('/api/v1/gst/returns')
        .set('Authorization', `Bearer ${officeB.ownerToken}`)
        .send({
          clientId: clientB.id,
          gstRegistrationId: regBId,
          returnType: 'GSTR1',
          filingFrequency: 'MONTHLY',
          financialYear: '2025-26',
          taxPeriod: 'APR',
          dueDate: isoDateDaysFromToday(5),
        });
      const retBId = retBRes.body.data.return.id as string;

      // Office A cannot link Office B's client when creating a GST registration
      const crossClientReg = await request(app)
        .post('/api/v1/gst/registrations')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({ clientId: clientB.id, gstin: '27CROSS1234A1Z5' });
      expect(crossClientReg.status).toBe(404);

      // Office A cannot create return using Office B's GST registration
      const crossRegReturn = await request(app)
        .post('/api/v1/gst/returns')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          gstRegistrationId: regBId,
          returnType: 'GSTR1',
          filingFrequency: 'MONTHLY',
          financialYear: '2025-26',
          taxPeriod: 'APR',
          dueDate: isoDateDaysFromToday(5),
        });
      expect(crossRegReturn.status).toBe(404);

      // Office A cannot link Office B's client to Office A's GST registration
      const crossClientReturn = await request(app)
        .post('/api/v1/gst/returns')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          clientId: clientB.id,
          gstRegistrationId: regAId,
          returnType: 'GSTR1',
          filingFrequency: 'MONTHLY',
          financialYear: '2025-26',
          taxPeriod: 'APR',
          dueDate: isoDateDaysFromToday(5),
        });
      expect(crossClientReturn.status).toBe(404);

      // Office A cannot assign a return to Office B's accountant
      const crossAssignee = await request(app)
        .post('/api/v1/gst/returns')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          gstRegistrationId: regAId,
          returnType: 'GSTR1',
          filingFrequency: 'MONTHLY',
          financialYear: '2025-26',
          taxPeriod: 'APR',
          dueDate: isoDateDaysFromToday(5),
          assignedToId: officeB.accountantId,
        });
      expect(crossAssignee.status).toBe(404);

      // Office A cannot assign a return to its own STAFF user
      const staffAssignee = await request(app)
        .post('/api/v1/gst/returns')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          gstRegistrationId: regAId,
          returnType: 'GSTR1',
          filingFrequency: 'MONTHLY',
          financialYear: '2025-26',
          taxPeriod: 'APR',
          dueDate: isoDateDaysFromToday(5),
          assignedToId: officeA.staffId,
        });
      expect(staffAssignee.status).toBe(400);

      // Office A cannot read, update, or deactivate Office B's GST registration or return
      expect(
        (
          await request(app)
            .get(`/api/v1/gst/registrations/${regBId}`)
            .set('Authorization', `Bearer ${officeA.ownerToken}`)
        ).status
      ).toBe(404);
      expect(
        (
          await request(app)
            .patch(`/api/v1/gst/registrations/${regBId}`)
            .set('Authorization', `Bearer ${officeA.ownerToken}`)
            .send({ tradeName: 'Hijack' })
        ).status
      ).toBe(404);
      expect(
        (
          await request(app)
            .patch(`/api/v1/gst/registrations/${regBId}/status`)
            .set('Authorization', `Bearer ${officeA.ownerToken}`)
            .send({ status: 'INACTIVE' })
        ).status
      ).toBe(404);
      expect(
        (
          await request(app)
            .get(`/api/v1/gst/returns/${retBId}`)
            .set('Authorization', `Bearer ${officeA.ownerToken}`)
        ).status
      ).toBe(404);
      expect(
        (
          await request(app)
            .patch(`/api/v1/gst/returns/${retBId}`)
            .set('Authorization', `Bearer ${officeA.ownerToken}`)
            .send({ notes: 'Hijack' })
        ).status
      ).toBe(404);
      expect(
        (
          await request(app)
            .patch(`/api/v1/gst/returns/${retBId}/status`)
            .set('Authorization', `Bearer ${officeA.ownerToken}`)
            .send({ filingStatus: 'IN_PROGRESS' })
        ).status
      ).toBe(404);

      // Office A list & stats never expose Office B records
      const listRegA = await request(app)
        .get(`/api/v1/gst/registrations?officeId=${officeB.officeId}`)
        .set('Authorization', `Bearer ${officeA.ownerToken}`);
      expect(listRegA.body.data.registrations).toHaveLength(1);
      expect(listRegA.body.data.registrations[0].officeId).toBe(officeA.officeId);

      const listRetA = await request(app)
        .get('/api/v1/gst/returns')
        .set('Authorization', `Bearer ${officeA.ownerToken}`);
      expect(listRetA.body.data.returns).toHaveLength(0);
    });
  });
});
