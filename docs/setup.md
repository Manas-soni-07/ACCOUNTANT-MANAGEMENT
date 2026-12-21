# AccountPro Setup & Run Guide (Windows PowerShell)

This guide provides the exact Windows PowerShell commands to install dependencies, configure environment variables, run safe TiDB Cloud migrations, start the backend API, and launch the Expo Android mobile app.

> **Phase 2–7 Note:** Phase 7 adds `APP_TIMEZONE` (default `Asia/Kolkata`), `STORAGE_PROVIDER` (`local` for dev/test or `s3` for production private bucket), `STORAGE_LOCAL_DIR`, `MAX_DOCUMENT_SIZE_BYTES`, and optional `S3_*` variables in `backend/.env` (see `backend/.env.example`), plus `multer`, `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner` in `backend/` and `expo-document-picker`, `expo-image-picker`, `expo-file-system` in `mobile/`. Phase 7 migration: `20261215161000_add_documents_reminders_phase7`.

---

## Prerequisites

- **Node.js**: `v22.x` (`v22.22.2` verified)
- **npm**: `v10.x`
- **TiDB Cloud**: MySQL-compatible Serverless/Dedicated cluster with TLS enabled
- **Android Testing**: Physical Android device with **Expo Go** (SDK 58) on the same Wi-Fi network, or Android Studio Emulator

---

## 1. Install Dependencies

### Backend
```powershell
cd F:\accountpro\backend
npm install
```

### Mobile
```powershell
cd F:\accountpro\mobile
npm install
```

---

## 2. Configure Environment Variables

### Backend (`F:\accountpro\backend\.env`)
Create `backend\.env` from the example template:

```powershell
cd F:\accountpro\backend
Copy-Item .env.example .env
```

Edit `F:\accountpro\backend\.env` and configure:
- `DATABASE_URL`: Your TiDB Cloud MySQL connection string pointing to the `accountpro` database with `?sslaccept=strict`
- `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET`: Strong random secrets (at least 32 characters each)

Generate secure random secrets in PowerShell:
```powershell
node -e "console.log('JWT_ACCESS_SECRET=' + require('crypto').randomBytes(48).toString('hex'))"
node -e "console.log('JWT_REFRESH_SECRET=' + require('crypto').randomBytes(48).toString('hex'))"
```

### Mobile (`F:\accountpro\mobile\.env`)
> **CRITICAL FOR ANDROID:** Do **not** use `localhost` or `127.0.0.1` in `EXPO_PUBLIC_API_URL` when testing on a physical Android phone. Use your Windows machine's LAN IPv4 address.

Find your Windows LAN IPv4 address:
```powershell
ipconfig
```

Create `mobile\.env` from the example template and set your LAN IP:
```powershell
cd F:\accountpro\mobile
Copy-Item .env.example .env
```

Example `F:\accountpro\mobile\.env`:
```env
EXPO_PUBLIC_API_URL=http://192.168.1.100:4000/api/v1
```

---

## 3. Database Migration & Seed (Safe Non-Destructive)

```powershell
cd F:\accountpro\backend
npx prisma generate
npx prisma migrate deploy
npm run prisma:seed
```

Check migration status:
```powershell
npx prisma migrate status
```

---

## 4. Start the Backend API

### Development mode (watch & reload)
```powershell
cd F:\accountpro\backend
npm run dev
```

### Production build & start
```powershell
cd F:\accountpro\backend
npm run build
npm run start
```

Verify health endpoint:
```powershell
Invoke-RestMethod -Uri "http://localhost:4000/api/v1/health"
```

---

## 5. Start Expo & Test on Android

```powershell
cd F:\accountpro\mobile
npx expo start
```

### Physical Android Device
1. Connect your Android phone and Windows PC to the **same Wi-Fi network**.
2. Ensure Windows Firewall allows inbound TCP on port `4000` (backend) and `8081` (Metro bundler).
3. Open **Expo Go** on Android and scan the QR code printed by `npx expo start`.

