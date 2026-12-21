# AccountPro Phase 1 Security Architecture

## 1. Multi-Tenant Isolation Rules

AccountPro is a multi-tenant SaaS where each accounting firm is an isolated `Office` tenant.

1. **JWT-Derived Tenant Context**:
   - Access tokens carry `{ sub: userId, officeId, role, type: 'access' }` signed with `HS256`.
   - The `authenticate` middleware verifies the token and re-queries `User` scoped by `{ id: payload.sub, officeId: payload.officeId }`, verifying both `user.isActive` and `user.office.isActive`.
2. **Never Trust Client-Supplied `officeId`**:
   - Request validators use Zod `.strict()`, rejecting unknown fields such as `officeId` or `role` on registration and user creation.
   - Any query parameters or custom headers attempting to spoof `officeId` are ignored.
3. **IDOR Prevention**:
   - Every user read/update operation includes `officeId: req.auth.officeId` in the Prisma `where` clause.
   - Cross-office ID access attempts return `404 Not Found` without leaking record existence or mutating data.

---

## 2. Authentication & Token Lifecycle

- **Password Hashing**: `bcryptjs` with configurable cost factor (`BCRYPT_ROUNDS=12`). Dummy hash verification runs on unknown email logins to mitigate timing-based account enumeration.
- **Access Tokens**: Short-lived (`15m` default) HS256 JWTs.
- **Refresh Tokens**:
  - Cryptographically random 48-byte tokens (`base64url`), stored in TiDB as an **HMAC-SHA256 digest** (`tokenHash`) — raw refresh tokens are never stored in the database.
  - **Rotation**: Every `POST /auth/refresh` atomically issues a new refresh token in the same `familyId` and revokes the previous token (`revokedAt`, `replacedByTokenId`).
  - **Reuse Detection**: Replaying a previously rotated/revoked refresh token revokes every active token in that `familyId`, logs `TOKEN_REUSE_DETECTED`, and forces re-authentication.
- **Mobile Secure Storage**:
  - Access and refresh tokens are stored exclusively in **Expo SecureStore** (`expo-secure-store`), never `AsyncStorage`.
  - Axios response interceptors synchronize concurrent 401 refresh attempts via a single-flight promise and clear SecureStore cleanly on expired/revoked sessions.

---

## 3. Role-Based Access Control (RBAC)

| Capability | `OWNER` | `ACCOUNTANT` | `STAFF` |
| --- | :---: | :---: | :---: |
| Register new office (public, becomes first Owner) | N/A | N/A | N/A |
| Authenticate & view `/auth/me` | Yes | Yes | Yes |
| View own office summary (`/office/me`) | Yes (with user stats) | Yes (summary only) | Yes (summary only) |
| List office users (`GET /users`) | Yes | No (`403`) | No (`403`) |
| Create `ACCOUNTANT` / `STAFF` user (`POST /users`) | Yes | No (`403`) | No (`403`) |
| Create another `OWNER` via `/users` | No (`400`) | No (`403`) | No (`403`) |
| Activate / Deactivate users (`PATCH /users/:id/status`) | Yes (non-self, non-owner) | No (`403`) | No (`403`) |
| Create, list, view, edit & activate/deactivate clients (`/clients/*`) | Yes | Yes | No (`403`) |
| Manage GST registrations, return tracking & dashboard (`/gst/*`) | Yes | Yes | No (`403`) |
| Manage Income Tax / ITR tracking & dashboard (`/income-tax/*`) | Yes | Yes | No (`403`) |
| Manage service fees, record payments, view summaries & receipts (`/payments/*`) | Yes | Yes | No (`403`) |
| Void a recorded client payment (`PATCH /payments/:id/void`) | Yes (reason required) | No (`403`) | No (`403`) |
| Upload, view, download, update & archive documents & requests (`/documents/*`) | Yes | Yes | No (`403`) |
| Create, assign, update, complete & cancel reminders (`/reminders/*`) | Yes | Yes | No (`403`) |
| Create, edit & activate/deactivate `STAFF` accounts (`/staff`, `POST`, `PATCH`) | Yes | Read list/details only | Self `/staff/me` & own `/staff/:id` only |
| Assign & reassign client work (`/staff/assignments*`) | Yes | Yes | View & update progress (`IN_PROGRESS`/`COMPLETED`) on own tasks only |
| Mark & edit daily staff attendance (`/attendance` `POST`, `PATCH`) | Yes | No (`403`) | View own attendance only (`403` on others) |
| Operational & financial reports + CSV exports (`/reports/overview`..`staff-workload`) | Yes | Yes | No (`403`) |
| HR Attendance & Office Audit Activity reports (`/reports/attendance`, `/reports/activity`) | Yes | No (`403`) | No (`403`) |

