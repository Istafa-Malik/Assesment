# Paperwork

A small full-stack collaborative document editor.
**React (Vite) + TipTap** on the front end, **Node + Express** on the back end, JSON-file persistence.

## Features

| Requirement | What's built |
|---|---|
| Documents | Create, rename (click the title), edit, autosave (800 ms debounce), reopen from the library |
| Rich text | Bold, italic, underline, H1–H3, normal text, bulleted and numbered lists |
| File upload | **Import a file as a new document.** Supported: `.txt`, `.md`, `.docx` (max 5 MB). Shown in the UI and enforced by the server |
| Sharing | Owner shares by email as **Can view** or **Can edit**, changes the level, or removes access. Library shows *Owned by you* vs *Shared by …* badges, with filter tabs |
| Persistence | All documents and shares are stored in `server/data/db.json` and survive refreshes and restarts. On Render's free plan the file is wiped on restart or spin-down (see Deploy) |
| Quality | Server-side validation, HTML sanitisation, consistent error responses, automated API tests |

## Run locally

Requires Node 18+ (tested on Node 22).

```bash
npm run install:all      # installs server + client dependencies

# Option A: development (hot reload), two terminals
npm run dev:server       # API on http://localhost:4000
npm run dev:client       # UI on  http://localhost:5173 (proxies /api to :4000)

# Option B: single process (the server also serves client/dist if it has been built)
npm run build
npm start                # http://localhost:4000
```

### Demo accounts (mocked auth)

Sign in by picking a seeded user: `alice@example.com`, `bob@example.com`, `carol@example.com`.
There are no passwords. To see sharing, sign in as Alice in one window and Bob in a private window.

1. As Alice, create a document and click **Share**, enter `bob@example.com`, choose *Can view*.
2. As Bob, the document appears with a *Shared by Alice Johnson · viewer* badge and is read-only.
3. As Alice, change Bob to *Can edit*. Bob can now edit, but still can't share or delete.

## Tests

```bash
npm test
```

Eight API tests cover: auth required, create/rename/edit and persistence across a store reload, HTML sanitisation, validation, the full sharing lifecycle (private by default, viewer vs editor, revoke), upload import and rejection of bad types, owner-only delete, and the health check and CORS preflight.

## Deploy: Vercel (frontend) + Render (backend), both free

The frontend and API are deployed separately. Push this folder to a GitHub repo first.
Deploy the **backend first**, because the frontend needs its URL.

### 1. Backend on Render

1. In Render, choose **New → Web Service** and connect the repo. (Or **New → Blueprint** to use `render.yaml`.)
2. Settings: **Root Directory** `server`, **Build Command** `npm install`, **Start Command** `npm start`, **Instance Type** Free.
3. Under **Advanced**, set the health check path to `/health`.
4. Deploy, then copy the service URL, e.g. `https://paperwork-api.onrender.com`.
5. After step 2 below, come back and add the environment variable `CORS_ORIGIN` = your Vercel URL (e.g. `https://paperwork.vercel.app`, no trailing slash). Multiple origins can be comma-separated. Render redeploys automatically.

### 2. Frontend on Vercel

1. In Vercel, choose **Add New → Project** and import the same repo.
2. Set **Root Directory** to `client`. Vercel detects Vite (`vercel.json` pins the build settings).
3. Add the environment variable `VITE_API_URL` = your Render URL (no trailing slash).
4. Deploy. Open the Vercel URL and sign in with a demo account.

`VITE_API_URL` is baked in at build time, so if you change it, redeploy the frontend.

### Free-tier caveats (important for reviewers)

- **Data is not durable on Render's free plan.** The service has no persistent disk, so `db.json` is reset whenever the service restarts, redeploys, or spins down after ~15 minutes of inactivity. The seeded users come back; documents do not. Persistence itself works (refresh, reopen, share) while the service stays up. For durable data, use a paid Render disk (set `DATA_FILE` to a path on it) or swap `store.js` for a hosted database such as Supabase or Neon. The store is a small module with a narrow interface, so this is a contained change.
- **Cold starts.** After idling, the first request can take up to a minute. The login screen shows a message while the server wakes. Before a demo, open `https://<your-api>.onrender.com/health` to warm it up.

Environment variables: backend `PORT` (set by Render), `DATA_FILE` (default `server/data/db.json`), `CORS_ORIGIN` (default: any origin). Frontend `VITE_API_URL`.

## API summary

All `/api` routes except `/api/users` and `/api/config` need an `x-user-id` header.

```
GET    /api/documents                     list owned + shared documents (with role)
POST   /api/documents                     create
POST   /api/documents/import              multipart upload (field "file")
GET    /api/documents/:id                 open (shares included for the owner)
PATCH  /api/documents/:id                 { title?, content? }  owner/editor
DELETE /api/documents/:id                 owner
POST   /api/documents/:id/share           { email, role: viewer|editor }  owner
DELETE /api/documents/:id/share/:userId   owner
```

## Architecture note

**What I prioritised.** The brief is broad, so I optimised for a coherent end-to-end flow over depth in any single area: one document model that edit, import and share all use, and a server that is the single authority on permissions.

- **TipTap (ProseMirror) for editing.** Rolling my own `contenteditable` is a well-known time sink. TipTap gives reliable formatting and lists, and its HTML output keeps stored content simple and portable.
- **Store HTML, sanitise on the server.** Every write and every import goes through an allow-list sanitiser (`sanitize-html`), so a malicious client or a crafted `.docx` can't persist scripts. Permission checks live only on the server.
- **Sharing model.** A document has one `ownerId` and a `shares` list of `{ userId, role }`. A single `roleFor(doc, user)` function drives every route: viewers get read-only access, editors can edit, only owners can share or delete. Documents a user can't access return 404 rather than 403, so ids can't be probed.
- **Upload is "import as new document".** It's the most product-relevant behaviour and reuses the editing path. `.md` is converted with `marked`, `.docx` with `mammoth`, `.txt` is escaped into paragraphs.
- **JSON-file persistence.** No native modules or database to provision, so setup and deploy stay simple. Writes are atomic (temp file + rename). Trade-off: single process only.
- **Mocked auth.** Seeded users and an `x-user-id` header demonstrate ownership and sharing without building auth. It is **not secure**: anyone can claim any id.
- **Split deployment.** The API sends CORS headers (restricted via `CORS_ORIGIN`) and authenticates with a header rather than cookies, so there are no cross-site cookie problems. The client uses hash routing (`#/doc/<id>`), so Vercel needs no rewrite rules.
- **Autosave** with a status indicator, error surfacing and a warning if you leave with unsaved changes.

**Known limitations / next steps.** Real authentication (sessions or OAuth); a database (SQLite/Postgres) for concurrent writers; last-write-wins on concurrent edits, so a CRDT (Yjs, which TipTap supports) would give real-time collaboration; `.docx` import keeps basic structure only (images and tables are dropped); no component/E2E tests on the front end yet.
