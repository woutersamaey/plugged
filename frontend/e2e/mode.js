// Copyright 2026 Pleysier Jeroen
// SPDX-License-Identifier: AGPL-3.0-only
// Which backend the end-to-end tests talk to, and the settings of the server while they run.

/**
 * true: the real server (server/src/main.js) with the built pages (`npm run e2e:all`); false: the in-memory fake of e2e/fixtures.js and the Vite
 * dev server (`npm run e2e`). `npm run e2e:all` is recognised by its name, so it also works in a shell that cannot set environment variables in
 * front of a command.
 */
export const REAL = !!process.env.E2E_REAL_BACKEND || process.env.npm_lifecycle_event === 'e2e:all'

/** The settings of the server for the tests; they read some of them to know what to expect. */
export const TEST_SETTINGS = {
    // every run starts with an empty database
    PLUGGED_DATABASE: ':memory:',
    // a fixed donate link and contact address (the real ones would make the tests depend on the production settings)
    PLUGGED_PAYPAL_URL: 'https://www.paypal.com/donate/?hosted_button_id=E2ETEST',
    PLUGGED_ADMIN_EMAIL: 'e2e@example.be',
    // the first start: the fixtures make the administrator with this key (normally a random one, printed in the log)
    PLUGGED_SETUP_KEY: 'e2e-setup-key',
    // every request of the tests comes from the same address: no limit per address
    PLUGGED_IP_MAX_ATTEMPTS: '100000',
    PLUGGED_LOG_LEVEL: process.env.E2E_LOG === '1' ? 'DEBUG' : 'OFF',
}
/** what GET /api/info tells with these settings */
export const testInfo = {donateUrl: TEST_SETTINGS.PLUGGED_PAYPAL_URL, contactEmail: TEST_SETTINGS.PLUGGED_ADMIN_EMAIL}
