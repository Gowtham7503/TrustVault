# PROMPTS.md — Chronological Prompt History & AI Correction Log

This file records the exact prompts used to build **TrustVault**, where the AI's initial output was wrong or incomplete, and what was changed and verified.

---

## Part 1 — Prompts Used & AI Corrections

### Prompt 1
> "i need to create an web application for my 2nd round of hackethon in snovasys drive. The problem statement is " The problem
> TrustVault — a secure document-sharing system where the wrong person genuinely cannot reach a file, you can prove exactly who did, and when you revoke access it stops working immediately.
> The scenario
> People upload confidential documents and share them with specific colleagues — some may only view, some may download. Access is granted and later revoked. Your job is the part that is easy to get wrong and hard to fake: enforcing who can touch what on the server, and keeping an audit trail you cannot quietly edit.
> What the app must do
> Accounts — sign up and log in. Sessions and passwords handled server-side.
> Upload — an owner uploads a document (a file). It is private by default — reachable by no one but the owner until it is shared.
> Share — the owner grants another user access to a specific document at a permission level: view or download.
> Access — a user can open or download a document only at the level shared with them, and only while it is shared. Every check is on the server.
> Revoke — the owner removes a user's access. From that moment the user can no longer view or download it — including through any link or id that worked before.
> Audit trail — every security-relevant action (upload, share, revoke, view, download, login) is recorded with who, what, which document, and when.
> View the trail — an owner or admin can read the audit log for their documents. It is append-only: it cannot be edited or deleted through the app.
> My documents — pages listing what you own and what has been shared with you.
> The guarantees we actually test (this is the challenge)
> Build the above so that all of these hold. These are the hard gate.
> G1 — No unauthorised access, ever. ...
> G2 — Revoke means revoked, immediately. ...
> G3 — Permission levels are enforced. ...
> G4 — Owners only. ...
> G5 — The audit trail is complete and tamper-evident. ...
> " Use the ui i tagged as a pictture with 2 folder architecture i.e frontend and backend using react+css as frontend, flask as backend and postgreSql as database. This is very important to me so please take care in the execution."

*(Full problem statement & Nubox UI reference image provided.)*

- **Where the AI was wrong & what we fixed**:
  - Initially caused a `ModuleNotFoundError` in `backend/app/services/audit_service.py` by writing `from .extensions` instead of `from ..extensions` (caught immediately by running `python -m pytest -v`).
  - Initially built generic CSS placeholder cards for the landing page instead of matching the exact SVG illustrations, photo slots, and split-panel auth layout in the reference UI (corrected across Prompts 2–14).

### Prompt 2
> *(tagged an image)* `"i need exactly these svg there in the hero section"`

- **Where the AI was wrong**: Originally used 4 CSS `div` cards (`folder-card--amber`, `folder-card--blue`, etc.) instead of layered SVG vector artwork matching the exact folder tabs, fanned document sheets, blurred interior dots, user silhouette icon, and frosted glass pockets.
- **What we did**: Created `frontend/src/components/HeroFoldersSvg.jsx` with a `<svg viewBox="0 0 1160 430">` implementing all 4 exact overlapping 3D frosted folders using SVG gradients, clipPaths, Gaussian blurs, and drop shadows.

### Prompt 3
> *(tagged an image)* `"this after hero section"`

- **Where the AI was wrong**: Originally rendered generic checklist rows and flat pills in Section 2 instead of the warm editorial card, the indigo `40 / 100Gb` quota box with 3 cascading white file pills stepping down in width, and the deep emerald card with concentric rings, isometric swap tiles, and 4-color segmented bar.
- **What we did**: Rebuilt Section 2 in `frontend/src/pages/LandingPage.jsx` and `frontend/src/styles/landing.css` to match the 3-card layout and widgets.

### Prompt 4
> *(tagged an image)* `"and this"`

- **Where the AI was wrong**: Originally rendered square icon boxes and a flat 4-tile grid instead of circular soft-gray icon badges above a white-to-lavender gradient band with 4 staggered overlapping vertical cards.
- **What we did**: Updated `.pillars-3col` to circular badges and rebuilt `.mosaic-band` with `.mosaic-stagger-grid` (`margin-top: 64px` on the outer split-gradient panels and negative horizontal overlap on the two raised center cards).

### Prompt 5
> `"access two images with one loking at the phone and other wih walts and keep it in the place od svgs in before pictures, access pics from unsplash"`

- **Where the AI was wrong**: The AI had drawn inline vector SVGs for the phone-user cards and the vault/binders panel instead of using real Unsplash photography.
- **What we did**: Searched Unsplash via web search (rather than guessing URLs) and replaced those SVGs with verified `images.unsplash.com` URLs (`photo-1532356884227-66d7c0e9e4c2`, `photo-1713812956834-c85fb91e37aa`, and `photo-1565126035964-29e1c95b13f9`) with `object-fit: cover` and a dark readability gradient scrim.

### Prompt 6
> `"find any other images"`

- **Where the AI was wrong**: The left half of the bottom two-column testimonial section (`testimonial-left`) still showed text on an orange gradient instead of the portrait image from the original full-page design.
- **What we did**: Found an Unsplash portrait (`photo-1573496359142-b8d87734a5a2`) and placed it inside `.testimonial-left` next to the deep forest-green quote panel.

### Prompt 7
> *(tagged an image)* `"make this section fill with width"`

- **Where the AI was wrong**: `.testimonial-section` inherited `max-width: 1120px; margin: 0 auto;`, leaving white margins on the left and right edges of the screen.
- **What we did**: Updated `.testimonial-section` in `frontend/src/styles/landing.css` to `width: 100%; max-width: none; margin: 0; height: 520px;` (with responsive mobile height).

### Prompt 8
> `"create a landing page animation for this web the landing page should like revealing the hero section and on scroll down the cards should come from left to the position it came."`

- **Pitfall caught & fixed**: Animating `transform` directly on `<g className="svg-folder-group" transform="rotate(...)">` would have overwritten the SVG `rotate(...)` attributes.
- **What we did**: Wrapped each folder in an outer `<g className="svg-folder-reveal svg-folder-reveal--N">` for the entrance animation, added an `IntersectionObserver` in `LandingPage.jsx` targeting `[data-reveal="left"]` with staggered delays (`0ms`–`390ms`), and respected `prefers-reduced-motion: reduce`.

### Prompt 9
> `"give the floating effect to the folders in the hero section"`

- **What we did**: Added a dedicated middle `<g className="svg-folder-float svg-folder-float--N">` wrapper in `HeroFoldersSvg.jsx` so continuous `folderFloat` vertical bobbing (`4.4s`–`5.4s`, offset phases, pauses on hover) composes cleanly with both the entrance reveal and each folder's rotation.

### Prompt 10
> `" give shining animation to the text like the white diagnal shining animation should go from left to right diagonally for every 10 seconds"`

- **Pitfalls caught & fixed**:
  1. Using `background-clip: text; color: transparent;` with `text-shadow` renders the shadow on top of the transparent text; replaced `text-shadow` with `filter: drop-shadow(...)` on `.hero-title--shine`.
  2. Verified CSS `background-position` math (`background-size: 300% 100%`): animating from `100% 0` to `0% 0` moves the diagonal highlight **left-to-right**, sweeping across in ~1.4s and repeating every 10 seconds (`diagonalTextShine 10s ... infinite`).

### Prompt 11
> *(tagged an image)* `"do the login and register page like this"`

- **Where the AI was wrong**: Initially built `AuthPage.jsx` as a single centered glass card over a purple gradient instead of the split-panel layout with a tilted tablet dashboard mockup.
- **What we did**: Rebuilt `frontend/src/pages/AuthPage.jsx` and `frontend/src/styles/app.css` into a 2-column split layout with icon-prefixed inputs, password visibility toggle, `OR` divider, Login ↔ Register switch button, and a tilted tablet mockup showing TrustVault document statuses.

### Prompt 12
> `"make that login full page"`

- **Where the AI was wrong**: `.auth-split-shell` was constrained to `max-width: 1080px; min-height: 640px;` centered on a gray backdrop.
- **What we did**: Set `.auth-split-backdrop` and `.auth-split-shell` to `width: 100%; max-width: none; min-height: 100vh; border-radius: 0;` and scaled `.auth-tablet-bezel` up (`660px × 520px`).

### Prompt 13
> `"remove padding to that image in the form"`

- **Where the AI was wrong**: `.auth-split-shell` still had `padding: 18px; gap: 16px;` and `.auth-panel-right` had `border-radius: 16px;`, leaving a white border around the right blue panel.
- **What we did**: Set `padding: 0; gap: 0;` on `.auth-split-shell` and `border-radius: 0;` on `.auth-panel-right` so the blue panel sits flush against the viewport edges.

### Prompt 14
> `"make a landing page to the register and login page too..."`

- **What we did**: Added a `Back to Home` pill button in `.auth-left-header` linking back to `/`, added staggered `.auth-reveal` entrance animations (`key={mode}` replays on Login ↔ Register switch), and added `.auth-tablet-reveal` (`authTabletSlideIn` + continuous `authTabletFloat`) to the tilted tablet preview.

### Prompt 15
> `"from now what ever prompt i given add this in prompts.md first and then do the change."`

- **What we did**: Recorded this workflow rule in `PROMPTS.md` and committed to appending every new user prompt (plus any AI mistakes caught and verified fixes) to `PROMPTS.md` **before** executing the corresponding code changes.

### Prompt 16
> `"check out this git problem the repository is \"https://github.com/Gowtham7503/TrustVault.git\""`

- **Problems found**:
  1. An accidental nested `.git` directory existed inside `backend/` (`backend/.git`), causing the root repo to commit `backend` as a broken submodule gitlink (`160000`) instead of tracking the Flask backend files.
  2. Local `main` (`72e4362`) had diverged from `origin/main` (`1f172a0 Initial commit`), blocking normal `git push`.
- **What we fixed**: Removed the nested `backend/.git`, reset local `main` cleanly onto `origin/main` (`git reset --mixed origin/main`) preserving all working files, verified `.gitignore` excludes `.env`, `__pycache__/`, and `node_modules/`, staged all `backend/` and `frontend/` files cleanly, committed, and pushed `main` to `origin`.

### Prompt 17
> `"connect flask to postgreesql"`

- **Problems found & fixed**:
  1. `backend/app/config.py` did not call `load_dotenv()` directly (relying only on `wsgi.py`), so starting Flask via `flask run` or importing `create_app()` directly would miss `backend/.env` and silently fall back to SQLite. Added `load_dotenv()` at the top of `config.py`.
  2. The `DATABASE_URL` password in `backend/.env` contained an unescaped `@` symbol, breaking RFC-3986 URI parsing; percent-encoded `@` as `%40` in `backend/.env` and added defensive `@` escaping + automatic `sslmode=require` for Supabase URLs in `_normalize_database_url()` inside `backend/app/config.py`.
  3. Diagnosed why `db.hbzxojqfkysiwtngjshv.supabase.co` failed to connect: Supabase's direct `db.*` host is IPv6-only (`AAAA` record `2406:da14:25a:5802:0:dfe5:2c8c:8068`, no `A` record) and the local network has no IPv6 route (`WSAENETUNREACH` 10051). Documented switching to Supabase's IPv4-compatible **Session Pooler** URI (`aws-0-<region>.pooler.supabase.com:5432`) or using local PostgreSQL on `localhost:5432`.

### Prompt 18
> `"now create in database to store all the users data in the tables"`

- **What we did**:
  1. Created [backend/init_db.py](backend/init_db.py) to automatically ensure the target PostgreSQL database (`trustvault`) exists, run schema creation, install PostgreSQL append-only triggers, and seed the admin account.
  2. Pointed [backend/.env](backend/.env) to the running local PostgreSQL server (`localhost:5432/trustvault`), keeping the Supabase IPv4 Session Pooler template commented for cloud deployment.
  3. Verified all 5 tables (`users`, `sessions`, `documents`, `document_shares`, `audit_logs`), the seeded admin (`admin@trustvault.local`), hash-chain verification (`valid: True`), and that the PostgreSQL trigger `trg_audit_logs_immutable` blocks `DELETE` on `audit_logs`.

