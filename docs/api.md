# AccountPro API Reference

Base URL: `/api/v1`

All request and response payloads use `application/json`. Protected endpoints require `Authorization: Bearer <accessToken>`.

---

## Standard Response Envelope

### Success
```json
{
  "success": true,
  "data": {}
}
```

### Error
```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable description",
    "details": []
  },
  "requestId": "uuid"
}
```

---

## Endpoints

### 1. Health Check
- `GET /health` and `GET /api/v1/health`
- **Auth**: Public
- **Response (`200` / `503`)**: Service status and live TiDB Cloud connectivity check (`SELECT 1`).

### 2. Register Office (Creates First `OWNER`)
- `POST /api/v1/auth/register-office`
- **Auth**: Public (rate-limited)
- **Body**:
  - `officeName` (string, 2..150)
  - `officeEmail` (email)
  - `officePhone` (optional string)
  - `officeAddress` (optional string)
  - `ownerName` (string, 2..120)
  - `ownerEmail` (email)
  - `password` (min 8 chars, uppercase, lowercase, digit)
- **Notes**: Strict schema rejects extra fields (`officeId`, `role`). Creates `Office`, assigns first user `OWNER` role, issues access + refresh tokens, and records an `OFFICE_REGISTERED` audit log.
- **Response (`201`)**: `{ user, office, tokens: { accessToken, refreshToken, expiresAt } }`

### 3. Login
- `POST /api/v1/auth/login`
- **Auth**: Public (rate-limited)
- **Body**: `{ "email": "...", "password": "..." }`
- **Response (`200`)**: `{ user, office, tokens: { accessToken, refreshToken, expiresAt } }`
- **Errors**: `401` for invalid credentials or inactive user/office.

### 4. Refresh Session (Token Rotation)
- `POST /api/v1/auth/refresh`
- **Auth**: Public with valid refresh token (rate-limited)
- **Body**: `{ "refreshToken": "..." }`
- **Behavior**: Rotates refresh token (issues new pair, marks old token revoked). Replaying a revoked token revokes the entire token family and returns `401`.
- **Response (`200`)**: `{ user, office, tokens: { accessToken, refreshToken, expiresAt } }`

### 5. Logout
- `POST /api/v1/auth/logout`
- **Auth**: Optional Bearer access token + `{ "refreshToken"?: "..." }`
- **Behavior**: Revokes the provided refresh token (verifying ownership if authenticated) or revokes active user sessions when authenticated without a token body.
- **Response (`200`)**: `{ "message": "Logged out successfully" }`

### 6. Current User Profile
- `GET /api/v1/auth/me`
- **Auth**: Bearer access token (`OWNER`, `ACCOUNTANT`, `STAFF`)
- **Response (`200`)**: `{ user, office }` scoped by authenticated `userId` and `officeId`.

### 7. Own Office Summary
- `GET /api/v1/office/me`
- **Auth**: Bearer access token (`OWNER`, `ACCOUNTANT`, `STAFF`)
- **Behavior**: Derives `officeId` strictly from authenticated JWT/session. Returns office info (plus `stats` for `OWNER`).

### 8. Create Office User (Owner Only)
- `POST /api/v1/users`
- **Auth**: Bearer access token + Role `OWNER`
- **Body**:
  - `fullName` (string, 2..120)
  - `email` (email)
  - `password` (strong password)
  - `role` (`"ACCOUNTANT"` | `"STAFF"`)
- **Security**: Strict schema rejects `officeId` and `OWNER` role escalation. New user is always created inside `req.auth.officeId`.
- **Response (`201`)**: `{ user }`

### 9. List Office Users (Owner Only)
- `GET /api/v1/users`
- **Auth**: Bearer access token + Role `OWNER`
- **Query (optional)**: `role=OWNER|ACCOUNTANT|STAFF`, `isActive=true|false`
- **Response (`200`)**: `{ users: [...] }` scoped strictly to `req.auth.officeId`.

### 10. Activate / Deactivate Office User (Owner Only)
- `PATCH /api/v1/users/:id/status`
- **Auth**: Bearer access token + Role `OWNER`
- **Body**: `{ "isActive": true | false }`
- **Security**: Lookup and update are scoped by `{ id, officeId: req.auth.officeId }`. Cannot modify self or another `OWNER`. Deactivation immediately revokes all active refresh tokens for that user.
- **Response (`200`)**: `{ user }`

---

## Phase 2: Client Management Endpoints

All client endpoints require a valid Bearer access token and role `OWNER` or `ACCOUNTANT` (`STAFF` receives `403 Forbidden`). All queries and updates are scoped strictly to `req.auth.officeId`.