### Android Emulator
```powershell
cd F:\accountpro\mobile
npm run android
```
*(If using Android Studio Emulator, set `EXPO_PUBLIC_API_URL=http://10.0.2.2:4000/api/v1` in `mobile\.env`.)*

---

## 6. Verification & Quality Checks

### Backend Checks
```powershell
cd F:\accountpro\backend
npm run typecheck
npm run lint
npm test
npm run build
```

### Mobile Checks
```powershell
cd F:\accountpro\mobile
npm run typecheck
npm run lint
```

---

## 7. GST Workflow Overview (Phase 3)

AccountPro tracks GST compliance status for accounting offices (it is not an automated tax calculation or portal filing tool):

1. Select a client and register one or more GSTINs (`GSTRegistration`).
2. Create a GST return task (`GSTR-1`, `GSTR-3B`, `CMP-08`, or `GSTR-4`) with filing frequency (`MONTHLY`, `QUARTERLY`, or `ANNUALLY`), financial year (`YYYY-YY`), tax period (`APR..MAR`, `Q1..Q4`, `ANNUAL`), and an explicit editable due date.
3. Optionally assign an office `OWNER` or `ACCOUNTANT`.
4. Progress status through `NOT_STARTED` -> `IN_PROGRESS` -> `READY_TO_FILE` -> `FILED` (or `NOT_APPLICABLE`).
5. Marking `FILED` requires an explicit portal-filing confirmation along with `filingDate` and `arn`.

---

## 8. Income Tax (ITR) Workflow Overview (Phase 4)

AccountPro tracks client-wise Income Tax return preparation, filing confirmation, and e-verification status (it is not a tax calculation or portal submission tool):

1. Select an existing client and review the client's PAN from the Phase 2 profile.
2. Choose ITR form (`ITR-1`..`ITR-7`, `ITR-U`), Financial Year, matching Assessment Year, filing nature (`ORIGINAL`, `REVISED`, `BELATED`, `UPDATED`), and revision number (for `REVISED`).
3. Set or confirm an editable due date and optionally assign an office `OWNER` or `ACCOUNTANT`.
4. Progress status through `NOT_STARTED` -> `IN_PROGRESS` -> `INFORMATION_PENDING` -> `READY_TO_FILE` -> `FILED` (or `NOT_APPLICABLE`).
5. Marking `FILED` requires an explicit portal-filing confirmation with `filingDate` and 15-digit `acknowledgementNumber`.
6. Track e-verification separately (`NOT_STARTED` -> `PENDING` -> `VERIFIED`), requiring explicit confirmation and `eVerificationDate` (`>= filingDate`) once filed.

---

## 9. Other Services Workflow Overview (Phase 5)

AccountPro tracks non-GST/non-ITR client office services across predefined and custom office categories (`TDS`, `PAN`, `TAN`, `BUSINESS_REGISTRATION`, `MSME_UDYAM`, `OTHER`). It does not perform TDS calculations or portal submissions:

1. Browse or manage the office service catalogue (`OfficeService`); `OWNER` can add custom service types, edit descriptions/names, or deactivate types without deleting historical records (`serviceNameSnapshot` preserves historical names).
2. Select an existing client, service category, and active service type to create a `ClientService` record with `receivedDate`, optional `dueDate`, optional `assignedToId` (`OWNER` or `ACCOUNTANT`), and optional `financialYear` + `quarter` (`Q1`–`Q4`, required for quarterly TDS Forms `24Q`, `26Q`, `27Q`, `27EQ`).
3. Progress work status through `NOT_STARTED` -> `IN_PROGRESS` -> `INFORMATION_PENDING` -> `SUBMITTED` -> `COMPLETED` (or `REJECTED` / `CANCELLED`).
4. Marking `SUBMITTED` requires an explicit confirmation flag and portal `applicationReference`; marking `COMPLETED` requires an explicit confirmation flag and `completionDate` (`>= receivedDate`).

