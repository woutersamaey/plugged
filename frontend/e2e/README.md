# End-to-end tests (Playwright)

Browser tests that drive Plugged like a user: clicking in lists, drawing on sheets, dragging symbols, signing in, and downloading exports. They complement the Vitest unit tests in `src/test`.

## Running

From `frontend/` (with dependencies installed in both `frontend/` and `server/`):

```bash
npm ci
npm run e2e:install     # once: downloads Chromium for Playwright
npm run e2e             # Vite dev server (port 5173) + in-memory fake API (parallel)
npm run build && npm run e2e:all   # builds ../server/web, starts the real Node server (port 18080), runs all specs
npm run e2e:ui          # interactive Playwright UI
npx playwright test verify         # one spec (e2e/verify.spec.js)
npx playwright show-report         # HTML report of the last run
```

On a Linux build machine, Chromium also needs system libraries: run `npx playwright install-deps chromium` once (as root). HTML reports are written to `frontend/playwright-report`, and failure screenshots/traces to `frontend/test-results`.

## Fake mode vs. real server

`frontend/e2e/mode.js` selects the mode:

- **Default (`npm run e2e`)**: Playwright starts `npm run dev -- --port 5173 --strictPort`. Requests to `/api/*` are answered by `FakeBackend` in `e2e/fixtures.js`, so every test starts clean and specs run in parallel.
- **Real server (`npm run e2e:all` or `E2E_REAL_BACKEND=1 npm run e2e`)**: `mode.js` detects `e2e:all` from `npm_lifecycle_event` (so it works in any shell without inline environment variables). Playwright checks that `../server/web/index.html` exists (`npm run build`), then starts `node ../server/src/main.js` on port `18080` and waits for `GET /api/info`. Specs run sequentially (`workers: 1`) against the shared server.

The real server receives `TEST_SETTINGS` from `e2e/mode.js`:

- `PLUGGED_DATABASE=:memory:` (empty SQLite database per run)
- `PLUGGED_PAYPAL_URL=https://www.paypal.com/donate/?hosted_button_id=E2ETEST`
- `PLUGGED_ADMIN_EMAIL=e2e@example.be`
- `PLUGGED_SETUP_KEY=e2e-setup-key`
- `PLUGGED_IP_MAX_ATTEMPTS=100000`
- `PLUGGED_LOG_LEVEL=OFF` (`DEBUG` when `E2E_LOG=1`)

Tests read `testInfo` from `mode.js` so expectations match those settings. Optional environment variables:

- `E2E_PORT`: port for the real server (default `18080`, leaving a dev server on `8080` untouched).
- `E2E_LOG=1`: pipe server stdout and set `PLUGGED_LOG_LEVEL=DEBUG`.
- `E2E_REUSE_SERVER=1`: talk to a server already listening on `E2E_PORT` instead of starting one. **Dangerous**: tests delete all projects and restore the symbol catalog on that server.

## Mode differences and authentication

- Specs that require the real server (skipped in fake mode): `api.spec.js`, `auth.spec.js`, `history.spec.js`, `two-devices.spec.js`, `ai.spec.js`, and the service-worker test in `offline.spec.js`.
- One multi-user display test in `layout.spec.js` runs only in fake mode.
- `info-screenshots.spec.js` is not a test: it regenerates Info page WebP screenshots against the fake backend when run with `INFO_SCREENSHOTS=1 npx playwright test info-screenshots` (requires Python with Pillow).
- Deliberate server failures (`backend.failSave`, `backend.symbolsDown`, `backend.gate`, `backend.info`) are intercepted in the browser with `page.route` (`RealBackend` in `fixtures.js`), while direct `request` calls still hit the server. `backend.resetStandard` restores any symbol changed with "Maak standaard".
- In fake mode, `/api/auth/status` returns `FAKE_USER`. Against the real server, the `request` fixture creates `ADMIN` on first use (using `TEST_SETTINGS.PLUGGED_ADMIN_EMAIL` and `PLUGGED_SETUP_KEY`), signs in, sends the CSRF token on mutations, and copies the session cookies into each browser context.

## Files

Helpers:

- `mode.js`: fake vs. real mode selection, `TEST_SETTINGS`, `testInfo`.
- `fixtures.js`: `FakeBackend`, `RealBackend`, dialog handling (`alert`/`confirm`/`prompt`), and `app` editor helpers.
- `data.js`: starter project documents for tests.
- `texts.js`: lookup helper `t()` backed by the frontend translation dictionaries.

Specs:

| File | Covers |
| --- | --- |
| `project.spec.js`, `start.spec.js`, `pages.spec.js`, `footer.spec.js` | project lifecycle, start card, sheets/floors, title block |
| `eendraad.spec.js`, `eigenschappen.spec.js`, `verify.spec.js`, `rules.spec.js` | single-line diagram, properties column, AREI checks, rule toggles |
| `situatie.spec.js`, `planview.spec.js`, `underlay.spec.js`, `generate.spec.js` | floor plan drawing, view filters, PDF/image underlay, generating single-line diagram |
| `wiring.spec.js`, `components.spec.js`, `duo.spec.js` | wiring diagram, DIN boards, symbol editor, side-by-side view |
| `work.spec.js`, `inspection.spec.js`, `materials.spec.js` | existing-house overview, mobile test round, cable table, inspection checklist, bill of materials |
| `quote.spec.js`, `professional.spec.js` | price lists, offertes, signing links, clients, invoices, Peppol |
| `import-export.spec.js`, `qr.spec.js`, `offline.spec.js` | PDF/print/SVG/PNG/`.eds`, QR codes, offline queue and service worker |
| `info.spec.js`, `tour.spec.js`, `i18n.spec.js`, `theme.spec.js`, `layout.spec.js`, `tablet.spec.js` | Info page, guided tour, languages, themes, responsive layout, tablet touch |
| `api.spec.js`, `auth.spec.js`, `history.spec.js`, `two-devices.spec.js`, `ai.spec.js` | real-server only: REST contract, accounts/groups, history/trash, multi-device sync/merge, OAuth + MCP |

Tests locate elements by stable `id` attributes and check copy against `t()`. See the Tests section in the root `README.md`.
