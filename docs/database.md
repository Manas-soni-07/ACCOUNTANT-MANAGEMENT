# AccountPro Database Architecture (TiDB Cloud + Prisma 7)

## Overview

AccountPro uses a **TiDB Cloud** MySQL-compatible distributed SQL database with **Prisma 7** (`@prisma/client` + `@prisma/adapter-mariadb` + `mariadb`).

---

## TiDB Cloud Connection & TLS Requirements

1. **Port**: TiDB Cloud Serverless listens on port **`4000`** using the MySQL wire protocol.
2. **TLS Encryption**: TiDB Cloud enforces TLS 1.2+ connections.
   - `DATABASE_URL` includes `?sslaccept=strict`.
   - `PrismaMariaDb` in `backend/src/config/prisma.ts` configures:
     ```ts
     ssl: {
       rejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED, // defaults to true
     }
     ```
3. **Connect Timeout**: Cross-region TLS handshakes to TiDB Cloud exceed the default 1000ms `mariadb` timeout, so `DB_CONNECT_TIMEOUT_MS` defaults to `15000` ms.
4. **Prisma 7 Configuration**:
   - `backend/prisma.config.ts` loads `DATABASE_URL` via `prisma/config` (`defineConfig` + `env('DATABASE_URL')`).
   - `backend/prisma/schema.prisma` sets `provider = "mysql"` and generates the client to `../src/generated/prisma`.

---

## Schema Models

| Model | Table | Purpose |
| --- | --- | --- |
| `Office` | `offices` | Tenant boundary representing an accounting firm (`id`, `name`, `code`, `email`, `phone`, `address`, `isActive`) |
| `Role` | `roles` | Fixed RBAC role catalog (`OWNER`, `ACCOUNTANT`, `STAFF`) |
| `User` | `users` | Office member belonging strictly to one `Office` via `officeId` and one `Role` via `roleId` |
| `RefreshToken` | `refresh_tokens` | Hashed opaque refresh tokens with `familyId`, `revokedAt`, `replacedByTokenId`, and `officeId` |
| `AuditLog` | `audit_logs` | Office-scoped security & administration audit trail |
| `Client` | `clients` | Office-scoped client directory (`INDIVIDUAL` / `BUSINESS`, `ACTIVE` / `INACTIVE`, PAN, GSTIN, address, notes) |
| `GSTRegistration` | `gst_registrations` | Office-scoped GSTIN registrations linked to `Client` (supports multiple GSTINs per client) |
| `GSTReturn` | `gst_returns` | GST filing-status tracking records (`GSTR1`, `GSTR3B`, `CMP08`, `GSTR4`), due dates, ARN, and assignee |
| `IncomeTaxReturn` | `income_tax_returns` | Client-wise Income Tax (ITR) work tracking across AYs, filing natures (`ORIGINAL`/`REVISED`/`BELATED`/`UPDATED`), acknowledgement number, and e-verification status |
| `OfficeService` | `office_services` | Office-scoped service catalogue across categories (`TDS`, `PAN`, `TAN`, `BUSINESS_REGISTRATION`, `MSME_UDYAM`, `OTHER`) with system defaults and custom entries |
| `ClientService` | `client_services` | Client service assignments, status tracking, and agreed service fees (`agreedFeeAmount DECIMAL(12, 2)`, `feeUpdatedAt`, `feeUpdatedById`) |
| `ClientPayment` | `client_payments` | Office-scoped client fee receipts (`receiptNumber`, `amount DECIMAL(12, 2)`, `paymentMethod`, `receivedAt`, `status` `ACTIVE`/`VOIDED`, `voidReason`, `voidedAt`, `voidedById`, `receivedById`) |
| `PaymentAllocation` | `payment_allocations` | Exact allocation splits (`allocatedAmount DECIMAL(12, 2)`) linking a `ClientPayment` to one or more `ClientService` records of the same client and office |
| `ClientDocument` | `client_documents` | Office-scoped client document metadata (`category`, `originalFileName`, randomized `storageKey`, `mimeType`, `fileSize`, `financialYear`, `issueDate`, `expiryDate`, `status` `ACTIVE`/`ARCHIVED`, `archivedAt`) — binary data stored outside TiDB |
| `ClientDocumentRequest` | `client_document_requests` | Tracks client document requests (`REQUESTED`/`RECEIVED`/`CANCELLED`, `dueDate`, optional `assignedToId` and `receivedDocumentId` links) |
| `Reminder` | `reminders` | Office follow-ups and deadline reminders (`reminderType`, `priority`, `dueAt`, `status`, `followUpNotes`, optional explicit links to `Client`, `GSTReturn`, `IncomeTaxReturn`, `ClientService`, `ClientDocumentRequest`) |
| `WorkAssignment` | `work_assignments` | Staff work assignments and reassignment history (`workType`, `status` `PENDING`/`IN_PROGRESS`/`COMPLETED`/`REASSIGNED`/`CANCELLED`, `reassignedFromId`, `staffNotes`, explicit nullable links to GST, ITR, Service, Document Request, and Reminder) |
| `StaffAttendance` | `staff_attendances` | Daily office attendance entries (`attendanceDateKey YYYY-MM-DD`, `attendanceDate`, `status` `PRESENT`/`ABSENT`/`HALF_DAY`/`LEAVE`, optional check-in/out & notes, `markedById`) |

