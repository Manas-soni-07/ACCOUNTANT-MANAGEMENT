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

---

## 4. Transport, Headers & Logging Hygiene

- **HTTP Hardening**: `helmet()`, strict JSON body limit (`100kb`), configurable `cors()`, and `express-rate-limit` (general + stricter auth route limits).
- **Sensitive Data Protection**: Request/error loggers redact `password`, `passwordHash`, `token`, `accessToken`, `refreshToken`, `authorization`, `secret`, and `DATABASE_URL`, and never return stack traces in API responses.
