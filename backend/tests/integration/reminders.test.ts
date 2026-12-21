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

async function setupOffice(app: ReturnType<typeof createApp>, slug: string) {
  const regRes = await request(app)
    .post('/api/v1/auth/register-office')
    .send({
      officeName: `${slug} Advisory`,
      officeEmail: `office-${slug}@rem.test`,
      ownerName: `${slug} Owner`,
      ownerEmail: `owner-${slug}@rem.test`,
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
      email: `acc-${slug}@rem.test`,
      password: 'UserPass1',
      role: 'ACCOUNTANT',
    });
  const accountantId = accRes.body.data.user.id as string;

  const staffRes = await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      fullName: `${slug} Staff`,
      email: `staff-${slug}@rem.test`,
      password: 'UserPass1',
      role: 'STAFF',
    });
  const staffId = staffRes.body.data.user.id as string;

  const accLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `acc-${slug}@rem.test`, password: 'UserPass1' });
  const staffLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `staff-${slug}@rem.test`, password: 'UserPass1' });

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

async function createClient(
  app: ReturnType<typeof createApp>,
  token: string,
  name: string
) {
  const res = await request(app)
    .post('/api/v1/clients')
    .set('Authorization', `Bearer ${token}`)
    .send({ name, mobile: '9876543210', clientType: 'BUSINESS' });
  expect(res.status).toBe(201);
  return res.body.data.client;
}

