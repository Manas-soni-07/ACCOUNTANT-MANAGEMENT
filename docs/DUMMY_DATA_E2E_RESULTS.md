# AccountPro – Dummy Data E2E Test Results

**Execution Date:** 2026-12-17  
**Target Environment:** Live Express API routes wired to live TiDB Cloud (`/accountpro`), local private disk storage adapter (`backend/storage/private`), and `dev_mock` billing provider.  
**Live E2E Suite Score:** **32 / 32 live API test cases PASSED**, **0 FAILED**; **Physical Android Interactive QA: BLOCKED (`NO_ADB_FOUND`)**.

---

## 1. Execution Summary

| Execution Layer | Scope | Total | Passed | Failed | Blocked | Notes |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **Live Synthetic API E2E (TiDB Cloud)** | Step 2–5 Workflows & Negative Cases (`WF-01A` .. `WF-17`, `NEG-*`) | 32 | 32 | 0 | 0 | Executed directly against live TiDB Cloud |
| **Backend Automated Regression Suite** | `npm test` (`vitest run`, Phases 1–9 unit + integration) | 98 | 98 | 0 | 0 | Executed across 21 test files after cleanup |
| **Mobile Static Verification** | TypeScript (`tsc --noEmit`), ESLint, Android release bundle export | 3 | 3 | 0 | 0 | Executed prior to dummy E2E run (see `E2E_FINAL_REPORT.md`) |
| **Physical / Emulator Android UI QA** | Interactive mobile screen testing on Android device | — | 0 | 0 | **Blocked** | `adb` reported no connected device or emulator (`NO_ADB_FOUND`) |

---

## 2. Live Synthetic E2E Test Matrix (`32 / 32 PASSED`)

| Case ID | Workflow / Assertion Verified | HTTP Status | Observed Result |
| :--- | :--- | :---: | :--- |
| `WF-01A` | Register `AccountPro E2E Test Office` + `Test Owner` | `201` | Created Office `ACCOUN-A459` (`cmxrsejlc00004wbdj7ige9ul`) |
| `WF-01B` | Register secondary `Office B` + owner login & tokens | `201` | Created Office `ACCOUN-5241` (`cmxrses0n00064wbd16ybmqnh`) |
| `WF-01C` | Refresh token rotation (`Owner A`) | `200` | Issued fresh access + refresh token pair |
| `NEG-05A` | Reuse revoked refresh token rejected | `401` | Reused refresh token rejected and token family revoked |
| `WF-01D` | Owner A login with unique dummy email | `200` | Authenticated cleanly |
| `WF-02A` | Create `Test Accountant` (`OWNER` only) | `201` | User `cmxrsfetg000h4wbdbdcpae9h` created |
| `WF-13A` | Create `Test Staff` profile (`OWNER` only) | `201` | User `cmxrsflg5000j4wbdrap0i39e` created |
| `WF-02B` | RBAC enforcement (`STAFF` on `/clients`, `ACCOUNTANT` on `/users`) | `403` | Both denied with `403 Forbidden` |
| `WF-03A` | Create Client 1: `Rahul Traders` (`BUSINESS`) | `201` | Client `CL-0001` (`cmxrsg1hh000p4wbdurvigpum`) created |
| `WF-03B` | Create Client 2: `Amit Sharma` (`INDIVIDUAL`) | `201` | Client `CL-0002` (`cmxrsg6jg000r4wbdartrb2pq`) created |
| `WF-03C` | Client edit, search & status transition | `200` | Search returned exact matching count `1` |
| `NEG-01A` | Invalid mobile & PAN formats rejected | `400` | Validation failed cleanly (`400`) |
| `WF-04A` | Create GST registration for `Rahul Traders` | `201` | Synthetic GSTIN `27ZZZZZ0001Z1Z5` created |
| `NEG-02A` | Duplicate GSTIN rejected | `409` | Conflict rejected (`409`) |
| `WF-04B` | Create `GSTR1` & `GSTR3B` returns | `201` | Both GST return records created |
| `WF-05` | GST status transition & filing metadata validation | `200` | Missing ARN/filing date rejected (`400`); valid `FILED` saved ARN `AA2711250000001` |
| `WF-06` | ITR creation, edit, filed & e-verification workflow | `200` | Amit ITR `FILED` with `eVerificationStatus: VERIFIED` |
| `WF-07` | Other services (TDS Q1, PAN completed, TAN) + duplicate Q1 TDS guard | `201` | TDS/PAN/TAN created; duplicate Q1 TDS rejected (`409`) |
| `WF-08A` | **Step 4 Calculation:** `₹5,000` agreed fee − `₹2,000` Cash = `₹3,000` outstanding | `201` | Agreed `5000`, paid `2000`, outstanding `3000` |
| `WF-08B` | **Step 4 Calculation:** Additional `₹3,000` UPI = `₹0` TDS outstanding; client total `₹5,000` received / `₹3,000` outstanding | `201` | TDS outstanding `0`; Rahul Traders client summary confirmed exact INR figures |
| `WF-09` | **Step 4 Calculation:** `₹2,500` Bank Transfer (`₹1,000` TAN + `₹1,500` Advance) keeps TAN outstanding `₹2,000` | `201` | `unallocatedAdvance = 1500`, TAN `outstanding = 2000` |
| `WF-09B` | **Step 4 Calculation:** Voided payment excluded from active collections (API + TiDB direct query) | `200` | Active collection total API = `7500`, TiDB sum = `7500` |
| `WF-10` | Manual fee acknowledgement receipt payload verification | `200` | Receipt `RCPT-2026-0003` (`BANK_TRANSFER`, `₹2,500.00`, non-bank disclaimer included) |
| `NEG-01B` | Zero amount, >2 decimal digits, and over-allocation rejected | `400` | Strict INR decimal & allocation validation enforced |
| `WF-11` | Private PDF/PNG upload, request fulfillment, download, cross-office `404`, `.exe`/MIME rejection | `201` | PDF `201`, PNG `201`, download `200`, Office B `404`, `.exe` `400`, MIME mismatch `400` |
| `WF-12` | **Step 4 Check:** Completing reminders does not alter GST/ITR filing status | `200` | `GSTR3B = NOT_STARTED`, `ITR = NOT_STARTED` after reminder completion |
| `WF-13B` | **Step 4 Check:** Completing staff assignment does not mark tax return as `FILED` | `200` | Assignment `COMPLETED`, `GSTR3B = NOT_STARTED` |
| `WF-13C` | Daily attendance marking, duplicate date guard, `STAFF` own read, `ACCOUNTANT` deny | `201` | Mark `201`, duplicate `409`, `STAFF` read `200`, `ACCOUNTANT` `403` |
| `WF-14` | Office reports (`overview`, `payments=₹7,500`, `outstanding=₹2,000`, `activity` RBAC) & CSV export | `200` | `paymentsCollected = 7500`, `outstanding = 2000`, CSV exported cleanly |
| `WF-15` | SaaS plans, `FREE` 5-client quota (`403`), expiry write-lock (`402`), read access (`200`), webhook & duplicate replay | `200` | Webhook `200`, idempotent replay verified, quota `403`, write-lock `402`, read `200` |
| `WF-16` | Platform `SUPER_ADMIN` isolation & dashboard overview | `200` | Tenant token on admin `401`, admin token on tenant `401`, offices count `3` |
| `WF-17` | Bidirectional Office A vs Office B tenant isolation (`404`) + real office `SONIAN-FDCC` check | `404` | Cross-office endpoints returned `404`; `SONIAN-FDCC` completely untouched |

