# KKNews Engineering Handoff (For Next Agent)

> Generated: 2026-12-08  
> Workspace: `/root/kknews` (`main` branch)  
> Target Audience: Incoming AI Engineering Agents

---

## 1. Repository State & Git Baseline

### A. Committed Baseline (`HEAD`, pushed to `origin/main`)
- **Commit**: `7fb039c202eb730f0e19f97f0533c2fbeb1cc79d`
- **Message**: `chore: remove Firebase/desktop targets, deduplicate codebase, and harden security & Vercel quotas`
- **Summary**:
  - Removed Firebase Hosting targets and static public build copies (`.firebaserc`, `firebase.json`, `public/*`).
  - Removed Windows/desktop EXE packaging targets (`build-exe.js`, `desktop-launcher.js`).
  - Extracted shared client logic (`initThemeController`, Passkey WebAuthn helpers, Proverb Canvas 2D rendering, seal drawing) into `views/shared.js`.
  - Updated `vercel.json` and `server.js` asset caching/pre-gzip/ETag headers and request guards.

### B. Uncommitted Local Working Tree (UI/UX & Mobile Fixes)
The following 5 files have verified local edits that have **not yet been committed or pushed**:
- `views/ui.css` (+599/-? lines across diff stat: `791 insertions(+), 304 deletions(-)` total across all 5 files)
- `views/index.html`
- `views/admin.html`
- `views/admin-login.html`
- `views/shared.js`

Run `git status` and `git diff --stat` before making further edits or committing.

---

## 2. System Architecture & Runtime Entry Points

| Path | Role | Notes |
| --- | --- | --- |
| `api/index.js` | Vercel serverless entry | `module.exports = require('../server.js');` |
| `vercel.json` | Vercel routing & CDN | Routes `/(.*)` → `/api`; sets CDN `Cache-Control` on `/assets/(.*)` and `/icon.svg\|favicon.ico`; `includeFiles`: `{views/**,node_modules/jszip/dist/jszip.min.js}` |
| `server.js` | Express 5 backend + SSR asset splitter | 5,621 lines. Holds Supabase Service Role client, auth/OTP/Passkey/Wallet/IG/DFC APIs |
| `views/shared.js` | Shared browser runtime (`window.KKShared`) | 576 lines. Exports: `initThemeController`, `b64urlToUint8`, `bufToB64url`, `postJson`, `registerPasskey`, `authenticatePasskey`, `isColorDark`, `drawCinnabarSeal`, `wrapText`, `drawProverbCard` |
| `views/ui.css` | Master stylesheet | 9,000+ lines including mobile 9:16 suite & `Studio Craft Refinement Layer` |
| `views/index.html` | Public app (Entry Gate, Home Hub, Proverb Studio, DFC Theater, Status, Diagnostics) | Single inline `<script>` extracted at boot by `splitPage()` |
| `views/admin.html` | Admin console (Proverbs, Users, DFC Studio/Access/Analytics, Admins/Audit, IG, Telemetry) | Single inline `<script>` gated via `/assets/admin.js` |
| `views/admin-login.html` | Admin login + 2FA OTP + Passkey stage | Single inline `<script>` extracted by `splitPage()` as `login` |
| `supabase.sql` | Database schema reference | PostgreSQL schema for Supabase |

### Critical Mechanism: `splitPage()` & CSP (`server.js`)
1. On startup (`server.js:81-111`), `splitPage(html, name)` does two transformations:
   - Rewrites `/assets/ui.css` to `/assets/ui.css?v=<UI_CSS_HASH>` (MD5 slice of `views/ui.css`).
   - Extracts the **first** `<script>...</script>` block into memory (`PAGES[name].js`) and replaces it with:
     ```html
     <script src="/assets/shared.js?v=<SHARED_JS_HASH>" defer></script>
     <script src="/assets/<name>.js?v=<jsHash>" defer></script>
     ```
