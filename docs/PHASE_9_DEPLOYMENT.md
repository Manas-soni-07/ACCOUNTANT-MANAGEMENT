# AccountPro – Phase 9 Production Deployment Guide

> Use placeholders only when configuring `.env` files or CI/CD secrets. Keep all `.env` files untracked.

---

## 1. Backend Environment Variables (Required & Optional)

```env
NODE_ENV=production
PORT=4000

# TiDB Cloud MySQL-compatible connection string
DATABASE_URL=mysql://<DB_USER>:<DB_PASSWORD>@<TIDB_HOST>:4000/<DB_NAME>?sslaccept=strict

# Tenant JWT secrets (>= 32 random bytes each)
JWT_ACCESS_SECRET=<STRONG_TENANT_ACCESS_SECRET>
JWT_REFRESH_SECRET=<STRONG_TENANT_REFRESH_SECRET>
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_DAYS=30
BCRYPT_ROUNDS=12

# Isolated Platform SUPER_ADMIN secret (REQUIRED in production, separate from tenant secrets)
PLATFORM_ADMIN_JWT_SECRET=<STRONG_PLATFORM_ADMIN_SECRET>

# Strict CORS allowlist (NODE_ENV=production rejects '*')
CORS_ORIGIN=https://<YOUR_ADMIN_OR_WEB_ORIGIN>

# Timezone & Rate Limiting
APP_TIMEZONE=Asia/Kolkata
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX=300
AUTH_RATE_LIMIT_MAX=30

# Private Object Storage (NODE_ENV=production rejects 'local')
STORAGE_PROVIDER=s3
MAX_DOCUMENT_SIZE_BYTES=10485760
S3_BUCKET=<PRIVATE_S3_BUCKET_NAME>
S3_REGION=<S3_REGION>
S3_ENDPOINT=<OPTIONAL_S3_COMPATIBLE_ENDPOINT>
S3_ACCESS_KEY_ID=<S3_ACCESS_KEY_ID>
S3_SECRET_ACCESS_KEY=<S3_SECRET_ACCESS_KEY>
S3_FORCE_PATH_STYLE=false

# SaaS Billing Configuration (NODE_ENV=production rejects default webhook secret & dev_mock checkout)
BILLING_PROVIDER=razorpay
BILLING_WEBHOOK_SECRET=<STRONG_WEBHOOK_HMAC_SECRET>
RAZORPAY_KEY_ID=<RAZORPAY_LIVE_KEY_ID>
RAZORPAY_KEY_SECRET=<RAZORPAY_LIVE_KEY_SECRET>
RAZORPAY_WEBHOOK_SECRET=<RAZORPAY_WEBHOOK_SECRET>

# Optional Unhandled 500 Alert Webhook (sanitized metadata only, no PII/secrets)
ERROR_MONITORING_WEBHOOK_URL=https://<OPTIONAL_MONITORING_WEBHOOK>
```

---

## 2. Production Guardrails Built into Backend Startup

`backend/src/config/env.ts` automatically fails startup if `NODE_ENV=production` is paired with any insecure default:
- `CORS_ORIGIN === '*'`
- `STORAGE_PROVIDER === 'local'`
- Missing `PLATFORM_ADMIN_JWT_SECRET`
- Default `BILLING_WEBHOOK_SECRET`

---

## 3. Database Migration & Admin Bootstrap Procedure

Never run `prisma migrate reset` or `prisma db push` in production.

1. Back up TiDB Cloud before applying changes.
2. Verify status and deploy additive migrations:
   ```powershell
   cd backend
   npx prisma migrate status
   npx prisma migrate deploy
   ```
3. Build backend (`prisma generate && tsc` + copies generated Prisma client):
   ```powershell
   npm run build
   ```
4. Seed core roles (`OWNER`, `ACCOUNTANT`, `STAFF`):
   ```powershell
   npm run prisma:seed
   ```
5. Bootstrap initial Platform `SUPER_ADMIN` & seed default configurable `SubscriptionPlan` rows (`FREE`, `STARTER`, `PROFESSIONAL`, `BUSINESS`):
   ```powershell
   $env:ADMIN_BOOTSTRAP_EMAIL="<ADMIN_EMAIL>"
   $env:ADMIN_BOOTSTRAP_PASSWORD="<STRONG_ADMIN_PASSWORD>"
   $env:ADMIN_BOOTSTRAP_NAME="<ADMIN_FULL_NAME>"
   npm run prisma:seed:admin
   ```
6. Start production server (`npm start`) and verify `GET /health` returns HTTP `200` with `"database": "connected"`.

---

## 4. Mobile App Production Configuration (Android)

- **`mobile/app.json`**:
  - App Name: `AccountPro`
  - Android Package: `com.accountpro.app`
  - Android `versionCode`: `1`
  - App Icon (`./assets/images/icon.png`), adaptive icon assets, and splash screen (`./assets/images/splash-icon.png`) verified present on disk.
  - Secure storage plugin (`expo-secure-store`) enabled; tenant tokens and Platform Admin tokens stored under isolated keys.
  - Permissions review: minimal permissions only (no background GPS/location, no biometric hardware claims, no unapproved SMS/contacts permissions).
- **`mobile/.env`** (Production Build):
  ```env
  EXPO_PUBLIC_API_URL=https://<YOUR_PRODUCTION_API_DOMAIN>/api/v1
  ```
- **Release Builds (`mobile/eas.json`)**:
  - `preview`: internal Android `.apk` (`eas build -p android --profile preview`)
  - `production`: Play Store Android `.aab` App Bundle (`eas build -p android --profile production`)