---

## 10. Client Payments & Receipts Workflow (Phase 6)

AccountPro tracks manual agreed service fees, partial/full client fee payments in INR, service-wise allocations, unallocated advances, in-app PDF receipts, and owner-controlled void corrections (it does not provide accounting ledgers, debit/credit journals, payment gateways, or online UPI collection):

1. Set or edit the agreed INR fee on any `ClientService` (`PATCH /api/v1/payments/services/:serviceId/fee`, audited via `SERVICE_FEE_UPDATED`). Reducing a fee below already allocated active payments preserves historical allocations, floors outstanding at `₹0.00`, and flags the service for review.
2. Record a client payment (`POST /api/v1/payments`) by selecting the client, amount (`> 0`, up to 2 decimals), payment method (`CASH`, `UPI`, `BANK_TRANSFER`, `CHEQUE`, `OTHER`), received date, optional reference/notes, and optional allocations across one or more services of that client.
3. Any unallocated portion of the payment remains tracked as an unallocated client advance and is never subtracted from service outstanding balances unless explicitly allocated.
4. Each payment receives an office-scoped sequential receipt number (`RCPT-YYYY-0001`), viewable in-app and printable/shareable locally as a PDF (`expo-print` + `expo-sharing`) without uploading files to external storage. Receipts clearly state they are manual office fee acknowledgements.
5. `OWNER` users can void a payment with a mandatory `voidReason` (`PATCH /api/v1/payments/:id/void`), preserving historical records and `AuditLog` (`PAYMENT_VOIDED`) while excluding voided amounts from active totals and reversing allocation effects.

---

## 11. Documents & Reminders Workflows & Production Storage (Phase 7)

### Document Vault & Request Workflow
1. Create a document request (`POST /api/v1/documents/requests`) for a client (`REQUESTED`) with optional `dueDate`.
2. Upload a client document (`POST /api/v1/documents/upload`) with `PDF`, `JPG`, `JPEG`, or `PNG` file, category, optional `financialYear`, `issueDate`, `expiryDate`, and optional `documentRequestId` (automatically transitions linked request to `RECEIVED`).
3. Preview or download documents securely via `GET /api/v1/documents/:id/download?mode=preview|download` (authenticated + `officeId` authorized + audited).
4. Edit metadata (`PATCH /api/v1/documents/:id`) or soft-archive (`PATCH /api/v1/documents/:id/archive`) while preserving historical metadata.

### Reminders & Compliance Deadlines Workflow
1. Create a reminder (`POST /api/v1/reminders`) with title, type, priority (`LOW`, `MEDIUM`, `HIGH`, `URGENT`), due date & time (`APP_TIMEZONE`, default `Asia/Kolkata`), optional assignee (`OWNER` or `ACCOUNTANT`), and optional links to a client, GST return, ITR, client service, or document request.
2. Track `PENDING`, `OVERDUE`, `UPCOMING`, `COMPLETED`, and `CANCELLED` reminders, add `followUpNotes`, and view derived upcoming/overdue compliance deadlines (`GET /api/v1/reminders/deadlines`) without creating duplicate reminders or altering filing statuses.

### Production Storage Configuration & Deployment Requirements
- **Development/Testing (`STORAGE_PROVIDER=local`)**: Uses `STORAGE_LOCAL_DIR` (`storage/private`) on local disk. Not suitable for stateless/multi-instance production hosting.
- **Production (`STORAGE_PROVIDER=s3`)**: Configure a **private** S3-compatible bucket (AWS S3, Cloudflare R2, MinIO, etc.) with **Block Public Access enabled**:
  - `STORAGE_PROVIDER=s3`
  - `S3_BUCKET=<private-bucket-name>`
  - `S3_REGION=<region>`
  - `S3_ENDPOINT=<s3-or-r2-endpoint-url>`
  - `S3_ACCESS_KEY_ID=<iam-key-with-least-privilege-s3-rw>`
  - `S3_SECRET_ACCESS_KEY=<iam-secret>`
  - `S3_FORCE_PATH_STYLE=true|false`