### 11. Create Client
- `POST /api/v1/clients`
- **Auth**: Bearer access token + Role `OWNER` or `ACCOUNTANT`
- **Body**:
  - `name` (required, 2..150 chars)
  - `mobile` (required, normalized to 10-digit Indian mobile)
  - `clientType` (`"INDIVIDUAL"` | `"BUSINESS"`, defaults to `"INDIVIDUAL"`)
  - `clientCode` (optional, 2..40 uppercase alphanumeric/hyphen/underscore; auto-generated as `CL-XXXX` if omitted)
  - `alternateMobile` (optional, 10-digit Indian mobile)
  - `email` (optional, normalized lowercase email)
  - `address` (optional, max 500)
  - `city` (optional, max 100)
  - `state` (optional, max 100)
  - `pincode` (optional, 6-digit Indian PIN code)
  - `panNumber` (optional, uppercase Indian PAN `^[A-Z]{5}[0-9]{4}[A-Z]$`)
  - `gstin` (optional, uppercase 15-char GSTIN `^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$`)
  - `notes` (optional, max 1000)
- **Notes**: Strict schema rejects extra fields (`officeId`, `createdById`, `status`). Records `CLIENT_CREATED` in `AuditLog`. Returns `409 Conflict` if `clientCode` already exists in the same office.
- **Response (`201`)**: `{ client }`

### 12. List Clients (Search, Filter & Pagination)
- `GET /api/v1/clients`
- **Auth**: Bearer access token + Role `OWNER` or `ACCOUNTANT`
- **Query (optional)**:
  - `page` (default `1`)
  - `limit` (default `20`, max `100`)
  - `search` (matches `name`, `mobile`, `panNumber`, `gstin`, `clientCode`)
  - `status` (`"ACTIVE"` | `"INACTIVE"`)
  - `clientType` (`"INDIVIDUAL"` | `"BUSINESS"`)
- **Response (`200`)**: `{ clients: [...], pagination: { page, limit, total, totalPages, hasMore } }`

### 13. Client Statistics
- `GET /api/v1/clients/stats`
- **Auth**: Bearer access token + Role `OWNER` or `ACCOUNTANT`
- **Response (`200`)**: `{ stats: { totalClients, activeClients, inactiveClients, individualClients, businessClients } }`

