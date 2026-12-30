import { describe, expect, it } from 'vitest';
import {
  assertQaDatabaseIsolation,
  extractDatabaseName,
  QA_DATABASE_NAME,
} from '../../src/config/env';

describe('QA database isolation safety guard', () => {
  it('extracts database name from connection URLs without exposing credentials', () => {
    expect(extractDatabaseName('mysql://user:pass@example.com:4000/accountpro_test')).toBe(
      'accountpro_test'
    );
    expect(extractDatabaseName('mysql://user:pass@example.com:4000/accountpro?ssl=true')).toBe(
      'accountpro'
    );
    expect(extractDatabaseName('mysql://user:pass@example.com:4000/')).toBe('');
  });

  it('allows QA mode only when database name is strictly accountpro_test', () => {
    expect(() =>
      assertQaDatabaseIsolation({
        ACCOUNTPRO_ENV: 'qa',
        QA_MODE: true,
        NODE_ENV: 'development',
        DATABASE_URL: `mysql://user:pass@example.com:4000/${QA_DATABASE_NAME}`,
        EXPECTED_DATABASE_NAME: QA_DATABASE_NAME,
      })
    ).not.toThrow();
  });

  it('refuses to start QA mode against production accountpro or other databases', () => {
    for (const badDb of ['accountpro', 'accountpro_test_2', 'sys', 'test', '']) {
      expect(() =>
        assertQaDatabaseIsolation({
          ACCOUNTPRO_ENV: 'qa',
          QA_MODE: true,
          NODE_ENV: 'development',
          DATABASE_URL: `mysql://user:pass@example.com:4000/${badDb}`,
        })
      ).toThrow(/QA safety check failed/);
    }
  });

  it('refuses QA mode when NODE_ENV is production or URL is invalid', () => {
    expect(() =>
      assertQaDatabaseIsolation({
        ACCOUNTPRO_ENV: 'qa',
        QA_MODE: true,
        NODE_ENV: 'production',
        DATABASE_URL: 'mysql://user:pass@example.com:4000/accountpro_test',
      })
    ).toThrow(/NODE_ENV=production/);

    expect(() =>
      assertQaDatabaseIsolation({
        ACCOUNTPRO_ENV: 'qa',
        QA_MODE: true,
        NODE_ENV: 'development',
        DATABASE_URL: 'not-a-valid-url',
      })
    ).toThrow(/valid URL/);
  });

  it('does not block non-QA mode', () => {
    expect(() =>
      assertQaDatabaseIsolation({
        ACCOUNTPRO_ENV: 'default',
        QA_MODE: false,
        NODE_ENV: 'development',
        DATABASE_URL: 'mysql://user:pass@example.com:4000/accountpro',
      })
    ).not.toThrow();
  });
});
