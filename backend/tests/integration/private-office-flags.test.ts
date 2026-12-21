import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleCode, SubscriptionPlanCode, SubscriptionStatus } from '../../src/generated/prisma';
import { createInMemoryPrisma } from '../helpers/inMemoryPrisma';

const mockPrisma = createInMemoryPrisma();

vi.mock('../../src/config/prisma', () => ({
  prisma: mockPrisma,
  checkDatabaseHealth: async () => true,
  disconnectDatabase: async () => {},
}));

let createApp: typeof import('../../src/app').createApp;
let hashPassword: typeof import('../../src/utils/password').hashPassword;
let signAccessToken: typeof import('../../src/utils/tokens').signAccessToken;
let signPlatformAdminAccessToken: typeof import('../../src/utils/platformTokens').signPlatformAdminAccessToken;
let getBillingProvider: typeof import('../../src/billing/billingProvider').getBillingProvider;

const FEATURE_KEYS = [
  'FEATURE_SAAS_BILLING',
  'FEATURE_SUPER_ADMIN',
  'FEATURE_PUBLIC_OFFICE_REGISTRATION',
  'FEATURE_SUBSCRIPTION_ENFORCEMENT',
  'FEATURE_STAFF_MANAGEMENT',
  'FEATURE_STAFF_ATTENDANCE',
  'FEATURE_STAFF_ASSIGNMENTS',
  'FEATURE_STAFF_WORKLOAD_REPORTS',
  'FEATURE_ADVANCED_REPORTS',
  'FEATURE_DOCUMENT_UPLOADS',
] as const;

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'mysql://test:test@localhost:4000/accountpro';
  process.env.JWT_ACCESS_SECRET = 'test-access-secret-must-be-at-least-32-characters-long';
  process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-must-be-at-least-32-characters-long';
  process.env.BCRYPT_ROUNDS = '4';
  for (const key of FEATURE_KEYS) {
    delete process.env[key];
  }
  delete process.env.BILLING_PROVIDER;

  const appMod = await import('../../src/app');
  createApp = appMod.createApp;
  const pwdMod = await import('../../src/utils/password');
  hashPassword = pwdMod.hashPassword;
  const tokMod = await import('../../src/utils/tokens');
  signAccessToken = tokMod.signAccessToken;
  const pTokMod = await import('../../src/utils/platformTokens');
  signPlatformAdminAccessToken = pTokMod.signPlatformAdminAccessToken;
  const billingMod = await import('../../src/billing/billingProvider');
  getBillingProvider = billingMod.getBillingProvider;
});

beforeEach(() => {
  mockPrisma._reset();
  for (const key of FEATURE_KEYS) {
    delete process.env[key];
  }
});

async function seedPrivateOffice(slug = 'private') {
  const [ownerRole, accountantRole, staffRole] = await Promise.all([
    mockPrisma.role.upsert({
      where: { code: RoleCode.OWNER },
      update: {},
      create: { code: RoleCode.OWNER, name: 'Owner', description: 'Owner' },
    }),
    mockPrisma.role.upsert({
      where: { code: RoleCode.ACCOUNTANT },
      update: {},
      create: { code: RoleCode.ACCOUNTANT, name: 'Accountant', description: 'Accountant' },
    }),
    mockPrisma.role.upsert({
      where: { code: RoleCode.STAFF },
      update: {},
      create: { code: RoleCode.STAFF, name: 'Staff', description: 'Staff' },
    }),
  ]);

  const office = await mockPrisma.office.create({
    data: {
      name: `${slug} Tax Consultancy`,
      code: `${slug.toUpperCase()}-001`,
      email: `office@${slug}.test`,
    },
  });

  const passwordHash = await hashPassword('PrivatePass1!');
  const owner = await mockPrisma.user.create({
    data: {
      officeId: office.id,
      roleId: ownerRole.id,
      fullName: `${slug} Owner`,
      email: `owner@${slug}.test`,
      passwordHash,
    },
  });
  const accountant = await mockPrisma.user.create({
    data: {
      officeId: office.id,
      roleId: accountantRole.id,
      fullName: `${slug} Accountant`,
      email: `accountant@${slug}.test`,
      passwordHash,
    },
  });
  const staff = await mockPrisma.user.create({
    data: {
      officeId: office.id,
      roleId: staffRole.id,
      fullName: `${slug} Staff`,
      email: `staff@${slug}.test`,
      passwordHash,
    },
  });

  return { office, owner, accountant, staff };
}