### Phase 3 GST Multi-Tenant Controls
- `createGSTRegistration` verifies the linked `Client` exists in `req.auth.officeId` before creating a GSTIN record.
- `createGSTReturn` verifies both `GSTRegistration` and `Client` belong to `req.auth.officeId`, verifies `gstRegistration.clientId === clientId` when both are supplied, and verifies any `assignedToId` is an active `OWNER` or `ACCOUNTANT` in `req.auth.officeId` (`STAFF` or cross-office users are rejected).
- `GET /api/v1/gst/assignees` exposes only `{ id, fullName, role }` for active `OWNER` and `ACCOUNTANT` members in the caller's office without opening `GET /api/v1/users` to `ACCOUNTANT`.

### Phase 4 Income Tax / ITR Multi-Tenant Controls
- `createITR` verifies the linked `Client` belongs to `req.auth.officeId` (`404` otherwise).
- `createITR` and `updateITR` verify any `assignedToId` is an active `OWNER` or `ACCOUNTANT` in `req.auth.officeId` (`404` for cross-office users, `400` for `STAFF` or inactive users).
- `GET /api/v1/income-tax/assignees` returns sanitized `{ id, fullName, role }` only.
- All ITR reads, updates, status changes, e-verification updates, stats, and deadline queries scope strictly by `officeId: req.auth.officeId`.

### Phase 5 Other Services Multi-Tenant & RBAC Controls
- Strict Zod schemas reject client-supplied/spoofed `officeId` with `400 Bad Request`; `officeId` is derived solely from `req.auth.officeId`.
- `STAFF` receives `403 Forbidden` across all `/api/v1/services*` endpoints and has the mobile `Services` tab and summary hidden.
- Service catalogue mutations (`POST /catalogue`, `PATCH /catalogue/:id`, `PATCH /catalogue/:id/status`) are restricted to `OWNER` (`ACCOUNTANT` receives `403 Forbidden`).
- `createClientService` and `updateClientService` verify `Client`, `OfficeService`, and `assignedToId` all belong to `req.auth.officeId` (`404` otherwise), and reject `STAFF` or inactive assignees (`400`).
- Cross-office reads/updates/status changes return `404 Not Found`.

### Phase 6 Client Payments Multi-Tenant & Financial Integrity Controls
- `officeId` is derived strictly from `req.auth.officeId`; Zod `.strict()` rejects spoofed `officeId` with `400 Bad Request`.
- `STAFF` receives `403 Forbidden` across all `/api/v1/payments*` endpoints and has the mobile `Payments` tab, dashboard card, and payment stack routes hidden/redirected.
- Only `OWNER` can void payments (`PATCH /api/v1/payments/:id/void`); `ACCOUNTANT` receives `403 Forbidden`.
- `createPayment` verifies inside a database transaction that `Client` belongs to `req.auth.officeId` (`404` otherwise), all allocated `ClientService` records belong to `req.auth.officeId` (`404` otherwise) and to the selected `clientId` (`400` otherwise), total allocations never exceed payment `amount`, and each allocation never exceeds the service's remaining outstanding fee.
- Cross-office access to payments, receipts, client payment summaries, payment histories, and service fees returns `404 Not Found` (preventing IDOR).
- Receipt responses omit internal database identifiers (`officeId`, `clientId`, `receivedById`, `voidedById`, `clientServiceId`).
- Payment records are never hard-deleted (`onDelete: Restrict` foreign keys + soft `VOIDED` status with `AuditLog` trail).

