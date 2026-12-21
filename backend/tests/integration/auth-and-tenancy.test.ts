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
  process.env.JWT_ACCESS_SECRET = 'test-access-secret-must-be-at-least-32-characters-long';
  process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-must-be-at-least-32-characters-long';
  process.env.BCRYPT_ROUNDS = '4';

  const mod = await import('../../src/app');
  createApp = mod.createApp;
});

beforeEach(() => {
  mockPrisma._reset();
});

async function registerOffice(
  app: ReturnType<typeof createApp>,
  overrides: Partial<{
    officeName: string;
    officeEmail: string;
    ownerName: string;
    ownerEmail: string;
    password: string;
  }> = {}
) {
  return request(app)
    .post('/api/v1/auth/register-office')
    .send({
      officeName: overrides.officeName ?? 'Sharma & Associates',
      officeEmail: overrides.officeEmail ?? 'office@sharma.test',
      ownerName: overrides.ownerName ?? 'Rajesh Sharma',
      ownerEmail: overrides.ownerEmail ?? 'rajesh@sharma.test',
      password: overrides.password ?? 'StrongPass1',
    });
}

describe('AccountPro Phase 1 API - Auth, RBAC & Multi-Tenant Isolation', () => {
  it('returns healthy status from health check endpoints', async () => {
    const app = createApp();
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.database).toBe('connected');
  });

  describe('Office Registration', () => {
    it('registers a new office and automatically assigns OWNER role to first user', async () => {
      const app = createApp();
      const res = await registerOffice(app);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.role).toBe('OWNER');
      expect(res.body.data.user.officeId).toBe(res.body.data.office.id);
      expect(res.body.data.user.email).toBe('rajesh@sharma.test');
      expect(res.body.data.user.passwordHash).toBeUndefined();
      expect(res.body.data.office.name).toBe('Sharma & Associates');
      expect(res.body.data.tokens.accessToken).toBeTruthy();
      expect(res.body.data.tokens.refreshToken).toBeTruthy();
      expect(mockPrisma._state.offices).toHaveLength(1);
      expect(mockPrisma._state.users).toHaveLength(1);
    });

    it('rolls back office creation atomically with no orphan office if owner creation fails', async () => {
      const app = createApp();
      const spy = vi
        .spyOn(mockPrisma.user, 'create')
        .mockRejectedValueOnce(new Error('Simulated owner creation failure'));

      const res = await registerOffice(app, {
        officeEmail: 'rollback@sharma.test',
        ownerEmail: 'rollback-owner@sharma.test',
      });

      spy.mockRestore();
      expect(res.status).toBe(500);
      expect(mockPrisma._state.offices).toHaveLength(0);
      expect(mockPrisma._state.users).toHaveLength(0);
      expect(mockPrisma._state.refreshTokens).toHaveLength(0);
    });

    it('rejects duplicate office or owner email with 409 Conflict', async () => {
      const app = createApp();
      await registerOffice(app);

      const dupOffice = await registerOffice(app, {
        ownerEmail: 'other@sharma.test',
      });
      expect(dupOffice.status).toBe(409);

      const dupOwner = await registerOffice(app, {
        officeEmail: 'office2@sharma.test',
      });
      expect(dupOwner.status).toBe(409);
      expect(mockPrisma._state.offices).toHaveLength(1);
    });

    it('blocks registering into an existing office or injecting role on public registration', async () => {
      const app = createApp();
      const first = await registerOffice(app);
      const existingOfficeId = first.body.data.office.id;

      const attack = await request(app)
        .post('/api/v1/auth/register-office')
        .send({
          officeName: 'Hijack Office',
          officeEmail: 'hijack@test.com',
          ownerName: 'Attacker',
          ownerEmail: 'attacker@test.com',
          password: 'Password1',
          officeId: existingOfficeId,
        });
      expect(attack.status).toBe(400);
    });
  });

  describe('Login & Incorrect Password', () => {
    it('logs in with valid credentials and returns profile via /auth/me', async () => {
      const app = createApp();
      await registerOffice(app);

      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email: 'rajesh@sharma.test',
        password: 'StrongPass1',
      });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.data.tokens.accessToken).toBeTruthy();

      const meRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${loginRes.body.data.tokens.accessToken}`);

      expect(meRes.status).toBe(200);
      expect(meRes.body.data.user.email).toBe('rajesh@sharma.test');
      expect(meRes.body.data.user.role).toBe('OWNER');
    });

    it('rejects incorrect password and unknown emails with 401', async () => {
      const app = createApp();
      await registerOffice(app);

      const badPass = await request(app).post('/api/v1/auth/login').send({
        email: 'rajesh@sharma.test',
        password: 'WrongPassword1',
      });
      expect(badPass.status).toBe(401);

      const unknownEmail = await request(app).post('/api/v1/auth/login').send({
        email: 'nobody@sharma.test',
        password: 'StrongPass1',
      });
      expect(unknownEmail.status).toBe(401);
    });
  });

  describe('Refresh Token Rotation, Reuse Detection & Logout', () => {
    it('rotates refresh tokens and revokes token family on replay attack', async () => {
      const app = createApp();
      const reg = await registerOffice(app);
      const token1 = reg.body.data.tokens.refreshToken as string;

      const refresh1 = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: token1 });
      expect(refresh1.status).toBe(200);
      const token2 = refresh1.body.data.tokens.refreshToken as string;
      expect(token2).not.toBe(token1);

      // Replaying old token1 must fail and revoke token2 as well
      const replay = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: token1 });
      expect(replay.status).toBe(401);

      // Token2 from the compromised family must now also be revoked
      const afterCompromise = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: token2 });
      expect(afterCompromise.status).toBe(401);
    });

    it('revokes refresh token on logout and blocks subsequent refresh', async () => {
      const app = createApp();
      const reg = await registerOffice(app);
      const { accessToken, refreshToken } = reg.body.data.tokens;

      const logoutRes = await request(app)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ refreshToken });
      expect(logoutRes.status).toBe(200);

      const refreshAfterLogout = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken });
      expect(refreshAfterLogout.status).toBe(401);
    });
  });

  describe('Role-Based Access Control & User Management', () => {
    it('allows OWNER to create ACCOUNTANT/STAFF, list users, and deactivate/reactivate them', async () => {
      const app = createApp();
      const reg = await registerOffice(app);
      const ownerToken = reg.body.data.tokens.accessToken as string;

      const createAcc = await request(app)
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          fullName: 'Anita Accountant',
          email: 'anita@sharma.test',
          password: 'UserPass1',
          role: 'ACCOUNTANT',
        });
      expect(createAcc.status).toBe(201);
      expect(createAcc.body.data.user.role).toBe('ACCOUNTANT');

      const createStaff = await request(app)
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          fullName: 'Suresh Staff',
          email: 'suresh@sharma.test',
          password: 'UserPass1',
          role: 'STAFF',
        });
      expect(createStaff.status).toBe(201);
      expect(createStaff.body.data.user.role).toBe('STAFF');

      const listRes = await request(app)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data.users).toHaveLength(3);

      // Deactivate staff user
      const staffId = createStaff.body.data.user.id as string;
      const deactivateRes = await request(app)
        .patch(`/api/v1/users/${staffId}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ isActive: false });
      expect(deactivateRes.status).toBe(200);
      expect(deactivateRes.body.data.user.isActive).toBe(false);

      // Deactivated staff cannot log in
      const staffLogin = await request(app).post('/api/v1/auth/login').send({
        email: 'suresh@sharma.test',
        password: 'UserPass1',
      });
      expect(staffLogin.status).toBe(401);

      // Reactivate staff user
      const reactivateRes = await request(app)
        .patch(`/api/v1/users/${staffId}/status`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ isActive: true });
      expect(reactivateRes.status).toBe(200);
      expect(reactivateRes.body.data.user.isActive).toBe(true);
    });

    it('blocks ACCOUNTANT and STAFF from user management and privilege escalation', async () => {
      const app = createApp();
      const reg = await registerOffice(app);
      const ownerToken = reg.body.data.tokens.accessToken as string;

      // Owner cannot create another OWNER via user creation
      const escOwner = await request(app)
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          fullName: 'Second Owner',
          email: 'owner2@sharma.test',
          password: 'UserPass1',
          role: 'OWNER',
        });
      expect(escOwner.status).toBe(400);

      // Create ACCOUNTANT and STAFF
      const accCreate = await request(app)
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          fullName: 'Anita Accountant',
          email: 'anita@sharma.test',
          password: 'UserPass1',
          role: 'ACCOUNTANT',
        });
      const staffCreate = await request(app)
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          fullName: 'Suresh Staff',
          email: 'suresh@sharma.test',
          password: 'UserPass1',
          role: 'STAFF',
        });

      const accLogin = await request(app).post('/api/v1/auth/login').send({
        email: 'anita@sharma.test',
        password: 'UserPass1',
      });
      const staffLogin = await request(app).post('/api/v1/auth/login').send({
        email: 'suresh@sharma.test',
        password: 'UserPass1',
      });

      const accToken = accLogin.body.data.tokens.accessToken as string;
      const staffToken = staffLogin.body.data.tokens.accessToken as string;

      // ACCOUNTANT forbidden from user management
      expect(
        (await request(app).get('/api/v1/users').set('Authorization', `Bearer ${accToken}`)).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .post('/api/v1/users')
            .set('Authorization', `Bearer ${accToken}`)
            .send({
              fullName: 'Rogue',
              email: 'rogue@sharma.test',
              password: 'UserPass1',
              role: 'STAFF',
            })
        ).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .patch(`/api/v1/users/${staffCreate.body.data.user.id}/status`)
            .set('Authorization', `Bearer ${accToken}`)
            .send({ isActive: false })
        ).status
      ).toBe(403);

      // STAFF forbidden from user management
      expect(
        (await request(app).get('/api/v1/users').set('Authorization', `Bearer ${staffToken}`)).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .patch(`/api/v1/users/${accCreate.body.data.user.id}/status`)
            .set('Authorization', `Bearer ${staffToken}`)
            .send({ isActive: false })
        ).status
      ).toBe(403);
    });
  });

  describe('Multi-Tenant Cross-Office Isolation & ID Manipulation', () => {
    it('isolates offices completely and prevents IDOR & client-supplied officeId attacks', async () => {
      const app = createApp();

      const officeA = await registerOffice(app, {
        officeName: 'Office Alpha',
        officeEmail: 'alpha@office.test',
        ownerName: 'Alpha Owner',
        ownerEmail: 'owner@alpha.test',
      });
      const officeB = await registerOffice(app, {
        officeName: 'Office Beta',
        officeEmail: 'beta@office.test',
        ownerName: 'Beta Owner',
        ownerEmail: 'owner@beta.test',
      });

      const tokenA = officeA.body.data.tokens.accessToken as string;
      const officeAId = officeA.body.data.office.id as string;
      const tokenB = officeB.body.data.tokens.accessToken as string;
      const officeBId = officeB.body.data.office.id as string;

      // Create staff in Office B
      const staffBRes = await request(app)
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({
          fullName: 'Beta Staff',
          email: 'staff@beta.test',
          password: 'UserPass1',
          role: 'STAFF',
        });
      const staffBId = staffBRes.body.data.user.id as string;

      // Owner A attempts to supply Office B's ID in query/header when reading office
      const officeSpoof = await request(app)
        .get(`/api/v1/office/me?officeId=${officeBId}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .set('X-Office-Id', officeBId);
      expect(officeSpoof.status).toBe(200);
      expect(officeSpoof.body.data.office.id).toBe(officeAId);
      expect(officeSpoof.body.data.office.id).not.toBe(officeBId);

      // Owner A listing users NEVER sees Office B users
      const listA = await request(app)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${tokenA}`);
      expect(listA.status).toBe(200);
      expect(listA.body.data.users).toHaveLength(1);
      expect(listA.body.data.users[0].officeId).toBe(officeAId);

      // Owner A attempts IDOR to deactivate Beta Staff by ID
      const idorAttempt = await request(app)
        .patch(`/api/v1/users/${staffBId}/status`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ isActive: false });
      expect(idorAttempt.status).toBe(404);

      // Verify Beta Staff is still active in Office B
      const listB = await request(app)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${tokenB}`);
      const betaStaff = (listB.body.data.users as Array<{ id: string; isActive: boolean }>).find(
        (u) => u.id === staffBId
      );
      expect(betaStaff?.isActive).toBe(true);

      // Owner A attempts to inject officeId when creating a user
      const injectOfficeOnCreate = await request(app)
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          fullName: 'Injected User',
          email: 'injected@alpha.test',
          password: 'UserPass1',
          role: 'STAFF',
          officeId: officeBId,
        });
      expect(injectOfficeOnCreate.status).toBe(400);
    });
  });
});