### Prompt 19
> `"check whether the data base is connected or not"`

- **What we verified**: Ran `python init_db.py` and probed Flask's `/api/health` endpoint; confirmed `postgresql` dialect connected to database `trustvault`, all 5 tables present, `trg_audit_logs_immutable` active, `1` seeded user, and `/api/health` returning `200 {'database': 'postgresql', 'status': 'ok'}`.

### Prompt 20
> `"@app.route("/test-db", methods=["GET"]) ... add this to add.py"`

- **What we checked & did**: Noted `add.py` does not exist in `backend/` (our Flask app factory lives in `backend/app/__init__.py`), added the `/test-db` route inside `create_app()` in `backend/app/__init__.py` executing `SELECT 1` with `db.session.rollback()` on error, and verified it against PostgreSQL and `pytest`.

### Prompt 21
> `"the data base is not connected i need to connect with postgreesql tell me what to do"`

- **What we checked**: Probed the running Flask server directly on `http://127.0.0.1:5000/test-db` and `http://127.0.0.1:5000/api/health`, confirming Flask IS connected to local PostgreSQL (`trustvault` database on `localhost:5432`). Explained the three reasons it can appear disconnected (looking at `postgres` DB instead of `trustvault` in pgAdmin, looking at Supabase Cloud before switching to Supabase's IPv4 Session Pooler URI, or opening `:5173/test-db` instead of `:5000/test-db`).

### Prompt 22
> `"can you make whole backend work on single command i.e python run.py"`

- **What we did**: Created [backend/run.py](backend/run.py) as a single-command backend runner that loads `.env`, creates the PostgreSQL database if missing, initializes all tables and append-only triggers, seeds the admin account, prints live DB status, and launches Flask on port `5000` (working from both `cd backend && python run.py` and `python backend/run.py`).

### Prompt 23
> `"so now the registration form will work right"`

- **What we checked**: Verified the full registration contract between `AuthPage.jsx` (`register(fullName, email, password)`), `AuthContext.jsx` (`{ full_name, email, password }`), `POST /api/auth/register` (`backend/app/routes/auth.py`), and Supabase PostgreSQL (`users`, `sessions`, `audit_logs`), plus checked whether port `5000` / `5173` servers were running.

### Prompt 24
> `"what is audit trail section why is this used for"`

- **What we did**: Explained the purpose of the Audit Trail section (proving who accessed or attempted to access confidential documents, satisfying Hard Gate **G5**), its visibility scoping (owners see events on their documents; admins see system-wide events), and its 3-layer tamper-evidence (`no edit/delete API`, SQLAlchemy immutability hooks + PostgreSQL `trg_audit_logs_immutable`, and SHA-256 hash chaining).

### Prompt 25
> `"add that cloud svg which is using as trust vault logo to favicon"`

- **What we did**: Created `frontend/public/favicon.svg` featuring the TrustVault rounded indigo-blue badge with the white cloud SVG icon, linked it in `frontend/index.html`, and verified the production Vite build.

### Prompt 26
> `"after login there should be a page which look similar to file manager. there should be options like create folder, upload file and the list of files which are there in the current heirarchy"`

- **What we planned & built**: Added a full server-enforced hierarchical `Folder` model and `documents.folder_id` relationship (with idempotent PostgreSQL & SQLite schema upgrades for existing databases), owner-checked folder browse/create/rename/delete/move APIs, pytest coverage for cross-user folder isolation, and redesigned `/vault` into a Google Drive / Dropbox-style File Manager with sidebar tree, breadcrumbs, `+ New Folder`, `+ Upload File`, List/Grid views, and folder navigation.

### Prompt 27
> `"remove those open remove and edit buttons just make them active when i click right click on the folder or file"`

- **What we did**: Removed all inline `Open`/`Rename`/`Delete`/`Preview`/`Download`/`Share`/`Move`/`Audit` buttons from both List View rows and Grid View cards in [VaultPage.jsx](frontend/src/pages/VaultPage.jsx), and implemented a viewport-clamped floating right-click context menu (`onContextMenu`) for folders (`Open`, `Rename`, `Delete`) and files (`Preview`, `Download`, `Share & Revoke`, `Move to Folder`, `Audit Trail`, `Delete`).

### Prompt 28
> `"when i opened that folder that the api architecture to the respective name too.. like if the filename is "sample" then "vault/sample" should be the end of url"`

- **What we did**: Added path-based folder endpoints (`GET /api/folders/vault` and `GET /api/folders/vault/<path:folder_path>`) in [folders.py](backend/app/routes/folders.py), updated React Router to `/vault/*` in [App.jsx](frontend/src/App.jsx), and wired [VaultPage.jsx](frontend/src/pages/VaultPage.jsx) so opening folder `sample` navigates to `/vault/sample` and requests `/api/folders/vault/sample` (with nested paths like `/vault/sample/sub` and owner-isolated lookup).
- **Bug caught & fixed**: After switching `fetchHierarchy` to load by `routePath`, seven mutation callbacks (`handleCreateFolder`, `handleRenameFolder`, `handleDeleteFolder`, `performFileUpload`, `handleDeleteDoc`, `handleMoveDocSubmit`, and `ShareModal.onUpdated`) still passed `currentFolderId` (a UUID) into `fetchHierarchy(currentFolderId)`, which would have queried `/api/folders/vault/<uuid>` (`404`). Updated all seven to `fetchHierarchy()` so refreshes re-fetch the active named path.

### Prompt 29
> `"do a thing make a left navigation bar shows the all folders and files in the respective heirarchy and remove all the upper navigation bar buttons and create a overall which appear when i click the profile button and insert those navigation buttons there. keep the profile image as the person svg util the user upload their profile picture and keep the search bar in the middle of the trust vault logo and that profile"`

- **What we planned & built**:
  1. Added persistent profile picture upload/serve/delete endpoints (`POST/DELETE /api/auth/avatar`, `GET /api/auth/avatar/<user_id>`) and `users.avatar_filename` column (with PostgreSQL/SQLite migrations).
  2. Extended `/api/folders/browse` and `/api/folders/vault/*` to include `all_documents` so the left navigation sidebar renders both folders and files in their exact hierarchy.
  3. Redesigned `AppShell.jsx` so the top bar contains only the TrustVault logo (left), a centered search bar (middle), and a profile button with a default Person SVG avatar (right) that opens a profile overlay containing `Upload Photo`, `My Documents`, `Shared With Me`, `Audit Trail`, and `Sign Out`.
- **Windows file-lock bug caught by test**: `test_profile_avatar_upload_and_removal` failed with `PermissionError: [WinError 32]` when deleting an avatar right after `send_file(path)` in Flask's test client held an open file handle. Fixed `get_avatar()` in [auth.py](backend/app/routes/auth.py) to read avatar bytes inside `with open(path, "rb")` and return a `Response`, releasing the OS handle immediately.

### Prompt 30
> *(tagged Drive UI skeleton image)* `"i need ui like this remove all the options which are not included in ours and does the same skeleton keep the colors as like now but change the skeleton"`

- **What we built**: Rebuilt [AppShell.jsx](frontend/src/components/AppShell.jsx), [VaultPage.jsx](frontend/src/pages/VaultPage.jsx), and [app.css](frontend/src/styles/app.css) into the Google Drive workspace skeleton while keeping TrustVault's indigo/white/emerald/amber color palette and removing all non-TrustVault Drive items (`Projects`, `Computers`, `Recent`, `Starred`, `Spam`, `Trash`, `Ask Gemini`, right-side app rail). Added the elevated `+ New` dropdown (`New folder`, `Upload file`), unified left sidebar (`My Vault` expandable folder/file tree, `Shared with me`, `Audit Trail`, storage summary), rounded main white card, `× 1 selected` selection action bar, segmented List/Grid toggle, right-click context menu, and bottom breadcrumb bar.

### Prompt 31
> `"remove shared with me and audit trails from the side navigation bar."`

- **What we built**: Removed the `Shared with me` and `Audit Trail` navigation links from the left `.drive-nav` sidebar in [AppShell.jsx](frontend/src/components/AppShell.jsx), keeping them accessible inside the profile overlay dropdown menu.

### Prompt 32
> `"now i added storage and i kept limit one user can only store files upto 100mb that's it. each file limit is just 10mb."`

- **What we built**:
  1. Enforced a strict **10 MB per-file upload limit** (`MAX_FILE_BYTES = 10 * 1024 * 1024`) and **100 MB per-user total storage quota** (`MAX_USER_STORAGE_BYTES = 100 * 1024 * 1024`) across backend upload validation ([config.py](backend/app/config.py), [storage_service.py](backend/app/services/storage_service.py), [documents.py](backend/app/routes/documents.py), [__init__.py](backend/app/__init__.py)) and Nginx proxy limits ([nginx.conf](frontend/nginx.conf)).
  2. Added Supabase Storage bucket integration (`TrustVault Files`) in [storage_service.py](backend/app/services/storage_service.py) with automatic `SUPABASE_URL` dashboard-to-API normalization and seamless local-disk fallback/compatibility, plus per-user storage usage stats in `/api/folders/browse` & `/api/folders/vault/*` ([folders.py](backend/app/routes/folders.py)).
  3. Updated [AppShell.jsx](frontend/src/components/AppShell.jsx) `.drive-storage-box` to show live storage usage (`X of 100 MB used` + `10 MB max per file`) and added client-side pre-checks + updated modal labels in [VaultPage.jsx](frontend/src/pages/VaultPage.jsx).
  4. Added automated quota and file-size limit tests in [test_storage_limits.py](backend/tests/test_storage_limits.py).

### Prompt 33
> `"make this vercel and render deployable project"`

- **What we built**:
  1. Configured Render backend Blueprint ([render.yaml](render.yaml)) with `rootDir: backend`, `gunicorn --preload`, `/api/health` health check, `COOKIE_SECURE=true`, `COOKIE_SAMESITE=None`, and Postgres/Supabase Storage env vars, plus `ProxyFix`, wildcard/trailing-slash CORS normalization ([__init__.py](backend/app/__init__.py)), DB `pool_recycle` ([config.py](backend/app/config.py)), and advisory lock migration safety ([db_migrate.py](backend/app/db_migrate.py)).
  2. Extended [storage_service.py](backend/app/services/storage_service.py) & [auth.py](backend/app/routes/auth.py) so profile avatars also persist in Supabase Storage when configured across Render restarts.
  3. Configured Vercel deployment via both root [vercel.json](vercel.json) and [frontend/vercel.json](frontend/vercel.json) (removing the broken placeholder backend domain rewrite so direct 10 MB uploads to Render aren't capped by Vercel's proxy limit), added [frontend/.env.example](frontend/.env.example), supported both `VITE_API_BASE` and `VITE_API_BASE_URL` in [client.js](frontend/src/api/client.js), and documented Render + Vercel deployment steps in [README.md](README.md).

### Prompt 34
> *(pasted React Router v7 future flag warnings and `127.0.0.1:5000/api/auth/me` & `/api/folders/vault` 401 UNAUTHORIZED console errors)* `"check this out"`

- **What went wrong & what we fixed**:
  1. **React Router v7 future flag warnings**: Enabled `future={{ v7_startTransition: true, v7_relativeSplatPath: true }}` on `<BrowserRouter>` in [App.jsx](frontend/src/App.jsx).
  2. **Local dev cross-site `401 UNAUTHORIZED` cookie mismatch (`localhost:5173` vs `127.0.0.1:5000`)**: Because `frontend/.env` defined `VITE_API_BASE_URL=http://127.0.0.1:5000`, `client.js` bypassed Vite's `/api` proxy and sent requests directly from `http://localhost:5173` to `http://127.0.0.1:5000` (which browsers treat as cross-site and block `SameSite=Lax` session cookies on). Updated [client.js](frontend/src/api/client.js) so Vite dev mode uses the same-origin `/api` proxy when pointing to a local Flask server (`localhost`/`127.0.0.1`), while production Vercel builds use `VITE_API_BASE` / `VITE_API_BASE_URL`.
  3. **Expired/401 session recovery**: Updated [VaultPage.jsx](frontend/src/pages/VaultPage.jsx) to invoke `refreshMe()` when `/api/folders/vault` returns `401`, redirecting cleanly to `/login` instead of leaving an unauthenticated vault error state.

### Prompt 35
> `"ok now i need to share access to the users by using links.. create a new link to share that particular file.. only with link the person can access. If the person who clicked the link didn't had an account redirect to login page and see that link"`

- **What we built**:
  1. Added `DocumentShareLink` (`document_share_links` table) in [models.py](backend/app/models.py) and link management/resolution routes (`GET/POST /api/documents/<doc_id>/links`, `PATCH/DELETE /api/documents/<doc_id>/links/<link_id>`, and token resolution inside `/api/shares/<token>`, `/view`, `/download`) in [shares.py](backend/app/routes/shares.py), granting access strictly to that single document via its secret `link_token` without exposing `/api/documents/<doc_id>` or other vault items.
  2. Updated [ShareModal.jsx](frontend/src/components/ShareModal.jsx) and [client.js](frontend/src/api/client.js) with a **Share via Link** generator (create new link with `View Only` or `View & Download`, auto-copy URL, edit permissions, revoke link anytime).
  3. Fixed [AuthPage.jsx](frontend/src/pages/AuthPage.jsx) so clicking `Create account` / `Have an account?` preserves `?next=/shared/<token>` across login and registration, shows a prompt explaining account sign-in/signup is needed to view the shared link, and auto-opens the secure document viewer in [ShareLinkPage.jsx](frontend/src/pages/ShareLinkPage.jsx) upon return.
  4. Added automated backend tests in [test_share_links.py](backend/tests/test_share_links.py) verifying link-only isolation, permission enforcement (`view` vs `download`), immediate revocation, and newly registered users accessing shared links.

### Prompt 36
> `"i kept view only but it goes with including download"`

- **What went wrong & what we fixed**:
  - `_resolve_active_token` in [shares.py](backend/app/routes/shares.py) previously overrode the link's permission with `"owner"` whenever `doc.owner_id == user.id`. As a result, opening a `"View Only"` share link while signed in as the file owner enabled `Can Download` and the download button in [ShareLinkPage.jsx](frontend/src/pages/ShareLinkPage.jsx) and [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx).
  - Updated `_resolve_active_token` so share tokens strictly enforce `link.permission` / `share.permission` (`view` vs `download`) regardless of who opens the link, and added a test assertion in [test_share_links.py](backend/tests/test_share_links.py).

### Prompt 37
> `"Original file -> AES-256-GCM using unique DEK -> Encrypted file. use this workflow to get end to end encryption. this is the important step take care"`

- **What we built**:
  1. **True Client-Side E2EE Workflow (`Original file -> AES-256-GCM using unique 256-bit DEK -> Encrypted file`)**: Added [e2ee.js](frontend/src/utils/e2ee.js) using WebCrypto so every uploaded file is encrypted locally in the browser with a unique 256-bit DEK and random 12-byte IV before upload; only the encrypted ciphertext blob is sent to the backend / Supabase Storage.
  2. **Zero-Knowledge Key Wrapping & Sharing**: Added per-user ECDH P-256 identity keypairs whose private keys are wrapped locally with PBKDF2-derived password KEKs ([AuthContext.jsx](frontend/src/context/AuthContext.jsx), [AppShell.jsx](frontend/src/components/AppShell.jsx) unlock modal, [auth.py](backend/app/routes/auth.py) `PUT /api/auth/keys` & `GET /api/auth/public-key`). Owner DEKs are wrapped with ECDH, colleague email shares re-wrap the DEK for the recipient's public key, and share links wrap the DEK with a random secret kept strictly in the URL `#k=` fragment (preserved across login/register redirects in [App.jsx](frontend/src/App.jsx)).
  3. **Client-Side Decryption for Preview & Download**: Updated [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx), [VaultPage.jsx](frontend/src/pages/VaultPage.jsx), [SharedPage.jsx](frontend/src/pages/SharedPage.jsx), [ShareLinkPage.jsx](frontend/src/pages/ShareLinkPage.jsx), and [ShareModal.jsx](frontend/src/components/ShareModal.jsx) so previews and downloads fetch encrypted ciphertext from `/view` or `/download` (enforcing server permissions & audit logging) and decrypt locally in the browser.
  4. **Database & API Support + Tests**: Added E2EE envelope columns (`users.public_key`, `encrypted_private_key`, `key_salt`, `documents.is_e2ee`, `encryption_alg`, `encryption_iv`, `owner_wrapped_dek`, `plaintext_sha256`, `document_shares.encrypted_dek`, `key_sender_public_key`, `document_share_links.encrypted_dek`) in [models.py](backend/app/models.py) & [db_migrate.py](backend/app/db_migrate.py), and verified ciphertext-only server storage + wrapped-DEK flows in [test_e2ee.py](backend/tests/test_e2ee.py).

### Prompt 38
> `"the file is opening in the background before i typed my password"`

- **What went wrong & what we fixed**:
  - [AppShell.jsx](frontend/src/components/AppShell.jsx) rendered `{children}` (`VaultPage`, `SharedPage`, `ShareLinkPage`, `DocumentViewerModal`) behind the `"Unlock End-to-End Encrypted Vault"` modal backdrop while `e2eeNeedsUnlock` was true, allowing workspace routes and shared file viewers to mount and load in the background before the user entered their password.
  - Updated [AppShell.jsx](frontend/src/components/AppShell.jsx) and [App.jsx](frontend/src/App.jsx) (`VaultUnlockGate` inside `ProtectedRoute`) so no workspace pages or file viewers mount or fetch until the user unlocks their E2EE key with their password.

### Prompt 39
> *(pasted CORS preflight errors blocking `https://frontend-smoky-rho-mcc1tj999h.vercel.app` calling `http://127.0.0.1:5000/api/auth/me` and `/login`)* `"cors is blocking my frontend add this vercel link to cors \"https://frontend-smoky-rho-mcc1tj999h.vercel.app\""`

- **What we fixed**:
  1. Added `https://frontend-smoky-rho-mcc1tj999h.vercel.app` (along with `https://*.vercel.app`, `http://localhost:5173`, and `http://127.0.0.1:5173`) to `FRONTEND_ORIGIN` in [config.py](backend/app/config.py), [render.yaml](render.yaml), and local `backend/.env`.
  2. Added `Access-Control-Allow-Private-Network: true` response handling inside [__init__.py](backend/app/__init__.py) when Chrome sends `Access-Control-Request-Private-Network: true` from HTTPS Vercel to `http://127.0.0.1:5000`, and wrote a CORS preflight test in `backend/tests/test_edge_cases.py`.

### Prompt 40
> `"I have changed my environment variables in the vercel but still i getting this cors check it out"`

- **What we fixed**:
  1. Updated `_parse_cors_origins` and `CORS(...)` in [__init__.py](backend/app/__init__.py) so `https://frontend-smoky-rho-mcc1tj999h.vercel.app`, `https://*.vercel.app`, `http://localhost:5173`, and `http://127.0.0.1:5173` are always merged with any `FRONTEND_ORIGIN` override (preventing stale `FRONTEND_ORIGIN` dashboard variables on Render from dropping Vercel origins) and applied CORS across all routes (`/*`).
  2. Updated [config.py](backend/app/config.py) to automatically default `COOKIE_SECURE=true` and `COOKIE_SAMESITE=None` whenever `RENDER=true` is detected in the environment.

### Prompt 41
> `"\"Failed to load resource: the server responded with a status of 401 ()\" check this status"`

- **What went wrong & what we fixed**:
  1. **Unauthenticated startup `401` on `/api/auth/me`**: Added `GET /api/auth/session` in [auth.py](backend/app/routes/auth.py) returning `200 {"authenticated": false, "user": null}` when unauthenticated (while keeping `GET /api/auth/me` strictly returning `401`), and updated [AuthContext.jsx](frontend/src/context/AuthContext.jsx) + [client.js](frontend/src/api/client.js) to bootstrap from `/api/auth/session`.
  2. **Cross-site third-party cookie blocking (`vercel.app` -> `onrender.com` / `127.0.0.1`)**: Updated `register`/`login` in [auth.py](backend/app/routes/auth.py) to return the server session token alongside setting the `HttpOnly` cookie, and updated [client.js](frontend/src/api/client.js), [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx), [e2ee.js](frontend/src/utils/e2ee.js), and [AppShell.jsx](frontend/src/components/AppShell.jsx) to cache that token in tab-scoped `sessionStorage` and attach `Authorization: Bearer <token>` on requests (clearing it on logout, while server revocation in `sessions.revoked_at` remains enforced identically).
  3. Added tests in [test_edge_cases.py](backend/tests/test_edge_cases.py) verifying `/api/auth/session` and `Authorization: Bearer` revocation.

### Prompt 42
> `"still unauthorized"`

- **What we fixed**:
  1. Updated `get_active_session_from_request()` in [auth_service.py](backend/app/services/auth_service.py) so an explicit `Authorization: Bearer <token>` header is evaluated before any stale/expired `trustvault_session` cookie (preventing an old browser cookie from overriding a fresh session token).
  2. Normalized `RAW_API_BASE` in [client.js](frontend/src/api/client.js) to trim whitespace, trailing slashes, or accidental `/api` suffixes.
  3. Added a regression test in [test_edge_cases.py](backend/tests/test_edge_cases.py) verifying a valid `Bearer` token succeeds even when a stale revoked cookie is also present.

### Prompt 43
> `"Exposed files (.env, .git, backups) and open Supabase or Firebase data: verify frontend-7oalv8tam-gowtham7503s-projects.vercel.app to turn these on. Your code: API routes and who can call them, sign-in, database rules, secrets in the repo, dependencies, and the AI review. Add your code for the full scan. check up these security measures and correct them"`

- **Security audit & fixes applied**:
  1. **Database Rules / Supabase RLS**: Enabled PostgreSQL Row Level Security (`ENABLE ROW LEVEL SECURITY`) and revoked `anon`/`authenticated` table privileges across all 7 tables (`users`, `sessions`, `folders`, `documents`, `document_shares`, `document_share_links`, `audit_logs`) in [001_initial_postgresql.sql](backend/migrations/versions/001_initial_postgresql.sql) and [db_migrate.py](backend/app/db_migrate.py) so Supabase PostgREST cannot expose any table publicly.
  2. **Exposed Files & Security Headers**: Added dotfile/backup path blocking (`404` for `/.env`, `/.git`, `*.sql`, `*.bak`, `*.db`, `*.sqlite`, `*.log`) in [__init__.py](backend/app/__init__.py) and [nginx.conf](frontend/nginx.conf), plus `Strict-Transport-Security`, `X-Frame-Options: DENY`, and `Permissions-Policy` headers across [__init__.py](backend/app/__init__.py), [vercel.json](vercel.json), and [frontend/vercel.json](frontend/vercel.json).
  3. **CORS, Sign-In Rate Limiting & Info-Leak Hardening**: Tightened CORS wildcards from open `https://*.vercel.app` to `https://frontend-*-gowtham7503s-projects.vercel.app` + exact project domains (`https://frontend-7oalv8tam-gowtham7503s-projects.vercel.app`, `https://frontend-smoky-rho-mcc1tj999h.vercel.app`, `https://frontend-smoky-rho.vercel.app`) in [__init__.py](backend/app/__init__.py), [config.py](backend/app/config.py), and [render.yaml](render.yaml); removed raw DB exception details from `/test-db`; added login brute-force rate limiting (`429`) in [auth.py](backend/app/routes/auth.py); clamped integer parsing in [audit.py](backend/app/routes/audit.py); and sanitized `next` redirects against open redirects in [AuthPage.jsx](frontend/src/pages/AuthPage.jsx).
  4. **Repo Secrets & Dependencies**: Replaced static fallback `SECRET_KEY` in [config.py](backend/app/config.py) with `secrets.token_hex(32)` and sanitized example credentials in [backend/.env.example](backend/.env.example), [docker-compose.yml](docker-compose.yml), and [alembic.ini](backend/alembic.ini); upgraded `react-router-dom` in [frontend/package.json](frontend/package.json) to resolve high/moderate `npm audit` advisories.

### Prompt 44
> `"Issue: No browser rule limits which scripts can run (no CSP). Location: frontend-smoky-rho-mcc1tj999h.vercel.app. Add a Content-Security-Policy header..."`

- **What we fixed**: Added a strict `Content-Security-Policy` header (`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' blob: data:; frame-src 'self' blob:; connect-src 'self' https://*.onrender.com http://127.0.0.1:5000 http://localhost:5000; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`) to [vercel.json](vercel.json) and [frontend/vercel.json](frontend/vercel.json).

### Prompt 45
> `"there is sensitive information available publicly in text box. Best fix: stop persisting linkSecretB64Url in sessionStorage and rely on the already-generated share URL fragment (#k=...) as the transport mechanism for the secret..."`

- **What we fixed**: Updated `getStoredLinkSecret` and `storeLinkSecret` in [ShareModal.jsx](frontend/src/components/ShareModal.jsx) to return `""` and perform a no-op without reading or writing `sessionStorage`, removing cleartext storage of `linkSecretB64Url` while keeping the `#k=...` URL fragment copy flow intact.

### Prompt 46
> `"Uncontrolled data use in path control vulnerabulity is there... In backend/app/__init__.py, update serve_spa in the SERVE_FRONTEND block..."`

- **What we fixed**: Hardened `serve_spa` inside [__init__.py](backend/app/__init__.py) by canonicalizing `dist_dir_abs = os.path.abspath(...)` and `candidate_abs = os.path.abspath(os.path.join(dist_dir_abs, path))`, enforcing containment via `os.path.commonpath([dist_dir_abs, candidate_abs]) == dist_dir_abs` (rejecting traversal with `404`), serving `safe_rel_path = os.path.relpath(candidate_abs, dist_dir_abs)`, resolving `index.html` from `dist_dir_abs`, and adding `test_serve_spa_blocks_path_traversal` in [test_edge_cases.py](backend/tests/test_edge_cases.py).

### Prompt 47
> `"check out all the security vulnerabulities"`

- **Full-repo security review & hardening fixes**:
  1. **MIME Header Injection Guard**: Validated `provided_mime` against `^[a-z0-9!#$&^_.+-]+/[a-z0-9!#$&^_.+-]+$` in [storage_service.py](backend/app/services/storage_service.py) before storing/returning `Content-Type`.
  2. **ECDH Public JWK Validation**: Added `_validate_ec_public_jwk` in [auth.py](backend/app/routes/auth.py) and client-side peer JWK validation in [e2ee.js](frontend/src/utils/e2ee.js) (`kty === "EC"`, `crv === "P-256"`, rejecting any private `"d"` parameter).
  3. **E2EE Ciphertext Download Header & Wrapped-DEK Scoping**: Updated `download_document` ([documents.py](backend/app/routes/documents.py)) and `download_via_share_token` ([shares.py](backend/app/routes/shares.py)) to serve `application/octet-stream` for `is_e2ee` blobs, and stripped `owner_wrapped_dek` from non-owner `get_document_metadata` responses.
  4. **Default SPA CSP Header**: Added `Content-Security-Policy` via `setdefault` inside [__init__.py](backend/app/__init__.py) for `SERVE_FRONTEND=true` deployments without overriding `/view`'s sandbox CSP.
  5. Verified Python (`pip check`) and frontend (`npm audit --omit=dev`) dependencies and added regression tests in [test_e2ee.py](backend/tests/test_e2ee.py).

### Prompt 48
> *(following full improvement roadmap)* `"do this all"`

- **What we built**:
  1. **E2EE Hardening**: Added decrypted `plaintext_sha256` integrity verification in [e2ee.js](frontend/src/utils/e2ee.js) & [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx); replaced cleartext JWK `sessionStorage` caching with non-extractable `CryptoKey` storage in IndexedDB ([e2ee.js](frontend/src/utils/e2ee.js), [AuthContext.jsx](frontend/src/context/AuthContext.jsx)); and added authenticated password change with E2EE private key re-wrapping (`POST /api/auth/change-password`).
  2. **Session & Link Controls**: Added active session listing and remote session revocation (`GET /api/auth/sessions`, `DELETE /api/auth/sessions/<id>`, `POST /api/auth/sessions/revoke-others`) in [auth.py](backend/app/routes/auth.py) + UI modals in [AppShell.jsx](frontend/src/components/AppShell.jsx); added expiring and view-limited share links (`expires_at`, `max_views`, `view_count`) in [models.py](backend/app/models.py), [db_migrate.py](backend/app/db_migrate.py), [shares.py](backend/app/routes/shares.py), and [ShareModal.jsx](frontend/src/components/ShareModal.jsx).
  3. **Watermarked View-Only PDF Canvas Viewer**: Added `pdfjs-dist` canvas rendering with viewer-email/timestamp watermarks for view-only PDFs in [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx) and updated `worker-src 'self'` CSP in [vercel.json](vercel.json), [frontend/vercel.json](frontend/vercel.json), and [__init__.py](backend/app/__init__.py).
  4. **Performance & UX**: Replaced N+1 share count queries in [folders.py](backend/app/routes/folders.py) & [models.py](backend/app/models.py) with grouped SQL aggregates; switched `verify_audit_chain()` in [audit_service.py](backend/app/services/audit_service.py) to `yield_per(500)` streaming and added cursor pagination on `/api/audit-logs` ([audit.py](backend/app/routes/audit.py)); and added global search across subfolders + multi-file E2EE upload queue in [VaultPage.jsx](frontend/src/pages/VaultPage.jsx).

### Prompt 49
> *"the buttons in the change password and active sessions overlay are sticked to the edges take care of them"*

- **What we fixed**:
  1. Added `.modal-footer` styles (`padding: 16px 24px`, top border, spacing, and alignment) to [app.css](frontend/src/styles/app.css) so footer buttons in the Active Sessions and Change Password modals align cleanly inside the modal panel edges.
  2. Switched the Change Password form inputs from undefined `.form-group` to `.form-field` in [AppShell.jsx](frontend/src/components/AppShell.jsx).

### Prompt 50
> *"Your E2EE private key is re-encrypted locally with your new password. this is not neccessary line in change passsword"*

- **What we changed**: Removed the unnecessary subtitle line and simplified the heading to `Change Password` in [AppShell.jsx](frontend/src/components/AppShell.jsx).

### Prompt 51
> *"delete all unnccesary and useless files that didn't bother project working."*

- **What we cleaned**:
  1. Removed unused non-functional Alembic boilerplate files (`backend/alembic.ini` and `backend/migrations/env.py`) and removed unused `alembic==1.14.1` from [requirements.txt](backend/requirements.txt) while preserving `backend/migrations/versions/001_initial_postgresql.sql` used by [db_migrate.py](backend/app/db_migrate.py).
  2. Updated [README.md](README.md) to reflect SQL-only migrations and cleared local `.pytest_cache` / `__pycache__` directories.

### Prompt 52
> *"don't expose our cryptography algorithm anywhere"*

- **What we changed**:
  1. Removed exposed algorithm labels from visible UI copy, badges, notices, table headers, and client error messages across [AppShell.jsx](frontend/src/components/AppShell.jsx), [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx), [VaultPage.jsx](frontend/src/pages/VaultPage.jsx), [LandingPage.jsx](frontend/src/pages/LandingPage.jsx), [AuditPage.jsx](frontend/src/pages/AuditPage.jsx), and [e2ee.js](frontend/src/utils/e2ee.js).
  2. Stopped serializing `encryption_alg` in `Document.to_dict()` ([models.py](backend/app/models.py)), replaced specific cipher/curve names in backend defaults/errors ([documents.py](backend/app/routes/documents.py), [auth.py](backend/app/routes/auth.py)), scrubbed specific algorithm names from [README.md](README.md) & [THREATS.md](THREATS.md), and updated [test_e2ee.py](backend/tests/test_e2ee.py) to assert `encryption_alg` is omitted from API document payloads.

### Prompt 53
> *"do thing create a key when user request for the share access and when the user typed that key then the file should open instead of asking password."*

- **What we built**:
  1. **Readable Share Access Key Generation & Verification**: Added `generateReadableAccessKey`, `wrapDekWithAccessKey`, `verifyDocumentAccessKey`, and `isAccessKeyProtectedDoc` in [e2ee.js](frontend/src/utils/e2ee.js), plus backend support for Access Key wrapped DEK envelopes in [shares.py](backend/app/routes/shares.py).
  2. **Key Creation UI**: Updated [ShareModal.jsx](frontend/src/components/ShareModal.jsx) so creating a Share Link or granting access by email generates a readable `TVK-XXXX-...` Share Access Key shown in a dedicated copy card without touching Web Storage.
  3. **Zero-Password Unlock Flow**: Updated [App.jsx](frontend/src/App.jsx) so `/shared/:token` routes bypass `VaultUnlockGate` instead of prompting for the account password, and added Share Access Key prompts in [ShareLinkPage.jsx](frontend/src/pages/ShareLinkPage.jsx) and [SharedPage.jsx](frontend/src/pages/SharedPage.jsx) that verify the typed key locally before opening or downloading the file.

### Prompt 54 & 55
> *"give two options first one only link and 2nd only key. don't mix both"*
> *"remove share link access key buttons section after creating the link"*

### Prompt 56
> *"undo this work i said about the frontend not the seperate creations. after i create link there should be one button that shows copy link and other shows copy key no other things needed"*

- **What we changed**:
  1. Reverted the split Option 1/Option 2 creation UI in [ShareModal.jsx](frontend/src/components/ShareModal.jsx) back to **Share via Link** + **Share Directly by Email** and removed the extra post-creation access key banner section.
  2. Updated created link rows in [ShareModal.jsx](frontend/src/components/ShareModal.jsx) so they have two separate buttons: **Copy Link** (copies only the clean link URL) and **Copy Key** (copies only the link's generated access key).
  3. Kept `/shared/:token` bypassing `VaultUnlockGate` in [App.jsx](frontend/src/App.jsx) so opening the link prompts for that key instead of the user's account password.

### Prompt 57 & 58
> *"now add one more feature like add to my vault to the files. the shared person can keep that file in his vault. Also activate the email share access to the person firstly check whether the email is available in our database and then make those sending. the other person should get it as notification on the profile to check shared access file and do the repective task there. there is no need of key here because we directly sent it to the user and only he can see this. Finally don't allow screenshots to the images which i have given view only access"*
> *"also first remove those expired links in the section after i close that window after expiry. Just make those visible in the seperate section called your created links or something.."*

- **What we built**:
  1. **Add to My Vault**: Added `VaultSavedShare` ([models.py](backend/app/models.py)), `duplicate_stored_file` ([storage_service.py](backend/app/services/storage_service.py)), `/api/documents/<id>/save-to-vault`, `/api/shares/<token>/save-to-vault`, `/api/vault-shortcuts/<id>` ([shares.py](backend/app/routes/shares.py)), shortcut loading in [folders.py](backend/app/routes/folders.py), and **Add to My Vault** buttons + vault shortcut display across [SharedPage.jsx](frontend/src/pages/SharedPage.jsx), [ShareLinkPage.jsx](frontend/src/pages/ShareLinkPage.jsx), and [VaultPage.jsx](frontend/src/pages/VaultPage.jsx).
  2. **DB Email Check & Profile Notifications**: Added `Check Email` + database lookup in [ShareModal.jsx](frontend/src/components/ShareModal.jsx) for direct user shares without keys, `Notification` model & `/api/notifications` routes in [shares.py](backend/app/routes/shares.py), and an unread notification badge + dropdown list inside [AppShell.jsx](frontend/src/components/AppShell.jsx).
  3. **View-Only Image Anti-Screenshot Shield**: Replaced raw `<img>` elements on view-only images with watermarked `<canvas>` rendering, focus/visibility privacy curtain, capture-shortcut interception, and `@media print` hiding in [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx) and [app.css](frontend/src/styles/app.css).
  4. **Separated Expired/Inactive Links**: Filtered the main Share via Link list in [ShareModal.jsx](frontend/src/components/ShareModal.jsx) to active links only and moved expired/revoked/exhausted links into a collapsible **Your Created Links** section.

### Prompt 59
> *"add an trash bin there in the vault also we can add permanant delete the options section after that"*is 

- **What we built**:
  1. **Trash Bin Lifecycle**: Added `trashed_at` on `Document` ([models.py](backend/app/models.py), [db_migrate.py](backend/app/db_migrate.py)), denied trashed access in [authz_service.py](backend/app/services/authz_service.py) & [shares.py](backend/app/routes/shares.py), excluded trashed files from [folders.py](backend/app/routes/folders.py) & [documents.py](backend/app/routes/documents.py), and added `/api/documents/trash`, `/api/documents/<id>/trash`, `/api/documents/<id>/restore`, and `DELETE /api/documents/trash` (Empty Trash).
  2. **Vault Sidebar & Options UI**: Added the **Trash Bin** item + count pill in [AppShell.jsx](frontend/src/components/AppShell.jsx) and `/trash` route in [App.jsx](frontend/src/App.jsx), added **Restore**, **Empty Trash**, and **Permanent Delete** inside the Trash view in [VaultPage.jsx](frontend/src/pages/VaultPage.jsx), updated the file options section (selection bar & context menu) with **Move to Trash** followed by **Permanent Delete**, and added `TRASH`/`RESTORE` filters in [AuditPage.jsx](frontend/src/pages/AuditPage.jsx).

### Prompt 60
> *"add those view once count limit and expiry time to the personal email sending section too.."*

- **What we built**:
  1. **Email Share Expiry & View-Once Limits**: Added `expires_at`, `max_views`, `view_count`, `is_expired`, and `is_view_limit_reached` to `DocumentShare` in [models.py](backend/app/models.py) and [db_migrate.py](backend/app/db_migrate.py).
  2. **Server-Side Enforcement**: Validated `expires_in_hours` and `max_views` via `_parse_expiry_and_max_views` in [shares.py](backend/app/routes/shares.py), enforced expiry/view-limit checks in [authz_service.py](backend/app/services/authz_service.py), [shares.py](backend/app/routes/shares.py), [documents.py](backend/app/routes/documents.py), and [folders.py](backend/app/routes/folders.py), and incremented `view_count` on direct `/api/documents/<id>/view` and `/api/shares/<token>/view` reads.
  3. **UI Controls & Badges**: Added expiration & max-views selectors plus expiry/view-counter badges to **Share Directly by Email** in [ShareModal.jsx](frontend/src/components/ShareModal.jsx) and limit indicators on [SharedPage.jsx](frontend/src/pages/SharedPage.jsx).

### Prompt 61
> *"can we control setting like live. If i change any setting of access the setting should change automatically without any reload need. can we do it.."*

- **What we built**:
  1. **Live Access-Status & Update Endpoints**: Added non-auditing read endpoints `GET /api/documents/<id>/access-status` and `GET /api/shares/<token>/access-status` plus `PATCH /api/documents/<id>/shares/<share_id>` and limit updates on `PATCH /api/documents/<id>/links/<link_id>` in [shares.py](backend/app/routes/shares.py) and [client.js](frontend/src/api/client.js).
  2. **Live Viewer & Workspace Sync**: Updated [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx) to hold decrypted media cleanly in memory and switch live between downloadable and View-Only watermarked/anti-screenshot modes (or immediately wipe decrypted buffers on revocation/expiration) without reloading; added silent foreground/visibility-aware polling across [SharedPage.jsx](frontend/src/pages/SharedPage.jsx), [ShareLinkPage.jsx](frontend/src/pages/ShareLinkPage.jsx), [ShareModal.jsx](frontend/src/components/ShareModal.jsx), [VaultPage.jsx](frontend/src/pages/VaultPage.jsx), and [AppShell.jsx](frontend/src/components/AppShell.jsx).

---

### Prompt 62
> *"remove the revokes of the send by email also."*

- **What we built**:
  1. **Active-Only Email Share List & Collapsible History**: Updated [ShareModal.jsx](frontend/src/components/ShareModal.jsx) to separate `shares` into active (`is_active`) and inactive/revoked (`!is_active`) lists, keeping only active email shares visible by default and moving revoked, expired, or view-limit-reached email shares under a collapsible `Past Email Shares` toggle.

---

### Prompt 63
> *"in mobile the screenshot is still working for view only files"*

- **What we built**:
  1. **Unified Mobile View-Only Protection (`ProtectedViewOnlyShell`)**: Extended View-Only protection in [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx) and [app.css](frontend/src/styles/app.css) across Images, PDFs, and Text/JSON files with `pagehide`/`freeze`/`blur`/`visibilitychange` app-switcher curtains, `>= 2` finger multi-touch screenshot gesture blackout, disabled long-press touch callouts/copy/drag/print, and repeating forensic account + timestamp watermarks across all three viewers. Clarified in the viewer UI that browser web pages cannot override OS-level hardware screenshot buttons (`Power + Volume Down` / `Side + Volume Up`).

---

### Prompt 64
> *"make a buttons there in the share & link section. which is bottom of share by email shows like expired links or created links on opening it i should have data of expired links. dont directly show them down to the section."*

- **What we built**:
  1. **Bottom History Buttons & Dedicated History Modal**: Updated [ShareModal.jsx](frontend/src/components/ShareModal.jsx) to remove inline expanded link/share history from inside the **Share via Link** and **Share Directly by Email** sections, placing `Expired Links`, `Created Links`, and `Past Email Shares` action buttons at the bottom below **Share Directly by Email** that open a dedicated popup modal displaying full link/share metadata (`created_at`, `expires_at`, `revoked_at`, views used, permissions, and copy link actions).

---

### Prompt 65
> *"the pdfs are still allowing user for screen shots. verify and check for everything type of data. photos is working now check for videos, pdfs, word documents, audio, ppts, etc.."*

- **What we built**:
  1. **Capture-Phase Multi-Touch, Scaled PDF Watermarks & Hold-to-View Lock**: Upgraded `ProtectedViewOnlyShell` and `WatermarkedPdfCanvasViewer` in [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx) with capture-phase `window` multi-touch listeners (`>= 2` fingers), `touchAction: "pan-y"`, transform-reset resolution-scaled canvas watermarks, and an optional **Hold-to-View** lock toggle across all View-Only documents.
  2. **Protected Preview Support for Video, Audio, Word, PowerPoint, Excel & Text**: Added `video/` and `audio/` inline MIME allowances plus `resolve_non_e2ee_view_mime` in [storage_service.py](backend/app/services/storage_service.py), [documents.py](backend/app/routes/documents.py), [shares.py](backend/app/routes/shares.py), extension-aware MIME resolution in [e2ee.js](frontend/src/utils/e2ee.js), zero-knowledge client-side OOXML parsing (`.docx`, `.pptx`, `.xlsx`) via `jszip` in [officePreview.js](frontend/src/utils/officePreview.js), and watermarked/curtained View-Only viewers for video, audio, Word, PPTX, Excel, and text files.

---

### Prompt 66
> *"as i said make the responses live."*

- **What we built**:
  1. **Real-Time Live Sync Bus (`liveSync.js`) & Automatic Mutation Broadcast**: Added [liveSync.js](frontend/src/utils/liveSync.js) (`BroadcastChannel` + custom events + `localStorage` fallback + overlap-guarded `subscribeLivePolling`) and wired automatic `emitLiveSync` into mutating requests in [client.js](frontend/src/api/client.js).
  2. **Live Controls & Instant UI Updates Across All Views**: Added live inline Expiry and Max Views controls plus optimistic state updates in [ShareModal.jsx](frontend/src/components/ShareModal.jsx); tightened live synchronization (`1000ms`–`2500ms` + instant cross-tab sync) and fixed stale viewer item state across [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx), [SharedPage.jsx](frontend/src/pages/SharedPage.jsx), [ShareLinkPage.jsx](frontend/src/pages/ShareLinkPage.jsx), [VaultPage.jsx](frontend/src/pages/VaultPage.jsx), [AppShell.jsx](frontend/src/components/AppShell.jsx), [DocAuditModal.jsx](frontend/src/components/DocAuditModal.jsx), and [AuditPage.jsx](frontend/src/pages/AuditPage.jsx).

---

### Prompt 67
> *"TypeError: h.destroy is not a function ... when i tried to open shared pdf access in another account"*

- **What we built**:
  1. **PDF.js v6 Cleanup Fix (`loadingTask.destroy()`)**: In `pdfjs-dist` v6 (`6.5.438`), `PDFDocumentProxy` exposes `cleanup()` / `loadingTask`, while `destroy()` lives on `PDFDocumentLoadingTask` (`loadingTask`). Updated `WatermarkedPdfCanvasViewer` in [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx) to clean up via `pdfDoc.cleanup()` and `loadingTask.destroy()` with function guards, and memoized the viewer open timestamp so live polling does not trigger unnecessary PDF re-renders.

---

### Prompt 68
> *"the pdf is not opening the decryption process is slow"*

- **What we built**:
  1. **Stopped Infinite Live-Poll Re-Decryption Loop & Optimized PDF Page Streaming**: Fixed [SharedPage.jsx](frontend/src/pages/SharedPage.jsx) so live background refreshes keep the existing `viewerItem` object reference whenever share fields haven't changed, and updated [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx) so `loadDocument` depends strictly on stable primitive document/key fields (using an `AbortController` and `docRef`) instead of re-downloading and re-decrypting on every poll cycle. Also updated `WatermarkedPdfCanvasViewer` to clear the loading indicator as soon as page 1 renders (`scale: 1.15`, `outputScale <= 1.5`) so multi-page PDFs appear immediately.

---

### Prompt 69
> *"the pdf is glitching while opening its not opening perfectly. I think the decryption is done perfectly but the problem is with opening the file."*

- **What we built**:
  1. **Unified Stable `PdfCanvasViewer` & CSP Font/WASM/Worker Allowances**: Updated Content-Security-Policy in [vercel.json](vercel.json), [frontend/vercel.json](frontend/vercel.json), and [__init__.py](backend/app/__init__.py) to permit `font-src ... data: blob:`, `worker-src 'self' blob:`, and `'wasm-unsafe-eval'` required by `pdfjs-dist` v6 embedded fonts/decoders. Upgraded [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx) so both View-Only and Download-permitted PDFs render via container-fit `PdfCanvasViewer` (eliminating mobile `<iframe src="blob:...">` glitches), added `currentRenderTask.cancel()` cleanup and deferred DOM clearing until `loadingTask.promise` resolves, and stabilized `onCurtainChange` callbacks via a ref.

---

### Prompt 70
> *"that notification symbol on the profile seen half hidden and its not dissapearing when i opened it without the using notification symbol check it once"*

- **What we built**:
  1. **Unclipped Profile Notification Badge**: Moved the unread counter badge outside `<button className="profile-avatar-btn">` (`overflow: hidden`) into the `.topbar-profile-wrap` container in [AppShell.jsx](frontend/src/components/AppShell.jsx) with `pointerEvents: "none"` and `zIndex: 5` so it renders cleanly at the corner of the avatar without being clipped.
  2. **Auto-Clear Unread Notification on File Open/Download**: Added `mark_document_notifications_read` in [authz_service.py](backend/app/services/authz_service.py) and invoked it from [documents.py](backend/app/routes/documents.py) (`/view`, `/download`) and [shares.py](backend/app/routes/shares.py) (token resolve/view/download and `save-to-vault`), plus `emitLiveSync` triggers in [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx) and [e2ee.js](frontend/src/utils/e2ee.js) so opening a shared file directly immediately clears its unread alert badge without clicking the notification menu.

---

### Prompt 71
> *"give fit screen view access to every file i opened."*

- **What we built**:
  1. **Universal Fit Screen View (`DocumentViewerModal.jsx` & `app.css`)**: Added a `Fit Screen` toggle in [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx) (default ON for clean screen fit without stretching the modal over the entire browser tab) backed by `.viewer-fit-media--active`, `.viewer-pdf-page--fit`, `--viewer-media-max-h`, and `.viewer-media-scroll` in [app.css](file:///d:/projects/TrustVault/frontend/src/styles/app.css). Photos, PDF pages, videos, Word, PowerPoint, Excel, and text scale cleanly with `object-fit: contain` inside the centered viewer modal instead of expanding the modal box across the whole tab.

---

### Prompt 72
> *"make the image to fit screen not the tab / make the file to fit screen not the whole tab"*

- **What we built**:
  1. **File-Level Fit-to-Viewer Scaling (Keep Modal Framed)**: Removed whole-tab `100vw × 100dvh` modal stretching and made the file content itself scale cleanly inside the centered viewer modal (`fitScreen` defaulted to `true` with `Fit Screen: ON` toggle to switch between contained fit-to-viewer scaling and natural/full-width zoom) across Photos (`object-fit: contain` filling viewer width & height), PDFs (`viewer-pdf-page--fit` fitting whole pages inside the viewer height), Videos, and Office/Text viewers in [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx) and [app.css](frontend/src/styles/app.css).

---

### Prompt 73
> *"you didn't got me the image should get zoomed in as the top overlay and should display the image in the large size leaving all the other stuff as shadow behind"*

- **What we built**:
  1. **Top-Overlay Lightbox Zoom View (`viewer-lightbox-backdrop`)**: Updated [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx) and [app.css](frontend/src/styles/app.css) so clicking the `Fit Screen` button (or clicking/tapping an image preview) launches a floating top Lightbox overlay over a dark blurred shadow (`rgba(2, 6, 23, 0.9)` + `blur(8px)`) dimming everything behind it. Photos, PDFs, videos, audio, Word, PowerPoint, Excel, and text render at large zoomed size (`max-width: 94vw`, `max-height: 86dvh`, `object-fit: contain`) with minimal floating header controls (`Close` / `Escape` / backdrop tap) while preserving `ProtectedViewOnlyShell` watermarks and capture guards on View-Only files.

---

### Prompt 74
> *"if i click that file that one have to zoom in and increase its size which fits the screen"*

- **What we built**:
  1. **Universal Click-to-Zoom & Screen-Fit Scaling (`DocumentViewerModal.jsx` & `app.css`)**: Extended click-to-zoom (`cursor: zoom-in` -> `openLightbox()`) across Photos, PDFs, Word, PowerPoint, Excel, Text, and non-control Audio previews, expanded `.viewer-lightbox-stage` / `.viewer-lightbox-media` to `95vw × 88dvh` (`96vw × 86dvh` mobile), and added floating `+` / `Fit` / `-` zoom level controls (`--lightbox-zoom`, up to `240%`, plus click-to-toggle zoom on images inside Lightbox) so clicking any previewed file immediately enlarges it cleanly to fit the screen.

---

### Prompt 75
> *"i have seen an intresting bug that the vault is crashed when i added two different permission containing folders i.e view and download also view only of same picture. now it showing the Request failed. check it / gstdasari01 this account vault is not working everything else did"*

- **What we built**:
  1. **Fixed `DocumentShareLink.is_active` Vault 500 Crash**: `VaultSavedShare` lookups in [folders.py](backend/app/routes/folders.py) accessed `link.is_active` when listing pinned View-Only share links (`elif link and link.is_active:`), while `DocumentShareLink` in [models.py](backend/app/models.py) only computed `is_active` inside `to_dict()` without an `@property def is_active`. Added `@property def is_active` to both `DocumentShare` and `DocumentShareLink` in [models.py](backend/app/models.py), simplified [folders.py](backend/app/routes/folders.py) to use `share.is_active`, added defensive row guarding plus a global JSON `500` error handler in [__init__.py](backend/app/__init__.py), added exponential backoff on repeated polling errors in [liveSync.js](frontend/src/utils/liveSync.js) and [VaultPage.jsx](frontend/src/pages/VaultPage.jsx), and added `test_saving_download_and_view_links_of_same_file_into_two_folders` in [test_share_links.py](backend/tests/test_share_links.py).
  2. **Eliminated PostgreSQL Startup DDL Deadlocks (`db_migrate.py`)**: During rolling Render deploys while `gstdasari01` (or other active clients) held `AccessShareLock` on `sessions` and `documents`, unconditional `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` / `ADD COLUMN` statements in [db_migrate.py](backend/app/db_migrate.py) triggered `psycopg2.errors.DeadlockDetected`, stalling deployment of the Vault fix. Updated PostgreSQL startup initialization in [db_migrate.py](backend/app/db_migrate.py) to inspect `pg_tables`, `information_schema.columns`, `pg_class.relrowsecurity`, `information_schema.role_table_grants`, and `pg_indexes` first and skip redundant DDL locks when already applied.

### Prompt 76
> *"don't enable select option by single tap on the file. only double tap have to work single tap just highlight the file and we can copy by using ctr + c and cut by using ctr + x"*

- **What we built**:
  1. **Single-Tap Highlight & Double-Tap Open (`VaultPage.jsx`, `app.css`)**: Removed the contextual selection bar (`drive-selection-bar`, `"1 selected"`) triggered on single click so single-tapping a file, folder, shortcut, or sidebar document strictly highlights the item without opening selection mode UI, while double-clicking opens files in `DocumentViewerModal` and navigates into folders cleanly. Added `user-select: none` on list rows and grid cards so double-tapping never leaves accidental text selection highlights.
  2. **Keyboard Clipboard Shortcuts (`Ctrl+C`, `Ctrl+X`, `Ctrl+V`, `Esc`) & File Copy Endpoint (`documents.py`, `client.js`)**: Added `POST /api/documents/<doc_id>/copy` using `duplicate_stored_file` (preserving E2EE keys/metadata, enforcing storage quotas, and recording `UPLOAD` audit logs) plus `api.copyDocument`. Wired `Ctrl+C` (copy), `Ctrl+X` (cut with dimmed `.fm-item--cut` state), `Ctrl+V` (paste copy or move cut file into the current folder), and `Escape` in [VaultPage.jsx](frontend/src/pages/VaultPage.jsx) (with modal/input focus guards and a compact clipboard status pill), plus Copy/Cut actions in the file context menu and `test_copy_and_move_document_across_folders` in [test_folders.py](backend/tests/test_folders.py).

### Prompt 77
> *"Response to preflight request doesn't pass access control check: It does not have HTTP ok status ... check this pasting is not working"*

- **What we built**:
  - **Resilient Paste Fallback & CSP/401 Fixes (`VaultPage.jsx`, `e2ee.js`, `vercel.json`, `AppShell.jsx`)**: Probed live Render backend and confirmed `OPTIONS /api/documents/<id>/copy` returned `404` while Render lagged behind the Vercel frontend rollout. Added `cloneDocumentIntoFormData` in [e2ee.js](frontend/src/utils/e2ee.js) and updated `handlePasteClipboard` in [VaultPage.jsx](frontend/src/pages/VaultPage.jsx) so copy-paste tries `POST /api/documents/<id>/copy` first and automatically falls back on `404`/`405`/preflight failure to downloading, locally decrypting/re-encrypting with a fresh unique DEK, and uploading via the live `POST /api/documents` endpoint. Also added `https://*.onrender.com` and local dev API origins to `img-src` in [vercel.json](frontend/vercel.json) and handled `401` session expiration cleanly in [AppShell.jsx](frontend/src/components/AppShell.jsx) notification polling.

### Prompt 78
> *"add clear notifications button."*

- **What we built**:
  - **Clear Notifications Button & Endpoint (`shares.py`, `client.js`, `AppShell.jsx`, `test_share_links.py`)**: Added `DELETE /api/notifications` (`clear_notifications`) in [shares.py](backend/app/routes/shares.py) to delete all notifications owned by the current user, `api.clearNotifications` in [client.js](frontend/src/api/client.js), a `Clear all` action button in the profile menu's Notifications header in [AppShell.jsx](frontend/src/components/AppShell.jsx) (with local dismissal + mark-read fallback if the backend endpoint isn't rolled out yet), and `DELETE /api/notifications` test coverage in `test_email_check_profile_notifications_and_save_to_vault` inside [test_share_links.py](backend/tests/test_share_links.py).

### Prompt 79
> *"add lan adding feature. like there is like a device which can share any file with the help of the device connected to same network. add this feature navigation to the profile."*

- **What we built**:
  1. **Same-Network LAN Device Discovery & Signaling Backend (`models.py`, `lan.py`, `db_migrate.py`, `__init__.py`, `test_lan.py`)**: Added `LanPeer`, `LanLink`, and `LanSignal` models in [models.py](backend/app/models.py) plus `lan_bp` (`/api/lan/peers/heartbeat`, `/api/lan/peers/<id>/offline`, `/api/lan/pair`, `/api/lan/signals`) in [lan.py](backend/app/routes/lan.py). Devices sharing the same hashed network prefix (`/24` private IPv4, `/64` IPv6, exact router NAT IPv4, or `loopback`) discover each other automatically without exposing raw IP addresses, with optional 6-character Pair Code linking across dual-stack subnets and isolated signaling checks tested in [test_lan.py](backend/tests/test_lan.py).
  2. **Peer-to-Peer WebRTC LAN Share UI & Profile Navigation (`LanSharePage.jsx`, `AppShell.jsx`, `App.jsx`, `client.js`, `app.css`)**: Added **LAN Device Share** (`/lan`) directly in the profile overlay navigation inside [AppShell.jsx](frontend/src/components/AppShell.jsx). Built [LanSharePage.jsx](frontend/src/pages/LanSharePage.jsx) supporting device naming, visibility toggle, 6-character pair code linking, sending any local file or locally decrypted Vault file directly over WebRTC `RTCDataChannel` (`64 KB` chunks with live progress bar), accept/decline prompts, and optional E2EE re-encryption & save directly into the receiver's Vault.

### Prompt 80
> *"do a thing create an interface like something is scanning in the background and all devices which are online in app also in same network popups.."*

- **What we built**:
  1. **Animated Background Radar Scanner & Pop-in Device Nodes (`LanSharePage.jsx`, `app.css`)**: Added `.lan-radar-stage` with concentric pulsing sonar rings, a rotating conic-gradient radar sweep, a centered **This Device** hub, and spring-animated online peer popups (`.lan-radar-node` with quick **Any File** / **Vault** send popover on click) plus arrival notices when new same-network devices come online.
  2. **App-Wide Online Device Presence & Floating Incoming Transfer Popup (`lanDevice.js`, `AppShell.jsx`)**: Extracted shared device/session presence helpers into [lanDevice.js](frontend/src/utils/lanDevice.js) and wired background LAN heartbeat + incoming signal polling into [AppShell.jsx](frontend/src/components/AppShell.jsx) across all authenticated routes (`/vault`, `/shared`, `/audit`), so every logged-in device on the same network stays discoverable automatically, displays a live `online` badge inside Profile -> **LAN Device Share**, and pops up a floating `.lan-floating-popup` banner when another LAN device offers a file.

### Prompt 81
> *"only keep the scanner remove the down lan devices available section and make that devices near to the radar they are overlaying other texts."*

- **What we built**:
  - **Scanner-Only Device UI & Non-Overlapping Radar Orbit (`LanSharePage.jsx`, `app.css`)**: Removed the redundant **Online Devices Ready on Same Network** card grid below the radar so devices appear solely on the live scanner interface. Wrapped the radar rings, self hub, and peer popup nodes inside a dedicated centered `.lan-radar-orbit` (`max-width: 560px; height: 410px`), moved `.lan-radar-status-pill` above the orbit so it never collides with top nodes, constrained center device/email label widths, and placed peer slots tightly along the outer radar rings without overlapping center or status text.

### Prompt 82
> *"for a device, i got this 'Direct LAN P2P connection failed. Check Wi-Fi firewall / AP isolation.' for some devices this is working for some not is this device problem or ours.. if device problem we need enable a setting then ask their permision to allow that firewall downing"*

- **What we built**:
  1. **Ephemeral End-to-End Encrypted Relay Backend (`models.py`, `lan.py`, `db_migrate.py`, `test_lan.py`)**: Added `LanRelayChunk` and `/api/lan/relay/chunks` (`POST`/`GET`) storing AES-256-GCM encrypted binary chunks (`<= 2 MB`/chunk, auto-purged on consume and after 5 minutes) gated strictly to active same-network/paired peers, with `test_lan_encrypted_relay_chunk_upload_consume_and_isolation` in [test_lan.py](backend/tests/test_lan.py).
  2. **Firewall-Safe Relay Permission Setting & Prompt (`lanDevice.js`, `LanSharePage.jsx`, `AppShell.jsx`, `client.js`)**: Added multi-STUN ICE config (`stun.l.google.com` + `stun.cloudflare.com`), a 9-second P2P handshake timeout, and an explicit permission banner + **Allow Firewall-Safe Encrypted Relay fallback** device setting when direct LAN UDP is blocked by a device firewall or Wi-Fi AP isolation, using per-transfer ephemeral ECDH P-256 keys (`AES-256-GCM`) to complete the transfer securely over HTTPS without requiring OS firewall changes.

### Prompt 83
> *"remove this lan radar feature in the web totally.."*

- **What we built**:
  - **Complete LAN Feature Removal**: Deleted [lan.py](backend/app/routes/lan.py), [test_lan.py](backend/tests/test_lan.py), [LanSharePage.jsx](frontend/src/pages/LanSharePage.jsx), and [lanDevice.js](frontend/src/utils/lanDevice.js), and reverted all LAN models (`LanPeer`, `LanLink`, `LanSignal`, `LanRelayChunk`), blueprint registration, database migration entries, `/lan` routing, API helpers, profile navigation link, background presence/popup hooks, and `.lan-*` styles across [__init__.py](backend/app/__init__.py), [models.py](backend/app/models.py), [db_migrate.py](backend/app/db_migrate.py), [App.jsx](frontend/src/App.jsx), [client.js](frontend/src/api/client.js), [AppShell.jsx](frontend/src/components/AppShell.jsx), and [app.css](frontend/src/styles/app.css).

### Prompt 84
> *"give user chance to see his/her profile when clicked and before they insert the editing on the profile photo should be provided, something like cropping."*

- **What we built**:
  1. **Interactive Profile Photo Crop & Edit Modal (`AvatarCropModal.jsx`, `app.css`)**: Built [AvatarCropModal.jsx](frontend/src/components/AvatarCropModal.jsx) with a live circular crop preview (`.avatar-crop-stage`), drag-to-pan pointer controls, zoom slider and mouse-wheel zoom (`1.0x–3.0x`), `90°` rotation, reset framing, and HTML5 Canvas `512×512` export (`PNG` with `JPEG` fallback if > 4.5 MB) before uploading to `/api/auth/avatar`.
  2. **Profile View Modal & Pre-Upload Editing Flow (`AppShell.jsx`)**: Updated [AppShell.jsx](frontend/src/components/AppShell.jsx) so clicking the avatar/name header inside the profile dropdown or the **View Profile** button opens a full **Your Profile** card displaying a large framed profile photo, account metadata (name, email, role, E2EE status, join date), **Upload New Photo**, **Crop & Edit Photo** (allowing re-cropping the existing photo too), and **Remove**, with every newly selected image opening the crop editor before saving.

### Prompt 85
> *"add a scroll feature to the options when i click on profile."*

- **What we built**:
  - **Scrollable Profile Menu Overlay (`app.css`)**: Updated `.profile-overlay` in [app.css](frontend/src/styles/app.css) with `max-height: calc(100vh - 84px)`, `overflow-y: auto`, `overscroll-behavior: contain`, responsive width `min(320px, calc(100vw - 24px))`, and thin scrollbar styling so all profile options, notifications, and account actions scroll cleanly within any viewport height.

### Prompt 86
> *"there is no need the full file name there when i view it. if file name is very high just give dots there. after a certain length."*

- **What we built**:
  - **Truncated File Names in Document Viewer (`DocumentViewerModal.jsx`, `app.css`)**: Added `truncateDisplayName` in [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx) (and `.viewer-title-truncate` / `.viewer-filename-truncate` single-line ellipsis styling in [app.css](frontend/src/styles/app.css)) so long document titles (> 38 chars), filenames (> 34 chars), audio preview labels (> 36 chars), and zoomed lightbox titles shorten cleanly with `...` while keeping the full name available on hover via `title`.

### Prompt 87
> *"do this to the files in the vault too.. not only vault everywhere. also keep an option of properites will tell details about the file. including the date of upload, file type, file full name, space it takes, extension it has and many other. keep this audit details seperate with this don't mix."*

- **What we built**:
  1. **Universal Filename Truncation (`formatters.js`, `VaultPage.jsx`, `SharedPage.jsx`, `ShareLinkPage.jsx`, `AuditPage.jsx`, `DocAuditModal.jsx`, `ShareModal.jsx`, `app.css`)**: Extracted shared `truncateDisplayName`, `formatBytes`, `getFileExtension`, and `describeFileType` helpers into [formatters.js](frontend/src/utils/formatters.js) and applied `...` truncation plus `title` hover tooltips across Vault list/grid/sidebar/trash/shortcut/clipboard/move-modal rows, Shared With Me, Shared Links, Audit Trail, Share Modal, and Document Viewer.
  2. **Dedicated File Properties Modal (`FilePropertiesModal.jsx`)**: Built [FilePropertiesModal.jsx](frontend/src/components/FilePropertiesModal.jsx) completely separate from [DocAuditModal.jsx](file:///d:/projects/TrustVault/frontend/src/components/DocAuditModal.jsx), displaying display title, full file name, file extension, friendly file type + MIME type, space used (`bytes` + formatted size), folder/location, upload date, last updated date, owner, access status, encryption mode, active/trash status, SHA-256 checksum, and document ID. Added **Properties** actions to the Vault file context menu, Vault Trash/Shortcut rows, Document Viewer header, Shared With Me cards, and Share Link page.

### Prompt 88
> *"make it suitable for the mobile version too.. also the unsplash images in the begining gone check about them too.."*

- **What we built**:
  1. **Restored Unsplash Landing Page Images (`vercel.json`, `__init__.py`)**: Added `https://images.unsplash.com` to the `img-src` Content Security Policy directive in [vercel.json](frontend/vercel.json) and [__init__.py](backend/app/__init__.py) so the landing page hero and feature photos load cleanly without CSP blocks.
  2. **Mobile-Responsive Layout & Touch Gestures (`VaultPage.jsx`, `app.css`)**: Added a coarse-pointer double-tap handler (`handleTouchAwareSelect`) and `touch-action: manipulation` so single-tap highlights and double-tap opens work reliably on mobile touchscreens; added three-dot kebab buttons to Vault Grid View folder and file cards; prevented `.doc-grid` horizontal overflow (`minmax(min(280px, 100%), 1fr)`); added horizontal table scroll and compact `<= 680px` mobile rules for `.drive-topbar`, `.drive-sidebar`, `.drive-vault-pane`, `.drive-table`, modals, and viewer lightbox bars.

### Prompt 89
> *"in home page of mobile version we can hide all mosaic-band section."*

- **What we built**:
  - **Hide Landing Mosaic Section on Mobile (`app.css`)**: Added `.mosaic-band { display: none; }` inside `@media (max-width: 760px)` in [app.css](frontend/src/styles/app.css) so the 4-panel mosaic band on [LandingPage.jsx](frontend/src/pages/LandingPage.jsx) stays hidden on mobile viewports while preserving it on desktop.

### Prompt 90
> *"reduce the size of the footer"*

- **What we built**:
  - **Compact Landing Footer (`landing.css`)**: Reduced `.landing-footer` padding (`36px 24px 20px` desktop, `28px 18px 16px` mobile), `.footer-grid` gap and bottom padding, `.footer-col-title` margin, `.footer-links` spacing/font-size, and switched the mobile `<= 960px` `.footer-grid` layout to a compact 2-column grid instead of 5 stacked rows.


### Prompt 91
> *"ok listen codex what prompt i have given here you have to update it to the PROMPTS.md already 90 prompts are inserted you have to start from 91. and directly push everything to git."*

- **What we built**:
  - **Further Compact Landing Footer (`landing.css`)**: Reduced the landing footer's vertical footprint further by tightening desktop and mobile outer padding, the footer grid's column gap and bottom padding, and the bottom row's top padding.

### Prompt 92
> *"back before i have uploaded a profile picture to my profile and now it's gone check out whats happened and add prompts to part 1 not part 2."*

- **What we built**:
  - **Profile Picture Loss Investigation (`storage_service.py`, `render.yaml`)**: Traced the avatar upload/read flow. The backend falls back to local `uploads/avatars` storage when Supabase Storage credentials are missing or unrecognized; on Render, files in the default filesystem are lost on redeploys and restarts. The database may retain the avatar filename after the image file disappears. Live deployment configuration and logs are not available in this workspace, so the precise triggering event could not be verified.

### Prompt 93
> *"change the vault interface responsive for mobile. keep a button onclick it should show the left navigation bar. also the files it is not that good showing like that change it suitable"*

- **What we built**:
  - **Mobile Vault Navigation and File Cards (`AppShell.jsx`, `VaultPage.jsx`, `app.css`)**: Added a mobile menu button that opens the Vault navigation as a dismissible side drawer; use a compact one-column file-card view by default on phones, with tighter spacing and touch-friendly controls.

### Prompt 94
> *"i dont need that my vault bottom of the existing files and when i activate navigation bar it show overlay the top navigation bar. but now the top one is overalaying the side one."*

- **What we built**:
  - **Fix Mobile Navigation Drawer Layering (`AppShell.jsx`, `app.css`)**: Raised the open drawer above the top bar and backdrop, and added a close control inside the drawer. Removed the bottom breadcrumb path bar beneath the Vault files.

### Prompt 95
> *"i can't open close the files in the mobile view check it once"*

- **What we built**:
  - **Fix Mobile File Open and Close Controls (`VaultPage.jsx`, `DocumentViewerModal.jsx`, `app.css`)**: Changed touch file and folder activation to open on a single tap; made the viewer toolbar wrap on narrow screens and enlarged and labeled its close button.

### Prompt 96
> *"may be we can still decrease the size fo the title more in mobile version and fit those all buttons in the menu button i mean the buttons like download, and close tab. also we have option to close tab when the user touch on the screen other than the tab. that fit screen option is not that suitable we can just click on that image to get zoomed and again zoomed out when i touch screen other than the photo."*

- **What we built**:
  - **Compact Mobile Viewer and Tap-to-Zoom Images (`DocumentViewerModal.jsx`, `app.css`)**: Reduced the mobile title size and moved viewer actions into a menu. Images open zoom when tapped, toggle scale when tapped again, and close the zoom overlay when the surrounding area is tapped; removed the separate Fit Screen action for images.

### Prompt 97
> *"i still had this issue when i touched the screen other than the overlay tab of the file it should dissapear. but its not happening. If i make image fit in screen there is no other way to get out of that view in the mobile so i asked this feature i user touched the screen other than the overlay tab or image it should get out of that overlay"*

- **What we built**:
  - **Dismiss Zoom When Tapping Outside the Actual Photo (`DocumentViewerModal.jsx`)**: Accounted for letterboxing inside full-screen image elements and now compare touch coordinates with the photo's visible bounds. Tapping the photo toggles zoom; tapping anywhere outside the photo closes the overlay.

### Prompt 98
> *"in mobile view make that top navigation bar go behind the overlay tab and blurred as other."*

- **What we built**:
  - **Layer Mobile Top Bar Behind Viewer Overlay (`app.css`)**: Removed the top bar's elevated stacking order on mobile so document viewer backdrops cover and blur it; the higher drawer layers still keep mobile navigation accessible.

### Prompt 99
> *"remove footer close named button in the every overlay displayed when i click on them and add all the buttons to the menu button at the top right. do the overlay same as the image overlay in mobile. also in pc version remove all the bottom close buttons."*

- **What we built**:
  - **Unified Overlay Action Menus (`ModalActionMenu.jsx`, modal components, `app.css`)**: Moved modal-level and form actions into top-right menus, removed footer controls, and made mobile overlays fill the screen like the image viewer.

### Prompt 100
> *"remove close buttons from those menus and add a cross button beside those menu buttons"*

- **What we built**:
  - **Separate Overlay Close Controls (`ModalActionMenu.jsx`, modal components)**: Removed Close and Cancel menu items and added a dedicated × control beside each top-right actions menu; close-only overlays now show the × control without an empty menu.

### Prompt 101
> *"show active sessions overlay as like the shared with me overlay and we dont need a menu for change password only needed change password button bottom of three password boxes and cross button which is already done!!"*

- **What we built**:
  - **Shared-Style Sessions and Simple Password Form (`AppShell.jsx`, `app.css`)**: Restyled active sessions as a wide, card-based overlay matching Shared With Me. Removed the Change Password action menu and put its submit button below the three password fields, keeping only the × close control in the header.

### Prompt 102
> *"remove menu button in the active sessions overlay and add signout other devices at the bottom as like change passoword"*

- **What we built**:
  - **Bottom Action for Active Sessions (`AppShell.jsx`, `app.css`)**: Removed the Active Sessions menu and placed “Sign out other devices” in a persistent bottom action row, keeping the header × control.


### Prompt 103
> *"from my profile remove menu button and add first three options at the bottom and remove last two."*

- **What we built**:
  - **Profile Actions Footer (`AppShell.jsx`, `app.css`)**: Removed the Profile menu, moved Upload Photo, Crop & Edit Photo, and Remove Photo into a bottom action row, and removed Sessions and Password from the profile dialog.

### Prompt 104
> *"remove menu button from the edit and crop overlay and add those at bottom just the cross enough"*

- **What we built**:
  - **Crop Overlay Footer Actions (`AvatarCropModal.jsx`, `app.css`)**: Removed the action menu from the Edit & Crop overlay, kept the ? close control, and moved zoom, rotate, reset, and save actions to a bottom row.

### Prompt 105
> *"remove menu in the share and link access and keep the buttons in the previous positions."*

- **What we built**:
  - **Restore Direct Buttons in Share Modal (`ShareModal.jsx`)**: Removed `<ModalActionMenu>` from the **Share & Link Access** and **Share History** dialogs in [ShareModal.jsx](frontend/src/components/ShareModal.jsx), restoring the `×` header close buttons, inline **Create Link** button, inline **Send Share** button, bottom **Link & Share History** buttons, and inline history tab switcher in their original positions.

### Prompt 106
> *"ReferenceError: propertiesOpen is not defined ... files are not sharing i got this in console."*

- **What we built**:
  - **Fix Stray `propertiesOpen` Render in `ProtectedViewOnlyShell` (`DocumentViewerModal.jsx`)**: Removed the duplicate `{propertiesOpen && <FilePropertiesModal ... />}` block that had been placed inside `ProtectedViewOnlyShell` (where `propertiesOpen` is out of scope) while keeping the valid `FilePropertiesModal` render inside `DocumentViewerModal`.


### Prompt 105
> *"in mobile version, the cross is going down. make it stick to the top right corner."*

- **What we built**:
  - **Crop Overlay Mobile Header (AvatarCropModal.jsx, app.css)**: Kept the crop dialog header on one row on mobile and aligned its ? close control to the top right so it does not wrap below the title.


### Prompt 106
> *"its doesn't changed, the cross mark is the not pinned do a thing hide title to show the cross pin right there"*

- **What we built**:
  - **Crop Close Button Placement on Mobile (app.css)**: Hid the Edit & Crop title on mobile and absolutely positioned the ? control at the top right of the overlay header.

### Prompt 107
> *"use this menu option to the shared files overlay in the mobile. In pc keep this outside of the menu and remove menu."*

- **What we built**:
  - **Responsive Viewer Actions (`DocumentViewerModal.jsx`, `app.css`)**: Updated the file viewer overlay header in [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx) and [app.css](frontend/src/styles/app.css) so desktop (`> 760px`) renders **Download**, **Fit Screen**, **Properties**, and `×` close directly inline in the header with no action menu, while mobile (`<= 760px`) collapses those actions inside `<ModalActionMenu>`.

### Prompt 108
> *"ReferenceError: X is not defined ... check this"*

- **What we built**:
  - **Restore Missing `X` Icon Import (`DocumentViewerModal.jsx`)**: Re-added `X` to the `lucide-react` import in [DocumentViewerModal.jsx](frontend/src/components/DocumentViewerModal.jsx) so the desktop header close button renders without throwing `ReferenceError: X is not defined`.

### Prompt 109
> *"class alert alert-sucess or failure text going out of the box in mobile view check this out"*

- **What we built**:
  - **Alert Text Wrapping on Mobile (`app.css`)**: Added `flex-wrap: wrap`, `max-width: 100%`, `min-width: 0`, `overflow-wrap: anywhere`, and `word-break: break-word` to `.alert` and `.alert > *` in [app.css](frontend/src/styles/app.css) so long success, error, and info messages wrap cleanly inside the alert box on narrow mobile screens.

### Prompt 110
> *"remove all the unneccessary and useless files and lines of code in the entire project."*

- **What we built**:
  - **Unused Imports Cleanup (`App.jsx`, `VaultPage.jsx`)**: Removed unused `extractShareSecretFromHash` from [App.jsx](frontend/src/App.jsx) and unused `HardDrive` icon import from [VaultPage.jsx](frontend/src/pages/VaultPage.jsx) after verifying no unused files or Python imports remained.
  - **Dead CSS Removal (`landing.css`, `app.css`)**: Removed replaced `.folders-stage` / `.folder-card*` / `.folder-tab` / `.folder-paper*` / `.folder-glass-front` blocks from [landing.css](frontend/src/styles/landing.css) (`-120` lines) and legacy `.drive-selection-bar` / `.drive-bottom-*` / `.stats-grid` / `.upload-panel*` / `.viewer-fit-media--active` / `.viewer-pdf-wrap--fit` / `.viewer-frame` / `.app-main` / `.session-expiry` / `.profile-view-photo-actions` / unused `.fm-*` table & layout rules from [app.css](frontend/src/styles/app.css) (`-418` net lines), while preserving all active tree, grid, context-menu, and dynamic CSS classes.

### Prompt 111
> *"when i try to upload a file, there is a menu shows the option upload and encrupt in menu keep that out and place it bottom at that overlay page"*

- **What we built**:
  - **Direct Upload Button at Modal Bottom (`VaultPage.jsx`)**: Replaced the header `<ModalActionMenu>` in the Upload File modal in [VaultPage.jsx](frontend/src/pages/VaultPage.jsx) with a direct close (`×`) button and placed the **Upload & Encrypt** submit button outside the menu at the bottom of the upload overlay using `.modal-form-actions`.

### Prompt 112
> *"add all the threads we indentified related to file encryption and decryption in the threats.md"*

- **What we built**:
  - **File Encryption & Decryption Threat Matrix (`THREATS.md`)**: Added threats **T8–T12** in [THREATS.md](THREATS.md) covering ciphertext-only storage at rest (**T8**), ECDH P-256 / PBKDF2-SHA-256 key wrapping and non-extractable key protection (**T9**), DEK isolation and URL-fragment share secrets (**T10**), AES-256-GCM + SHA-256 integrity verification (**T11**), and post-decryption MIME neutralization against stored XSS (**T12**).

### Prompt 113
> *"Loading media from 'blob:...' violates the following Content Security Policy directive: \"default-src 'self'\". Note that 'media-src' was not explicitly set... when i tried to open audio i got this"*

- **What we built**:
  - **Allow Decrypted Media Blobs in CSP (`vercel.json`, `frontend/vercel.json`, `__init__.py`)**: Added `media-src 'self' blob:;` to the Content Security Policy headers in [vercel.json](vercel.json), [frontend/vercel.json](frontend/vercel.json), and [__init__.py](backend/app/__init__.py) so `<audio>` and `<video>` previews can load decrypted `blob:` URLs.

---

## Part 2 — Backend Security & Database Mistakes Caught During Build

### Entry 1 — Relative Import Error in `audit_service.py`
- **What happened**: `backend/app/services/audit_service.py` initially used `from .extensions import db` instead of `from ..extensions import db`.
- **How it was caught**: `python -m pytest -v` failed at collection with `ModuleNotFoundError: No module named 'app.services.extensions'`.
- **Fix**: Updated to `from ..extensions` and `from ..models`, and re-ran `pytest`.

### Entry 2 — Share Token Reuse After Revocation and Re-Share (G2)
- **Initial AI trap**: Using a single `UNIQUE(document_id, shared_with_user_id)` row and clearing `revoked_at` on re-share would resurrect a previously revoked `share_token`.
- **Fix**: Used a partial unique index (`uq_active_document_share ON document_shares(document_id, shared_with_user_id) WHERE revoked_at IS NULL`) in PostgreSQL and SQLite so re-sharing creates a brand-new row and `share_token`, keeping old revoked tokens permanently invalid (`403`). Verified in `test_g2_immediate_revocation_across_ids_and_share_tokens`.

### Entry 3 — Cross-Database Timestamp Consistency in Hash-Chain Verification (G5)
- **What happened**: PostgreSQL `TIMESTAMPTZ` returns timezone-aware `datetime` values while SQLite returns naive `datetime` values, causing `entry_hash` recomputation mismatches.
- **Fix**: Normalized all timestamps with `format_utc_iso()` (`%Y-%m-%dT%H:%M:%S.%fZ`) in `backend/app/services/audit_service.py`. Verified in `test_g5_audit_trail_completeness_scoping_and_tamper_evidence`.

### Entry 4 — Preserving Audit History After Document Deletion (G5)
- **Initial trap**: Putting `ON DELETE CASCADE` on `audit_logs.document_id` would erase historical proof when a document is deleted.
- **Fix**: Stored `document_id`, `document_title`, and `document_owner_id` as non-cascading indexed snapshot columns on `audit_logs`. Verified in `test_g4_owners_only_can_share_revoke_or_delete`.

### Entry 5 — Cross-Origin `HttpOnly` Cookie Blocking in Deployment
- **Problem**: Separate frontend/backend domains trigger third-party cookie blocking for `SameSite=Lax` `HttpOnly` session cookies.
- **Fix**: Added `SERVE_FRONTEND=true` in `backend/app/__init__.py` plus `render.yaml`, `frontend/nginx.conf`, and `frontend/vercel.json` proxy configs so production serves under a single origin.

### Entry 6 — Stored XSS via Inline Preview of `.html` / `.svg` Uploads
- **Problem**: Serving `.html` or `.svg` uploads inline with their original MIME type executes embedded scripts in the app origin.
- **Fix**: Added `is_safe_inline_mime()` in `backend/app/services/storage_service.py` to downgrade HTML/XHTML/SVG previews to `text/plain; charset=utf-8` with `Content-Security-Policy: default-src 'none'; sandbox`. Verified in `test_g1_stored_xss_neutralized_on_inline_view`.
