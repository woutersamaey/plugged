// SPDX-License-Identifier: AGPL-3.0-only
// The settings of the server: environment variables (PLUGGED_*), each with its default. The README lists them all.

import {readFileSync} from 'node:fs'
import {LEVELS} from './log.js'

const DEFAULT_CSP =
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"

const UNITS = {ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000}
/** '90s', '15m', '8h' in milliseconds. */
export const duration = (text) => {
    const match = /^\s*(\d+)\s*(ms|s|m|h|d)\s*$/.exec(text)
    if (!match) throw new Error('not a duration: ' + text)
    return Number(match[1]) * UNITS[match[2]]
}
/** '5MB' in bytes. */
export const size = (text) => {
    const match = /^\s*(\d+)\s*(B|KB|MB|GB)?\s*$/i.exec(text)
    if (!match) throw new Error('not a size: ' + text)
    return Number(match[1]) * 1024 ** ['B', 'KB', 'MB', 'GB'].indexOf((match[2] || 'B').toUpperCase())
}

/** The settings of these environment variables. Throws when one is not valid, so a typing error shows at the start. */
export const readSettings = (env = process.env) => {
    const text = (name, fallback = '') => env[name] ?? fallback,
        number = (name, fallback) => {
            const value = Number(text(name, String(fallback)))
            if (!Number.isInteger(value) || value < 0) throw new Error(name + ' is not a number')
            return value
        },
        choice = (name, fallback, values) => {
            const value = values.find((one) => one.toLowerCase() === text(name, fallback).trim().toLowerCase())
            if (!value) throw new Error(`${name} is one of ${values.join(', ')}`)
            return value
        }
    return {
        port: number('PORT', 8080),
        host: text('PLUGGED_HOST', '0.0.0.0'),
        /** The file of the database; ':memory:' for the tests. */
        database: text('PLUGGED_DATABASE', './data/plugged.db'),
        /** The built pages of the editor (frontend: npm run build). */
        web: text('PLUGGED_WEB', new URL('../web', import.meta.url).pathname),
        donateUrl: text('PLUGGED_PAYPAL_URL', 'https://www.paypal.com/donate/?hosted_button_id=RB652LRR3M83U').trim(),
        adminEmail: text('PLUGGED_ADMIN_EMAIL').trim().toLowerCase(),
        setupKey: text('PLUGGED_SETUP_KEY').trim(),
        sessionTimeout: duration(text('PLUGGED_SESSION_TIMEOUT', '8h')),
        secureCookies: text('PLUGGED_SECURE_COOKIES', 'false') === 'true',
        /** Trust the X-Forwarded-* headers of a proxy on an internal address. Only with a proxy in front: without one every device on the network can say it is somebody else. */
        forwardHeaders: choice('PLUGGED_FORWARD_HEADERS', 'none', ['native', 'none']) === 'native',
        contentSecurityPolicy: text('PLUGGED_CSP', DEFAULT_CSP).trim(),
        maxFailedLogins: number('PLUGGED_MAX_FAILED_LOGINS', 5),
        lockout: duration(text('PLUGGED_LOCKOUT', '15m')),
        ipMaxAttempts: number('PLUGGED_IP_MAX_ATTEMPTS', 30),
        ipWindow: duration(text('PLUGGED_IP_WINDOW', '15m')),
        maxRequestSize: size(text('PLUGGED_MAX_REQUEST_SIZE', '5MB')),
        maxProjectsPerUser: number('PLUGGED_MAX_PROJECTS_PER_USER', 500),
        projectHistory: number('PLUGGED_PROJECT_HISTORY', 50),
        trashDays: number('PLUGGED_TRASH_DAYS', 30),
        presenceTimeout: duration(text('PLUGGED_PRESENCE_TIMEOUT', '90s')),
        publicUrl: text('PLUGGED_PUBLIC_URL').trim().replace(/\/+$/, ''),
        /** Whether an assistant may say who it is with a document on the internet (OAuth Client ID Metadata Documents): the server has to reach it. */
        clientDocuments: text('PLUGGED_CLIENT_DOCUMENTS', String(text('PLUGGED_PUBLIC_URL').trim().startsWith('https:'))) === 'true',
        version: JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version,
        logLevel: choice('PLUGGED_LOG_LEVEL', 'INFO', LEVELS),
    }
}
