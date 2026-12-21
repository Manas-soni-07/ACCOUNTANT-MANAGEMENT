# AccountPro – Phase 9 Android QA & Release Verification

## 1. Automated Mobile & Build Checks Executed

| Check | Command | Observed Outcome |
| :--- | :--- | :--- |
| **ESLint (`src`)** | `npx eslint src` | Passed (0 errors, 0 warnings) |
| **TypeScript Check** | `npx tsc --noEmit` | 0 errors in all Phase 9 files; 14 pre-existing typedRoute string errors remain in untouched Phase 3–5 files (`gst/*`, `income-tax/*`, `services/*`, `_layout.tsx` lines 90/103) |
| **Android Production Bundle** | `EXPO_NO_TELEMETRY=1 EXPO_OFFLINE=1 npx expo export --platform android` | Passed (bundled `3836` modules in `26976ms`, produced Hermes bytecode bundle `7.3MB` `.hbc`, 46 assets) |
| **Android Config Inspection** | `npx expo config --type public --json` | App `AccountPro`, Android package `com.accountpro.app`, `versionCode: 1`, `icon.png` + `splash-icon.png` present, `expo-secure-store` enabled |

---

## 2. Phase 9 Android Manual Testing Checklist

Interactive Android device/emulator UI testing could not be executed in this headless CLI environment. Before distributing `.apk` / `.aab` release builds via EAS (`mobile/eas.json`), verify all items below on a physical Android device or emulator against your running API (`EXPO_PUBLIC_API_URL`):

### Authentication, SaaS & Role Navigation
- [ ] Launch splash screen (`index.tsx`): routes authenticated tenant users to `/(app)/dashboard`, authenticated Platform Super Admins to `/(admin)/index`, and unauthenticated users to `/(auth)/login`.
- [ ] Office Registration (`register-office`): registers office + OWNER account, initializes 14-day `PROFESSIONAL` trial, redirects cleanly into workspace.
- [ ] Login / Logout (`OWNER`, `ACCOUNTANT`, `STAFF`): verify `STAFF` cannot see Clients, GST, ITR, Services, Payments, Documents, Reminders, Office Reports, or Billing/Onboarding cards.
- [ ] Session expiration & refresh token rotation: expire access token -> automatic `/auth/refresh` recovery; revoke refresh token -> returns cleanly to login with session notice.
- [ ] Network failure handling: toggle airplane mode -> non-crashing error banners + retry states across lists/dashboards.
- [ ] Suspended office UX: suspend test office from Super Admin -> confirm office API/login shows suspension error and clears stale session.

### Phases 2–8 Regression Flows on Android
- [ ] Client creation & editing.
- [ ] GST registrations & returns workflow.
- [ ] Income Tax / ITR records & verification updates.
- [ ] Other Services catalogue & client service records.
- [ ] Partial & multiple client payments + in-app receipt generation & sharing/printing.
- [ ] Client document picker upload, private download/preview, archival & document requests.
- [ ] Reminders creation, links (Client/GST/ITR/Service/Doc Request) & completion.
- [ ] Staff accounts, work assignments, attendance marking (`OWNER`) & personal `STAFF` portal (`My Assigned Work`, `My Attendance`).
- [ ] Office Reports & CSV export sharing (`OWNER` / `ACCOUNTANT`; `Attendance` & `Activity` restricted to `OWNER`).

### Phase 9 Tenant SaaS & Platform Super Admin Flows
- [ ] Onboarding Checklist (`/(app)/billing/onboarding`): view setup completion %, update office phone/address (`OWNER`), confirm percentage increments.
- [ ] Subscription & Billing (`/(app)/billing/index`): view client/staff/storage meters, switch to `FREE` plan and confirm `PLAN_LIMIT_REACHED` alert on 6th client creation; test Dev-Mock upgrade simulation and cancellation while confirming existing data remains viewable.
- [ ] Platform Super Admin (`/(admin)/login` -> Dashboard -> Offices -> Office Details -> Plans -> Audit Logs): verify no private client documents/payments appear, test office suspension/reactivation and plan quota updates, confirm logout clears `accountpro_admin_*` SecureStore keys cleanly.
