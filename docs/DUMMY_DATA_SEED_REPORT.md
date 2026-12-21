# AccountPro – Dummy Data Seed Report

**Execution Environment:** Live TiDB Cloud (`gateway01.us-east-1.prod.aws.tidbcloud.com` / database `accountpro`, `NODE_ENV=development`, `STORAGE_PROVIDER=local`, `BILLING_PROVIDER=dev_mock`)  
**Safety Policy:** Zero destructive operations (`prisma migrate reset` / `prisma db push` / `DELETE` / `TRUNCATE` were **not** run on real office records). All synthetic records remain cleanly identifiable and persisted alongside the pre-existing office (`Soni and company`). Credentials, raw passwords, and JWT tokens are omitted from this report.

---

## 1. Pre-Existing Real Office Integrity Check (`SONIAN-FDCC`)

| Record Metric | Before Seeding | After Seeding & E2E | Status |
| :--- | :---: | :---: | :---: |
| Office Code | `SONIAN-FDCC` | `SONIAN-FDCC` | Untouched |
| Users | `1` | `1` | Untouched |
| Clients | `1` | `1` | Untouched |
| Client Payments | `0` | `0` | Untouched |

---

## 2. Synthetic Tenant & Platform Records Seeded (Live TiDB IDs)

### A. Primary Synthetic Office (`AccountPro E2E Test Office`)
- **Office ID:** `cmxrsejlc00004wbdj7ige9ul`
- **Office Code:** `ACCOUN-A459`
- **Office Name:** `AccountPro E2E Test Office`
- **Synthetic Contact Details:** `e2e-office-1797525687139@accountpro-test.local`, `9000000001`, `Test Tower 101, Dummy Business Park, Mumbai`
- **Subscription State (End of E2E):** Upgraded to `STARTER` via dev-mock billing webhook checkout

### B. Synthetic Office Users (Office A)
| Role | User ID | Synthetic Email | Name |
| :--- | :--- | :--- | :--- |
| `OWNER` | `cmxrsek9q00014wbd80gzcnrf` | `test-owner-1797525687139@accountpro-test.local` | Test Owner |
| `ACCOUNTANT` | `cmxrsfetg000h4wbdbdcpae9h` | `test-accountant-1797525687139@accountpro-test.local` | Test Accountant |
| `STAFF` | `cmxrsflg5000j4wbdrap0i39e` | `test-staff-1797525687139@accountpro-test.local` | Test Staff |

### C. Synthetic Clients (Office A)
| Client | Client ID | Client Code | Type | Synthetic Tax / Contact Identifiers |
| :--- | :--- | :--- | :--- | :--- |
| **Rahul Traders** | `cmxrsg1hh000p4wbdurvigpum` | `CL-0001` | `BUSINESS` | Mobile `9000000101`, PAN `ZZZZZ0001Z`, GSTIN `27ZZZZZ0001Z1Z5`, City Mumbai |
| **Amit Sharma** | `cmxrsg6jg000r4wbdartrb2pq` | `CL-0002` | `INDIVIDUAL` | Mobile `9000000102`, PAN `ZZZZZ0002Z`, City Thane |

### D. Secondary Isolation Office (`AccountPro Isolation Test Office B`) & Platform Admin
- **Office B ID:** `cmxrses0n00064wbd16ybmqnh` (`code: ACCOUN-5241`)
- **Office B Owner Email:** `test-owner-b-1797525687139@accountpro-test.local`
- **Office B Client (`Vikram Dummy Enterprises` + quota clients):** `cmxrsgs3r000w4wbd9lwnbn27` (total 5 dummy clients seeded in Office B to verify `FREE` 5-client quota enforcement)
- **Office B Subscription State (End of E2E):** `CANCELLED` (verified `402 SUBSCRIPTION_RESTRICTED` write lock + read access preserved)
- **Synthetic Platform Admin (`SUPER_ADMIN`):** `dummy-superadmin-1797525687139@accountpro-test.local`

---

## 3. Domain Records Seeded in Office A (`AccountPro E2E Test Office`)

| Module | Record | Live Database ID | Key Seeded Values / State |
| :--- | :--- | :--- | :--- |
| **GST Registration** | Rahul Traders GSTIN | `cmxrsgyi6000y4wbd8eirezm6` | `27ZZZZZ0001Z1Z5` |
| **GST Returns** | GSTR-1 (`FILED`) | `cmxrsh7ch00104wbddi9p1hg2` | ARN `AA2711250000001` |
| **GST Returns** | GSTR-3B (`NOT_STARTED`) | `cmxrshd8f00124wbdhb0ffj5s` | Unchanged when reminder & assignment completed |
| **ITR** | Amit Sharma ITR (`FILED`) | `cmxrshoa700154wbdk6fknt42` | `eVerificationStatus: VERIFIED` |
| **ITR** | Rahul Traders ITR (`NOT_STARTED`) | `cmxrshtmo00174wbdwjkof073` | Unchanged when reminder completed |
| **Other Services** | TDS Return Q1 (`Form 26Q`) | `cmxrsiguo001u4wbdfu8khgy7` | Agreed Fee `₹5,000.00` (paid in full: `₹2,000` Cash + `₹3,000` UPI) |
| **Other Services** | New PAN Application | `cmxrsin8s001w4wbdul89mahi` | Status progressed to completed |
| **Other Services** | New TAN Application (`SRV-0003`) | `cmxrsitl4001y4wbd3kihv2p9` | Agreed Fee `₹3,000.00`, Allocated `₹1,000.00`, Outstanding `₹2,000.00` |
| **Payments** | Payment #1 (`CASH`) | `cmxrsjor300234wbd98y3o72c` | `₹2,000.00` allocated to TDS (`ACTIVE`) |
| **Payments** | Payment #2 (`UPI`) | `cmxrsjysr00264wbd4i773a0l` | `₹3,000.00` allocated to TDS (`ACTIVE`) |
| **Payments** | Payment #3 (`BANK_TRANSFER`) | `cmxrskabx00294wbds2tkjpex` | `₹2,500.00` (`₹1,000` TAN + `₹1,500` Unallocated Advance, `RCPT-2026-0003`, `ACTIVE`) |
| **Payments** | Payment #4 (`VOIDED`) | `cmxrskmyw002c4wbdotdjvwwv` | Voided with mandatory `OWNER` reason; excluded from collections |
| **Document Request** | Bank Statement Request | `cmxrslg2q002f4wbd7s6qodqw` | Fulfilled via uploaded PDF document |
| **Documents** | Private PDF Document | `cmxrslm52002h4wbdrb6seb3w` | Stored locally under `backend/storage/private` |
| **Documents** | Private PNG Document | `cmxrslshv002k4wbd8ow3jjvc` | Stored locally under `backend/storage/private` |
| **Work Assignment** | Staff Assignment on GSTR-3B | `cmxrsmzpb002t4wbdafx01k1i` | Assigned to `Test Staff`, marked `COMPLETED` (GSTR-3B remained `NOT_STARTED`) |
