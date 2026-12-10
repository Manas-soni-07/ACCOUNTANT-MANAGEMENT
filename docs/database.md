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

## Phase 1 Schema Models

Phase 1 intentionally creates **only** the 5 core foundation models:

| Model | Table | Purpose |
| --- | --- | --- |
| `Office` | `offices` | Tenant boundary representing an accounting firm (`id`, `name`, `code`, `email`, `phone`, `address`, `isActive`) |
| `Role` | `roles` | Fixed RBAC role catalog (`OWNER`, `ACCOUNTANT`, `STAFF`) |
| `User` | `users` | Office member belonging strictly to one `Office` via `officeId` and one `Role` via `roleId` |
| `RefreshToken` | `refresh_tokens` | Hashed opaque refresh tokens with `familyId`, `revokedAt`, `replacedByTokenId`, and `officeId` |
| `AuditLog` | `audit_logs` | Office-scoped security & administration audit trail |

### Key Constraints & Indexes

- `Office.code` and `Office.email` are unique.
- `User.email` is unique; `User.officeId` is non-nullable and indexed (`@@index([officeId])`, `@@index([officeId, isActive])`).
- `Role.code` is a `RoleCode` enum (`OWNER`, `ACCOUNTANT`, `STAFF`) with a unique constraint.
- `RefreshToken.tokenHash` is unique; indexed by `userId`, `officeId`, `familyId`, and `expiresAt`.
- `AuditLog` is indexed by `(officeId, createdAt)`, `actorUserId`, and `action`.

---

## Safe Migration Policy

- Use `npx prisma migrate dev --name <migration_name>` in development to generate versioned SQL migrations.
- Use `npx prisma migrate deploy` in staging/production.
- **Never** run destructive commands (`prisma migrate reset`, `prisma db push --force-reset`, `DROP DATABASE`, or dropping tables).