---

## 3. Observed Calculation & API Response Verification Samples

### Client Payment Summary (`WF-08B` – Rahul Traders after `₹5,000` TDS + `₹3,000` TAN fees, `₹2,000` Cash + `₹3,000` UPI payments)
```json
{
  "currency": "INR",
  "totalServiceFees": 8000,
  "totalServiceFeesFormatted": "₹8,000.00",
  "totalReceived": 5000,
  "totalReceivedFormatted": "₹5,000.00",
  "totalAllocated": 5000,
  "totalAllocatedFormatted": "₹5,000.00",
  "totalUnallocatedAdvance": 0,
  "totalUnallocatedAdvanceFormatted": "₹0.00",
  "outstandingAmount": 3000,
  "outstandingAmountFormatted": "₹3,000.00",
  "activePaymentCount": 2,
  "voidedPaymentCount": 0,
  "servicesCount": 2,
  "servicesNeedingReviewCount": 0
}
```

### Receipt Payload (`WF-10` – Payment #3 Partial Allocation + Unallocated Advance)
```json
{
  "receiptNumber": "RCPT-2026-0003",
  "status": "ACTIVE",
  "currency": "INR",
  "amount": 2500,
  "amountDecimal": "2500.00",
  "amountFormatted": "₹2,500.00",
  "paymentMethod": "BANK_TRANSFER",
  "transactionReference": "DUMMY-NEFT-002",
  "allocatedTotal": 1000,
  "allocatedTotalFormatted": "₹1,000.00",
  "unallocatedAdvance": 1500,
  "unallocatedAdvanceFormatted": "₹1,500.00",
  "acknowledgementNotice": "Manual fee acknowledgement issued by the office for internal fee tracking. This receipt is not a bank, UPI, or payment gateway transaction confirmation."
}
```

---

## 4. Mobile & Android Testing Status

- **Physical / Emulator Android Testing (`Step 6`):** **BLOCKED** — `adb` detected no attached Android device or running emulator (`NO_ADB_FOUND`). Interactive mobile screens, touch gestures, native `expo-print` PDF sharing, and physical offline airplane-mode UI transitions were **not** executed on a device.
- **Automated Mobile Code & Bundle Checks (Already Verified in QA Audit):** TypeScript `npx tsc --noEmit` (0 errors), ESLint `src` (0 errors, 0 warnings), and `npx expo export --platform android` compiled cleanly (3,836 modules).
- **Network Failure Note:** Backend network timeout/transient failure protection on mobile refresh token handling (`MOB-08`) was verified in source code, while interactive mobile offline error screens remain pending physical Android QA.
