# AccountPro – Phase 9 Production Security Audit

## 1. Security Controls Verified

| Area | Implemented Control | Status |
| :--- | :--- | :--- |
| **Authentication & Refresh Rotation** | Short-lived HS256 JWT access tokens (`15m`), opaque hashed SHA-256 refresh tokens in DB (`RefreshToken` / `PlatformRefreshToken`), strict rotation & reuse family revocation. | Verified (automated tests) |
| **Password Hashing** | `bcryptjs` with configurable work factor (`BCRYPT_ROUNDS`, default `10` in prod, `4` in test). Zero plaintext password storage or logging. | Verified |
| **RBAC & Super Admin Isolation** | `OWNER`, `ACCOUNTANT`, `STAFF` enforced at Express middleware + service layer; `SUPER_ADMIN` isolated in separate `PlatformAdmin` tables, endpoints (`/api/v1/admin/*`), and signing key/claims. | Verified (automated & live TiDB tests) |
| **Multi-Tenant Isolation & IDOR** | All tenant queries filter by server-verified `req.auth.officeId`; cross-office access returns `404`/`401`; client-supplied `officeId` is rejected or stripped. | Verified across Phases 1–9 |
| **Subscription Quota & Expiry Enforcement** | Server-side guards (`assertCanCreateClient`, `assertCanCreateStaff`, `assertCanUploadDocument`, `assertCanAccessAdvancedReports`, `assertCanExportCsv`, `assertSubscriptionAllowsWrite`) prevent client-side bypass. | Verified (automated & live TiDB tests) |
| **Webhook Security & Idempotency** | `express.json` `verify` hook captures raw UTF-8 body (`req.rawBody`); signatures validated with `crypto.timingSafeEqual` HMAC-SHA256; duplicate `externalEventId` deduplicated via `BillingWebhookEvent`. | Verified |
| **SQL Injection** | Parameterized Prisma Client queries exclusively; no raw concatenated SQL in application routes. | Verified |
| **Input Validation** | Strict Zod schemas across auth, clients, GST, ITR, services, payments, documents, reminders, staff, attendance, reports, billing, and admin routes. | Verified |
| **Private Document Storage** | Magic-byte / content-type verification, sanitized random `storageKey`, size cap enforcement (`MAX_DOCUMENT_SIZE_BYTES`), authenticated proxy download, zero storage keys/absolute paths leaked in API responses. Note: malware scanning is not configured and documented as a limitation. | Verified in Phase 7 & regression tests |
| **Rate Limiting & Helmet** | `helmet()` headers; `apiRateLimiter` (`300 req / 15m` default) and strict `authRateLimiter` (`30 req / 15m` default) applied to `/auth/*` and `/admin/auth/*`. | Verified |
| **CORS & Production Env Guardrails** | `env.ts` rejects `NODE_ENV=production` startups with `CORS_ORIGIN=*`, `STORAGE_PROVIDER=local`, missing `PLATFORM_ADMIN_JWT_SECRET`, or default `BILLING_WEBHOOK_SECRET`. | Verified |
| **CSV Formula Injection** | Backend CSV builder (`backend/src/utils/csv.ts`) neutralizes leading `=`, `+`, `-`, `@`, `\t`, `\r` cells across all 12 reports. | Verified (Phase 8 & regression tests) |
| **Log Sanitization & Error Handling** | `logger.ts` redacts `password`, tokens, `authorization`, `billing_webhook_secret`, `platform_admin_jwt_secret`, `razorpay_*`, signature headers. `errorHandler.ts` strips stack traces in production and supports non-blocking `ERROR_MONITORING_WEBHOOK_URL`. | Verified |
| **Mobile Token Storage** | Tenant tokens (`accountpro_access_token`, `accountpro_refresh_token`) and admin tokens (`accountpro_admin_access_token`, `accountpro_admin_refresh_token`) stored strictly in `Expo SecureStore`, never `AsyncStorage`. | Verified |

---

## 2. Known Security & Operational Limitations (Pre-Production)

1. **Live Payment Gateway Execution**: `RazorpayScaffoldProvider` enforces credentials and webhook signature checking, but live Razorpay HTTP order API integration is scaffolded pending live Razorpay merchant credentials (`<RAZORPAY_KEY_ID>`, `<RAZORPAY_KEY_SECRET>`).
2. **Malware Scanning on Uploaded Files**: Private local/S3 storage validates MIME/magic headers and extensions (`PDF`, `JPG`, `JPEG`, `PNG`), but antivirus/ClamAV scanning is not integrated.
3. **Password Reset / Email Verification**: Not implemented in Phases 1–9 (outside approved scope without email service credentials); admin password reset/provisioning uses CLI scripts (`prisma:seed:admin`).
4. **Live S3 & Live Backup Drill**: Code supports private S3-compatible buckets (`@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`), pending production S3 credentials and restore testing in staging.
