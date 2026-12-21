# AccountPro – Phase 9 SaaS Architecture

## 1. Multi-Tenant SaaS Design

AccountPro operates as a shared-database, strictly row-isolated (`officeId`-scoped) multi-tenant Accountant Office Management SaaS platform backed by **TiDB Cloud (MySQL-compatible)** and **Prisma ORM**.

- **Tenant Boundary**: Every tenant record (`User`, `RefreshToken`, `AuditLog`, `Client`, `GSTRegistration`, `GSTReturn`, `IncomeTaxReturn`, `OfficeService`, `ClientService`, `ClientPayment`, `PaymentAllocation`, `ClientDocument`, `ClientDocumentRequest`, `Reminder`, `WorkAssignment`, `StaffAttendance`, `OfficeSubscription`, `SubscriptionHistory`, `SubscriptionPayment`) is strictly bound to `officeId`.
- **Server-Derived Scope**: `officeId` and `role` are always read from the verified access token / database `User` lookup in `authenticate` middleware (`backend/src/middleware/auth.ts`), never from client-supplied headers, query params, or request bodies.
- **Role Hierarchy (Preserved from Phases 1–8)**:
  - `OWNER`: Full office administration, team/staff management, attendance marking, payment voiding, reports, CSV exports, office profile updates, subscription upgrades/cancellations.
  - `ACCOUNTANT`: Client/compliance/payment/document/reminder management, staff workload & work assignments, permitted reports, read-only subscription status & onboarding progress.
  - `STAFF`: Restricted personal portal (`My Profile`, `My Assigned Work`, `My Work History`, `My Attendance`); blocked (`403`) from clients, compliance filings, payments, documents, office reports, and billing controls.

---

## 2. Configurable Subscription Architecture

### Models Added (`backend/prisma/schema.prisma`)

1. **`SubscriptionPlan`**: Database-driven configurable plan catalogue (`FREE`, `STARTER`, `PROFESSIONAL`, `BUSINESS`) seeded idempotently via `ensureDefaultPlans()` and adjustable at runtime by Platform Super Admin (`PATCH /api/v1/admin/plans/:id`).
   - Pricing: `monthlyPriceInr`, `annualPriceInr` (`Decimal(12,2)`)
   - Lifecycle windows: `trialDays`, `gracePeriodDays`
   - Configurable quotas & feature flags:
     - `maxClients` (default seed: `FREE=5`, `STARTER=50`, `PROFESSIONAL=250`, `BUSINESS=2000`)
     - `maxStaff` (`FREE=2`, `STARTER=5`, `PROFESSIONAL=20`, `BUSINESS=100`)
     - `maxStorageBytes` (`BigInt`: `FREE=100MB`, `STARTER=500MB`, `PROFESSIONAL=2GB`, `BUSINESS=10GB`)
     - `allowAdvancedReports` (`FREE=false`, paid tiers=`true`)
     - `allowCsvExport` (`FREE=false`, paid tiers=`true`)
2. **`OfficeSubscription`**: One-to-one subscription state per `Office` (`TRIAL`, `ACTIVE`, `PAST_DUE`, `EXPIRED`, `CANCELLED`, `SUSPENDED`), tracking `billingCycle` (`MONTHLY` / `ANNUAL`), `trialStartsAt`, `trialEndsAt`, `currentPeriodStart`, `currentPeriodEnd`, `graceEndsAt`, `cancelledAt`, `renewalCount`, and `lastPaymentAt`.
3. **`SubscriptionHistory`**: Immutable trail of plan switches, upgrades, downgrades, renewals, cancellations, trial extensions, and admin overrides.
4. **`SubscriptionPayment` & `BillingWebhookEvent`**: Tracks gateway provider order/payment references, `idempotencyKey`, payment statuses (`PENDING`, `SUCCEEDED`, `FAILED`, `REFUNDED`, `CANCELLED`), and webhook deduplication (`@@unique([provider, externalEventId])`).

### Subscription Lifecycle & Non-Destructive Expiry Policy

- **New Office Registration (`POST /api/v1/auth/register-office`)**: Atomically creates `Office`, `OWNER` user, and initializes a 14-day `PROFESSIONAL` `TRIAL` subscription (or a requested active plan via `planCode`). Legacy Phase 1–8 offices without a row are lazily initialized via `ensureOfficeSubscription(officeId)`.
- **Grace Period (`PAST_DUE`)**: When `currentPeriodEnd` passes, `evaluateSubscriptionLifecycle()` enters `PAST_DUE` for `plan.gracePeriodDays`, exposing an `expiryNotification` banner while preserving operations until `graceEndsAt`.
- **Expired / Cancelled (`EXPIRED`, `CANCELLED`)**:
  - **No Data Deletion**: Existing clients, filings, payments, documents, and audit logs are never deleted or locked out.
  - **Permitted**: Login, `/auth/me`, `/office/*`, `/billing/*`, read-only `GET` endpoints, document downloads, and permitted CSV exports remain accessible.
  - **Restricted (`402 PaymentRequiredError`, code `SUBSCRIPTION_RESTRICTED`)**: Write operations (creating/editing clients, staff, compliance filings, payments, fee updates, document uploads/metadata/requests, reminders, attendance, and work assignments) are paused until renewal.
- **Suspended (`SUSPENDED`)**: Controlled exclusively by Platform Super Admin (`office.isSuspended = true`); immediately blocks tenant APIs (`401 OFFICE_SUSPENDED`), login, and refresh-token renewal without touching another tenant's availability.

---

## 3. Isolated Platform `SUPER_ADMIN` Architecture

- **Separate Identity Store**: Uses dedicated `PlatformAdmin`, `PlatformRefreshToken`, and `PlatformAuditLog` tables — completely independent from tenant `User` and `RoleCode`.
- **Separate Cryptographic Signing**: Platform access tokens contain `{ type: 'platform_admin', role: 'SUPER_ADMIN' }` signed with `PLATFORM_ADMIN_JWT_SECRET` (or HMAC-derived domain secret in dev/test).
- **Zero Privilege Escalation**: Tenant JWTs are rejected (`401`) on `/api/v1/admin/*`, and Platform Admin JWTs are rejected (`401`) on all tenant endpoints (`/api/v1/clients`, `/api/v1/payments`, `/api/v1/documents`, etc.).
- **Data Minimization**: Super Admin office detail views (`GET /api/v1/admin/offices/:id`) return only aggregate counts (`users`, `clients`, `documents`), owner contact metadata, and subscription history — never private client documents or financial records.

---

## 4. Billing Provider Abstraction

Defined in `backend/src/billing/billingProvider.ts`:

- **`DevMockBillingProvider` (`BILLING_PROVIDER=dev_mock`)**: Safe development/test simulator blocked in `NODE_ENV=production`. Verifies webhook payloads via HMAC-SHA256 + `crypto.timingSafeEqual`.
- **`RazorpayScaffoldProvider` (`BILLING_PROVIDER=razorpay`)**: Production adapter scaffold enforcing valid `RAZORPAY_KEY_ID` + `RAZORPAY_KEY_SECRET` (never fakes live orders without credentials, and never stores card numbers or CVV). Live Razorpay SDK/HTTP order creation requires supplying production credentials and completing live test-mode webhook integration before activation.