- Enable server-side encryption (SSE-S3 / SSE-KMS) on the bucket and ensure no public bucket policies exist.

---

## 12. Staff Management, Attendance & Office Reports (Phase 8)

### Staff & Work Assignment Workflow
1. `OWNER` creates `STAFF` accounts (`POST /api/v1/staff`) with unique office-scoped `employeeCode`, optional `phone`, `designation`, `joiningDate`, and `notes`. Role modification and privilege escalation through `/staff` endpoints are strictly blocked; `OWNER` and `ACCOUNTANT` profiles cannot be modified here.
2. `OWNER` or `ACCOUNTANT` assigns GST returns, ITRs, Client Services, Document Requests, or Reminders via `POST /api/v1/staff/assignments` or reassigns work via `PATCH /api/v1/staff/assignments/:assignmentId/reassign`. Reassignment preserves full assignment history (`REASSIGNED`) while updating `assignedToId` on the underlying record and recording `AuditLog`.
3. `STAFF` users see only their own profile (`GET /api/v1/staff/me`), own assigned work (`GET /api/v1/staff/assignments`), and own attendance. Completing a `WorkAssignment` (`IN_PROGRESS` -> `COMPLETED` with `staffNotes`) updates only the task record and **never** alters GST or ITR `FILED` status.

### Attendance Workflow
1. `OWNER` marks daily office attendance (`POST /api/v1/attendance`) using `PRESENT`, `ABSENT`, `HALF_DAY`, or `LEAVE` for any non-future date (`YYYY-MM-DD` in `APP_TIMEZONE`). Duplicate `(officeId, staffUserId, attendanceDateKey)` entries are rejected with `409 Conflict`; edits use `PATCH /api/v1/attendance/:id`.
2. `STAFF` can view only their own attendance history and monthly breakdown (`GET /api/v1/attendance`, `/attendance/monthly`, `/attendance/staff/:ownId`). `ACCOUNTANT` and cross-staff requests receive `403 Forbidden`. AccountPro does not compute payroll or salaries.

### Office Reports & CSV Export
1. `OWNER` and `ACCOUNTANT` access operational and financial reports (`/api/v1/reports/overview`, `clients`, `gst`, `income-tax`, `services`, `payments`, `outstanding`, `documents`, `reminders`, `staff-workload`), while HR Attendance (`attendance`) and Office Audit Activity (`activity`) reports are `OWNER`-only. `STAFF` receives `403 Forbidden` across all `/api/v1/reports/*` endpoints.
2. Any report can be exported to CSV (`GET /api/v1/reports/:type/export` or `?format=csv`). All string cells are neutralized against CSV formula injection (`=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'`) and logged via `REPORT_EXPORTED` in `AuditLog`.

---

## 13. Latest Test & Verification Results

