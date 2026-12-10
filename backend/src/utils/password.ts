import bcrypt from 'bcryptjs';
import { env } from '../config/env';

// Pre-computed dummy hash used to equalize login response timing when user does not exist
const DUMMY_BCRYPT_HASH =
  '$2b$10$CwTycUXWue0Thq9StjUM0uJ8u1Z8K6nI9c0tR6c0R4eF5lJ1l1R1u';

export async function hashPassword(plainPassword: string): Promise<string> {
  return bcrypt.hash(plainPassword, env.BCRYPT_ROUNDS);
}

export async function verifyPassword(
  plainPassword: string,
  passwordHash: string
): Promise<boolean> {
  return bcrypt.compare(plainPassword, passwordHash);
}

export async function verifyDummyPassword(plainPassword: string): Promise<void> {
  await bcrypt.compare(plainPassword, DUMMY_BCRYPT_HASH);
}