2. **Constraint**: Never add a second raw inline `<script>` block without `src` in `views/index.html`, `views/admin.html`, or `views/admin-login.html`! Under the active CSP (`script-src 'self'` at `server.js:1114-1133`), any un-extracted inline `<script>` will be blocked by the browser.
3. Static assets are served through `sendStaticAsset()` (`server.js:1194-1223`) with MD5 `ETag`, `304 Not Modified`, and in-memory gzip (`zlib.gzipSync`) when `Accept-Encoding: gzip` is present.
4. `/assets/admin.js` (`server.js:1237`) checks `adminOf(req)` and returns 404 (`notFound(res)`) if unauthenticated.

---

## 3. Security & Quota Invariants (DO NOT BREAK)

1. **CSRF / Origin / Header Protection (`server.js:1155-1190`)**:
   - All non-`GET`/`HEAD`/`OPTIONS` requests MUST carry header `X-Requested-With: fetch`.
   - Write requests with an `Origin` header must match `localhost`, `127.0.0.1`, request `Host`, `.vercel.app`, or `vercel.live`.
   - `/api` `POST`/`PATCH`/`PUT` with non-zero `Content-Length` must use `application/json` or `multipart/form-data`.
2. **HTML Cache vs Static Asset Cache (`server.js:1142, 1226-1237`)**:
   - HTML responses default to `private, no-cache, no-store, must-revalidate` so auth state & CSP headers are never cached by CDN.
   - Hash-versioned `/assets/ui.css`, `/assets/shared.js`, `/assets/index.js`, `/assets/login.js` use `public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800` to minimize Vercel bandwidth/edge invocation churn.
3. **Key Hygiene**:
   - `SUPABASE_SERVICE_ROLE_KEY` lives exclusively in `server.js` (`createClient` at `server.js:119-120`) and must never leak to HTML/JS payloads.
   - Error handler at `server.js:5614` suppresses stack traces/internal errors.

---

## 4. UI/UX & CSS Architecture (What Was Fixed & Gotchas)

### A. Mobile Dock & Class-Name Traps Resolved
- **Trap Fixed**: `views/index.html` (`#mobileBottomDock`) and `views/admin.html` (`#adminMobileBottomDock`) use `.mob-dock-ico` and `.mob-dock-lbl`, whereas older CSS rules styled `.mob-dock-icon` and `.mob-dock-label`. Both class variants are now styled in `views/ui.css` (~line 8057+), with 5 equal columns (`repeat(5, minmax(0, 1fr))`) for users and 6 (`repeat(6, minmax(0, 1fr))`) for admin, `white-space: nowrap; overflow: hidden; text-overflow: ellipsis`, and `.mob-dock-badge` anchored inside `.mob-dock-ico`.
- **Trap Fixed**: `.hub-square-btn` on mobile (`html[data-device-ui="mobile"]`, `views/ui.css:8173-8245`) previously had `display: contents` only on `.hub-square-top` and referenced non-existent `.hub-square-cta`. Actual HTML uses `.hub-square-body` + `.hub-square-foot`. Both are now properly mapped into the mobile CSS Grid.
- **Trap Fixed**: Header account pill label uses `.acct-info` (`#topWho`, `#adminWho`), not `.user-meta`. Mobile header CSS now truncates `.hub-capsule-trigger .acct-info` cleanly at `max-width: 76px` so narrow 360px phones do not wrap or overflow.
- **Trap Fixed**: Mobile Studio preview (`.studio-preview-box`) was changed from `position: sticky; top: 56px` to `position: relative; top: auto` on mobile portrait because `position: sticky` caused virtual-keyboard viewport overlap when typing into `#content` / `#author`.
- **Trap Fixed**: Admin panels `#adminsPanel` and `#instagramPanel` and `#appleWalletModal` previously used inline fixed/min-width CSS grids (`grid-template-columns: 1.35fr 1fr`, `minmax(300px, 1fr)`) and non-existent mobile selectors (`.admin-container`, `.admin-grid`, `.users-grid`). Replaced with `.admin-split-grid`, `.admin-two-col`, `.ig-split-grid`, `.wallet-modal-grid`, and corrected selectors (`main.admin-main`, `.submissions-grid`, `.users-list-grid`).

