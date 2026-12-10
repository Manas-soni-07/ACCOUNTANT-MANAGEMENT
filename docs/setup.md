# AccountPro Phase 1 Setup & Run Guide (Windows PowerShell)

This guide provides the exact Windows PowerShell commands to install dependencies, configure environment variables, run safe TiDB Cloud migrations, start the backend API, and launch the Expo Android mobile app.

---

## Prerequisites

- **Node.js**: `v22.x` (`v22.22.2` verified)
- **npm**: `v10.x`
- **TiDB Cloud**: MySQL-compatible Serverless/Dedicated cluster with TLS enabled
- **Android Testing**: Physical Android device with **Expo Go** (SDK 58) on the same Wi-Fi network, or Android Studio Emulator

---

## 1. Install Dependencies

### Backend
```powershell
cd F:\accountpro\backend
npm install
```

### Mobile
```powershell
cd F:\accountpro\mobile
npm install
```

---

## 2. Configure Environment Variables

### Backend (`F:\accountpro\backend\.env`)
Create `backend\.env` from the example template:

```powershell
cd F:\accountpro\backend
Copy-Item .env.example .env
```

Edit `F:\accountpro\backend\.env` and configure:
- `DATABASE_URL`: Your TiDB Cloud MySQL connection string pointing to the `accountpro` database with `?sslaccept=strict`
- `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET`: Strong random secrets (at least 32 characters each)

Generate secure random secrets in PowerShell:
```powershell
node -e "console.log('JWT_ACCESS_SECRET=' + require('crypto').randomBytes(48).toString('hex'))"
node -e "console.log('JWT_REFRESH_SECRET=' + require('crypto').randomBytes(48).toString('hex'))"
```

### Mobile (`F:\accountpro\mobile\.env`)
> **CRITICAL FOR ANDROID:** Do **not** use `localhost` or `127.0.0.1` in `EXPO_PUBLIC_API_URL` when testing on a physical Android phone. Use your Windows machine's LAN IPv4 address.

Find your Windows LAN IPv4 address:
```powershell
ipconfig
```

Create `mobile\.env` from the example template and set your LAN IP:
```powershell
cd F:\accountpro\mobile
Copy-Item .env.example .env
```

Example `F:\accountpro\mobile\.env`:
```env
EXPO_PUBLIC_API_URL=http://192.168.1.100:4000/api/v1
```

---

## 3. Database Migration & Seed (Safe Non-Destructive)

```powershell
cd F:\accountpro\backend
npx prisma generate
npx prisma migrate deploy
npm run prisma:seed
```

Check migration status:
```powershell
npx prisma migrate status
```

---

## 4. Start the Backend API

### Development mode (watch & reload)
```powershell
cd F:\accountpro\backend
npm run dev
```

### Production build & start
```powershell
cd F:\accountpro\backend
npm run build
npm run start
```

Verify health endpoint:
```powershell
Invoke-RestMethod -Uri "http://localhost:4000/api/v1/health"
```

---

## 5. Start Expo & Test on Android

```powershell
cd F:\accountpro\mobile
npx expo start
```

### Physical Android Device
1. Connect your Android phone and Windows PC to the **same Wi-Fi network**.
2. Ensure Windows Firewall allows inbound TCP on port `4000` (backend) and `8081` (Metro bundler).
3. Open **Expo Go** on Android and scan the QR code printed by `npx expo start`.

### Android Emulator
```powershell
cd F:\accountpro\mobile
npm run android
```
*(If using Android Studio Emulator, set `EXPO_PUBLIC_API_URL=http://10.0.2.2:4000/api/v1` in `mobile\.env`.)*

---

## 6. Verification & Quality Checks

### Backend Checks
```powershell
cd F:\accountpro\backend
npm run typecheck
npm run lint
npm test
npm run build
```

### Mobile Checks
```powershell
cd F:\accountpro\mobile
npm run typecheck
npm run lint
```