### 14. Get Client Details
- `GET /api/v1/clients/:id`
- **Auth**: Bearer access token + Role `OWNER` or `ACCOUNTANT`
- **Response (`200`)**: `{ client }` (`404` if not found in caller's office)

### 15. Update Client
- `PATCH /api/v1/clients/:id`
- **Auth**: Bearer access token + Role `OWNER` or `ACCOUNTANT`
- **Body**: Partial client fields (`clientCode`, `name`, `mobile`, `alternateMobile`, `email`, `address`, `city`, `state`, `pincode`, `panNumber`, `gstin`, `clientType`, `notes`). Empty strings on optional fields normalize to `null`.
- **Notes**: Records `CLIENT_UPDATED` in `AuditLog`. Returns `409 Conflict` on duplicate `clientCode` within the office.
- **Response (`200`)**: `{ client }`

### 16. Activate / Deactivate Client
- `PATCH /api/v1/clients/:id/status`
- **Auth**: Bearer access token + Role `OWNER` or `ACCOUNTANT`
- **Body**: `{ "status": "ACTIVE" | "INACTIVE" }`
- **Notes**: Soft status toggle (records are never permanently deleted). Records `CLIENT_STATUS_UPDATED` in `AuditLog`.
- **Response (`200`)**: `{ client }`

---

## Phase 3: GST Management Endpoints

All GST endpoints require a valid Bearer access token and role `OWNER` or `ACCOUNTANT` (`STAFF` receives `403 Forbidden`). All queries and mutations are scoped strictly to `req.auth.officeId`. AccountPro tracks office GST compliance workflow only; it does not compute tax or submit returns directly to the GST portal.

### 17. List Assignable GST Team Members
- `GET /api/v1/gst/assignees`
- **Auth**: Bearer access token + Role `OWNER` or `ACCOUNTANT`
- **Response (`200`)**: `{ assignees: [{ id, fullName, role }] }` (active `OWNER` and `ACCOUNTANT` users in caller's office).

### 18. Create GST Registration
- `POST /api/v1/gst/registrations`
- **Auth**: Bearer access token + Role `OWNER` or `ACCOUNTANT`
- **Body**:
  - `clientId` (required, must belong to caller's office)
  - `gstin` (required, normalized uppercase 15-char Indian GSTIN, unique within office)
  - `legalName` (optional, max 150)
  - `tradeName` (optional, max 150)
  - `registrationType` (optional: `REGULAR` | `COMPOSITION` | `QRMP` | `SEZ` | `ISD` | `CASUAL`)
- **Response (`201`)**: `{ registration }`

### 19. List GST Registrations
- `GET /api/v1/gst/registrations`
- **Auth**: Bearer access token + Role `OWNER` or `ACCOUNTANT`
- **Query (optional)**: `page`, `limit`, `search` (client name, client code, GSTIN, legal/trade name), `status` (`ACTIVE` | `INACTIVE`), `clientId`, `registrationType`.
- **Response (`200`)**: `{ registrations: [...], pagination }`

### 20. Get, Update & Toggle Status of GST Registration
- `GET /api/v1/gst/registrations/:id` -> `{ registration }`
- `PATCH /api/v1/gst/registrations/:id` -> `{ registration }` (`gstin`, `legalName`, `tradeName`, `registrationType`)
- `PATCH /api/v1/gst/registrations/:id/status` -> `{ registration }` (`{ "status": "ACTIVE" | "INACTIVE" }`)

### 21. Create GST Return
- `POST /api/v1/gst/returns`
- **Auth**: Bearer access token + Role `OWNER` or `ACCOUNTANT`
- **Body**:
  - `gstRegistrationId` (required, must belong to caller's office)
  - `clientId` (optional, if provided must match `gstRegistration.clientId` in caller's office)
  - `returnType` (required: `GSTR1`, `GSTR3B`, `CMP08`, `GSTR4`; accepts hyphenated forms like `GSTR-1`)
  - `filingFrequency` (required: `MONTHLY`, `QUARTERLY`, `ANNUALLY` — validated against `returnType`)
  - `financialYear` (required: `YYYY-YY`, e.g. `2025-26`)
  - `taxPeriod` (required: `APR..MAR` for monthly, `Q1..Q4` for quarterly, `ANNUAL` for annual)
  - `dueDate` (required: `YYYY-MM-DD` or ISO date; stored per return record, editable)
  - `assignedToId` (optional: active `OWNER` or `ACCOUNTANT` in caller's office)
  - `notes` (optional, max 1000)
- **Notes**: Prevents duplicate returns per `(officeId, gstRegistrationId, returnType, financialYear, taxPeriod)` (`409 Conflict`).
- **Response (`201`)**: `{ return }`

### 22. List, View, Edit & Update Status of GST Returns
- `GET /api/v1/gst/returns` (paginated, search by client name/code, GSTIN, or ARN; filters: `financialYear`, `taxPeriod`, `returnType`, `filingStatus`, `assignedToId`, `clientId`, `gstRegistrationId`)
- `GET /api/v1/gst/returns/:id` -> `{ return }`
- `PATCH /api/v1/gst/returns/:id` -> `{ return }`
- `PATCH /api/v1/gst/returns/:id/status` -> `{ return }`
  - Body: `{ filingStatus: "NOT_STARTED" | "IN_PROGRESS" | "READY_TO_FILE" | "FILED" | "NOT_APPLICABLE", filingDate?, arn?, confirmFiled?, notes? }`
  - Marking `FILED` requires valid `filingDate` and `arn` (15–20 uppercase alphanumeric characters) and explicit confirmation (`confirmFiled !== false`).

### 23. GST Dashboard & Deadlines
- `GET /api/v1/gst/stats` -> `{ stats: { totalRegistrations, activeRegistrations, totalReturns, pendingReturns, inProgressReturns, readyToFileReturns, filedReturns, overdueReturns, upcomingDeadlinesCount } }`
- `GET /api/v1/gst/returns/upcoming?days=14&limit=20` -> `{ returns: [...] }`
- `GET /api/v1/gst/returns/overdue?limit=20` -> `{ returns: [...] }`

---

## Phase 4: Income Tax / ITR Management Endpoints

All ITR endpoints require a valid Bearer access token and role `OWNER` or `ACCOUNTANT` (`STAFF` receives `403 Forbidden`). All queries and mutations are scoped strictly to `req.auth.officeId`. AccountPro tracks ITR office preparation, filing confirmation, and e-verification status only; it does not compute tax liabilities or submit returns to the Income Tax portal.

### 24. List Assignable ITR Team Members
- `GET /api/v1/income-tax/assignees`
- **Auth**: Bearer access token + Role `OWNER` or `ACCOUNTANT`
- **Response (`200`)**: `{ assignees: [{ id, fullName, role }] }`

### 25. Create ITR Record
- `POST /api/v1/income-tax/returns`
- **Auth**: Bearer access token + Role `OWNER` or `ACCOUNTANT`
- **Body**:
  - `clientId` (required, must belong to caller's office)
  - `returnType` (`ITR1`..`ITR7`, `ITRU`; accepts hyphenated forms like `ITR-1`, `ITR-U`)
  - `financialYear` (`YYYY-YY`, e.g. `2024-25`)
  - `assessmentYear` (`YYYY-YY`, must immediately follow `financialYear`, e.g. `2025-26`)
  - `filingNature` (`ORIGINAL` | `REVISED` | `BELATED` | `UPDATED`, default `ORIGINAL`)
  - `revisionNumber` (optional; `>= 1` for `REVISED`, defaults to `1` if omitted for `REVISED`; not permitted > 0 on `ORIGINAL` or `BELATED`)
  - `dueDate` (required `YYYY-MM-DD` or ISO calendar date; editable)
  - `assignedToId` (optional: active `OWNER` or `ACCOUNTANT` in caller's office)
  - `notes` (optional, max 1000)
- **Notes**: Prevents duplicate `(officeId, clientId, assessmentYear, filingNature, revisionNumber)` (`409 Conflict`).
- **Response (`201`)**: `{ return }`

### 26. List, View & Edit ITR Records
- `GET /api/v1/income-tax/returns` (paginated, search by client name, client code, PAN, or acknowledgement number; filters: `assessmentYear`, `financialYear`, `returnType`, `filingNature`, `filingStatus`, `eVerificationStatus`, `assignedToId`, `clientId`)
- `GET /api/v1/income-tax/returns/:id` -> `{ return }`
- `PATCH /api/v1/income-tax/returns/:id` -> `{ return }`

### 27. Update ITR Filing Status & E-Verification
- `PATCH /api/v1/income-tax/returns/:id/status` -> `{ return }`
  - Body: `{ filingStatus: "NOT_STARTED" | "IN_PROGRESS" | "INFORMATION_PENDING" | "READY_TO_FILE" | "FILED" | "NOT_APPLICABLE", filingDate?, acknowledgementNumber?, confirmFiled?, notes? }`
  - Marking `FILED` requires `filingDate`, 15-digit numeric `acknowledgementNumber`, and explicit confirmation (`confirmFiled !== false`), and transitions `eVerificationStatus` from `NOT_STARTED` to `PENDING`.
- `PATCH /api/v1/income-tax/returns/:id/verification` -> `{ return }`
  - Body: `{ eVerificationStatus: "NOT_STARTED" | "PENDING" | "VERIFIED", eVerificationDate?, confirmVerified? }`
  - Marking `VERIFIED` requires the return to already be `FILED`, a valid `eVerificationDate` (>= `filingDate`), and explicit confirmation (`confirmVerified !== false`).

### 28. Income Tax Dashboard & Deadlines
- `GET /api/v1/income-tax/stats` -> `{ stats: { totalReturns, notStartedReturns, inProgressReturns, informationPendingReturns, readyToFileReturns, filedReturns, eVerificationPendingReturns, overdueReturns, upcomingDeadlinesCount } }`
- `GET /api/v1/income-tax/returns/upcoming?days=14&limit=20` -> `{ returns: [...] }`
- `GET /api/v1/income-tax/returns/overdue?limit=20` -> `{ returns: [...] }`

---

## Phase 5: Other Services Management Endpoints

All Other Services endpoints require a valid Bearer access token and role `OWNER` or `ACCOUNTANT` (`STAFF` receives `403 Forbidden`). Catalogue mutation endpoints (`POST /catalogue`, `PATCH /catalogue/:id`, `PATCH /catalogue/:id/status`) are restricted to `OWNER` (`ACCOUNTANT` receives `403 Forbidden`). All queries and mutations are scoped strictly to `req.auth.officeId`. AccountPro manages office service tracking, work status, deadlines, and assignments; it does not perform tax calculations or file directly on government portals.

### 29. List Assignable Team Members
- `GET /api/v1/services/assignees`
- **Auth**: Bearer access token + Role `OWNER` or `ACCOUNTANT`
- **Response (`200`)**: `{ assignees: [{ id, fullName, role }] }`

### 30. Service Catalogue
- `GET /api/v1/services/catalogue` (ensures system defaults for `TDS`, `PAN`, `TAN`, `BUSINESS_REGISTRATION`, `MSME_UDYAM`, `OTHER`; optional query: `category`, `includeInactive`, `search`) -> `{ catalogue: [...] }`
- `GET /api/v1/services/catalogue/:id` -> `{ catalogueItem }`
- `POST /api/v1/services/catalogue` (`OWNER` only) -> `{ catalogueItem }` (`category`, `serviceName`, optional `description`, `isActive`)
- `PATCH /api/v1/services/catalogue/:id` (`OWNER` only) -> `{ catalogueItem }` (`serviceName`, `description`, `isActive`)
- `PATCH /api/v1/services/catalogue/:id/status` (`OWNER` only) -> `{ catalogueItem }` (`{ "isActive": boolean }`). Deactivating prevents new client work with that service type while preserving all historical `ClientService` records and `serviceNameSnapshot`.

### 31. Client Services CRUD & Status
- `POST /api/v1/services`
  - **Body**: `clientId`, `officeServiceId`, `receivedDate` (`YYYY-MM-DD`), optional `dueDate` (`>= receivedDate`), `financialYear` (`YYYY-YY`), `quarter` (`Q1`–`Q4`), `assignedToId` (active `OWNER`/`ACCOUNTANT` in caller's office), `serviceReference`, `applicationReference`, `notes`.
  - **Rules**: TDS quarterly forms (`Form 24Q`, `Form 26Q`, `Form 27Q`, `Form 27EQ`) require `financialYear` and `quarter`. Active TDS duplicates per `(officeId, clientId, officeServiceId, financialYear, quarter)` return `409 Conflict`, while recurring work across different quarters/FYs or non-TDS repeated work is allowed.
  - **Response (`201`)**: `{ service }`
- `GET /api/v1/services` (paginated; search by client name, client code, service snapshot, service reference, or application reference; filters: `category`, `officeServiceId`, `filingStatus`, `financialYear`, `quarter`, `assignedToId`, `clientId`) -> `{ services: [...], pagination }`
- `GET /api/v1/services/:id` -> `{ service }`
- `PATCH /api/v1/services/:id` -> `{ service }`
- `PATCH /api/v1/services/:id/status` -> `{ service }`
  - **Body**: `{ filingStatus: "NOT_STARTED" | "IN_PROGRESS" | "INFORMATION_PENDING" | "SUBMITTED" | "COMPLETED" | "REJECTED" | "CANCELLED", applicationReference?, completionDate?, confirmSubmitted?, confirmCompleted?, notes? }`
  - Marking `SUBMITTED` requires `applicationReference` and explicit confirmation (`confirmSubmitted !== false`).
  - Marking `COMPLETED` requires valid `completionDate` (`>= receivedDate`) and explicit confirmation (`confirmCompleted !== false`).

### 32. Other Services Dashboard & Deadlines
- `GET /api/v1/services/stats` -> `{ stats: { totalServices, notStartedServices, inProgressServices, informationPendingServices, submittedServices, completedServices, rejectedServices, cancelledServices, overdueServices, upcomingDeadlinesCount, activeCatalogueCount, totalCatalogueCount, byCategory: { TDS, PAN, TAN, BUSINESS_REGISTRATION, MSME_UDYAM, OTHER } } }`
- `GET /api/v1/services/upcoming?days=14&limit=20` -> `{ services: [...] }`
- `GET /api/v1/services/overdue?limit=20` -> `{ services: [...] }`

---

## Phase 6: Client Payments Management Endpoints

All Client Payments endpoints require a valid Bearer access token and role `OWNER` or `ACCOUNTANT` (`STAFF` receives `403 Forbidden`). Voiding a payment (`PATCH /api/v1/payments/:id/void`) is strictly restricted to `OWNER` (`ACCOUNTANT` receives `403 Forbidden`). All monetary calculations use exact integer paise arithmetic in INR (`DECIMAL(12, 2)` in TiDB). AccountPro tracks manual fee acknowledgements, allocations, advances, and receipts only; it does not provide accounting ledgers, debit/credit journals, payment gateways, or tax calculations.

### 33. Create Client Payment & Allocations
- `POST /api/v1/payments`
- **Auth**: Bearer access token + Role `OWNER` or `ACCOUNTANT`
- **Body**:
  - `clientId` (required, must belong to caller's office)
  - `amount` (required, `> 0`, `<= 100000000`, at most 2 decimal places)
  - `paymentMethod` (`CASH` | `UPI` | `BANK_TRANSFER` | `CHEQUE` | `OTHER`)
  - `receivedAt` (required `YYYY-MM-DD` or ISO calendar date)
  - `transactionReference` (optional string, max 120)
  - `notes` (optional string, max 1000)
  - `allocations` (optional array of `{ clientServiceId, allocatedAmount }`)
- **Rules**: Rejects spoofed `officeId` (`400`), cross-office client/services (`404`), cross-client allocations (`400`), duplicate services in the same payment (`400`), total allocations exceeding `amount` (`400`), and any service allocation exceeding that service's remaining outstanding fee (`400`). Generates an office-scoped concurrent-safe sequential receipt number (`RCPT-YYYY-0001`). Any unallocated remainder is tracked as an unallocated client advance. Records `PAYMENT_CREATED` in `AuditLog`.
- **Response (`201`)**: `{ payment }`

### 34. List & Inspect Payments
- `GET /api/v1/payments`
  - **Query**: `page`, `limit`, `search` (client name, client code, receipt number, or transaction reference), `clientId`, `paymentMethod`, `status` (`ACTIVE` | `VOIDED`), `dateFrom`, `dateTo`
  - **Response (`200`)**: `{ payments: [...], pagination }`
- `GET /api/v1/payments/:id` -> `{ payment }`

### 35. Void Payment (Owner Only)
- `PATCH /api/v1/payments/:id/void`
- **Auth**: Bearer access token + Role `OWNER` only (`ACCOUNTANT` and `STAFF` receive `403 Forbidden`)
- **Body**: `{ "voidReason": "..." }` (required, 3..500 chars)
- **Behavior**: Preserves historical payment, receipt, and allocation audit trail while setting `status = VOIDED`, `voidedAt`, and `voidedById`. Voided payments are excluded from active received totals and service allocation totals (safely reversing allocation impact). Duplicate voids return `409 Conflict`. Records `PAYMENT_VOIDED` in `AuditLog`.
- **Response (`200`)**: `{ payment }`

### 36. Client Payment Summary & History
- `GET /api/v1/payments/clients/:clientId/summary` -> `{ client, summary: { currency, totalServiceFees, totalReceived, totalAllocated, totalUnallocatedAdvance, outstandingAmount, activePaymentCount, voidedPaymentCount, servicesCount, servicesNeedingReviewCount }, services: [...] }`
  - Unallocated advances are never subtracted from service outstanding fees until explicitly allocated.
- `GET /api/v1/payments/clients/:clientId/history` (query: `page`, `limit`, `status`) -> `{ payments: [...], pagination }`

### 37. Service Agreed Fee Management
- `PATCH /api/v1/payments/services/:serviceId/fee`
- **Auth**: Bearer access token + Role `OWNER` or `ACCOUNTANT`
- **Body**: `{ "agreedFeeAmount": 5000, "notes"?: "..." }` (`>= 0`, max 2 decimals)
- **Rules**: Updates `agreedFeeAmount`, `feeUpdatedAt`, and `feeUpdatedById` without altering historical payment allocations. If reduced below already allocated active payments, `outstandingAmount` is floored at `0` (never negative) and `isFeeBelowAllocated: true` is returned for review. Records `SERVICE_FEE_UPDATED` in `AuditLog`.
- **Response (`200`)**: `{ serviceFee }`

### 38. Payments Dashboard & Receipts
- `GET /api/v1/payments/stats` (optional `dateFrom`, `dateTo`) -> `{ stats: { currency, totalReceived, totalAgreedFees, totalOutstandingFees, totalUnallocatedAdvances, unallocatedAdvancesInRange, paymentCount, voidedPaymentCount, byMethod, cashReceived, upiReceived, bankTransferReceived, chequeReceived, otherReceived } }`
- `GET /api/v1/payments/outstanding` (optional `limit`, `search`) -> `{ clients: [...] }`
- `GET /api/v1/payments/recent` (optional `limit`) -> `{ payments: [...] }`
- `GET /api/v1/payments/:id/receipt` -> `{ receipt }` (sanitized office & client receipt view with INR amounts, allocated services, unallocated advance, received by, void info if voided, and manual acknowledgement notice; omits internal IDs).

---

## Phase 7: Documents & Reminders Management Endpoints

All Documents and Reminders endpoints require a valid Bearer access token and role `OWNER` or `ACCOUNTANT` (`STAFF` receives `403 Forbidden`). All queries and mutations are scoped strictly to `req.auth.officeId`.

### 39. Client Documents & Private Storage
- `POST /api/v1/documents/upload` (`multipart/form-data`, field `file`)
  - **Fields**: `clientId`, `documentName`, `category` (`PAN_CARD`, `AADHAAR`, `GST_CERTIFICATE`, `ITR_ACKNOWLEDGEMENT`, `BANK_STATEMENT`, `FORM_16`, `TDS_CERTIFICATE`, `BUSINESS_REGISTRATION`, `ADDRESS_PROOF`, `OTHER`), optional `financialYear`, `issueDate`, `expiryDate`, `description`, `documentRequestId`.
  - **Validation**: Enforces `MAX_DOCUMENT_SIZE_BYTES` (default 10 MB), extension + magic-byte + declared MIME match (`PDF`, `JPG`, `JPEG`, `PNG` only), rejects executables/HTML/SVG/traversal, cleans up stored object on DB failure, and omits `storageKey` from API responses. Records `DOCUMENT_UPLOADED` (and `DOCUMENT_REQUEST_FULFILLED` if linked) in `AuditLog`.
  - **Response (`201`)**: `{ document }`
- `GET /api/v1/documents` (paginated; search by client name/code or document/file name; filters: `category`, `financialYear`, `clientId`, `status`, `expiringWithinDays`) -> `{ documents, pagination }`
- `GET /api/v1/documents/clients/:clientId` -> `{ client, documents, pagination }`
- `GET /api/v1/documents/stats` -> `{ stats: { totalDocuments, archivedDocuments, expiringSoonCount, expiredCount, pendingRequestsCount, receivedRequestsCount, cancelledRequestsCount, overdueRequestsCount, byCategory } }`
- `GET /api/v1/documents/expiring?days=30&includeExpired=true&limit=20` -> `{ documents }`
- `GET /api/v1/documents/:id` -> `{ document }`
- `GET /api/v1/documents/:id/download?mode=download|preview` -> Streams private file with `Content-Type`, `Content-Disposition`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, and records `DOCUMENT_DOWNLOADED` in `AuditLog`.
- `PATCH /api/v1/documents/:id` -> Updates metadata (`documentName`, `category`, `financialYear`, `issueDate`, `expiryDate`, `description`), validating `expiryDate >= issueDate`.
- `PATCH /api/v1/documents/:id/archive` -> Soft-archives (`status = ARCHIVED`, `archivedAt`) while preserving metadata; returns `409` if already archived.

### 40. Client Document Requests
- `POST /api/v1/documents/requests` (`clientId`, `documentName`, `category`, optional `description`, `dueDate`) -> `{ request }`
- `GET /api/v1/documents/requests` (paginated; filters: `search`, `clientId`, `category`, `status` `REQUESTED|RECEIVED|CANCELLED`, `overdueOnly`) -> `{ requests, pagination }`
- `GET /api/v1/documents/requests/:id` -> `{ request }`
- `PATCH /api/v1/documents/requests/:id` -> `{ request }`
- `PATCH /api/v1/documents/requests/:id/status` (`{ status, receivedDocumentId?, description? }`) -> `{ request }` (verifies linked `receivedDocumentId` belongs to same office, same client, and is `ACTIVE`).

### 41. Office Reminders & Derived Compliance Deadlines
- `GET /api/v1/reminders/assignees` -> `{ assignees: [{ id, fullName, role }] }`
- `GET /api/v1/reminders/stats` -> `{ stats: { timezone, pendingCount, overdueCount, upcomingCount, completedCount, cancelledCount, urgentPendingCount, derivedOverdueWorkCount, derivedUpcomingWorkCount } }`
- `GET /api/v1/reminders/upcoming?days=7&limit=20` -> `{ reminders }`
- `GET /api/v1/reminders/overdue?limit=20` -> `{ reminders }`
- `GET /api/v1/reminders/deadlines?days=14` -> `{ overdueDeadlines, upcomingDeadlines }` (derived read-only from existing GST returns, ITRs, Client Services, and Document Requests without creating duplicate reminders).
- `POST /api/v1/reminders` (`title`, `reminderType`, `priority`, `dueAt`, optional `description`, `followUpNotes`, `clientId`, `assignedToId`, `gstReturnId`, `incomeTaxReturnId`, `clientServiceId`, `documentRequestId`) -> `{ reminder }`
- `GET /api/v1/reminders` (paginated; search by title/description/client; filters: `reminderType`, `priority`, `status`, `assignedToId`, `clientId`, `dateFrom`, `dateTo`) -> `{ reminders, pagination }`
- `GET /api/v1/reminders/:id` -> `{ reminder }`
- `PATCH /api/v1/reminders/:id` -> `{ reminder }`
- `PATCH /api/v1/reminders/:id/status` (`{ status: "PENDING" | "COMPLETED" | "CANCELLED", followUpNotes? }`) -> `{ reminder }` (never mutates GST/ITR/Service/Payment statuses).

---

## Phase 8: Staff Management, Attendance & Office Reports Endpoints

### 42. Staff Management & Work Assignments (`/api/v1/staff`)
- `GET /api/v1/staff/me` -> Authenticated user's profile, office summary, own workload & current month attendance summary (`OWNER`, `ACCOUNTANT`, or `STAFF`).
- `GET /api/v1/staff` (`OWNER` or `ACCOUNTANT`; `STAFF` receives `403`) -> Paginated office `STAFF` list with search (`fullName`, `email`, `employeeCode`, `designation`), `isActive` filter, summary counts, and open/completed/overdue workload per staff.
- `POST /api/v1/staff` (`OWNER` only; rejects `role` field to prevent privilege escalation) -> Creates a `RoleCode.STAFF` account with unique office-scoped `employeeCode`, optional `phone`, `designation`, `joiningDate`, `notes`. Records `STAFF_CREATED` in `AuditLog`.
- `GET /api/v1/staff/:id` (`OWNER`, `ACCOUNTANT`, or self `STAFF`; other `STAFF` receives `403`; cross-office returns `404`) -> Staff profile & workload summary.
- `PATCH /api/v1/staff/:id` (`OWNER` only; rejects modifying `OWNER`/`ACCOUNTANT`) -> Updates staff profile fields & records `STAFF_UPDATED`.
- `PATCH /api/v1/staff/:id/status` (`OWNER` only) -> Activates/deactivates staff (`isActive`) and immediately revokes active `RefreshToken`s on deactivation. Records `STAFF_STATUS_UPDATED`.
- `GET /api/v1/staff/:id/workload` -> Staff pending, in-progress, completed, overdue, and module-wise counts (deduplicated across `WorkAssignment` and directly assigned GST/ITR/Service/DocumentRequest/Reminder records).
- `GET /api/v1/staff/:id/assignments` & `GET /api/v1/staff/assignments` -> `OWNER`/`ACCOUNTANT` query office assignments (`staffId`, `clientId`, `workType`, `status`, `overdue`, `includeHistory`, `search`, pagination); `STAFF` sees own assignments only (`403` on another `staffId`).
- `POST /api/v1/staff/assignments` (`OWNER` or `ACCOUNTANT`) -> Assigns `GST_RETURN`, `ITR_RETURN`, `CLIENT_SERVICE`, `DOCUMENT_REQUEST`, or `REMINDER` to an active office member, syncs `assignedToId` on the target record, marks prior active assignments `REASSIGNED` (history), and records `WORK_ASSIGNED` / `WORK_REASSIGNED`.
- `PATCH /api/v1/staff/assignments/:assignmentId/reassign` (`OWNER` or `ACCOUNTANT`) -> Reassigns work preserving assignment history and updating target `assignedToId`.
- `PATCH /api/v1/staff/assignments/:assignmentId/status` (`OWNER`, `ACCOUNTANT`, or assigned `STAFF` for own task -> `IN_PROGRESS`/`COMPLETED` + `staffNotes` only) -> Updates `WorkAssignment` progress **without** ever marking GST/ITR returns `FILED`.
- `GET /api/v1/staff/:id/attendance` (`OWNER` or self `STAFF`; `ACCOUNTANT` or other `STAFF` receives `403`) -> Monthly attendance summary & paginated daily logs.

### 43. Staff Attendance (`/api/v1/attendance`)
- `POST /api/v1/attendance` (`OWNER` only) -> Marks daily attendance (`PRESENT`, `ABSENT`, `HALF_DAY`, `LEAVE`) for `attendanceDate` (`YYYY-MM-DD`). Rejects future dates (`400`) and duplicate `(officeId, staffUserId, attendanceDateKey)` entries (`409 Conflict`). Records `ATTENDANCE_MARKED`.
- `PATCH /api/v1/attendance/:id` (`OWNER` only) -> Edits an existing office attendance entry and records `ATTENDANCE_UPDATED`.
- `GET /api/v1/attendance/today` (`OWNER` only, optional `?date=YYYY-MM-DD`) -> All active office staff with today's status & unmarked count.
- `GET /api/v1/attendance/stats` (`OWNER` only) -> Today's and current month's attendance counts.
- `GET /api/v1/attendance/monthly` (`OWNER` office-wide; `STAFF` own only; `ACCOUNTANT` `403`) -> Month (`YYYY-MM`) summary & staff breakdown.
- `GET /api/v1/attendance/staff/:staffId` & `GET /api/v1/attendance` (`OWNER` all staff; `STAFF` self-only, requesting another staff returns `403`).

### 44. Office Reports & Formula-Safe CSV Export (`/api/v1/reports`)
`STAFF` receives `403 Forbidden` across all report endpoints. `OWNER` and `ACCOUNTANT` access the 10 work/financial reports; `OWNER` only accesses `attendance` and `activity`:
- `GET /api/v1/reports/overview`
- `GET /api/v1/reports/clients`
- `GET /api/v1/reports/gst`
- `GET /api/v1/reports/income-tax`
- `GET /api/v1/reports/services`
- `GET /api/v1/reports/payments` (active INR collections; `VOIDED` excluded from collection totals)
- `GET /api/v1/reports/outstanding` (client-wise & service-wise balance; unallocated advances separated)
- `GET /api/v1/reports/documents`
- `GET /api/v1/reports/reminders`
- `GET /api/v1/reports/staff-workload`
- `GET /api/v1/reports/attendance` (`OWNER` only)
- `GET /api/v1/reports/activity` (`OWNER` only; sanitized `AuditLog` summary)
- CSV Exports: Append `?format=csv` or call `GET /api/v1/reports/:reportType/export`. Outputs RFC 4180 CSV with formula injection neutralization (`=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'`) and logs `REPORT_EXPORTED` in `AuditLog`.
