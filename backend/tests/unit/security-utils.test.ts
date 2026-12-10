import { beforeAll, describe, expect, it } from 'vitest';

beforeAll(() => {
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'mysql://test:test@localhost:4000/accountpro';
  process.env.JWT_ACCESS_SECRET = 'test-access-secret-must-be-at-least-32-characters-long';
  process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-must-be-at-least-32-characters-long';
  process.env.BCRYPT_ROUNDS = '4';
});

describe('Security Utilities & Validators', () => {
  it('hashes passwords securely with bcrypt and verifies correctly', async () => {
    const { hashPassword, verifyPassword } = await import('../../src/utils/password');
    const hash = await hashPassword('StrongPass1');
    expect(hash).not.toBe('StrongPass1');
    expect(hash.startsWith('$2')).toBe(true);
    expect(await verifyPassword('StrongPass1', hash)).toBe(true);
    expect(await verifyPassword('WrongPass1', hash)).toBe(false);
  });

  it('signs and verifies access tokens with officeId and role claims', async () => {
    const { signAccessToken, verifyAccessToken } = await import('../../src/utils/tokens');
    const token = signAccessToken({
      sub: 'user-123',
      officeId: 'office-456',
      role: 'OWNER',
    });
    const decoded = verifyAccessToken(token);
    expect(decoded.sub).toBe('user-123');
    expect(decoded.officeId).toBe('office-456');
    expect(decoded.role).toBe('OWNER');
    expect(decoded.type).toBe('access');
  });

  it('rejects tampered access tokens', async () => {
    const { signAccessToken, verifyAccessToken } = await import('../../src/utils/tokens');
    const token = signAccessToken({
      sub: 'user-123',
      officeId: 'office-456',
      role: 'STAFF',
    });
    const parts = token.split('.');
    const tampered = `${parts[0]}.${parts[1]}.invalid_signature`;
    expect(() => verifyAccessToken(tampered)).toThrow();
  });

  it('hashes refresh tokens deterministically without storing raw values', async () => {
    const { generateRefreshToken, hashRefreshToken } = await import('../../src/utils/tokens');
    const generated = generateRefreshToken();
    expect(generated.rawToken.length).toBeGreaterThan(30);
    expect(generated.tokenHash).not.toBe(generated.rawToken);
    expect(hashRefreshToken(generated.rawToken)).toBe(generated.tokenHash);
  });

  it('rejects privilege escalation and officeId injection in Zod schemas', async () => {
    const { registerOfficeSchema } = await import('../../src/validators/auth.validator');
    const { createUserSchema } = await import('../../src/validators/user.validator');

    const regWithExtra = registerOfficeSchema.safeParse({
      officeName: 'Acme Tax Office',
      officeEmail: 'office@acme.com',
      ownerName: 'Jane Doe',
      ownerEmail: 'jane@acme.com',
      password: 'Password1',
      officeId: 'existing-office-id',
      role: 'OWNER',
    });
    expect(regWithExtra.success).toBe(false);

    const createOwnerAttempt = createUserSchema.safeParse({
      fullName: 'Escalated User',
      email: 'esc@acme.com',
      password: 'Password1',
      role: 'OWNER',
    });
    expect(createOwnerAttempt.success).toBe(false);

    const createWithOfficeId = createUserSchema.safeParse({
      fullName: 'Staff User',
      email: 'staff@acme.com',
      password: 'Password1',
      role: 'STAFF',
      officeId: 'other-office-id',
    });
    expect(createWithOfficeId.success).toBe(false);
  });
});
