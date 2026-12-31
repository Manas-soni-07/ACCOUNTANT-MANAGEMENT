import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { enableAllFeaturesForLegacyTest } from '../helpers/featureFlags';
import { createInMemoryPrisma } from '../helpers/inMemoryPrisma';

const mockPrisma = createInMemoryPrisma();
const sentEmails: Array<{ to: string; otp: string }> = [];
let emailConfigured = true;

vi.mock('../../src/config/prisma', () => ({
  prisma: mockPrisma,
  checkDatabaseHealth: async () => true,
  disconnectDatabase: async () => {},
}));

vi.mock('../../src/services/email.service', () => ({
  isEmailDeliveryConfigured: () => emailConfigured,
  sendLoginOtpEmail: async (params: { to: string; otp: string }) => {
    sentEmails.push({ to: params.to, otp: params.otp });
  },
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
  process.env.OTP_RESEND_COOLDOWN_SECONDS = '60';
  process.env.OTP_MAX_ATTEMPTS = '5';
  process.env.AUTH_RATE_LIMIT_MAX = '100';

  const mod = await import('../../src/app');
  createApp = mod.createApp;
});

beforeEach(() => {
  mockPrisma._reset();
  sentEmails.length = 0;
  emailConfigured = true;
});

async function registerOwner(app: ReturnType<typeof createApp>, email: string) {
  const res = await request(app).post('/api/v1/auth/register-office').send({
    officeName: 'OTP Test Associates',
    officeEmail: `office-${email}`,
    ownerName: 'OTP Owner',
    ownerEmail: email,
    password: 'StrongPass1',
  });
  expect(res.status).toBe(201);
}

describe('Email OTP Login (alongside Password Login)', () => {
  it('returns 503 when SMTP is not configured while password login still works', async () => {
    emailConfigured = false;
    const app = createApp();
    await registerOwner(app, 'owner1@test.com');

    const otpReq = await request(app)
      .post('/api/v1/auth/otp/request')
      .send({ email: 'owner1@test.com' });
    expect(otpReq.status).toBe(503);
    expect(otpReq.body.error.code).toBe('EMAIL_NOT_CONFIGURED');

    const passLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner1@test.com', password: 'StrongPass1' });
    expect(passLogin.status).toBe(200);
    expect(passLogin.body.data.tokens.accessToken).toBeTruthy();
  });

  it('sends OTP to registered user and logs in with valid OTP, preventing replay', async () => {
    const app = createApp();
    await registerOwner(app, 'owner2@test.com');

    const reqRes = await request(app)
      .post('/api/v1/auth/otp/request')
      .send({ email: 'owner2@test.com' });
    expect(reqRes.status).toBe(200);
    expect(sentEmails.length).toBe(1);
    expect(sentEmails[0]!.to).toBe('owner2@test.com');
    expect(sentEmails[0]!.otp).toMatch(/^\d{6}$/);

    // Verify OTP is stored hashed, never plain-text
    expect(mockPrisma._state.emailOtps.length).toBe(1);
    expect(mockPrisma._state.emailOtps[0]!.otpHash).not.toBe(sentEmails[0]!.otp);

    const verifyRes = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ email: 'owner2@test.com', otp: sentEmails[0]!.otp });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.user.email).toBe('owner2@test.com');
    expect(verifyRes.body.data.tokens.accessToken).toBeTruthy();
    expect(verifyRes.body.data.tokens.refreshToken).toBeTruthy();

    // Replaying the same OTP must fail
    const replayRes = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ email: 'owner2@test.com', otp: sentEmails[0]!.otp });
    expect(replayRes.status).toBe(401);
  });

  it('returns generic 200 without sending email for unregistered addresses', async () => {
    const app = createApp();
    await registerOwner(app, 'owner3@test.com');

    const res = await request(app)
      .post('/api/v1/auth/otp/request')
      .send({ email: 'stranger@unknown.com' });
    expect(res.status).toBe(200);
    expect(sentEmails.length).toBe(0);
    expect(mockPrisma._state.emailOtps.length).toBe(0);
  });

  it('enforces resend cooldown and locks OTP after max wrong attempts', async () => {
    const app = createApp();
    await registerOwner(app, 'owner4@test.com');

    const firstReq = await request(app)
      .post('/api/v1/auth/otp/request')
      .send({ email: 'owner4@test.com' });
    expect(firstReq.status).toBe(200);

    const secondReq = await request(app)
      .post('/api/v1/auth/otp/request')
      .send({ email: 'owner4@test.com' });
    expect(secondReq.status).toBe(429);

    const realOtp = sentEmails[0]!.otp;
    const wrongOtp = realOtp === '000000' ? '111111' : '000000';

    for (let i = 0; i < 5; i += 1) {
      const bad = await request(app)
        .post('/api/v1/auth/otp/verify')
        .send({ email: 'owner4@test.com', otp: wrongOtp });
      expect(bad.status).toBe(401);
    }

    // Even the real OTP must now be rejected after 5 failed attempts
    const afterLock = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ email: 'owner4@test.com', otp: realOtp });
    expect(afterLock.status).toBe(401);
  });
});
