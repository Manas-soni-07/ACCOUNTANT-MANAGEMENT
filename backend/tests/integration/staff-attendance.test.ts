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
      officeName: `${slug} Advisory`,
      officeEmail: `office-${slug}@p8.test`,
      ownerName: `${slug} Owner`,
      ownerEmail: `owner-${slug}@p8.test`,
      password: 'StrongPass1',
    });

  const ownerToken = regRes.body.data.tokens.accessToken as string;
  const ownerId = regRes.body.data.user.id as string;
  const officeId = regRes.body.data.office.id as string;

  const accRes = await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      fullName: `${slug} Accountant`,
      email: `acc-${slug}@p8.test`,
      password: 'UserPass1',
      role: 'ACCOUNTANT',
    });
  const accountantId = accRes.body.data.user.id as string;
  const accLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `acc-${slug}@p8.test`, password: 'UserPass1' });

  return {
    officeId,
    ownerId,
    ownerToken,
    accountantId,
    accountantToken: accLogin.body.data.tokens.accessToken as string,
  };
}

describe('AccountPro Phase 8 API - Staff, Assignments & Attendance', () => {
  it('manages staff accounts, enforces duplicate employeeCode, prevents privilege escalation, and enforces inactive blocking', async () => {
    const app = createApp();
    const officeA = await setupOffice(app, 'stfa');
    const officeB = await setupOffice(app, 'stfb');

    // Unauthenticated rejected
    expect((await request(app).get('/api/v1/staff')).status).toBe(401);

    // OWNER creates two STAFF members
    const s1Res = await request(app)
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        fullName: 'Rohan Kulkarni',
        email: 'rohan@p8.test',
        password: 'UserPass1',
        phone: '9876543210',
        employeeCode: 'emp-001',
        designation: 'Audit Assistant',
        joiningDate: '2026-01-15',
      });
    expect(s1Res.status).toBe(201);
    expect(s1Res.body.data.staff.role).toBe('STAFF');
    expect(s1Res.body.data.staff.employeeCode).toBe('EMP-001');
    const staff1Id = s1Res.body.data.staff.id as string;

    // Duplicate employee code in same office rejected
    const dupCode = await request(app)
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        fullName: 'Priya Sharma',
        email: 'priya@p8.test',
        password: 'UserPass1',
        employeeCode: 'EMP-001',
      });
    expect(dupCode.status).toBe(409);

    // Same employee code in Office B allowed
    const officeBStaff = await request(app)
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${officeB.ownerToken}`)
      .send({
        fullName: 'Office B Staff',
        email: 'staffb@p8.test',
        password: 'UserPass1',
        employeeCode: 'EMP-001',
      });
    expect(officeBStaff.status).toBe(201);
    const staffBId = officeBStaff.body.data.staff.id as string;

    // Privilege escalation via extra role field rejected
    const esc = await request(app)
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        fullName: 'Fake Owner',
        email: 'fake@p8.test',
        password: 'UserPass1',
        role: 'OWNER',
      });
    expect(esc.status).toBe(400);

    // Create second staff without employee code conflict
    const s2Res = await request(app)
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        fullName: 'Meera Nair',
        email: 'meera@p8.test',
        password: 'UserPass1',
        employeeCode: 'EMP-002',
        designation: 'GST Junior',
      });
    expect(s2Res.status).toBe(201);
    const staff2Id = s2Res.body.data.staff.id as string;

    const staff1Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'rohan@p8.test', password: 'UserPass1' });
    const staff1Token = staff1Login.body.data.tokens.accessToken as string;

    // ACCOUNTANT cannot create or edit staff (OWNER only)
    expect(
      (
        await request(app)
          .post('/api/v1/staff')
          .set('Authorization', `Bearer ${officeA.accountantToken}`)
          .send({
            fullName: 'Blocked Staff',
            email: 'blk@p8.test',
            password: 'UserPass1',
          })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/v1/staff/${staff1Id}`)
          .set('Authorization', `Bearer ${officeA.accountantToken}`)
          .send({ designation: 'Lead' })
      ).status
    ).toBe(403);

    // OWNER cannot modify Accountant/Owner through /staff/:id
    expect(
      (
        await request(app)
          .patch(`/api/v1/staff/${officeA.accountantId}`)
          .set('Authorization', `Bearer ${officeA.ownerToken}`)
          .send({ designation: 'Hacked' })
      ).status
    ).toBe(403);

    // STAFF can access /staff/me & own /staff/:id, blocked on other staff & list
    expect(
      (
        await request(app)
          .get('/api/v1/staff/me')
          .set('Authorization', `Bearer ${staff1Token}`)
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/v1/staff/${staff1Id}`)
          .set('Authorization', `Bearer ${staff1Token}`)
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .get('/api/v1/staff')
          .set('Authorization', `Bearer ${staff1Token}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/staff/${staff2Id}`)
          .set('Authorization', `Bearer ${staff1Token}`)
      ).status
    ).toBe(403);

    // Cross-office isolation: Office A OWNER/ACCOUNTANT gets 404 on Office B staff
    expect(
      (
        await request(app)
          .get(`/api/v1/staff/${staffBId}`)
          .set('Authorization', `Bearer ${officeA.ownerToken}`)
      ).status
    ).toBe(404);

    // Update staff & deactivate -> inactive user immediately loses access
    const patchRes = await request(app)
      .patch(`/api/v1/staff/${staff1Id}`)
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({ designation: 'Senior Audit Assistant' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.staff.designation).toBe('Senior Audit Assistant');

    const deactRes = await request(app)
      .patch(`/api/v1/staff/${staff1Id}/status`)
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({ isActive: false });
    expect(deactRes.status).toBe(200);
    expect(deactRes.body.data.staff.isActive).toBe(false);

    // Existing token of deactivated staff is rejected (401)
    expect(
      (
        await request(app)
          .get('/api/v1/staff/me')
          .set('Authorization', `Bearer ${staff1Token}`)
      ).status
    ).toBe(401);
  });

  it('assigns, reassigns across 5 modules, preserves ITR/GST status on assignment completion, and blocks cross-office links', async () => {
    const app = createApp();
    const officeA = await setupOffice(app, 'asga');
    const officeB = await setupOffice(app, 'asgb');

    const [s1, s2, sb] = await Promise.all([
      request(app)
        .post('/api/v1/staff')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({ fullName: 'Staff One', email: 's1@p8.test', password: 'UserPass1' }),
      request(app)
        .post('/api/v1/staff')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({ fullName: 'Staff Two', email: 's2@p8.test', password: 'UserPass1' }),
      request(app)
        .post('/api/v1/staff')
        .set('Authorization', `Bearer ${officeB.ownerToken}`)
        .send({ fullName: 'Staff B', email: 'sb@p8.test', password: 'UserPass1' }),
    ]);
    const staff1Id = s1.body.data.staff.id as string;
    const staff2Id = s2.body.data.staff.id as string;
    const staffBId = sb.body.data.staff.id as string;

    const s1Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 's1@p8.test', password: 'UserPass1' });
    const s2Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 's2@p8.test', password: 'UserPass1' });
    const s1Token = s1Login.body.data.tokens.accessToken as string;
    const s2Token = s2Login.body.data.tokens.accessToken as string;

    const clientA = (
      await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({ name: 'Alpha Enterprises', mobile: '9988776655', clientType: 'BUSINESS' })
    ).body.data.client;

    const clientB = (
      await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${officeB.ownerToken}`)
        .send({ name: 'Beta Corp', mobile: '9988776644', clientType: 'BUSINESS' })
    ).body.data.client;

    // Create ITR in Office A and ITR in Office B
    const itrA = (
      await request(app)
        .post('/api/v1/income-tax/returns')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          clientId: clientA.id,
          returnType: 'ITR3',
          financialYear: '2025-26',
          assessmentYear: '2026-27',
          filingNature: 'ORIGINAL',
          dueDate: '2020-01-15',
        })
    ).body.data.return;

    const itrB = (
      await request(app)
        .post('/api/v1/income-tax/returns')
        .set('Authorization', `Bearer ${officeB.ownerToken}`)
        .send({
          clientId: clientB.id,
          returnType: 'ITR1',
          financialYear: '2025-26',
          assessmentYear: '2026-27',
          filingNature: 'ORIGINAL',
          dueDate: '2026-07-31',
        })
    ).body.data.return;

    // Cross-office assignment target or assignee rejected (404)
    expect(
      (
        await request(app)
          .post('/api/v1/staff/assignments')
          .set('Authorization', `Bearer ${officeA.ownerToken}`)
          .send({
            assignedToId: staff1Id,
            workType: 'ITR_RETURN',
            incomeTaxReturnId: itrB.id,
          })
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .post('/api/v1/staff/assignments')
          .set('Authorization', `Bearer ${officeA.ownerToken}`)
          .send({
            assignedToId: staffBId,
            workType: 'ITR_RETURN',
            incomeTaxReturnId: itrA.id,
          })
      ).status
    ).toBe(404);

    // Assign ITR A to Staff 1
    const assignRes = await request(app)
      .post('/api/v1/staff/assignments')
      .set('Authorization', `Bearer ${officeA.accountantToken}`)
      .send({
        assignedToId: staff1Id,
        workType: 'ITR_RETURN',
        incomeTaxReturnId: itrA.id,
        notes: 'Prepare computation sheet',
      });
    expect(assignRes.status).toBe(201);
    const firstAssignId = assignRes.body.data.assignment.id as string;
    expect(assignRes.body.data.assignment.isOverdue).toBe(true);

    // Reassign to Staff 2
    const reassignRes = await request(app)
      .patch(`/api/v1/staff/assignments/${firstAssignId}/reassign`)
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({ assignedToId: staff2Id, notes: 'Handing over to Staff Two' });
    expect(reassignRes.status).toBe(200);
    const secondAssignId = reassignRes.body.data.assignment.id as string;
    expect(reassignRes.body.data.assignment.reassignedFromId).toBe(firstAssignId);

    // History check on Staff 1 shows REASSIGNED; Workload on Staff 2 shows 1 open overdue without double-count
    const [hist1, w2] = await Promise.all([
      request(app)
        .get(`/api/v1/staff/${staff1Id}/assignments?includeHistory=true`)
        .set('Authorization', `Bearer ${officeA.ownerToken}`),
      request(app)
        .get(`/api/v1/staff/${staff2Id}/workload`)
        .set('Authorization', `Bearer ${officeA.ownerToken}`),
    ]);
    expect(hist1.body.data.assignments[0].status).toBe('REASSIGNED');
    expect(w2.body.data.workload.totalAssigned).toBe(1);
    expect(w2.body.data.workload.overdueCount).toBe(1);

    // Staff 1 CANNOT update Staff 2's assignment (403)
    expect(
      (
        await request(app)
          .patch(`/api/v1/staff/assignments/${secondAssignId}/status`)
          .set('Authorization', `Bearer ${s1Token}`)
          .send({ status: 'IN_PROGRESS' })
      ).status
    ).toBe(403);

    // Staff 2 CANNOT CANCEL an assignment (403)
    expect(
      (
        await request(app)
          .patch(`/api/v1/staff/assignments/${secondAssignId}/status`)
          .set('Authorization', `Bearer ${s2Token}`)
          .send({ status: 'CANCELLED' })
      ).status
    ).toBe(403);

    // Staff 2 marks COMPLETED with staffNotes -> MUST NOT mark linked ITR as FILED!
    const completeRes = await request(app)
      .patch(`/api/v1/staff/assignments/${secondAssignId}/status`)
      .set('Authorization', `Bearer ${s2Token}`)
      .send({
        status: 'COMPLETED',
        staffNotes: 'Computation sheet ready for review',
      });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.assignment.status).toBe('COMPLETED');

    const itrAfter = await request(app)
      .get(`/api/v1/income-tax/returns/${itrA.id}`)
      .set('Authorization', `Bearer ${officeA.ownerToken}`);
    expect(itrAfter.body.data.return.filingStatus).toBe('NOT_STARTED');
    expect(itrAfter.body.data.return.assignedToId).toBe(staff2Id);
  });

  it('enforces daily attendance marking, duplicate rejection, edits, monthly summary, future date rejection & STAFF self-only access', async () => {
    const app = createApp();
    const officeA = await setupOffice(app, 'atta');
    const officeB = await setupOffice(app, 'attb');

    const [s1, s2] = await Promise.all([
      request(app)
        .post('/api/v1/staff')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({ fullName: 'Att Staff 1', email: 'as1@p8.test', password: 'UserPass1' }),
      request(app)
        .post('/api/v1/staff')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({ fullName: 'Att Staff 2', email: 'as2@p8.test', password: 'UserPass1' }),
    ]);
    const staff1Id = s1.body.data.staff.id as string;
    const staff2Id = s2.body.data.staff.id as string;
    const s1Token = (
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'as1@p8.test', password: 'UserPass1' })
    ).body.data.tokens.accessToken as string;

    const todayKey = getDateKeyInTimezone(new Date());
    const futureDate = new Date(Date.now() + 5 * 86400000)
      .toISOString()
      .slice(0, 10);

    // Future attendance rejected
    const futRes = await request(app)
      .post('/api/v1/attendance')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        staffUserId: staff1Id,
        attendanceDate: futureDate,
        status: 'PRESENT',
      });
    expect(futRes.status).toBe(400);

    // STAFF and ACCOUNTANT cannot mark attendance (403)
    expect(
      (
        await request(app)
          .post('/api/v1/attendance')
          .set('Authorization', `Bearer ${s1Token}`)
          .send({
            staffUserId: staff1Id,
            attendanceDate: todayKey,
            status: 'PRESENT',
          })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/attendance')
          .set('Authorization', `Bearer ${officeA.accountantToken}`)
          .send({
            staffUserId: staff1Id,
            attendanceDate: todayKey,
            status: 'PRESENT',
          })
      ).status
    ).toBe(403);

    // OWNER marks Staff 1 PRESENT today
    const markRes = await request(app)
      .post('/api/v1/attendance')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        staffUserId: staff1Id,
        attendanceDate: todayKey,
        status: 'PRESENT',
        notes: 'On time',
      });
    expect(markRes.status).toBe(201);
    const attId = markRes.body.data.attendance.id as string;

    // Duplicate daily entry rejected with 409
    const dupRes = await request(app)
      .post('/api/v1/attendance')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        staffUserId: staff1Id,
        attendanceDate: todayKey,
        status: 'HALF_DAY',
      });
    expect(dupRes.status).toBe(409);

    // Edit attendance -> HALF_DAY
    const editRes = await request(app)
      .patch(`/api/v1/attendance/${attId}`)
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({ status: 'HALF_DAY', notes: 'Left early' });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.attendance.status).toBe('HALF_DAY');

    // Cross-office edit denied (404)
    expect(
      (
        await request(app)
          .patch(`/api/v1/attendance/${attId}`)
          .set('Authorization', `Bearer ${officeB.ownerToken}`)
          .send({ status: 'ABSENT' })
      ).status
    ).toBe(404);

    // STAFF reads own attendance & monthly summary, denied on other staff
    const [ownAtt, ownMonthly, otherAtt] = await Promise.all([
      request(app)
        .get(`/api/v1/attendance/staff/${staff1Id}?month=${todayKey.slice(0, 7)}`)
        .set('Authorization', `Bearer ${s1Token}`),
      request(app)
        .get(`/api/v1/attendance/monthly?month=${todayKey.slice(0, 7)}`)
        .set('Authorization', `Bearer ${s1Token}`),
      request(app)
        .get(`/api/v1/attendance/staff/${staff2Id}`)
        .set('Authorization', `Bearer ${s1Token}`),
    ]);
    expect(ownAtt.status).toBe(200);
    expect(ownAtt.body.data.summary.halfDays).toBe(1);
    expect(ownMonthly.status).toBe(200);
    expect(ownMonthly.body.data.totals.halfDays).toBe(1);
    expect(otherAtt.status).toBe(403);
  });
});
