# Plugged

Plugged draws Belgian electrical installation schemas after the AREI (Book 1):
eendraadschema, situatieschema, bedradingsschema, custom symbols, rule checks and vector PDF export.

It runs as a Node.js server (`server/`: ESM, Hono, `node:sqlite`, `@modelcontextprotocol/server`)
serving a React 19 + Vite frontend (`frontend/`).

## Requirements

- **Node.js 26 or newer** (uses built-in `node:sqlite` and native ESM).
- **Docker** (optional, for container deployment).

## Quick start

Develop (run the server and Vite side by side):

```bash
cd server && npm ci && PLUGGED_ADMIN_EMAIL=you@example.be npm run dev
cd frontend && npm ci && npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` to `http://localhost:8080`.
Set `PORT` on the server and `DEV_PORT` / `BACKEND_PORT` in the shell or `frontend/.env.local` to change ports.

Production without Docker (`npm run build` writes into `server/web`):

```bash
cd frontend && npm ci && npm run build
cd ../server && npm ci --omit=dev && PLUGGED_ADMIN_EMAIL=you@example.be npm start
```

Docker:

```bash
PLUGGED_ADMIN_EMAIL=you@example.be docker compose up --build
```

Open `http://localhost:8080`. Set `PLUGGED_PORT` in the shell or in `.env` next to `docker-compose.yml`
to change the host port (default `8080`). On first start, read the setup key from `docker compose logs plugged`.

## Settings

All server settings are environment variables parsed in `server/src/settings.js`.
Durations take `ms`, `s`, `m`, `h`, `d`; sizes take `B`, `KB`, `MB`, `GB`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8080` | Port the server listens on. |
| `PLUGGED_HOST` | `0.0.0.0` | Network address to bind to. |
| `PLUGGED_DATABASE` | `./data/plugged.db` | SQLite file (`/data/plugged.db` in Docker; `:memory:` in tests). |
| `PLUGGED_WEB` | `server/web` | Folder with the built frontend files. |
| `PLUGGED_PAYPAL_URL` | `https://www.paypal.com/donate/?hosted_button_id=RB652LRR3M83U` | PayPal link on the Info page; empty disables it. |
| `PLUGGED_ADMIN_EMAIL` | *(empty, required)* | Primary administrator email and Info contact address. |
| `PLUGGED_SETUP_KEY` | *(empty)* | Fixed first-start key; empty logs a random key until setup is done. |
| `PLUGGED_SESSION_TIMEOUT` | `8h` | Idle session lifetime. |
| `PLUGGED_SECURE_COOKIES` | `false` | `true` always sets `Secure` on session and CSRF cookies. |
| `PLUGGED_FORWARD_HEADERS` | `none` | `native` behind a reverse proxy: trust its `X-Forwarded-*` headers. |
| `PLUGGED_CSP` | Strict self-only policy | `Content-Security-Policy` header (`DEFAULT_CSP` in `settings.js`); empty omits it. |
| `PLUGGED_MAX_FAILED_LOGINS` | `5` | Consecutive wrong passwords before account lockout. |
| `PLUGGED_LOCKOUT` | `15m` | Account lockout duration. |
| `PLUGGED_IP_MAX_ATTEMPTS` | `30` | Max failed logins, setups and registrations per IP per window (then 429). |
| `PLUGGED_IP_WINDOW` | `15m` | Window for `PLUGGED_IP_MAX_ATTEMPTS`. |
| `PLUGGED_MAX_REQUEST_SIZE` | `5MB` | Max API request body size (larger gets 413). |
| `PLUGGED_MAX_PROJECTS_PER_USER` | `500` | Max owned projects per user, trash included (`0` = unlimited). |
| `PLUGGED_PROJECT_HISTORY` | `50` | Saved versions kept per project (`0` = off). |
| `PLUGGED_TRASH_DAYS` | `30` | Days deleted projects stay in trash before purge (`0` = never). |
| `PLUGGED_PRESENCE_TIMEOUT` | `90s` | Time without heartbeat before an editor leaves presence. |
| `PLUGGED_PUBLIC_URL` | *(empty)* | Public base URL for OAuth and MCP (empty derives from request). |
| `PLUGGED_CLIENT_DOCUMENTS` | `true` if `PLUGGED_PUBLIC_URL` starts with `https:`, else `false` | Allow OAuth Client ID Metadata Documents (public HTTPS only). |
| `PLUGGED_LOG_LEVEL` | `INFO` | Log threshold: `DEBUG`, `INFO`, `WARN`, `ERROR` or `OFF`. |

Frontend dev reads `DEV_PORT` (`5173`) and `BACKEND_PORT` (`8080`) from the environment or `frontend/.env.local`.
`docker-compose.yml` reads `PLUGGED_PORT` (`8080`).

## Data and backups

Plugged stores all data in one SQLite file (`node:sqlite`): accounts, sessions, groups, projects
(JSON, history, trash), symbols, price lists, clients, invoices, signing requests, and AI clients/tokens.
Migrations run automatically on start (`user_version`).

- Default path: `./data/plugged.db` locally, `/data/plugged.db` on the `plugged-data` volume in Docker
  (override with `PLUGGED_DATABASE`).
