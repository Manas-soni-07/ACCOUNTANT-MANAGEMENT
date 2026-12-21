# AccountPro – Dummy Data E2E Bug Report

**Run Context:** Live synthetic seeding and 32-case E2E API verification against TiDB Cloud (`accountpro`) executed after completion of the prior full-project QA bug-fix pass documented in [E2E_BUG_REPORT.md](./E2E_BUG_REPORT.md).

---

## 1. Bugs Discovered During Live Dummy Data Seeding & E2E Execution

- **New Bugs Found in Application Code During This Live Dummy Run:** **0**
- All 32 live API test cases (`WF-01A` .. `WF-17` and negative scenarios `NEG-01A`, `NEG-01B`, `NEG-02A`, `NEG-05A`) passed on the post-audit codebase against live TiDB Cloud.
- All Step 4 financial arithmetic rules, advance isolation, void exclusion, reminder/assignment non-filing isolation, subscription write-locks (`402`), quota caps (`403`), webhook idempotency, and bidirectional Office A vs Office B tenant isolation (`404`) held cleanly.

---

## 2. Previously Identified & Fixed Bugs Verified Live in This Run

The 7 backend defects (`BE-01`..`BE-07`) resolved immediately prior in [E2E_BUG_REPORT.md](./E2E_BUG_REPORT.md) were re-exercised during this synthetic live run:
1. **`BE-01` (`402 SUBSCRIPTION_RESTRICTED` on mutating status/assignment endpoints):** Confirmed live in `WF-15` when Office B (`CANCELLED`) attempted write mutations while still permitting `GET` read access.
2. **`BE-02` (Plan quota checks on `POST /billing/checkout`):** Covered in automated regression suite (`e2e-full-audit.test.ts` / `saas-and-admin.test.ts`).
3. **`BE-03` (`POST /admin/auth/logout` header auth + token revocation):** Covered in automated regression suite & prior live verification.
4. **`BE-04` (Attendance monthly Zod query validation):** Covered in `attendance` automated tests & prior live verification.
5. **`BE-05` (Monotonic webhook guards preventing stale `payment.failed` downgrade):** Covered in `e2e-full-audit.test.ts`, with live `dev_mock` checkout webhook + duplicate replay idempotency confirmed in `WF-15`.
6. **`BE-06` (Reset ITR `eVerificationStatus` when un-filed):** Covered in `e2e-full-audit.test.ts`.
7. **`BE-07` (Prevent linking new document to an already `RECEIVED` request):** Covered in `e2e-full-audit.test.ts`.

---

## 3. Blocked / Pending Verification Items

| ID | Category | Status | Details |
| :--- | :--- | :---: | :--- |
| **BLOCKED-01** | Physical / Emulator Android Interactive QA | **Blocked** | No Android device or emulator attached (`NO_ADB_FOUND`). Interactive Android UI flows (login screen, forms, `expo-print` PDF share sheet, document picker, offline airplane-mode banners) remain unverified on device. |
| **BLOCKED-02** | Live External Production Integrations | **Blocked (Test Mode Only)** | Live testing used `STORAGE_PROVIDER=local` and `BILLING_PROVIDER=dev_mock`. Live AWS S3/R2 private bucket pre-signed downloads, live Razorpay checkout/signatures, malware scanning, and production backup restore drills require production credentials/infrastructure. |
| **KNOWN-01** | Non-Blocking Residual Items | **Documented** | See `REM-01`..`REM-05` in [E2E_BUG_REPORT.md](./E2E_BUG_REPORT.md) (e.g., high-concurrency row-level locking on allocations/refresh rotation, modal ScrollViews on 4 mobile screens, non-debounced text search in report screens). |
