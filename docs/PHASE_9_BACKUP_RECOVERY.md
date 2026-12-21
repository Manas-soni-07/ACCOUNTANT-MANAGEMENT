# AccountPro – Phase 9 Backup & Recovery Strategy

> **Important Honesty Note**: Automated backups and restore drills have **not** yet been executed against the live TiDB Cloud database or production S3 storage bucket from this development environment. Do not treat backups as active until the verification steps below are configured and tested in staging.

---

## 1. TiDB Cloud Database Backup Strategy

- **Engine**: TiDB Cloud Serverless / Dedicated (MySQL 8-compatible).
- **Recommended Schedule**:
  - Continuous/hourly incremental snapshots or daily automated encrypted full backups (via TiDB Cloud Console Backup & Restore or scheduled `dumpling` / `mysqldump --single-transaction` exports to encrypted private storage).
  - Pre-deployment mandatory snapshot before running `npx prisma migrate deploy`.
- **Target Retention Policy**:
  - Hourly/Daily automated snapshots: retain **30 days**.
  - Monthly compliance snapshots: retain **12 months** (aligned with Indian financial audit retention expectations).
  - Pre-migration snapshots: retain at least **14 days** after schema rollout.

---

## 2. Private Document Storage Backup Strategy

- **Production Adapter (`STORAGE_PROVIDER=s3`)**:
  - Enable **Bucket Versioning** and **Default Encryption (SSE-S3 or KMS)** on the private S3 / R2 bucket (`<S3_BUCKET>`).
  - Block 100% of public access (`BlockPublicAcls`, `IgnorePublicAcls`, `BlockPublicPolicy`, `RestrictPublicBuckets`).
  - Configure cross-region replication (CRR) or scheduled encrypted bucket sync to a secondary cold-storage backup bucket in a separate region/account.
- **Retention**: Noncurrent object versions retained **90 days** minimum; deleted/archived object markers never purge underlying `ClientDocument` audit history unless legally required and approved.

---

## 3. Recovery Procedure (RTO / RPO Guidelines)

### Database Point-in-Time / Snapshot Restore
1. Put API tier in maintenance mode / pause incoming writes (`503` maintenance response or scale backend replicas to `0`) to avoid split-brain writes.
2. Restore TiDB Cloud snapshot into a **new staging cluster/branch** first (never overwrite live production blindly).
3. Verify schema integrity and row counts across critical tables (`offices`, `users`, `clients`, `client_payments`, `payment_allocations`, `client_documents`, `office_subscriptions`).
4. Point `DATABASE_URL` (`<DATABASE_URL>`) to the verified restored endpoint, run `npx prisma migrate status` to confirm schema parity, and run smoke `GET /health` + read checks before re-enabling write traffic.

### Document Storage Recovery
1. Restore missing/overwritten object keys from S3 version history or replica bucket using each `ClientDocument.storageKey`.
2. Reconcile `client_documents` (`storageKey`, `fileSize`) against object existence in `<S3_BUCKET>` via read-only inventory audit.

---

## 4. Backup Verification Cadence

- **Monthly Restore Drill (Staging)**: Restore the latest TiDB snapshot + S3 sample objects into an isolated non-production environment and run read-only integrity + signed download checks.
- Record every verification drill date, operator, checksum/row count validation, and elapsed recovery time in operations logs.
