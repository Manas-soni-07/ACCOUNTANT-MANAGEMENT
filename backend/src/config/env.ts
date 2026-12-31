import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

export const QA_DATABASE_NAME = 'accountpro_test';

export function extractDatabaseName(databaseUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('DATABASE_URL is not a valid URL');
  }
  return decodeURIComponent(parsed.pathname).replace(/^\/+/, '').split('/')[0] ?? '';
}

export function isQaEnvironment(rawEnv: NodeJS.ProcessEnv): boolean {
  return (
    rawEnv.ACCOUNTPRO_ENV?.toLowerCase() === 'qa' ||
    rawEnv.QA_MODE?.toLowerCase() === 'true'
  );
}

export function assertQaDatabaseIsolation(config: {
  ACCOUNTPRO_ENV: string;
  QA_MODE: boolean;
  NODE_ENV: string;
  DATABASE_URL: string;
  EXPECTED_DATABASE_NAME?: string;
}): void {
  const qaActive = config.ACCOUNTPRO_ENV === 'qa' || config.QA_MODE;
  if (!qaActive) {
    return;
  }

  if (config.NODE_ENV === 'production') {
    throw new Error('QA mode cannot run with NODE_ENV=production');
  }

  const dbName = extractDatabaseName(config.DATABASE_URL);
  if (dbName !== QA_DATABASE_NAME) {
    throw new Error(
      `QA safety check failed: refusing to start because database name is "${dbName || '(empty)'}", expected strictly "${QA_DATABASE_NAME}".`
    );
  }

  if (config.EXPECTED_DATABASE_NAME && config.EXPECTED_DATABASE_NAME !== QA_DATABASE_NAME) {
    throw new Error(
      `QA safety check failed: EXPECTED_DATABASE_NAME must be "${QA_DATABASE_NAME}".`
    );
  }
}

// In QA mode, load ONLY backend/.env.qa (never fall back to backend/.env or root .env).
if (isQaEnvironment(process.env)) {
  dotenv.config({ path: path.resolve(process.cwd(), '.env.qa') });
} else {
  // Load backend/.env first, and fall back to root .env if needed (without overriding existing vars)
  dotenv.config({ path: path.resolve(process.cwd(), '.env') });
  dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  ACCOUNTPRO_ENV: z.enum(['default', 'qa']).default('default'),
  QA_MODE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  EXPECTED_DATABASE_NAME: z.string().min(1).optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DB_SSL_REJECT_UNAUTHORIZED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  DB_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
  DB_CONNECTION_LIMIT: z.coerce.number().int().min(1).max(50).default(10),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  CORS_ORIGIN: z.string().default('*'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(300),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(30),
  // Email OTP / SMTP configuration (optional; required only when sending real OTP emails)
  SMTP_HOST: z.string().min(1).default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(465),
  SMTP_SECURE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  OTP_EXPIRES_MINUTES: z.coerce.number().int().min(1).max(30).default(10),
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(0).max(300).default(60),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
  OTP_HMAC_SECRET: z.string().min(32).optional(),
  APP_TIMEZONE: z
    .string()
    .default('Asia/Kolkata')
    .refine((tz) => {
      try {
        Intl.DateTimeFormat(undefined, { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, 'APP_TIMEZONE must be a valid IANA timezone'),
  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_DIR: z.string().min(1).default('storage/private'),
  MAX_DOCUMENT_SIZE_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .max(52428800)
    .default(10485760),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  BILLING_PROVIDER: z.enum(['disabled', 'dev_mock', 'razorpay']).default('disabled'),
  BILLING_WEBHOOK_SECRET: z
    .string()
    .min(16, 'BILLING_WEBHOOK_SECRET must be at least 16 characters')
    .default('dev-billing-webhook-secret-change-me'),
  PLATFORM_ADMIN_JWT_SECRET: z.string().min(32).optional(),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  ERROR_MONITORING_WEBHOOK_URL: z.string().url().optional(),
  // Reversible single-office feature flags (default to false for private office mode)
  FEATURE_SAAS_BILLING: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  FEATURE_SUPER_ADMIN: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  FEATURE_PUBLIC_OFFICE_REGISTRATION: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  FEATURE_SUBSCRIPTION_ENFORCEMENT: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  FEATURE_STAFF_MANAGEMENT: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  FEATURE_STAFF_ATTENDANCE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  FEATURE_STAFF_ASSIGNMENTS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  FEATURE_STAFF_WORKLOAD_REPORTS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  FEATURE_ADVANCED_REPORTS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  // Reversible flag: file upload, camera, PDF storage hidden by default in favour of Document Checklist
  FEATURE_DOCUMENT_UPLOADS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

function loadEnv() {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }

  const data = parsed.data;
  assertQaDatabaseIsolation(data);

  if (data.NODE_ENV === 'production') {
    if (data.CORS_ORIGIN === '*') {
      throw new Error('CORS_ORIGIN cannot be wildcard (*) in production');
    }
    if (data.FEATURE_DOCUMENT_UPLOADS && data.STORAGE_PROVIDER === 'local') {
      throw new Error(
        'STORAGE_PROVIDER must be configured as private s3 in production when FEATURE_DOCUMENT_UPLOADS is enabled'
      );
    }
    if (data.FEATURE_SUPER_ADMIN && !data.PLATFORM_ADMIN_JWT_SECRET) {
      throw new Error('PLATFORM_ADMIN_JWT_SECRET must be set explicitly in production');
    }
    if (
      data.FEATURE_SAAS_BILLING &&
      data.BILLING_WEBHOOK_SECRET === 'dev-billing-webhook-secret-change-me'
    ) {
      throw new Error('BILLING_WEBHOOK_SECRET must be changed from default in production');
    }
    if (data.FEATURE_SAAS_BILLING && data.BILLING_PROVIDER === 'dev_mock') {
      throw new Error('BILLING_PROVIDER cannot be dev_mock in production');
    }
  }

  return data;
}

export const env = loadEnv();
export type Env = typeof env;