### Key Constraints & Indexes

- `Office.code` and `Office.email` are unique.
- `User.email` is unique; `User.officeId` is non-nullable and indexed (`@@index([officeId])`, `@@index([officeId, isActive])`).
- `Role.code` is a `RoleCode` enum (`OWNER`, `ACCOUNTANT`, `STAFF`) with a unique constraint.
- `RefreshToken.tokenHash` is unique; indexed by `userId`, `officeId`, `familyId`, and `expiresAt`.
- `AuditLog` is indexed by `(officeId, createdAt)`, `actorUserId`, and `action`.
- `Client` enforces `@@unique([officeId, clientCode])` (office-scoped unique client code) and indexes `(officeId)`, `(officeId, status)`, `(officeId, clientType)`, `(officeId, status, clientType)`, `(officeId, name)`, `(officeId, mobile)`, `(officeId, panNumber)`, `(officeId, gstin)`, and `(createdById)`.
- `Client` uses `ClientType` (`INDIVIDUAL`, `BUSINESS`) and `ClientStatus` (`ACTIVE`, `INACTIVE`) enums; optional fields store `NULL` when omitted or cleared.
- `Client.gstin` is preserved as the client's Phase 2 primary/reference GSTIN summary, while `gst_registrations` is the canonical Phase 3 registration catalog supporting multiple GSTINs per client.
- `GSTRegistration` enforces `@@unique([officeId, gstin])` and indexes `(officeId)`, `(officeId, status)`, `(officeId, clientId)`, `(clientId)`, and `(createdById)`.
- `GSTReturn` enforces `@@unique([officeId, gstRegistrationId, returnType, financialYear, taxPeriod])` to prevent duplicate returns and indexes `(officeId, filingStatus)`, `(officeId, returnType)`, `(officeId, financialYear, taxPeriod)`, `(officeId, dueDate)`, `(officeId, assignedToId)`, and `(officeId, clientId)`.
- `IncomeTaxReturn` enforces `@@unique([officeId, clientId, assessmentYear, filingNature, revisionNumber])` with non-nullable `revisionNumber Int @default(0)` so `ORIGINAL`/`BELATED` duplicates are prevented in SQL while multiple `REVISED` rounds (`1, 2, ...`) and multiple assessment years per client are supported, and indexes `(officeId)`, `(officeId, clientId)`, `(officeId, assessmentYear)`, `(officeId, financialYear)`, `(officeId, filingStatus)`, `(officeId, eVerificationStatus)`, `(officeId, dueDate)`, and `(officeId, assignedToId)`.
- `OfficeService` enforces `@@unique([officeId, category, serviceName])` and indexes `(officeId)`, `(officeId, category)`, `(officeId, isActive)`, and `(officeId, category, isActive)`.
- `ClientService` preserves `serviceNameSnapshot` with `onDelete: Restrict` on `officeServiceId` (so catalogue deactivation/renaming never destroys historical client service records), enforces optional unique `@@unique([officeId, serviceReference])`, avoids restrictive DB unique constraints on `(clientId, officeServiceId)` so recurring PAN/MSME/OTHER work and quarterly TDS filings across `Q1`–`Q4`/FYs are supported cleanly (active periodic TDS uniqueness is enforced at the service layer), tracks `agreedFeeAmount DECIMAL(12, 2) NOT NULL DEFAULT 0`, `feeUpdatedAt`, and `feeUpdatedById` (`onDelete: SetNull`), and indexes `(officeId, clientId)`, `(officeId, officeServiceId)`, `(officeId, filingStatus)`, `(officeId, financialYear, quarter)`, `(officeId, dueDate)`, `(officeId, assignedToId)`, `(feeUpdatedById)`, and `(officeId, clientId, officeServiceId, financialYear, quarter)`.
- `ClientPayment` uses `PaymentMethod` (`CASH`, `UPI`, `BANK_TRANSFER`, `CHEQUE`, `OTHER`) and `PaymentStatus` (`ACTIVE`, `VOIDED`) enums with `amount DECIMAL(12, 2)`, `onDelete: Restrict` on `clientId` and `receivedById`, `onDelete: SetNull` on `voidedById`, enforces `@@unique([officeId, receiptNumber])` for office-scoped receipt uniqueness, and indexes `(officeId)`, `(officeId, clientId)`, `(officeId, status)`, `(officeId, paymentMethod)`, `(officeId, receivedAt)`, `(officeId, status, receivedAt)`, `(clientId)`, `(receivedById)`, and `(voidedById)`.
- `PaymentAllocation` stores `allocatedAmount DECIMAL(12, 2)` with `onDelete: Restrict` on `paymentId` and `clientServiceId` to protect financial history, enforces `@@unique([paymentId, clientServiceId])`, and indexes `(officeId)`, `(officeId, paymentId)`, `(officeId, clientServiceId)`, `(paymentId)`, and `(clientServiceId)`.
- `ClientDocument` stores metadata only (never binary file blobs or base64 content), enforces unique randomized `storageKey`, uses `onDelete: Restrict` on `clientId` and `uploadedById`, preserves historical metadata when `ARCHIVED`, and indexes `(officeId)`, `(officeId, clientId)`, `(officeId, category)`, `(officeId, status)`, `(officeId, financialYear)`, `(officeId, expiryDate)`, and `(officeId, status, expiryDate)`.
- `ClientDocumentRequest` uses `onDelete: Restrict` on `clientId` and `requestedById` and `onDelete: SetNull` on `receivedDocumentId`, indexing `(officeId)`, `(officeId, clientId)`, `(officeId, status)`, `(officeId, dueDate)`, and `(officeId, status, dueDate)`.
- `Reminder` uses explicit nullable foreign keys (`gstReturnId`, `incomeTaxReturnId`, `clientServiceId`, `documentRequestId` with `onDelete: SetNull`, `clientId` with `onDelete: Restrict`, `assignedToId`/`completedById` with `onDelete: SetNull`, `createdById` with `onDelete: Restrict`), avoiding unvalidated polymorphic links, and indexes `(officeId, status, dueAt)`, `(officeId, priority)`, `(officeId, reminderType)`, `(officeId, assignedToId)`, and `(officeId, clientId)`.
- `User` adds optional nullable staff fields (`phone`, `employeeCode`, `designation`, `joiningDate`, `notes`) with office-scoped `@@unique([officeId, employeeCode])` and `(officeId, roleId, isActive)` index, reusing the Phase 1 authentication and role model without duplicating user accounts.
- `ClientDocumentRequest` adds nullable `assignedToId` (`onDelete: SetNull`) with `(officeId, assignedToId)` index.
- `WorkAssignment` links to `office` (`Cascade`), `client` (`Restrict`), `assignedTo`/`assignedBy` (`Restrict`), `completedBy` (`SetNull`), and explicit nullable targets (`gstReturnId`, `incomeTaxReturnId`, `clientServiceId`, `documentRequestId`, `reminderId` with `SetNull`), indexing `(officeId, assignedToId, status)`, `(officeId, clientId)`, `(officeId, workType, status)`, and `(officeId, status, dueDate)`.
- `StaffAttendance` enforces `@@unique([officeId, staffUserId, attendanceDateKey])` to prevent duplicate daily attendance rows under concurrency, uses `onDelete: Restrict` on `staffUserId` and `markedById`, and indexes `(officeId, attendanceDateKey)`, `(officeId, staffUserId)`, and `(officeId, status)`.

---

## Safe Migration Policy

- Use `npx prisma migrate dev --name <migration_name>` in development to generate versioned SQL migrations.
- Use `npx prisma migrate deploy` in staging/production.
- **Never** run destructive commands (`prisma migrate reset`, `prisma db push --force-reset`, `DROP DATABASE`, or dropping tables).
