# Firebase Go-Live Pack — Hall Food Token Management System

Prepared 2026-11-09 (Asia/Dhaka) for Piyal. This is the exact "how to create
the Firebase project" companion to the zip already delivered. Nothing here
changes `app.js` — it is a checklist + the wiring scope, so the config step
takes ~10 minutes when Piyal is ready.

## What I verified in the zip (2026-11-09)

- `js/firebase-config.js` already has the right shape: `window.HFT_USE_FIREBASE`
  (currently `false`) + a placeholder `window.HFT_FIREBASE_CONFIG` with
  `apiKey / authDomain / projectId / storageBucket / messagingSenderId / appId`.
- `index.html` loads NO Firebase SDK — only `qrcode.min.js`,
  `js/firebase-config.js` and `js/app.js`.
- `js/app.js` (193 lines) is fully synchronous localStorage: `load()` /
  `save(db)` / `session()` / plaintext `pass` in the users array. Nothing in
  it reads `HFT_USE_FIREBASE`. So pasting a config and flipping the flag to
  `true` today would do nothing — the storage layer must be rewired first
  (see "Wiring Muse still has to do" below). The README and the 06:47
  proactive message both already say this; this file adds the exact steps
  to get the config in the first place.

## Part 1 — Create the Firebase project (~10 min, Piyal does this)

1. Go to https://console.firebase.google.com — sign in with the Google
   account that should own the project.
2. **Add project** → name it `hall-food-token` (any name works; this one
   keeps the projectId readable) → uncheck / skip Google Analytics
   (not needed) → **Create project**.
3. **Build → Authentication → Get started → Sign-in method → Email/Password
   → Enable → Save.** (No other provider is needed.)
4. **Build → Firestore Database → Create database → Start in production
   mode → choose a location** (closest: `asia-south1` Mumbai, or
   `asia-southeast1` Singapore) → **Enable**.
5. **Project settings (gear) → General → Your apps → Web app `</>`** →
   nickname `hall-food-token-web` → **Register app**. Copy the
   `firebaseConfig` object shown. That is the only thing Muse needs back.
6. Send Muse that config object (paste it in chat). Do NOT send any
   service-account key, and do NOT create an SSLCOMMERZ merchant account
   yet — that is a separate, later step.

## Part 2 — What Muse does with the config (no action needed from Piyal)

1. Paste the config into `js/firebase-config.js` and set
   `window.HFT_USE_FIREBASE = true`.
2. Load the Firebase SDKs in `index.html` (compat builds, so the rest of
   the code changes as little as possible):
   `firebase-app-compat.js`, `firebase-auth-compat.js`,
   `firebase-firestore-compat.js`, then `firebase.initializeApp(...)`.
3. Rewrite the storage layer in `js/app.js` to async Firestore + Auth:
   - `load()/save()` → Firestore reads/writes on `users / tokens / halls /
     payments` (same collection + field names as in `firebase-config.js`).
   - Login/register → Firebase Auth email/password; the `users/{uid}` doc
     holds name, studentId, hall, role. Plaintext `pass` in localStorage
     goes away. Role is forced to `"student"` on register.
   - `buyToken / verifyToken / approveToken / rejectToken / savePrices /
     renderReport` → async Firestore calls; token IDs keep the
     `HFT-YYYYMMDD-###` format (sequence from a Firestore counter, not
     local `db.seq`).
   - Session → Firebase Auth state (`onAuthStateChanged`), not localStorage.
4. Deploy `firestore.rules` (already in the zip): Firestore → Rules →
   paste the file → **Publish**. It blocks self-assigned admin roles and
   client-side payment forgery.
5. Seed the 5 halls in Firestore (`halls/BSMRH` … `halls/SJJIH`,
   lunchPrice 50, dinnerPrice 60, active true).
6. Create the FIRST admin only from the Firebase console: Authentication
   → Add user (admin email + password) → Firestore → `users/{that uid}` →
   add doc with `role: "admin"`, name, hall. Never via the register form.
7. Re-test the full lifecycle on the live build: register → buy lunch
   (manual → pending) → admin approve → verify → mark used → verify again
   (must say ALREADY USED) → sales report + CSV.

## Part 3 — SSLCOMMERZ: deliberately NOT yet

Real online payment needs a merchant account + server-side verification
(Cloud Functions). The demo's "online = paid immediately" is simulated
and must stay labelled as such. Launch order that is safe:

1. Firebase live + **manual payment only** (admin approves after seeing
   the money at the hall office) — this already works end-to-end.
2. SSLCOMMERZ merchant account later, then server-side verification,
   then online payment goes live.

## What Piyal needs to decide (one reply)

- "Firebase project বানিয়ে config পাঠাচ্ছি" → Muse does Part 2.
- Or: "আপাতত zip-টাই test করছি" → nothing changes; demo mode keeps
  working, data stays in that browser only.
- The demo logins (`student@hall.local / student123`,
  `admin@hall.local / admin123`) and the demo token `HFT-20261108-001`
  exist only in the zip/localStorage version — the shared Muse version
  starts empty, and the Firebase version will start empty too (except
  the 5 halls + the first admin Piyal creates).