### Phase 7 Private Document Storage & Reminder Security Controls
- **Private Storage Only**: Files are never placed in public folders, public Cloudinary URLs, or public S3 buckets. `STORAGE_PROVIDER=local` writes to a private local directory for development/testing; `STORAGE_PROVIDER=s3` targets a private S3-compatible bucket using environment credentials (`S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`) without ever returning storage credentials or `storageKey` / local paths to mobile clients.
- **Upload Content Inspection**: Every upload validates file size (`MAX_DOCUMENT_SIZE_BYTES`), file extension (`.pdf`, `.jpg`, `.jpeg`, `.png` only), magic-byte signature (`%PDF-`, JPEG `FF D8 FF`, PNG `89 50 4E 47`), and declared MIME consistency; executables (`MZ`, ELF), scripts, SVG/HTML, and path traversal sequences (`..`, `\`, `\0`) are rejected (`400 Bad Request`).
- **Authorized Binary Downloads**: `GET /api/v1/documents/:id/download` requires JWT auth, `OWNER`/`ACCOUNTANT` role (`STAFF` receives `403`), and `officeId` match (`404` on cross-office attempts), serves `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store`, and logs `DOCUMENT_DOWNLOADED` in `AuditLog`.
- **Upload Failure Cleanup**: If database persistence fails after writing to private storage, the stored object is deleted immediately to avoid orphaned sensitive files.
- **Malware Scanning Limitation**: Automated antivirus/malware scanning is **not** integrated in this phase; files are validated strictly by size, extension, MIME, and magic-byte signatures only.
- **Reminder Link Isolation**: All linked `clientId`, `assignedToId`, `gstReturnId`, `incomeTaxReturnId`, `clientServiceId`, and `documentRequestId` values are validated inside a transaction to belong to `req.auth.officeId` (`404` otherwise) and to the same client (`400` on mismatch). Completing a reminder never mutates GST/ITR/Service/Payment status.

### Phase 8 Staff, Attendance & Office Reports Security Controls
- **No Privilege Escalation on Staff Endpoints**: `POST /api/v1/staff` accepts `STAFF`-only profile fields (`.strict()` rejects any `role` field) and creates `RoleCode.STAFF` exclusively. `PATCH /api/v1/staff/:id` and `PATCH /api/v1/staff/:id/status` refuse modifying `OWNER` or `ACCOUNTANT` accounts (`403`) and immediately revoke active refresh tokens when a staff account is deactivated (`authenticate` also re-checks `user.isActive` on every request).
- **Assignment & Filing Boundary**: `STAFF` can update only `status` (`IN_PROGRESS` or `COMPLETED`) and `staffNotes` on `WorkAssignment` records explicitly assigned to their `userId` (`403` on other staff's tasks or `CANCELLED`), and assignment completion never alters GST or ITR `FILED` status.
- **Attendance Strict Ownership**: Only `OWNER` can mark or edit daily attendance (`POST`/`PATCH /api/v1/attendance`), future dates are rejected (`400`), duplicate `(officeId, staffUserId, attendanceDateKey)` entries are rejected (`409`), and `STAFF` can read only their own attendance (`403` when requesting any other `staffId`).
- **CSV Formula Injection & Data Hygiene**: Report CSV exports sanitize string cells via `sanitizeCsvText`, prefixing leading `=`, `+`, `-`, `@`, `\t`, or `\r` (even after leading control chars/spaces) with `'` and normalizing embedded line breaks. Exports and `/reports/activity` omit passwords, tokens, raw metadata JSON, storage keys, and binary document data.

---

## 4. Transport, Headers & Logging Hygiene

- **HTTP Hardening**: `helmet()`, strict JSON body limit (`100kb`), configurable `cors()`, and `express-rate-limit` (general + stricter auth route limits).
- **Sensitive Data Protection**: Request/error loggers redact `password`, `passwordHash`, `token`, `accessToken`, `refreshToken`, `authorization`, `secret`, and `DATABASE_URL`, and never return stack traces in API responses.
