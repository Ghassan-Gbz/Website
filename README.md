# GBZ Store + GBZ Admin (Owner Console)

Play Store–inspired, mobile-first app store for **Ghassan Bin Zia**. Pure static ES modules (no build step) → push straight to **GitHub Pages**. Backend: Firebase project `gbz-store-c266d` (Auth + Firestore). Owner: `gbzkhan8@gmail.com`.

Zero demo data: a fresh database shows 0 visitors, 0 downloads, "No releases published yet", and ratings average `—`.

## Files

| File | Purpose |
|---|---|
| `index.html`, `app.js`, `tracking.js` | Public store, realtime listings, detail modal, comments/ratings, reports, visit & download tracking |
| `admin.html`, `admin.js`, `admin-listings.js` | Protected owner console + listing CRUD and device-storage uploader |
| `uploaders.js` | GitHub Releases / Supabase / Firebase Storage / inline image / manual-link adapters |
| `utils.js`, `styles.css` | Shared helpers and dark theme |
| `firebase-config.js` | Firebase web config (the only file you edit) |
| `firestore.rules`, `firestore.indexes.json`, `firebase.json`, `.firebaserc` | Security rules, index config, CLI deploy config |
| `worker-github-upload.js` | Optional Cloudflare Worker CORS proxy for GitHub asset uploads |
| `assets/default-icon.svg`, `assets/default-banner.svg` | Built-in fallbacks, so no broken images ever show |

> `src/`, `public/`, `package.json`, `vite.config.ts` exist only for the preview/build sandbox. For GitHub Pages, push the root files above and ignore those. (`public/` is a mirror of the admin modules for that build. Re-copy if you edit root files and want the sandbox build updated.)

## 1. Firebase config

1. Firebase Console → project **gbz-store-c266d** → Project settings → General → Your apps → Web app (`</>`).
2. Copy `apiKey`, `messagingSenderId`, `appId` into `firebase-config.js`. Web keys are not secrets; the rules protect your data. Until you do, the store shows a setup checklist instead of fake data.

## 2. Authentication

- Authentication → Sign-in method: enable **Google** and **Email/Password**.
- Authentication → Settings → **Authorized domains**: add `ghassan-gbz.github.io`.
- Open `admin.html` → sign in with Google (or "Create owner account" once with Email/Password, then verify the email it sends). The console unlocks only for `gbzkhan8@gmail.com` with a **verified** email, enforced in the UI and in the rules.

## 3. Publish the Firestore rules

Firestore Database → **Rules** → paste all of `firestore.rules` → **Publish**.
Or with the CLI: `firebase deploy --only firestore:rules,firestore:indexes`.

## 4. The `comments` / `createdAt` index (fixes the old crash)

Use exactly these lowercase names. This is a **single-field exemption**, not a composite index.

1. Firebase Console → **Firestore Database** → **Indexes** tab.
2. Open the **Single field** tab (older consoles: "Automatic").
3. Click **Add exemption**.
4. Collection ID: `comments`. Field path: `createdAt`.
5. Query scopes: tick **Collection group** (also keep **Collection**).
6. Under Collection group, enable **Descending** (Ascending is optional). Click **Save** and wait until the status is *Enabled*.

Do **not** use the Composite tab. A one-field composite shows "This index is not necessary, configure using single field index controls".
Alternative: `firebase deploy --only firestore:indexes` uses `firestore.indexes.json` (`fieldOverrides`, `COLLECTION_GROUP` `DESCENDING`).

While the index is missing or building, GBZ Admin → Community automatically falls back to an unordered `collectionGroup('comments')` listener, sorted in your browser by `createdAt`. All real comments still load, and the pill turns amber (`Reconnecting / Fallback`). A banner with **Copy Details / Open Index Link** appears; it retries the indexed query every 90 s.

All other queries are single-field (`where('isPublished','==',true)`, `where('isHidden','==',false)`, `orderBy('timestamp')`, …), so no composite indexes are needed.

## 5. Uploading files from your phone/PC (Settings & SEO → Upload Manager)