### B. Iconography, Contrast, & Cross-Platform Glyph Rules
- Inline `<svg class="ui-ico">` icons (1.75px–2px stroke, `currentColor`) replaced decorative emojis across primary UI chrome, mobile docks, controls, modals, and DFC player buttons (`dfcMuteBtn`, `dfcFsBtn`, etc.).
- **Apple Private-Use Glyph (`\uF8FF`, ``) Removal**: Completely eliminated from `views/index.html`, `views/admin.html`, and `views/admin-login.html` (including Apple Wallet button states and Certificate Canvas 2D text) to prevent missing-glyph boxes (`□`) on Windows/Android/Linux.
- **Light-Mode Contrast Bug Fixed**: `#dfcRestrictedRetryBtn` previously had inline `color:#fff` on transparent white inside `.spoiler-vault-card` (which is white in Light Mode). Removed inline color override and added dark-mode rules for `.spoiler-vault-card` (`views/ui.css:8985+`).
- **Styling Layer**: The `Studio Craft Refinement Layer` starts at `views/ui.css:8634`. Keep any future theme/elevation overrides cleanly layered there rather than adding unguarded globals earlier in the 9,000-line stylesheet.

### C. Preserved Critical DOM IDs (Never Rename Without Updating JS)
- **Shared / Theme**: `#themeToggleBtn` (`KKShared.initThemeController` writes SVG markup to `innerHTML`), `#uiModeQuickBtn`, `#uiModeQuickIcon`, `#uiModeQuickLabel`.
- **Frontend (`views/index.html`)**: `#entryLoginGate`, `#entryGoogleLoginBtn`, `#entryPasskeyLoginBtn`, `#entryOpenWalletBtn`, `#mobileBottomDock`, `#mobDockMenuBtn`, `#hubBtnPost`, `#hubBtnDfc`, `#hubBtnStatus`, `#hubStatusBadge`, `#hubDfcAccessBadge`, `#hubDfcFootText`, `#studioInspectorTabs`, `#dfcPlayBtn`, `#dfcMuteBtn`, `#dfcFsBtn`, `#dfcQualityBtn`, `#dfcRestrictedRetryBtn`, `#appleWalletModal`, `#passkeyModal`, `#cardLightboxModal`.
- **Admin (`views/admin.html`)**: `#adminDock`, `#adminMobileBottomDock`, `#mobPCount`, `#mobUCount`, `#mobFCount`, `#mobACount`, `#mobIgCount`, `#formsPanel`, `#adminsPanel`, `#instagramPanel`, `#adminStatusBar`, `#mainToolbar`, `#postLayoutFilterStrip`.
- **Admin Login (`views/admin-login.html`)**: `#togglePwBtn`, `#togglePwIcon`, `#togglePwText`, `#adminPasskeyLoginBtn`, `#stepCredentials`, `#stepOtp`.

---

## 5. Verification & Environment Notes

- `node_modules` is **not installed** in `/root/kknews` currently (do not try running Express boot tests without `npm install` or checking env vars first).
- Verification commands already passed after the last edit:
  ```bash
  node --check server.js
  node --check views/shared.js
  # Inline <script> vm.Script parse on views/index.html, views/admin.html, views/admin-login.html: PASSED
  # views/ui.css brace balance: depth=0, minDepth=0
  # \uF8FF count in all 3 HTML files: 0
  # All critical DOM IDs & CSS classes present: PASSED
  ```

## 6. Recommended Next Steps for Incoming Agent
1. If user requests live browser verification after `npm install` or Vercel preview deployment, verify visual rendering on both `data-theme="light"` / `data-theme="dark"` and `375x812` mobile viewport.
2. When user gives confirmation to ship, inspect `git diff`, commit the 5 modified UI files (`views/*`), and push to `origin/main` (note: do not commit sensitive tokens or temporary files).
