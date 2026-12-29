// Copyright 2026 Pleysier Jeroen
// SPDX-License-Identifier: AGPL-3.0-only
import {existsSync} from 'node:fs'
import {defineConfig, devices} from '@playwright/test'
import {REAL, TEST_SETTINGS} from './e2e/mode.js'

// Two ways to run the end-to-end tests:
//  - default:                 the browser talks to the Vite dev server; the REST API is an in-memory fake (e2e/fixtures.js), so every test starts
//                             from a clean state.
//  - `npm run e2e:all`        the browser talks to the real server (../server) with the built pages (npm run build) and an empty database in
//    or E2E_REAL_BACKEND=1:   memory. A server that fails on purpose is simulated by answering those requests in the browser (RealBackend in
//                             fixtures.js). Settings (all optional):
//                               E2E_PORT    port of the server (default 18080, so a development instance on 8080 is left alone)
//                               E2E_LOG=1   show the log of the server
//                               E2E_REUSE_SERVER=1  use a server that already runs on that port instead of starting one. DANGEROUS:
//                                           these tests delete all projects and restore the symbol catalog of the server they talk to.
const CI = !!process.env.CI
const port = REAL ? Number(process.env.E2E_PORT || 18080) : 5173
if (REAL && !existsSync('../server/web/index.html') && process.env.E2E_REUSE_SERVER !== '1') throw new Error('The pages are not built yet: npm run build')

export default defineConfig({
    testDir: './e2e',
    timeout: 30_000,
    expect: {timeout: 7_000},
    fullyParallel: !REAL, // the real backend has one shared database
    workers: REAL ? 1 : undefined,
    forbidOnly: CI,
    retries: CI ? 1 : 0,
    reporter: [['list'], ['html', {open: 'never'}]],
    use: {
        baseURL: `http://localhost:${port}`,
        viewport: {width: 1500, height: 1000},
        // the application picks its language from the browser: the tests start in Dutch (i18n.spec.js switches the language itself)
        locale: 'nl-BE',
        acceptDownloads: true,
        // the service worker of the PWA would answer requests before the page routes of the tests see them: only offline.spec.js lets it run
        serviceWorkers: 'block',
        trace: 'on-first-retry',
        screenshot: 'only-on-failure',
    },
    projects: [{name: 'chromium', use: {...devices['Desktop Chrome'], viewport: {width: 1500, height: 1000}, locale: 'nl-BE'}}],
    webServer: REAL
        ? {
              command: 'node ../server/src/main.js',
              env: {...TEST_SETTINGS, PORT: String(port)},
              // public (the projects need a signed-in user)
              url: `http://localhost:${port}/api/info`,
              reuseExistingServer: process.env.E2E_REUSE_SERVER === '1',
              stdout: process.env.E2E_LOG === '1' ? 'pipe' : 'ignore',
              stderr: 'pipe',
              timeout: 120_000,
          }
        : {
              command: 'npm run dev -- --port 5173 --strictPort',
              url: 'http://localhost:5173',
              reuseExistingServer: !CI,
              timeout: 60_000,
          },
})
