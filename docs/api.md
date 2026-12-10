# AccountPro Phase 1 API Reference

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