- **Database Migration (`prisma migrate deploy` & `prisma migrate status`)**: Applied `20261215183000_add_staff_attendance_phase8` cleanly to TiDB Cloud; all 8 migrations (Phases 1–8) are up to date with empty schema diff.
- **Backend Automated Tests (`npm --prefix backend test`)**: **18 test files passed, 89 tests passed** (using `inMemoryPrisma` for database operations and an in-memory storage adapter mock in `documents.test.ts`):
  - `tests/unit/security-utils.test.ts`: 5 passed
  - `tests/unit/client-validation.test.ts`: 4 passed
  - `tests/unit/gst-validation.test.ts`: 5 passed
  - `tests/unit/income-tax-validation.test.ts`: 4 passed
  - `tests/unit/services-validation.test.ts`: 3 passed
  - `tests/unit/payment-validation.test.ts`: 4 passed
  - `tests/unit/documents-reminders-validation.test.ts`: 4 passed
  - `tests/unit/phase8-validation-csv.test.ts`: 3 passed (Phase 8 calendar dates, privilege-escalation/assignment validation, CSV formula injection protection)
  - `tests/integration/auth-and-tenancy.test.ts`: 12 passed (Phase 1 regression + atomic rollback)
  - `tests/integration/clients.test.ts`: 8 passed (Phase 2 Client CRUD + concurrent code generation)
  - `tests/integration/gst.test.ts`: 6 passed (Phase 3 GST management)
  - `tests/integration/income-tax.test.ts`: 5 passed (Phase 4 ITR management)
  - `tests/integration/services.test.ts`: 6 passed (Phase 5 Other Services)
  - `tests/integration/payments.test.ts`: 8 passed (Phase 6 Client Payments)
  - `tests/integration/documents.test.ts`: 4 passed (Phase 7 Documents Vault & Requests)
  - `tests/integration/reminders.test.ts`: 3 passed (Phase 7 Reminders & Derived Deadlines)
  - `tests/integration/staff-attendance.test.ts`: 3 passed (Phase 8 Staff CRUD, duplicate employee code, inactive user blocking, 5-module assignments & reassignment history, non-mutation of ITR `FILED`, attendance duplicate/future validation & RBAC)
  - `tests/integration/reports.test.ts`: 2 passed (Phase 8 all 12 reports, voided payment & advance accuracy, RBAC, office isolation & CSV formula defense)
- **Live TiDB Cloud Phase 8 Verification**: Executed end-to-end verification against TiDB Cloud (`register-office`, `POST /staff`, `STAFF` login, client + service + fee + partial payment, `WorkAssignment` completion confirming `ClientService.filingStatus` unchanged, daily attendance mark + `409` duplicate rejection, `/reports/overview`, `/reports/outstanding`, `/reports/clients/export` CSV formula sanitization, and `STAFF` `403` on reports), exited with code `0`, and cleaned up all synthetic rows.
- **Backend Static Checks & Build**: `typecheck`, `lint`, and `build` all exited with code `0`.
- **Mobile Static Checks**:
  - `npx eslint src`: exited with code `0` (0 errors, 0 warnings). (Note: `npm run lint` / `expo lint` fails in sandbox with `EPERM` writing `C:\Users\hp\.expo\state.json`, so ESLint was run directly via `npx eslint src`.)
  - `npx tsc --noEmit`: **0 errors** in all Phase 8 (and Phase 6–7) mobile files; 14 pre-existing `TS2322`/`TS2345`/`TS2820` `expo-router` `/index` typed-route errors remain in untouched Phase 3–5 files (`_layout.tsx`, `dashboard.tsx`, `gst/*`, `income-tax/*`, `services/*`).

---

## 14. Known Limitations

- Backend automated integration tests execute against `inMemoryPrisma` and an in-memory storage adapter mock (`LocalPrivateStorageAdapter` is tested on disk in unit tests, and live TiDB verification tested real TiDB Cloud persistence for Phase 8); S3-compatible production bucket integration (`STORAGE_PROVIDER=s3`) is not live-tested yet without provisioned S3 credentials.
- Automated malware/antivirus scanning is not configured for uploaded documents; uploads are validated strictly by size, extension, MIME, and magic-byte content inspection.
- Mobile screens were verified via ESLint and TypeScript checks, not executed interactively on a physical Android device or emulator inside this CLI session.
- Pre-existing `expo-router` typedRoutes warnings/errors (`TS2322`/`TS2820` on `/index` route strings) exist in Phases 3–5 mobile files (`gst/*`, `income-tax/*`, `services/*`) and were left untouched to preserve Phases 1–5.
- PDF report export is not added beyond CSV export (Phase 6 receipts already support local PDF viewing/sharing).