**GitHub Releases (recommended for APK/EXE/ZIP)**
1. Create a **public** repo, e.g. `Ghassan-Gbz/gbz-releases`, with at least one commit (a README is enough).
2. GitHub → Settings → Developer settings → Fine-grained tokens → generate a token for **only that repo** with *Contents: Read and write*.
3. Admin → Settings: repo = `Ghassan-Gbz/gbz-releases`, paste the token → **Save token** (kept only in this browser; tick "remember" to use localStorage instead of sessionStorage). **Test GitHub connection**. Pick **GitHub Releases** as the release file backend → **Save settings**.
4. **Never commit the token.** Use **Clear token** when done.
5. If uploads fail with a network/CORS error: deploy `worker-github-upload.js` as a Cloudflare Worker (it stores no secrets) and paste its URL in *Cloudflare Worker proxy URL*. The free plan allows ~100 MB per request.

**Supabase (optional):** create a *public* bucket, add an insert policy for `anon`, then enter the Project URL, anon key and bucket name.
**Firebase Storage:** optional and OFF by default; it needs the Blaze billing plan.
**Inline images:** with no image host configured, icons/banners are compressed to tiny WebP data URLs inside the listing (size-capped).
**Manual link:** paste any direct HTTPS URL and press *Auto-fill from link*.

Each picked file gets its name, format, MIME type and size detected. The SHA-256 is computed in the browser (skipped above 100 MB to protect low-RAM phones). Images are compressed on a canvas before upload.

## 6. Tracking: what is recorded

- **Visits:** once per browser session (a refresh never inflates counts). Unique visitors come from an anonymous `visitorId` in localStorage.
- **Downloads:** one real click per 60 s per (session, listing). The listing `downloads` and `stats/store.totalDownloads` each go up by exactly +1, enforced by the rules. These are *initiated* downloads; GitHub/CDNs send no completion callbacks.
- **Exclude my device:** Admin → Settings → "Exclude my admin device…" (stored in this browser's localStorage; the store honours it). **Turn it OFF to run the verification checklist below.**
- **Country/city:** optional toggle (ipwho.is, 3 s timeout, falls back to `Unknown`).
- Comments never store or expose emails publicly. Only the owner can read visits, visitors, downloadLogs, reports, drafts and `settings/admin`.

## 7. Deploy to GitHub Pages

Push the root files to `Ghassan-Gbz/<repo>` → Settings → Pages → Deploy from branch `main` / root. Store: `https://ghassan-gbz.github.io/<repo>/`; Admin: `…/admin.html`.

## 8. Verification checklist

- [ ] Fresh DB: store shows `0` visitors, `0` downloads, `0` releases, ratings `—`; no console errors.
- [ ] Admin → Settings: exclusion toggle OFF; GitHub/Supabase configured (or paste a link).
- [ ] Admin → Listings → Add: upload a file, confirm SHA-256 + size, set **Published**, save.
- [ ] Admin Dashboard says `PUBLISHED LISTINGS: 1` **and** the public store says `Published Releases: 1`.
- [ ] Open the store in a private window → Analytics → Visitors shows 1 real visit (and refreshing adds none).
- [ ] Tap Download → Analytics → Downloaders shows 1 log; counters are `1`.
- [ ] Post a comment + rating on the store → Admin → Community shows it → Reply → the developer reply appears publicly.
- [ ] Send "Report broken link" → Admin → Reports shows it; mark Resolved.
- [ ] Pill is green `Realtime`; amber during fallback; red when offline.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Red "Permission denied" banner | Publish `firestore.rules`; for admin, sign in with the verified owner account |
| `auth/unauthorized-domain` | Add `ghassan-gbz.github.io` to Authorized domains |
| Amber "Fallback" in Community | Add the single-field exemption (section 4) and wait until it is Enabled |
| GitHub upload "Network error / CORS" | Deploy the Worker and set its URL |
| GitHub 403/404 | Token needs *Contents: Read and write* on that repo; the repo must exist |
| Public downloads 404 | The release repo must be public |