- SQLite uses WAL mode (`journal_mode = wal`, `synchronous = full`), keeping recent writes in `plugged.db-wal`
  and `plugged.db-shm` beside `plugged.db`.
- **Safe backup**: stop the container (`docker compose stop plugged`) or server first, then copy the whole
  `/data` folder (including the `-wal` file). Copying only `plugged.db` while running can miss recent writes
  or produce a broken copy.
- Projects also export/import as JSON or `.eds`; users can export all own data under *Account → Mijn account*.

## Reverse proxy

Run Plugged behind an HTTPS reverse proxy (nginx, Traefik, Caddy) on a local or private network address.
HTTPS is required for PWA installation and hosted AI assistants.

Set `PLUGGED_FORWARD_HEADERS=native` there. The server then trusts `X-Forwarded-Proto`, `X-Forwarded-Host`
and `X-Forwarded-For` from internal proxies (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`,
`169.254.0.0/16`, `::1`, `fc00::/7`). Requests then count as HTTPS (`Secure` cookies, HSTS), throttling sees
the real visitor IP, and OAuth/MCP derive the public URL. Set `PLUGGED_PUBLIC_URL` explicitly when needed.
Without a proxy keep the default `none`: otherwise any device on the network can claim another address and get around
the limits on signing in.

## Accounts and access

- **First start**: set `PLUGGED_ADMIN_EMAIL`, open the browser, and create the primary administrator using
  the setup key printed in the server log (or `PLUGGED_SETUP_KEY`). That account cannot be demoted or deleted
  and sees all projects.
- **Registration**: new users register at `/#register` (passwords 8–72 bytes, bcrypt) and wait for
  administrator approval under *Account → Gebruikers*.
- **Security**: sessions live in SQLite (`plugged_session` cookie, surviving restarts), mutations require the
  `XSRF-TOKEN` / `X-XSRF-TOKEN` CSRF token, and failed logins trigger lockout and IP throttling.
  Administrators can unlock accounts and issue one-time temporary passwords.
- **Groups and educational mode**: administrators manage groups, members and owners (teachers). Projects,
  custom symbols and price lists can be shared with groups. Educational mode restricts student members
  (no AREI checks, no JSON/EDS import or export, no AI assistant).
- **Own account**: password change, GDPR export (*Mijn gegevens*), account deletion, theme (*Marine*,
  *Werkbank*, *Helder*), per-user AREI rule toggles, and optional professional features (*Professioneel*).

## Features

- **Eendraadschema**: multi-sheet A4 diagram with bus, meter, grouping differentials, cross-page board feeds,
  drag-and-drop palette, tree view (*Opbouw*), and `.eds` import/export.
- **Situatieschema**: floor plans with templates, curved walls, room areas, PDF/image background plan,
  per-page scale, colour coding by kind, A4 / duplex / A3 printing, and AREI legend.
- **Bedradingsschema**: wiring diagrams with IEC 60617 symbols, attached wires, DIN boards and comb rails;
  side-by-side view links eendraadschema and floor plan.
- **Boards (*Kasten*)**: the distribution boards as they hang on the wall, from a list of models (ABB ComfortLine and Fix-O-Rail, IDE) or your own
  rows and fields, with the plastic of the cover plates between them where nothing fits. Every device on its place, coloured by what it is for, by differential, by test or by phase; names, ratings, rooms and status come
  from the eendraadschema. Relay, dimmer and shutter modules (Velbus) with what every output switches, also through a contactor; search from a
  lamp or a room to its place; the way of the current across the boards; drag to edit; a PDF for in the door.
- **Existing houses**: *Overzicht* (open jobs until inspection), *Kringen* (circuit list, mobile *Testen*
  round with point splitting and notes, *Kabels* table), and *Naar keuring* (letters, sticker CSV, measurements).
- **Verification (*Controleer*)**: AREI Book 1 checks with installation-date transitional rules, indicative
  voltage-drop/short-circuit estimates, and per-user rule toggles. Does not replace official inspection.
- **Exports and QR codes**: vector PDF (Arimo font), print, SVG/PNG zip, Excel/CSV bill of materials, and
  public read-only QR codes (`/?schema=<id>&key=<secret>`) always serving the latest saved version.
- **Professional features** (optional): price lists, offertes (PDF/Excel, options, versions, deposits,
  tablet or link signing), client register, immutable numbered invoices/credit notes, and Peppol UBL 2.1 export.
- **Offline PWA and collaboration**: installable PWA, IndexedDB offline save queue, unsaved local drafts,
  live presence, `ETag` / `If-Match` versioning, history, trash, and automatic 3-way merge.
- **Custom symbols and languages**: 24 × 24 symbol editor, Dutch/French/English UI, public Info page (`/#info`),
  and guided tour.

## AI assistant (MCP)

Plugged has no built-in AI and sends nothing to external services. Users connect their own assistant (Claude,
ChatGPT, Claude Code, etc.) under *Account → AI-assistent*. Tools run with that user's rights and are blocked
in educational mode.

- **Endpoint**: `POST /mcp` via `@modelcontextprotocol/server`, speaking stateless protocol version
  `2026-07-28` alongside older handshake-based Streamable HTTP clients. Cross-site `Origin` requests get 403.
- **Authentication**: OAuth 2.1 with PKCE (`S256`), discovery under `/.well-known/oauth-protected-resource`,
  `/.well-known/oauth-protected-resource/mcp`, `/.well-known/oauth-authorization-server` and
  `/.well-known/openid-configuration`, dynamic registration (`POST /oauth/register`), optional Client ID
  Metadata Documents (`PLUGGED_CLIENT_DOCUMENTS`), and consent at `/oauth/authorize`. Access tokens last 1 h;
  refresh tokens last 60 days and rotate on use. Personal bearer keys (30, 90 or 365 days) are also supported.
  Only SHA-256 hashes are stored; password changes revoke all tokens.
- **Tools** (`server/src/ai/tools/`):
  - `projects.js`: guide, list/trash projects, read/save full document (3-way merge), create, copy/rename/
    delete/untrash, history/restore, share, the page of the QR code, list symbols, rules of Controleer on/off, `.eds` import/export.
  - `circuits.js`: overview, AREI check, list/read circuits, find points, record breaker tests and user
    confirmations (never marks tested without user confirmation), notes, move/split/add/remove points, update
    circuits and board positions, list/update differentials.
  - `cabinets.js`: read, search, edit and look at the boards on the page Kasten: devices on their rails, what every output switches.
  - `schema.js`: read/edit eendraadschema tree, board feeds, generate eendraadschema (`make_one_wire`),
    circuit letters and board labels.
  - `plan.js`: read/draw/edit floor plans (rooms, walls, openings, symbols, links, templates), manage pages
    and scales, a plan behind a sheet, title block/measurements/print style, bill of materials.
  - `wiring.js`: read/edit the bedradingsschema: symbols, wires, distribution boards with DIN devices and busbars.
  - `view.js`: a printed sheet as a picture (PNG) or SVG.
- **Rule**: an assistant can do everything the pages can, except what only the user decides (his account, deleting for good,
  own symbols, quotes and invoices). `server/test/like-the-web.test.js` reads from the code what the pages can do and fails
  when a tool is missing, so a new feature comes with its tool.
- **Skill**: *Account → AI-assistent* offers `plugged-drawings.zip` (built from `frontend/src/features/ai/skill.md`).

## Project layout

```text
server/
  package.json    single source for the Plugged version; server dependencies
  src/
    main.js, app.js, settings.js, database.js, problems.js, check.js, secrets.js, log.js
    accounts/     users, sessions, login throttling, GDPR export/deletion
    groups/       groups, members, owners, educational mode
    projects/     projects, versions, trash, QR keys, document checks, presence
    symbols/      standard catalog (standard-symbols.json), validation, custom symbols
    pricing/      price lists
    business/     clients, invoices, credit notes, public signing requests
    ai/           mcp.js, assistants.js, client-document.js, work.js, tools/, guide.md, instructions.md
    messages/     localized API errors (nl.json, fr.json, en.json)
    web/          Hono route handlers, middleware (context.js), static file server
  test/           Node unit and integration tests
frontend/
  src/
    app/, api/, hooks/, i18n/, components/, offline/, styles/, fonts/, test/
    model/        pure logic (AREI rules, layout, circuits, boards, test round, merge, cables, letters,
                  materials, quotes, UBL, templates, .eds)
    symbols/      symbol shapes, library helpers, renderer
    features/     UI pages and panels (overview, circuits, cabinets, inspection, oneWire, situation, wiring,
                  symbolEditor, verify, footer, quote, invoice, business, pricing, ai, auth, account,
                  admin, info, tour, merge, project, start)
  e2e/            Playwright browser tests (see frontend/e2e/README.md)
```

The server runs the same model code as the editor directly from `frontend/src/model` (plus
`frontend/src/app/projectDocument.js`, `frontend/src/i18n` and `frontend/src/symbols`), so AREI checks,
circuit rows, test rounds, 3-way merges and `.eds` handling stay identical in browser and MCP.
`frontend/vite.config.js` embeds the version from `server/package.json` into the built output (`server/web`). The same build
makes `server/drawing`: the code that draws the sheets, so the server can show them to an assistant.

## Tests

- **Server**: `cd server && npm test` (Node test runner with `:memory:` SQLite).
- **Frontend unit tests**: `cd frontend && npm test` (Vitest + jsdom; `npm run coverage` enforces thresholds:
  95 % lines/statements/functions, 90 % branches).
- **End-to-end tests** (Playwright, see `frontend/e2e/README.md`):
  - `cd frontend && npm run e2e` — Vite dev server + in-memory fake API.
  - `cd frontend && npm run build && npm run e2e:all` — real Node server with built `server/web` and `:memory:` SQLite.

Tests locate elements by stable `id` attributes and compare displayed texts through `t()`.

## License

GNU Affero General Public License v3.0 (`LICENSE` and `NOTICE`). Copyright 2026 Pleysier Jeroen.
The Arimo font in `frontend/src/fonts` is licensed under the SIL Open Font License 1.1 (`OFL.txt`).
