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
      officeName: `${slug} Tax Associates`,
      officeEmail: `office-${slug}@itr.test`,
      ownerName: `${slug} Owner`,
      ownerEmail: `owner-${slug}@itr.test`,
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
      email: `acc-${slug}@itr.test`,
      password: 'UserPass1',
      role: 'ACCOUNTANT',
    });
  const accountantId = accCreate.body.data.user.id as string;

  const staffCreate = await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      fullName: `${slug} Staff`,
      email: `staff-${slug}@itr.test`,
      password: 'UserPass1',
      role: 'STAFF',
    });
  const staffId = staffCreate.body.data.user.id as string;

  const accLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `acc-${slug}@itr.test`, password: 'UserPass1' });
  const staffLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `staff-${slug}@itr.test`, password: 'UserPass1' });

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

async function createClientWithPan(
  app: ReturnType<typeof createApp>,
  token: string,
  name: string,
  panNumber: string
) {
  const res = await request(app)
    .post('/api/v1/clients')
    .set('Authorization', `Bearer ${token}`)
    .send({
      name,
      mobile: '9876543210',
      panNumber,
      clientType: 'INDIVIDUAL',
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

describe('AccountPro Phase 4 API - Income Tax / ITR Management & Multi-Tenant Security', () => {
  describe('Authentication & RBAC', () => {
    it('rejects unauthenticated requests across all ITR endpoints with 401', async () => {
      const app = createApp();

      expect((await request(app).get('/api/v1/income-tax/assignees')).status).toBe(401);
      expect((await request(app).get('/api/v1/income-tax/stats')).status).toBe(401);
      expect((await request(app).get('/api/v1/income-tax/returns')).status).toBe(401);
      expect((await request(app).get('/api/v1/income-tax/returns/upcoming')).status).toBe(401);
      expect((await request(app).get('/api/v1/income-tax/returns/overdue')).status).toBe(401);
      expect((await request(app).post('/api/v1/income-tax/returns').send({})).status).toBe(401);
      expect((await request(app).get('/api/v1/income-tax/returns/id-1')).status).toBe(401);
      expect((await request(app).patch('/api/v1/income-tax/returns/id-1').send({})).status).toBe(401);
      expect(
        (await request(app).patch('/api/v1/income-tax/returns/id-1/status').send({})).status
      ).toBe(401);
      expect(
        (await request(app).patch('/api/v1/income-tax/returns/id-1/verification').send({})).status
      ).toBe(401);
    });

    it('denies STAFF access to all ITR endpoints with 403', async () => {
      const app = createApp();
      const { ownerToken, staffToken } = await setupOfficeWithTeam(app, 'rbac');
      const client = await createClientWithPan(app, ownerToken, 'Rohan Verma', 'ABCDE1234F');

      const created = await request(app)
        .post('/api/v1/income-tax/returns')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          clientId: client.id,
          returnType: 'ITR1',
          financialYear: '2024-25',
          assessmentYear: '2025-26',
          filingNature: 'ORIGINAL',
          dueDate: isoDateDaysFromToday(10),
        });
      const itrId = created.body.data.return.id as string;

      expect(
        (await request(app).get('/api/v1/income-tax/assignees').set('Authorization', `Bearer ${staffToken}`)).status
      ).toBe(403);
      expect(
        (await request(app).get('/api/v1/income-tax/stats').set('Authorization', `Bearer ${staffToken}`)).status
      ).toBe(403);
      expect(
        (await request(app).get('/api/v1/income-tax/returns').set('Authorization', `Bearer ${staffToken}`)).status
      ).toBe(403);
      expect(
        (await request(app).get('/api/v1/income-tax/returns/upcoming').set('Authorization', `Bearer ${staffToken}`)).status
      ).toBe(403);
      expect(
        (await request(app).get('/api/v1/income-tax/returns/overdue').set('Authorization', `Bearer ${staffToken}`)).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .post('/api/v1/income-tax/returns')
            .set('Authorization', `Bearer ${staffToken}`)
            .send({
              clientId: client.id,
              returnType: 'ITR1',
              financialYear: '2025-26',
              assessmentYear: '2026-27',
              filingNature: 'ORIGINAL',
              dueDate: isoDateDaysFromToday(10),
            })
        ).status
      ).toBe(403);
      expect(
        (await request(app).get(`/api/v1/income-tax/returns/${itrId}`).set('Authorization', `Bearer ${staffToken}`)).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .patch(`/api/v1/income-tax/returns/${itrId}/status`)
            .set('Authorization', `Bearer ${staffToken}`)
            .send({ filingStatus: 'IN_PROGRESS' })
        ).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .patch(`/api/v1/income-tax/returns/${itrId}/verification`)
            .set('Authorization', `Bearer ${staffToken}`)
            .send({ eVerificationStatus: 'PENDING' })
        ).status
      ).toBe(403);
    });
  });

  describe('Original, Revised, Duplicate Prevention & Validation', () => {
    it('supports original and multiple revised rounds while blocking accidental duplicates and invalid inputs', async () => {
      const app = createApp();
      const { ownerToken, accountantToken } = await setupOfficeWithTeam(app, 'rounds');
      const client = await createClientWithPan(app, ownerToken, 'Ananya Rao', 'BCTPR1234K');

      // Invalid FY/AY mismatch
      const badAy = await request(app)
        .post('/api/v1/income-tax/returns')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          clientId: client.id,
          returnType: 'ITR1',
          financialYear: '2024-25',
          assessmentYear: '2024-25',
          filingNature: 'ORIGINAL',
          dueDate: '2025-07-31',
        });
      expect(badAy.status).toBe(400);

      // Invalid calendar date
      const badDate = await request(app)
        .post('/api/v1/income-tax/returns')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          clientId: client.id,
          returnType: 'ITR1',
          financialYear: '2024-25',
          assessmentYear: '2025-26',
          filingNature: 'ORIGINAL',
          dueDate: '2025-02-30',
        });
      expect(badDate.status).toBe(400);

      // Original AY 2025-26
      const origRes = await request(app)
        .post('/api/v1/income-tax/returns')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          clientId: client.id,
          returnType: 'ITR1',
          financialYear: '2024-25',
          assessmentYear: '2025-26',
          filingNature: 'ORIGINAL',
          dueDate: '2025-07-31',
        });
      expect(origRes.status).toBe(201);
      expect(origRes.body.data.return.client.panNumber).toBe('BCTPR1234K');
      expect(origRes.body.data.return.revisionNumber).toBeNull();

      // Duplicate ORIGINAL for same client + AY blocked (409)
      const dupOrig = await request(app)
        .post('/api/v1/income-tax/returns')
        .set('Authorization', `Bearer ${accountantToken}`)
        .send({
          clientId: client.id,
          returnType: 'ITR2',
          financialYear: '2024-25',
          assessmentYear: '2025-26',
          filingNature: 'ORIGINAL',
          dueDate: '2025-07-31',
        });
      expect(dupOrig.status).toBe(409);

      // Revised Round 1 & Round 2 allowed for same client + AY
      const rev1 = await request(app)
        .post('/api/v1/income-tax/returns')
        .set('Authorization', `Bearer ${accountantToken}`)
        .send({
          clientId: client.id,
          returnType: 'ITR2',
          financialYear: '2024-25',
          assessmentYear: '2025-26',
          filingNature: 'REVISED',
          revisionNumber: 1,
          dueDate: '2025-12-31',
        });
      expect(rev1.status).toBe(201);
      expect(rev1.body.data.return.revisionNumber).toBe(1);

      const rev2 = await request(app)
        .post('/api/v1/income-tax/returns')
        .set('Authorization', `Bearer ${accountantToken}`)
        .send({
          clientId: client.id,
          returnType: 'ITR2',
          financialYear: '2024-25',
          assessmentYear: '2025-26',
          filingNature: 'REVISED',
          revisionNumber: 2,
          dueDate: '2025-12-31',
        });
      expect(rev2.status).toBe(201);
      expect(rev2.body.data.return.revisionNumber).toBe(2);

      // Duplicate Revised Round 1 blocked (409)
      const dupRev1 = await request(app)
        .post('/api/v1/income-tax/returns')
        .set('Authorization', `Bearer ${accountantToken}`)
        .send({
          clientId: client.id,
          returnType: 'ITR2',
          financialYear: '2024-25',
          assessmentYear: '2025-26',
          filingNature: 'REVISED',
          revisionNumber: 1,
          dueDate: '2025-12-31',
        });
      expect(dupRev1.status).toBe(409);

      // Same client can have ITR for another AY (AY 2026-27)
      const nextAy = await request(app)
        .post('/api/v1/income-tax/returns')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          clientId: client.id,
          returnType: 'ITR1',
          financialYear: '2025-26',
          assessmentYear: '2026-27',
          filingNature: 'ORIGINAL',
          dueDate: '2026-07-31',
        });
      expect(nextAy.status).toBe(201);
    });
  });

  describe('ITR Filing Workflow, E-Verification, Search, Filters, Pagination & Dashboard', () => {
    it('tracks filing status, acknowledgement/filing date, e-verification, search/filters, pagination & stats', async () => {
      const app = createApp();
      const { officeId, ownerToken, accountantId, accountantToken } =
        await setupOfficeWithTeam(app, 'workflow');

      const c1 = await createClientWithPan(app, ownerToken, 'Karan Malhotra', 'AKLPM1111A');
      const c2 = await createClientWithPan(app, ownerToken, 'Priya Joshi', 'BJKPJ2222B');

      // Return 1: Overdue, assigned to accountant, status INFORMATION_PENDING
      const r1 = (
        await request(app)
          .post('/api/v1/income-tax/returns')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({
            clientId: c1.id,
            returnType: 'ITR3',
            financialYear: '2024-25',
            assessmentYear: '2025-26',
            filingNature: 'ORIGINAL',
            dueDate: isoDateDaysFromToday(-4),
            assignedToId: accountantId,
          })
      ).body.data.return;

      await request(app)
        .patch(`/api/v1/income-tax/returns/${r1.id}/status`)
        .set('Authorization', `Bearer ${accountantToken}`)
        .send({ filingStatus: 'INFORMATION_PENDING' });

      // Return 2: Upcoming (due in 5 days), IN_PROGRESS
      const r2 = (
        await request(app)
          .post('/api/v1/income-tax/returns')
          .set('Authorization', `Bearer ${accountantToken}`)
          .send({
            clientId: c2.id,
            returnType: 'ITR1',
            financialYear: '2024-25',
            assessmentYear: '2025-26',
            filingNature: 'ORIGINAL',
            dueDate: isoDateDaysFromToday(5),
          })
      ).body.data.return;

      await request(app)
        .patch(`/api/v1/income-tax/returns/${r2.id}/status`)
        .set('Authorization', `Bearer ${accountantToken}`)
        .send({ filingStatus: 'IN_PROGRESS' });

      // Return 3: Filed & awaiting e-verification -> then verified
      const r3 = (
        await request(app)
          .post('/api/v1/income-tax/returns')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({
            clientId: c1.id,
            returnType: 'ITR3',
            financialYear: '2023-24',
            assessmentYear: '2024-25',
            filingNature: 'BELATED',
            dueDate: isoDateDaysFromToday(8),
          })
      ).body.data.return;

      // Cannot verify before FILED
      const verifyBeforeFiled = await request(app)
        .patch(`/api/v1/income-tax/returns/${r3.id}/verification`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          eVerificationStatus: 'VERIFIED',
          eVerificationDate: isoDateDaysFromToday(0),
          confirmVerified: true,
        });
      expect(verifyBeforeFiled.status).toBe(400);

      // Cannot mark FILED without filingDate + 15-digit acknowledgementNumber
      const badFiled = await request(app)
        .patch(`/api/v1/income-tax/returns/${r3.id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ filingStatus: 'FILED' });
      expect(badFiled.status).toBe(400);

      // Mark FILED cleanly (moves eVerificationStatus to PENDING)
      const filedRes = await request(app)
        .patch(`/api/v1/income-tax/returns/${r3.id}/status`)
        .set('Authorization', `Bearer ${accountantToken}`)
        .send({
          filingStatus: 'FILED',
          filingDate: isoDateDaysFromToday(-1),
          acknowledgementNumber: '451234567890123',
          confirmFiled: true,
        });
      expect(filedRes.status).toBe(200);
      expect(filedRes.body.data.return.filingStatus).toBe('FILED');
      expect(filedRes.body.data.return.acknowledgementNumber).toBe('451234567890123');
      expect(filedRes.body.data.return.eVerificationStatus).toBe('PENDING');

      // Stats before e-verification: 1 filed, 1 eVerificationPending, 1 overdue, 1 upcoming
      const statsBefore = await request(app)
        .get('/api/v1/income-tax/stats')
        .set('Authorization', `Bearer ${accountantToken}`);
      expect(statsBefore.status).toBe(200);
      expect(statsBefore.body.data.stats).toEqual({
        totalReturns: 3,
        notStartedReturns: 0,
        inProgressReturns: 1,
        informationPendingReturns: 1,
        readyToFileReturns: 0,
        filedReturns: 1,
        eVerificationPendingReturns: 1,
        overdueReturns: 1,
        upcomingDeadlinesCount: 1,
      });

      // E-verification date earlier than filingDate rejected (400)
      const badVerifDate = await request(app)
        .patch(`/api/v1/income-tax/returns/${r3.id}/verification`)
        .set('Authorization', `Bearer ${accountantToken}`)
        .send({
          eVerificationStatus: 'VERIFIED',
          eVerificationDate: isoDateDaysFromToday(-3),
          confirmVerified: true,
        });
      expect(badVerifDate.status).toBe(400);

      // Mark VERIFIED
      const verifiedRes = await request(app)
        .patch(`/api/v1/income-tax/returns/${r3.id}/verification`)
        .set('Authorization', `Bearer ${accountantToken}`)
        .send({
          eVerificationStatus: 'VERIFIED',
          eVerificationDate: isoDateDaysFromToday(0),
          confirmVerified: true,
        });
      expect(verifiedRes.status).toBe(200);
      expect(verifiedRes.body.data.return.eVerificationStatus).toBe('VERIFIED');

      // Search by PAN
      const byPan = await request(app)
        .get('/api/v1/income-tax/returns?search=BJKPJ2222B')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(byPan.body.data.returns).toHaveLength(1);
      expect(byPan.body.data.returns[0].id).toBe(r2.id);

      // Search by Acknowledgement Number
      const byAck = await request(app)
        .get('/api/v1/income-tax/returns?search=451234567890123')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(byAck.body.data.returns).toHaveLength(1);
      expect(byAck.body.data.returns[0].id).toBe(r3.id);

      // Filter by AY, FY, returnType, and filingStatus
      const filtered = await request(app)
        .get('/api/v1/income-tax/returns?assessmentYear=2025-26&financialYear=2024-25&returnType=ITR3&filingStatus=INFORMATION_PENDING')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(filtered.body.data.returns).toHaveLength(1);
      expect(filtered.body.data.returns[0].id).toBe(r1.id);

      // Pagination
      const page1 = await request(app)
        .get('/api/v1/income-tax/returns?page=1&limit=2')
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
        .get('/api/v1/income-tax/returns/upcoming?days=14')
        .set('Authorization', `Bearer ${accountantToken}`);
      expect(upcomingRes.body.data.returns).toHaveLength(1);
      expect(upcomingRes.body.data.returns[0].id).toBe(r2.id);

      const overdueRes = await request(app)
        .get('/api/v1/income-tax/returns/overdue')
        .set('Authorization', `Bearer ${accountantToken}`);
      expect(overdueRes.body.data.returns).toHaveLength(1);
      expect(overdueRes.body.data.returns[0].id).toBe(r1.id);
      expect(overdueRes.body.data.returns[0].isOverdue).toBe(true);

      // Audit logs recorded
      const itrAudits = mockPrisma._state.auditLogs.filter(
        (a: { officeId: string; action: string }) =>
          a.officeId === officeId && a.action.startsWith('ITR_')
      );
      expect(itrAudits.length).toBeGreaterThanOrEqual(7);
    });
  });

  describe('Multi-Tenant Cross-Office Isolation', () => {
    it('prevents cross-office ITR access, cross-office client linking, and cross-office assignee injection', async () => {
      const app = createApp();
      const officeA = await setupOfficeWithTeam(app, 'alpha');
      const officeB = await setupOfficeWithTeam(app, 'beta');

      const clientA = await createClientWithPan(app, officeA.ownerToken, 'Alpha Client', 'ALPHA1111A');
      const clientB = await createClientWithPan(app, officeB.ownerToken, 'Beta Client', 'BETAA2222B');

      const retBRes = await request(app)
        .post('/api/v1/income-tax/returns')
        .set('Authorization', `Bearer ${officeB.ownerToken}`)
        .send({
          clientId: clientB.id,
          returnType: 'ITR1',
          financialYear: '2024-25',
          assessmentYear: '2025-26',
          filingNature: 'ORIGINAL',
          dueDate: isoDateDaysFromToday(5),
        });
      expect(retBRes.status).toBe(201);
      const retBId = retBRes.body.data.return.id as string;

      // Office A cannot link Office B's client
      const crossClient = await request(app)
        .post('/api/v1/income-tax/returns')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          clientId: clientB.id,
          returnType: 'ITR1',
          financialYear: '2024-25',
          assessmentYear: '2025-26',
          filingNature: 'ORIGINAL',
          dueDate: isoDateDaysFromToday(5),
        });
      expect(crossClient.status).toBe(404);

      // Office A cannot assign Office B's accountant
      const crossAssignee = await request(app)
        .post('/api/v1/income-tax/returns')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          clientId: clientA.id,
          returnType: 'ITR1',
          financialYear: '2024-25',
          assessmentYear: '2025-26',
          filingNature: 'ORIGINAL',
          dueDate: isoDateDaysFromToday(5),
          assignedToId: officeB.accountantId,
        });
      expect(crossAssignee.status).toBe(404);

      // Office A cannot assign its own STAFF user
      const staffAssignee = await request(app)
        .post('/api/v1/income-tax/returns')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          clientId: clientA.id,
          returnType: 'ITR1',
          financialYear: '2024-25',
          assessmentYear: '2025-26',
          filingNature: 'ORIGINAL',
          dueDate: isoDateDaysFromToday(5),
          assignedToId: officeA.staffId,
        });
      expect(staffAssignee.status).toBe(400);

      // Office A cannot read, update, change status, or verify Office B's ITR
      expect(
        (
          await request(app)
            .get(`/api/v1/income-tax/returns/${retBId}`)
            .set('Authorization', `Bearer ${officeA.ownerToken}`)
        ).status
      ).toBe(404);
      expect(
        (
          await request(app)
            .patch(`/api/v1/income-tax/returns/${retBId}`)
            .set('Authorization', `Bearer ${officeA.ownerToken}`)
            .send({ notes: 'Hijack' })
        ).status
      ).toBe(404);
      expect(
        (
          await request(app)
            .patch(`/api/v1/income-tax/returns/${retBId}/status`)
            .set('Authorization', `Bearer ${officeA.ownerToken}`)
            .send({ filingStatus: 'IN_PROGRESS' })
        ).status
      ).toBe(404);
      expect(
        (
          await request(app)
            .patch(`/api/v1/income-tax/returns/${retBId}/verification`)
            .set('Authorization', `Bearer ${officeA.ownerToken}`)
            .send({ eVerificationStatus: 'PENDING' })
        ).status
      ).toBe(404);

      // Office A list & stats never expose Office B records
      const listA = await request(app)
        .get(`/api/v1/income-tax/returns?officeId=${officeB.officeId}`)
        .set('Authorization', `Bearer ${officeA.ownerToken}`);
      expect(listA.status).toBe(200);
      expect(listA.body.data.returns).toHaveLength(0);
    });
  });
});
