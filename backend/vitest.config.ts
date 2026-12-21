import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/**/*.test.ts'],
    clearMocks: true,
    fileParallelism: false,
    hookTimeout: 30000,
    testTimeout: 15000,
    env: {
      NODE_ENV: 'test',
      PORT: '4000',
      DATABASE_URL: 'mysql://test:test@localhost:4000/accountpro',
      JWT_ACCESS_SECRET: 'test-access-secret-must-be-at-least-32-characters-long',
      JWT_REFRESH_SECRET: 'test-refresh-secret-must-be-at-least-32-characters-long',
      JWT_ACCESS_EXPIRES_IN: '15m',
      JWT_REFRESH_EXPIRES_DAYS: '30',
      BCRYPT_ROUNDS: '4',
    },
  },
});