describe('AccountPro Phase 7 API - Reminders & Deadline Integration', () => {
  it('blocks unauthenticated (401) and STAFF (403) across reminder endpoints', async () => {
    const app = createApp();
    const office = await setupOffice(app, 'rbac');

    const unauth = await Promise.all([
      request(app).get('/api/v1/reminders'),
      request(app).get('/api/v1/reminders/stats'),
      request(app).get('/api/v1/reminders/upcoming'),
      request(app).get('/api/v1/reminders/overdue'),
      request(app).get('/api/v1/reminders/deadlines'),
      request(app).post('/api/v1/reminders').send({}),
    ]);
    for (const r of unauth) expect(r.status).toBe(401);

    const staff = await Promise.all([
      request(app)
        .get('/api/v1/reminders')
        .set('Authorization', `Bearer ${office.staffToken}`),
      request(app)
        .get('/api/v1/reminders/stats')
        .set('Authorization', `Bearer ${office.staffToken}`),
      request(app)
        .get('/api/v1/reminders/deadlines')
        .set('Authorization', `Bearer ${office.staffToken}`),
      request(app)
        .post('/api/v1/reminders')
        .set('Authorization', `Bearer ${office.staffToken}`)
        .send({}),
    ]);
    for (const r of staff) expect(r.status).toBe(403);
  });

  it('creates, updates, completes, cancels reminders, computes upcoming/overdue, and preserves linked GST/ITR status', async () => {
    const app = createApp();
    const office = await setupOffice(app, 'rem');
    const client1 = await createClient(app, office.ownerToken, 'ABC Traders');
    const client2 = await createClient(app, office.ownerToken, 'XYZ Co');

    // Create an ITR for client1
    const itrRes = await request(app)
      .post('/api/v1/income-tax/returns')
      .set('Authorization', `Bearer ${office.ownerToken}`)
      .send({
        clientId: client1.id,
        returnType: 'ITR-3',
        financialYear: '2025-26',
        assessmentYear: '2026-27',
        dueDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
      });
    expect(itrRes.status).toBe(201);
    const itrId = itrRes.body.data.return.id as string;

    // Invalid date rejected
    const badDate = await request(app)
      .post('/api/v1/reminders')
      .set('Authorization', `Bearer ${office.ownerToken}`)
      .send({
        title: 'Bad Date Reminder',
        dueAt: '2026-02-30',
      });
    expect(badDate.status).toBe(400);

    // Assigning to STAFF rejected
    const badAssignee = await request(app)
      .post('/api/v1/reminders')
      .set('Authorization', `Bearer ${office.ownerToken}`)
      .send({
        title: 'Staff Reminder',
        dueAt: new Date(Date.now() + 86400000).toISOString(),
        assignedToId: office.staffId,
      });
    expect(badAssignee.status).toBe(400);

    // Cross-client ITR link rejected with 400
    const crossClientItr = await request(app)
      .post('/api/v1/reminders')
      .set('Authorization', `Bearer ${office.ownerToken}`)
      .send({
        title: 'Mismatch Link',
        clientId: client2.id,
        incomeTaxReturnId: itrId,
        dueAt: new Date(Date.now() + 86400000).toISOString(),
      });
    expect(crossClientItr.status).toBe(400);

    // 1. Overdue reminder (2 days ago) linked to client1 & itrId
    const overdueDueAt = new Date(Date.now() - 2 * 86400000).toISOString();
    const r1 = await request(app)
      .post('/api/v1/reminders')
      .set('Authorization', `Bearer ${office.accountantToken}`)
      .send({
        title: 'Collect ITR Bank Statements',
        description: 'Call proprietor for FY 25-26 statements',
        reminderType: 'ITR_DEADLINE',
        priority: 'URGENT',
        dueAt: overdueDueAt,
        clientId: client1.id,
        incomeTaxReturnId: itrId,
        assignedToId: office.accountantId,
      });
    expect(r1.status).toBe(201);
    const r1Id = r1.body.data.reminder.id as string;
    expect(r1.body.data.reminder.isOverdue).toBe(true);

    // 2. Upcoming reminder (in 2 days)
    const upcomingDueAt = new Date(Date.now() + 2 * 86400000).toISOString();
    const r2 = await request(app)
      .post('/api/v1/reminders')
      .set('Authorization', `Bearer ${office.ownerToken}`)
      .send({
        title: 'GST Follow-up Call',
        reminderType: 'CLIENT_FOLLOW_UP',
        priority: 'HIGH',
        dueAt: upcomingDueAt,
        clientId: client2.id,
        assignedToId: office.ownerId,
      });
    expect(r2.status).toBe(201);
    const r2Id = r2.body.data.reminder.id as string;

    // 3. Reminder to cancel
    const r3 = await request(app)
      .post('/api/v1/reminders')
      .set('Authorization', `Bearer ${office.ownerToken}`)
      .send({
        title: 'Optional Follow-up',
        reminderType: 'GENERAL',
        priority: 'LOW',
        dueAt: new Date(Date.now() + 4 * 86400000).toISOString(),
      });
    expect(r3.status).toBe(201);
    const r3Id = r3.body.data.reminder.id as string;

    // Overdue & Upcoming lists + Derived Deadlines
    const [overdueRes, upcomingRes, deadlinesRes, statsBefore] = await Promise.all([
      request(app)
        .get('/api/v1/reminders/overdue')
        .set('Authorization', `Bearer ${office.ownerToken}`),
      request(app)
        .get('/api/v1/reminders/upcoming?days=7')
        .set('Authorization', `Bearer ${office.ownerToken}`),
      request(app)
        .get('/api/v1/reminders/deadlines?days=14')
        .set('Authorization', `Bearer ${office.ownerToken}`),
      request(app)
        .get('/api/v1/reminders/stats')
        .set('Authorization', `Bearer ${office.ownerToken}`),
    ]);
    expect(overdueRes.status).toBe(200);
    expect(overdueRes.body.data.reminders).toHaveLength(1);
    expect(upcomingRes.status).toBe(200);
    expect(upcomingRes.body.data.reminders).toHaveLength(2);
    expect(deadlinesRes.status).toBe(200);
    expect(deadlinesRes.body.data.upcomingDeadlines).toHaveLength(1); // the ITR due in 5 days
    expect(statsBefore.body.data.stats.pendingCount).toBe(3);
    expect(statsBefore.body.data.stats.overdueCount).toBe(1);

    // Update reminder & follow-up notes
    const updateRes = await request(app)
      .patch(`/api/v1/reminders/${r1Id}`)
      .set('Authorization', `Bearer ${office.ownerToken}`)
      .send({
        followUpNotes: 'Client promised upload by evening',
        assignedToId: office.ownerId,
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.reminder.assignedToId).toBe(office.ownerId);

    // Complete r1 -> MUST NOT mark linked ITR as FILED!
    const completeRes = await request(app)
      .patch(`/api/v1/reminders/${r1Id}/status`)
      .set('Authorization', `Bearer ${office.ownerToken}`)
      .send({
        status: 'COMPLETED',
        followUpNotes: 'Documents received from client',
      });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.reminder.status).toBe('COMPLETED');
    expect(completeRes.body.data.reminder.completedAt).not.toBeNull();

    const itrCheck = await request(app)
      .get(`/api/v1/income-tax/returns/${itrId}`)
      .set('Authorization', `Bearer ${office.ownerToken}`);
    expect(itrCheck.body.data.return.filingStatus).toBe('NOT_STARTED');

    // Cancel r3
    const cancelRes = await request(app)
      .patch(`/api/v1/reminders/${r3Id}/status`)
      .set('Authorization', `Bearer ${office.accountantToken}`)
      .send({ status: 'CANCELLED' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.reminder.status).toBe('CANCELLED');

    // Filter & paginate
    const filterRes = await request(app)
      .get('/api/v1/reminders?status=PENDING&priority=HIGH&page=1&limit=5')
      .set('Authorization', `Bearer ${office.ownerToken}`);
    expect(filterRes.status).toBe(200);
    expect(filterRes.body.data.reminders).toHaveLength(1);
    expect(filterRes.body.data.reminders[0].id).toBe(r2Id);

    const actions = mockPrisma._state.auditLogs.map((a) => a.action);
    expect(actions).toContain('REMINDER_CREATED');
    expect(actions).toContain('REMINDER_ASSIGNED');
    expect(actions).toContain('REMINDER_COMPLETED');
    expect(actions).toContain('REMINDER_CANCELLED');
  });

  it('prevents cross-office reminder access, cross-office linking, and rejects officeId spoofing', async () => {
    const app = createApp();
    const officeA = await setupOffice(app, 'alpha');
    const officeB = await setupOffice(app, 'beta');

    const clientB = await createClient(app, officeB.ownerToken, 'Beta Client');
    const bRem = await request(app)
      .post('/api/v1/reminders')
      .set('Authorization', `Bearer ${officeB.ownerToken}`)
      .send({
        title: 'Beta Secret Reminder',
        clientId: clientB.id,
        dueAt: new Date(Date.now() + 86400000).toISOString(),
      });
    expect(bRem.status).toBe(201);
    const bRemId = bRem.body.data.reminder.id as string;

    // Spoofed officeId rejected
    const spoofed = await request(app)
      .post('/api/v1/reminders')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        officeId: officeB.officeId,
        title: 'Spoofed',
        dueAt: new Date(Date.now() + 86400000).toISOString(),
      });
    expect(spoofed.status).toBe(400);

    // Cross-office client / assignee -> 404
    const crossClient = await request(app)
      .post('/api/v1/reminders')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        title: 'Cross Client',
        clientId: clientB.id,
        dueAt: new Date(Date.now() + 86400000).toISOString(),
      });
    expect(crossClient.status).toBe(404);

    const crossAssignee = await request(app)
      .post('/api/v1/reminders')
      .set('Authorization', `Bearer ${officeA.ownerToken}`)
      .send({
        title: 'Cross Assignee',
        assignedToId: officeB.accountantId,
        dueAt: new Date(Date.now() + 86400000).toISOString(),
      });
    expect(crossAssignee.status).toBe(404);

    // Cross-office read/update/status -> 404
    const crossCalls = await Promise.all([
      request(app)
        .get(`/api/v1/reminders/${bRemId}`)
        .set('Authorization', `Bearer ${officeA.ownerToken}`),
      request(app)
        .patch(`/api/v1/reminders/${bRemId}`)
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({ title: 'Tampered' }),
      request(app)
        .patch(`/api/v1/reminders/${bRemId}/status`)
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({ status: 'CANCELLED' }),
    ]);
    for (const r of crossCalls) expect(r.status).toBe(404);
  });
});