describe('Private Single-Office Mode (Default Feature Flags Disabled)', () => {
  it('blocks public office registration, SaaS billing, onboarding, Super Admin, mock billing, staff, attendance, assignments, and advanced reports', async () => {
    const app = createApp();
    const { office, owner, staff } = await seedPrivateOffice();
    const ownerToken = signAccessToken({ sub: owner.id, officeId: office.id, role: RoleCode.OWNER });
    const adminToken = signPlatformAdminAccessToken('admin_1');

    // Mock billing disabled by default
    expect(() => getBillingProvider()).toThrow(/disabled/i);

    // Public office registration blocked
    const reg = await request(app).post('/api/v1/auth/register-office').send({
      officeName: 'New Public Firm',
      officeEmail: 'public@firm.test',
      ownerName: 'Public Owner',
      ownerEmail: 'owner@public.test',
      password: 'Password123!',
    });
    expect(reg.status).toBe(403);
    expect(reg.body.error.code).toBe('FEATURE_DISABLED');

    // SaaS billing endpoints blocked
    for (const [method, url] of [
      ['get', '/api/v1/billing/plans'],
      ['post', '/api/v1/billing/webhooks/dev_mock'],
      ['get', '/api/v1/billing/subscription'],
      ['get', '/api/v1/billing/payments'],
      ['post', '/api/v1/billing/change-plan'],
      ['post', '/api/v1/billing/checkout'],
      ['post', '/api/v1/billing/dev-confirm'],
      ['post', '/api/v1/billing/cancel'],
      ['get', '/api/v1/office/onboarding'],
    ] as const) {
      const res = await request(app)[method](url).set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status, `${method.toUpperCase()} ${url}`).toBe(403);
      expect(res.body.error.code).toBe('FEATURE_DISABLED');
    }

    // Platform Super Admin endpoints blocked
    for (const [method, url] of [
      ['post', '/api/v1/admin/auth/login'],
      ['post', '/api/v1/admin/auth/refresh'],
      ['post', '/api/v1/admin/auth/logout'],
      ['get', '/api/v1/admin/auth/me'],
      ['get', '/api/v1/admin/dashboard'],
      ['get', '/api/v1/admin/offices'],
      ['get', '/api/v1/admin/plans'],
      ['get', '/api/v1/admin/audit-logs'],
    ] as const) {
      const res = await request(app)[method](url).set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, `${method.toUpperCase()} ${url}`).toBe(403);
      expect(res.body.error.code).toBe('FEATURE_DISABLED');
    }

    // Staff, assignments, attendance endpoints blocked
    for (const [method, url] of [
      ['get', '/api/v1/staff'],
      ['post', '/api/v1/staff'],
      ['get', '/api/v1/staff/me'],
      ['get', '/api/v1/staff/assignments'],
      ['post', '/api/v1/staff/assignments'],
      ['get', `/api/v1/staff/${staff.id}`],
      ['get', `/api/v1/staff/${staff.id}/workload`],
      ['get', `/api/v1/staff/${staff.id}/assignments`],
      ['get', `/api/v1/staff/${staff.id}/attendance`],
      ['get', '/api/v1/attendance'],
      ['post', '/api/v1/attendance'],
      ['get', '/api/v1/attendance/today'],
      ['get', '/api/v1/attendance/stats'],
      ['get', '/api/v1/attendance/monthly'],
    ] as const) {
      const res = await request(app)[method](url).set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status, `${method.toUpperCase()} ${url}`).toBe(403);
      expect(res.body.error.code).toBe('FEATURE_DISABLED');
    }

    // Disabled reports (staff workload, attendance, activity) & CSV exports blocked
    for (const url of [
      '/api/v1/reports/staff-workload',
      '/api/v1/reports/staff-workload/export',
      '/api/v1/reports/attendance',
      '/api/v1/reports/attendance/export',
      '/api/v1/reports/activity',
      '/api/v1/reports/activity/export',
    ]) {
      const res = await request(app).get(url).set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status, `GET ${url}`).toBe(403);
      expect(res.body.error.code).toBe('FEATURE_DISABLED');
    }
  });

  it('allows only OWNER and ACCOUNTANT accounts, blocks STAFF login/access/creation, and preserves office isolation', async () => {
    const app = createApp();
    const officeA = await seedPrivateOffice('officea');
    const officeB = await seedPrivateOffice('officeb');

    // OWNER and ACCOUNTANT can log in
    const ownerLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'owner@officea.test',
      password: 'PrivatePass1!',
    });
    expect(ownerLogin.status).toBe(200);
    const ownerToken = ownerLogin.body.data.tokens.accessToken as string;

    const accLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'accountant@officea.test',
      password: 'PrivatePass1!',
    });
    expect(accLogin.status).toBe(200);
    const accToken = accLogin.body.data.tokens.accessToken as string;

    // STAFF cannot log in or use an existing JWT
    const staffLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'staff@officea.test',
      password: 'PrivatePass1!',
    });
    expect(staffLogin.status).toBe(403);
    expect(staffLogin.body.error.code).toBe('FEATURE_DISABLED');

    const staffJwt = signAccessToken({
      sub: officeA.staff.id,
      officeId: officeA.office.id,
      role: RoleCode.STAFF,
    });
    const staffMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${staffJwt}`);
    expect(staffMe.status).toBe(403);
    expect(staffMe.body.error.code).toBe('FEATURE_DISABLED');

    // OWNER cannot create or modify STAFF users or list them
    const createStaff = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fullName: 'Blocked Staff',
        email: 'newstaff@officea.test',
        password: 'UserPass1!',
        role: 'STAFF',
      });
    expect(createStaff.status).toBe(403);
    expect(createStaff.body.error.code).toBe('FEATURE_DISABLED');

    const listUsers = await request(app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(listUsers.status).toBe(200);
    expect(listUsers.body.data.users.map((u: { role: string }) => u.role)).toEqual(
      expect.arrayContaining(['OWNER', 'ACCOUNTANT'])
    );
    expect(listUsers.body.data.users.some((u: { role: string }) => u.role === 'STAFF')).toBe(
      false
    );

    const listStaffRole = await request(app)
      .get('/api/v1/users?role=STAFF')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(listStaffRole.status).toBe(403);

    // Office summary omits SaaS subscription object when billing is disabled
    const officeSummary = await request(app)
      .get('/api/v1/office/me')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(officeSummary.status).toBe(200);
    expect(officeSummary.body.data.office.subscription).toBeUndefined();

    // RBAC & office isolation remain intact
    expect(
      (await request(app).get('/api/v1/users').set('Authorization', `Bearer ${accToken}`)).status
    ).toBe(403);

    const clientBRes = await request(app)
      .post('/api/v1/clients')
      .set(
        'Authorization',
        `Bearer ${signAccessToken({
          sub: officeB.owner.id,
          officeId: officeB.office.id,
          role: RoleCode.OWNER,
        })}`
      )
      .send({
        name: 'Office B Client',
        clientType: 'INDIVIDUAL',
        mobile: '9876543210',
      });
    expect(clientBRes.status).toBe(201);

    const crossOffice = await request(app)
      .get(`/api/v1/clients/${clientBRes.body.data.client.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(crossOffice.status).toBe(404);
  });

  it('bypasses subscription expiry and plan quotas while keeping basic reports, CSV exports, and office suspension active', async () => {
    const app = createApp();
    const { office, owner } = await seedPrivateOffice('quota');
    const ownerToken = signAccessToken({ sub: owner.id, officeId: office.id, role: RoleCode.OWNER });

    // Seed an expired FREE plan subscription (maxClients=5, allowAdvancedReports=false, allowCsvExport=false)
    const freePlan = await mockPrisma.subscriptionPlan.upsert({
      where: { code: SubscriptionPlanCode.FREE },
      update: {},
      create: {
        code: SubscriptionPlanCode.FREE,
        name: 'Free Expired',
        description: 'Expired test plan',
        monthlyPriceInr: '0.00',
        annualPriceInr: '0.00',
        trialDays: 0,
        gracePeriodDays: 0,
        maxClients: 5,
        maxStaff: 1,
        maxStorageBytes: BigInt(1024),
        allowAdvancedReports: false,
        allowCsvExport: false,
        isActive: true,
        isDefaultTrial: false,
        sortOrder: 1,
      },
    });
    await mockPrisma.officeSubscription.create({
      data: {
        officeId: office.id,
        planId: freePlan.id,
        status: SubscriptionStatus.EXPIRED,
        currentPeriodStart: new Date('2024-01-01T00:00:00Z'),
        currentPeriodEnd: new Date('2024-01-15T00:00:00Z'),
        graceEndsAt: new Date('2024-01-15T00:00:00Z'),
      },
    });

    // Can create more than 5 clients despite expired FREE plan
    for (let i = 1; i <= 6; i += 1) {
      const res = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: `Client ${i}`,
          clientType: 'INDIVIDUAL',
          mobile: `987654320${i}`,
        });
      expect(res.status, `create client ${i}`).toBe(201);
    }

    // All 9 retained basic reports and CSV exports remain accessible
    for (const url of [
      '/api/v1/reports/overview',
      '/api/v1/reports/overview/export',
      '/api/v1/reports/clients',
      '/api/v1/reports/gst',
      '/api/v1/reports/income-tax',
      '/api/v1/reports/services',
      '/api/v1/reports/payments',
      '/api/v1/reports/outstanding',
      '/api/v1/reports/documents',
      '/api/v1/reports/reminders',
    ]) {
      const res = await request(app).get(url).set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status, `GET ${url}`).toBe(200);
    }

    // Office suspension still blocks access even when subscription enforcement is disabled
    await mockPrisma.office.update({
      where: { id: office.id },
      data: { isSuspended: true, suspendedReason: 'Security hold' },
    });
    const blocked = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(blocked.status).toBe(401);
    expect(blocked.body.error.code).toBe('OFFICE_SUSPENDED');
  });

  it('blocks file upload/storage endpoints by default while enabling document checklist templates, persistence, N/A completion math, tenant isolation, and today task counts', async () => {
    const app = createApp();
    const officeA = await seedPrivateOffice('chka');
    const officeB = await seedPrivateOffice('chkb');
    const tokenA = signAccessToken({
      sub: officeA.owner.id,
      officeId: officeA.office.id,
      role: RoleCode.OWNER,
    });
    const tokenB = signAccessToken({
      sub: officeB.owner.id,
      officeId: officeB.office.id,
      role: RoleCode.OWNER,
    });

    // File upload & vault endpoints are disabled by default
    for (const [method, url] of [
      ['get', '/api/v1/documents'],
      ['get', '/api/v1/documents/expiring'],
      ['post', '/api/v1/documents/upload'],
      ['get', '/api/v1/documents/doc_1/download'],
      ['patch', '/api/v1/documents/doc_1/archive'],
    ] as const) {
      const res = await request(app)[method](url).set('Authorization', `Bearer ${tokenA}`);
      expect(res.status, `${method.toUpperCase()} ${url}`).toBe(403);
      expect(res.body.error.code).toBe('FEATURE_DISABLED');
    }

    // Create a client in Office A and Office B
    const clientARes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Checklist Client A', clientType: 'INDIVIDUAL', mobile: '9876543001' });
    expect(clientARes.status).toBe(201);
    const clientAId = clientARes.body.data.client.id as string;

    const clientBRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ name: 'Checklist Client B', clientType: 'INDIVIDUAL', mobile: '9876543002' });
    expect(clientBRes.status).toBe(201);
    const clientBId = clientBRes.body.data.client.id as string;

    // 8 service-specific checklist templates available
    const tplRes = await request(app)
      .get('/api/v1/documents/checklist/templates')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(tplRes.status).toBe(200);
    expect(tplRes.body.data.templates.map((t: { type: string }) => t.type)).toEqual([
      'INDIVIDUAL_ITR',
      'BUSINESS_ITR',
      'GST',
      'TDS',
      'PAN',
      'TAN',
      'BUSINESS_REGISTRATION',
      'CUSTOM_SERVICE',
    ]);

    // Apply INDIVIDUAL_ITR template idempotently
    const apply1 = await request(app)
      .post('/api/v1/documents/checklist/apply-template')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ clientId: clientAId, templateType: 'INDIVIDUAL_ITR' });
    expect(apply1.status).toBe(201);
    expect(apply1.body.data.addedCount).toBe(7);

    const apply2 = await request(app)
      .post('/api/v1/documents/checklist/apply-template')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ clientId: clientAId, templateType: 'INDIVIDUAL_ITR' });
    expect(apply2.status).toBe(201);
    expect(apply2.body.data.addedCount).toBe(0);
    expect(apply2.body.data.skippedCount).toBe(7);

    const items = apply1.body.data.items as Array<{ id: string }>;
    // Mark 3 received and 1 NOT_APPLICABLE -> applicable = 6, completion = Math.round(3/6*100) = 50%
    for (let i = 0; i < 3; i += 1) {
      const r = await request(app)
        .patch(`/api/v1/documents/requests/${items[i]!.id}/status`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ status: 'RECEIVED' });
      expect(r.status).toBe(200);
    }
    const naRes = await request(app)
      .patch(`/api/v1/documents/requests/${items[3]!.id}/status`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ status: 'NOT_APPLICABLE' });
    expect(naRes.status).toBe(200);

    // Edit note on one item
    const editRes = await request(app)
      .patch(`/api/v1/documents/requests/${items[4]!.id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ description: 'Client will share copy tomorrow' });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.request.description).toBe('Client will share copy tomorrow');

    // Verify persistence and exact completion math
    const clientChk = await request(app)
      .get(`/api/v1/documents/checklist/clients/${clientAId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(clientChk.status).toBe(200);
    expect(clientChk.body.data.summary.receivedCount).toBe(3);
    expect(clientChk.body.data.summary.pendingCount).toBe(3);
    expect(clientChk.body.data.summary.notApplicableCount).toBe(1);
    expect(clientChk.body.data.summary.applicableCount).toBe(6);
    expect(clientChk.body.data.summary.completionPercent).toBe(50);

    // Overview endpoint includes real office totals
    const overview = await request(app)
      .get('/api/v1/documents/checklist/clients')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(overview.status).toBe(200);
    expect(overview.body.data.officeTotals.completionPercent).toBe(50);

    // Cross-office isolation enforced on checklist
    const crossRead = await request(app)
      .get(`/api/v1/documents/checklist/clients/${clientBId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(crossRead.status).toBe(404);

    const crossApply = await request(app)
      .post('/api/v1/documents/checklist/apply-template')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ clientId: clientBId, templateType: 'GST' });
    expect(crossApply.status).toBe(404);

    // Today's Tasks count verified via /reminders/stats
    const remCreate = await request(app)
      .post('/api/v1/reminders')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Call client today',
        reminderType: 'CLIENT_FOLLOW_UP',
        priority: 'HIGH',
        dueAt: new Date().toISOString(),
        clientId: clientAId,
      });
    expect(remCreate.status).toBe(201);

    const remStats = await request(app)
      .get('/api/v1/reminders/stats')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(remStats.status).toBe(200);
    expect(remStats.body.data.stats.dueTodayCount).toBe(1);
  });
});
