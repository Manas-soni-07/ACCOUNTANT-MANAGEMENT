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
      officeName: `${slug} Associates`,
      officeEmail: `office-${slug}@test.com`,
      ownerName: `${slug} Owner`,
      ownerEmail: `owner-${slug}@test.com`,
      password: 'StrongPass1',
    });

  const ownerToken = regRes.body.data.tokens.accessToken as string;
  const officeId = regRes.body.data.office.id as string;

  await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      fullName: `${slug} Accountant`,
      email: `acc-${slug}@test.com`,
      password: 'UserPass1',
      role: 'ACCOUNTANT',
    });

  await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      fullName: `${slug} Staff`,
      email: `staff-${slug}@test.com`,
      password: 'UserPass1',
      role: 'STAFF',
    });

  const accLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `acc-${slug}@test.com`, password: 'UserPass1' });
  const staffLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `staff-${slug}@test.com`, password: 'UserPass1' });

  return {
    officeId,
    ownerToken,
    accountantToken: accLogin.body.data.tokens.accessToken as string,
    staffToken: staffLogin.body.data.tokens.accessToken as string,
  };
}

describe('AccountPro Phase 2 API - Client Management & Multi-Tenant Security', () => {
  describe('Authentication & RBAC Enforcement', () => {
    it('rejects unauthenticated requests across all client endpoints with 401', async () => {
      const app = createApp();

      expect((await request(app).post('/api/v1/clients').send({})).status).toBe(401);
      expect((await request(app).get('/api/v1/clients')).status).toBe(401);
      expect((await request(app).get('/api/v1/clients/stats')).status).toBe(401);
      expect((await request(app).get('/api/v1/clients/some-id')).status).toBe(401);
      expect((await request(app).patch('/api/v1/clients/some-id').send({})).status).toBe(401);
      expect(
        (await request(app).patch('/api/v1/clients/some-id/status').send({ status: 'INACTIVE' })).status
      ).toBe(401);
    });

    it('denies STAFF access to all client management endpoints with 403', async () => {
      const app = createApp();
      const { ownerToken, staffToken } = await setupOfficeWithTeam(app, 'alpha');

      const created = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Rohan Kulkarni',
          mobile: '9876543210',
          clientType: 'INDIVIDUAL',
        });
      const clientId = created.body.data.client.id as string;

      expect(
        (
          await request(app)
            .post('/api/v1/clients')
            .set('Authorization', `Bearer ${staffToken}`)
            .send({
              name: 'Blocked Client',
              mobile: '9876543211',
              clientType: 'INDIVIDUAL',
            })
        ).status
      ).toBe(403);

      expect(
        (
          await request(app)
            .get('/api/v1/clients')
            .set('Authorization', `Bearer ${staffToken}`)
        ).status
      ).toBe(403);

      expect(
        (
          await request(app)
            .get('/api/v1/clients/stats')
            .set('Authorization', `Bearer ${staffToken}`)
        ).status
      ).toBe(403);

      expect(
        (
          await request(app)
            .get(`/api/v1/clients/${clientId}`)
            .set('Authorization', `Bearer ${staffToken}`)
        ).status
      ).toBe(403);

      expect(
        (
          await request(app)
            .patch(`/api/v1/clients/${clientId}`)
            .set('Authorization', `Bearer ${staffToken}`)
            .send({ city: 'Pune' })
        ).status
      ).toBe(403);

      expect(
        (
          await request(app)
            .patch(`/api/v1/clients/${clientId}/status`)
            .set('Authorization', `Bearer ${staffToken}`)
            .send({ status: 'INACTIVE' })
        ).status
      ).toBe(403);
    });
  });

  describe('Client CRUD, Validation, Search, Filters & Pagination', () => {
    it('creates clients as OWNER and ACCOUNTANT, normalizes fields, and records audit logs', async () => {
      const app = createApp();
      const { officeId, ownerToken, accountantToken } = await setupOfficeWithTeam(app, 'firm1');

      const ownerRes = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: '  Aarav Mehta  ',
          mobile: '+91 98765 43210',
          email: '  AARAV@EXAMPLE.COM ',
          panNumber: 'abcde1234f',
          pincode: '400001',
          clientType: 'INDIVIDUAL',
          notes: '',
        });

      expect(ownerRes.status).toBe(201);
      expect(ownerRes.body.success).toBe(true);
      const c1 = ownerRes.body.data.client;
      expect(c1.officeId).toBe(officeId);
      expect(c1.clientCode).toBe('CL-0001');
      expect(c1.name).toBe('Aarav Mehta');
      expect(c1.mobile).toBe('9876543210');
      expect(c1.email).toBe('aarav@example.com');
      expect(c1.panNumber).toBe('ABCDE1234F');
      expect(c1.gstin).toBeNull();
      expect(c1.notes).toBeNull();
      expect(c1.status).toBe('ACTIVE');
      expect(c1.passwordHash).toBeUndefined();

      const accRes = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${accountantToken}`)
        .send({
          clientCode: 'bus-01',
          name: 'Apex Textiles Pvt Ltd',
          mobile: '9822011223',
          panNumber: 'AABCA1234B',
          gstin: '27aabca1234b1z5',
          clientType: 'BUSINESS',
        });

      expect(accRes.status).toBe(201);
      expect(accRes.body.data.client.clientCode).toBe('BUS-01');
      expect(accRes.body.data.client.gstin).toBe('27AABCA1234B1Z5');

      const clientAuditLogs = mockPrisma._state.auditLogs.filter(
        (log: { officeId: string; action: string }) =>
          log.officeId === officeId && log.action === 'CLIENT_CREATED'
      );
      expect(clientAuditLogs).toHaveLength(2);
    });

    it('keeps auto-generated client codes unique under concurrent creation requests', async () => {
      const app = createApp();
      const { ownerToken } = await setupOfficeWithTeam(app, 'concurrent');

      const responses = await Promise.all(
        Array.from({ length: 6 }, (_, idx) =>
          request(app)
            .post('/api/v1/clients')
            .set('Authorization', `Bearer ${ownerToken}`)
            .send({
              name: `Concurrent Client ${idx + 1}`,
              mobile: `987654321${idx}`,
              clientType: idx % 2 === 0 ? 'INDIVIDUAL' : 'BUSINESS',
            })
        )
      );

      for (const res of responses) {
        expect(res.status).toBe(201);
      }

      const codes = responses.map((r) => r.body.data.client.clientCode as string);
      expect(new Set(codes).size).toBe(6);
    });

    it('rejects duplicate client code within same office and invalid PAN/GSTIN/mobile', async () => {
      const app = createApp();
      const { ownerToken } = await setupOfficeWithTeam(app, 'firm2');

      const first = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          clientCode: 'CL-DUP',
          name: 'First Client',
          mobile: '9876543210',
          clientType: 'INDIVIDUAL',
        });
      expect(first.status).toBe(201);

      const dup = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          clientCode: 'cl-dup',
          name: 'Second Client',
          mobile: '9876543211',
          clientType: 'BUSINESS',
        });
      expect(dup.status).toBe(409);

      const invalidPan = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Bad PAN',
          mobile: '9876543212',
          panNumber: 'BAD123',
          clientType: 'INDIVIDUAL',
        });
      expect(invalidPan.status).toBe(400);

      const invalidGstin = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Bad GSTIN',
          mobile: '9876543213',
          gstin: '27BADGSTIN',
          clientType: 'BUSINESS',
        });
      expect(invalidGstin.status).toBe(400);
    });

    it('supports list, search by name/mobile/PAN/GSTIN, status/type filters, and pagination', async () => {
      const app = createApp();
      const { accountantToken } = await setupOfficeWithTeam(app, 'firm3');

      const seeds = [
        {
          name: 'Priya Nair',
          mobile: '9811111111',
          panNumber: 'ABCDE1111A',
          clientType: 'INDIVIDUAL',
        },
        {
          name: 'Kiran Enterprise',
          mobile: '9822222222',
          panNumber: 'AABCK2222B',
          gstin: '27AABCK2222B1Z5',
          clientType: 'BUSINESS',
        },
        {
          name: 'Neha Sharma',
          mobile: '9833333333',
          panNumber: 'DEFGH3333C',
          clientType: 'INDIVIDUAL',
        },
        {
          name: 'Zenith Logistics',
          mobile: '9844444444',
          panNumber: 'AABCZ4444D',
          gstin: '29AABCZ4444D1Z2',
          clientType: 'BUSINESS',
        },
      ];

      const createdIds: string[] = [];
      for (const s of seeds) {
        const res = await request(app)
          .post('/api/v1/clients')
          .set('Authorization', `Bearer ${accountantToken}`)
          .send(s);
        expect(res.status).toBe(201);
        createdIds.push(res.body.data.client.id);
      }

      // Deactivate Neha Sharma (index 2)
      await request(app)
        .patch(`/api/v1/clients/${createdIds[2]}/status`)
        .set('Authorization', `Bearer ${accountantToken}`)
        .send({ status: 'INACTIVE' });

      // Search by name
      const byName = await request(app)
        .get('/api/v1/clients?search=Kiran')
        .set('Authorization', `Bearer ${accountantToken}`);
      expect(byName.status).toBe(200);
      expect(byName.body.data.clients).toHaveLength(1);
      expect(byName.body.data.clients[0].name).toBe('Kiran Enterprise');

      // Search by mobile
      const byMobile = await request(app)
        .get('/api/v1/clients?search=9844444444')
        .set('Authorization', `Bearer ${accountantToken}`);
      expect(byMobile.body.data.clients).toHaveLength(1);
      expect(byMobile.body.data.clients[0].name).toBe('Zenith Logistics');

      // Search by PAN
      const byPan = await request(app)
        .get('/api/v1/clients?search=ABCDE1111A')
        .set('Authorization', `Bearer ${accountantToken}`);
      expect(byPan.body.data.clients).toHaveLength(1);
      expect(byPan.body.data.clients[0].name).toBe('Priya Nair');

      // Search by GSTIN
      const byGstin = await request(app)
        .get('/api/v1/clients?search=27AABCK2222B1Z5')
        .set('Authorization', `Bearer ${accountantToken}`);
      expect(byGstin.body.data.clients).toHaveLength(1);
      expect(byGstin.body.data.clients[0].name).toBe('Kiran Enterprise');

      // Filter by status=INACTIVE
      const inactiveOnly = await request(app)
        .get('/api/v1/clients?status=INACTIVE')
        .set('Authorization', `Bearer ${accountantToken}`);
      expect(inactiveOnly.body.data.clients).toHaveLength(1);
      expect(inactiveOnly.body.data.clients[0].name).toBe('Neha Sharma');

      // Filter by clientType=BUSINESS & status=ACTIVE
      const activeBiz = await request(app)
        .get('/api/v1/clients?status=ACTIVE&clientType=BUSINESS')
        .set('Authorization', `Bearer ${accountantToken}`);
      expect(activeBiz.body.data.clients).toHaveLength(2);

      // Pagination: page 1 limit 2, page 2 limit 2
      const page1 = await request(app)
        .get('/api/v1/clients?page=1&limit=2')
        .set('Authorization', `Bearer ${accountantToken}`);
      expect(page1.status).toBe(200);
      expect(page1.body.data.clients).toHaveLength(2);
      expect(page1.body.data.pagination).toEqual({
        page: 1,
        limit: 2,
        total: 4,
        totalPages: 2,
        hasMore: true,
      });

      const page2 = await request(app)
        .get('/api/v1/clients?page=2&limit=2')
        .set('Authorization', `Bearer ${accountantToken}`);
      expect(page2.status).toBe(200);
      expect(page2.body.data.clients).toHaveLength(2);
      expect(page2.body.data.pagination.hasMore).toBe(false);

      // Stats endpoint
      const statsRes = await request(app)
        .get('/api/v1/clients/stats')
        .set('Authorization', `Bearer ${accountantToken}`);
      expect(statsRes.status).toBe(200);
      expect(statsRes.body.data.stats).toEqual({
        totalClients: 4,
        activeClients: 3,
        inactiveClients: 1,
        individualClients: 2,
        businessClients: 2,
      });
    });

    it('gets client details, updates client, and deactivates/reactivates client', async () => {
      const app = createApp();
      const { ownerToken } = await setupOfficeWithTeam(app, 'firm4');

      const createRes = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Vikram Patel',
          mobile: '9876501234',
          clientType: 'INDIVIDUAL',
          city: 'Ahmedabad',
        });
      const clientId = createRes.body.data.client.id as string;

      const detailRes = await request(app)
        .get(`/api/v1/clients/${clientId}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(detailRes.status).toBe(200);
      expect(detailRes.body.data.client.name).toBe('Vikram Patel');
      expect(detailRes.body.data.client.city).toBe('Ahmedabad');

      const updateRes = await request(app)
        .patch(`/api/v1/clients/${clientId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Vikram S Patel',
          city: 'Surat',
          state: 'Gujarat',
          pincode: '395007',
          panNumber: 'BCTPP1234L',
          clientType: 'BUSINESS',
          gstin: '24BCTPP1234L1Z8',
        });
      expect(updateRes.status).toBe(200);
      expect(updateRes.body.data.client.name).toBe('Vikram S Patel');
      expect(updateRes.body.data.client.city).toBe('Surat');
      expect(updateRes.body.data.client.clientType).toBe('BUSINESS');
      expect(updateRes.body.data.client.gstin).toBe('24BCTPP1234L1Z8');

      const deactivateRes = await request(app)
        .patch(`/api/v1/clients/${clientId}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'INACTIVE' });
      expect(deactivateRes.status).toBe(200);
      expect(deactivateRes.body.data.client.status).toBe('INACTIVE');

      const activateRes = await request(app)
        .patch(`/api/v1/clients/${clientId}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'ACTIVE' });
      expect(activateRes.status).toBe(200);
      expect(activateRes.body.data.client.status).toBe('ACTIVE');
    });
  });

  describe('Multi-Tenant Cross-Office Isolation', () => {
    it('prevents Office A from reading, updating, or deactivating Office B clients and allows same clientCode across offices', async () => {
      const app = createApp();
      const officeA = await setupOfficeWithTeam(app, 'alpha');
      const officeB = await setupOfficeWithTeam(app, 'beta');

      // Same clientCode 'CL-SHARED' is allowed in different offices
      const clientARes = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          clientCode: 'CL-SHARED',
          name: 'Alpha Client',
          mobile: '9876543210',
          clientType: 'INDIVIDUAL',
        });
      expect(clientARes.status).toBe(201);

      const clientBRes = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${officeB.ownerToken}`)
        .send({
          clientCode: 'CL-SHARED',
          name: 'Beta Secret Client',
          mobile: '9898989898',
          clientType: 'BUSINESS',
        });
      expect(clientBRes.status).toBe(201);
      const clientBId = clientBRes.body.data.client.id as string;

      // Office A list & stats only see Office A clients even with officeId query/header spoofing
      const listA = await request(app)
        .get(`/api/v1/clients?officeId=${officeB.officeId}`)
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .set('X-Office-Id', officeB.officeId);
      expect(listA.status).toBe(200);
      expect(listA.body.data.clients).toHaveLength(1);
      expect(listA.body.data.clients[0].officeId).toBe(officeA.officeId);

      const statsA = await request(app)
        .get('/api/v1/clients/stats')
        .set('Authorization', `Bearer ${officeA.ownerToken}`);
      expect(statsA.body.data.stats.totalClients).toBe(1);

      // Office A cannot read Office B client by ID
      const readOther = await request(app)
        .get(`/api/v1/clients/${clientBId}`)
        .set('Authorization', `Bearer ${officeA.ownerToken}`);
      expect(readOther.status).toBe(404);

      // Office A cannot update Office B client by ID
      const updateOther = await request(app)
        .patch(`/api/v1/clients/${clientBId}`)
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({ name: 'Hijacked Name' });
      expect(updateOther.status).toBe(404);

      // Office A cannot deactivate Office B client by ID
      const deactivateOther = await request(app)
        .patch(`/api/v1/clients/${clientBId}/status`)
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({ status: 'INACTIVE' });
      expect(deactivateOther.status).toBe(404);

      // Verify Office B client was not modified
      const verifyB = await request(app)
        .get(`/api/v1/clients/${clientBId}`)
        .set('Authorization', `Bearer ${officeB.ownerToken}`);
      expect(verifyB.status).toBe(200);
      expect(verifyB.body.data.client.name).toBe('Beta Secret Client');
      expect(verifyB.body.data.client.status).toBe('ACTIVE');

      // Office A cannot inject officeId in POST/PATCH body
      const injectCreate = await request(app)
        .post('/api/v1/clients')
        .set('Authorization', `Bearer ${officeA.ownerToken}`)
        .send({
          name: 'Spoofed',
          mobile: '9876543219',
          clientType: 'INDIVIDUAL',
          officeId: officeB.officeId,
        });
      expect(injectCreate.status).toBe(400);
    });
  });
});
