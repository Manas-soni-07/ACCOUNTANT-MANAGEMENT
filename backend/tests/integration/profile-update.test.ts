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

async function registerOffice(app: ReturnType<typeof createApp>, slug: string) {
  const res = await request(app)
    .post('/api/v1/auth/register-office')
    .send({
      officeName: `${slug} Office`,
      officeEmail: `office-${slug}@test.com`,
      ownerName: `${slug} Owner`,
      ownerEmail: `owner-${slug}@test.com`,
      password: 'StrongPass1',
    });
  return {
    token: res.body.data.tokens.accessToken as string,
    userId: res.body.data.user.id as string,
    officeId: res.body.data.office.id as string,
  };
}

describe('Owner Profile & Office Profile Editing', () => {
  it('allows authenticated owner to rename profile, phone, and designation via PATCH /auth/me', async () => {
    const app = createApp();
    const { token } = await registerOffice(app, 'prof1');

    const patchRes = await request(app)
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fullName: 'Rajesh Soni',
        phone: '9876543210',
        designation: 'Proprietor',
      });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.user.fullName).toBe('Rajesh Soni');
    expect(patchRes.body.data.user.phone).toBe('9876543210');
    expect(patchRes.body.data.user.designation).toBe('Proprietor');

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`);

    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.fullName).toBe('Rajesh Soni');
    expect(meRes.body.data.user.phone).toBe('9876543210');
    expect(meRes.body.data.user.designation).toBe('Proprietor');
  });

  it('rejects forbidden fields and empty payloads on PATCH /auth/me', async () => {
    const app = createApp();
    const { token } = await registerOffice(app, 'prof2');

    const badRole = await request(app)
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ fullName: 'Test', role: 'ACCOUNTANT' });
    expect(badRole.status).toBe(400);

    const badEmail = await request(app)
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'hacked@test.com' });
    expect(badEmail.status).toBe(400);

    const emptyRes = await request(app)
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(emptyRes.status).toBe(400);
  });

  it('allows owner to edit office profile and keeps offices isolated', async () => {
    const app = createApp();
    const officeA = await registerOffice(app, 'offa');
    const officeB = await registerOffice(app, 'offb');

    const patchRes = await request(app)
      .patch('/api/v1/office/me')
      .set('Authorization', `Bearer ${officeA.token}`)
      .send({
        name: 'Soni & Co Tax Advisors',
        phone: '9826012345',
        address: 'Indore, MP',
      });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.office.name).toBe('Soni & Co Tax Advisors');
    expect(patchRes.body.data.office.phone).toBe('9826012345');

    const officeBCheck = await request(app)
      .get('/api/v1/office/me')
      .set('Authorization', `Bearer ${officeB.token}`);

    expect(officeBCheck.status).toBe(200);
    expect(officeBCheck.body.data.office.name).toBe('offb Office');
  });

  it('blocks accountant from editing office profile details', async () => {
    const app = createApp();
    const owner = await registerOffice(app, 'rbac');

    const accCreate = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        fullName: 'Office Accountant',
        email: 'acc-rbac@test.com',
        password: 'StrongPass1',
        role: 'ACCOUNTANT',
      });
    expect(accCreate.status).toBe(201);

    const accLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'acc-rbac@test.com', password: 'StrongPass1' });
    const accToken = accLogin.body.data.tokens.accessToken as string;

    const officePatch = await request(app)
      .patch('/api/v1/office/me')
      .set('Authorization', `Bearer ${accToken}`)
      .send({ name: 'Unauthorized Rename' });
    expect(officePatch.status).toBe(403);
  });
});
