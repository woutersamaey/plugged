// SPDX-License-Identifier: AGPL-3.0-only
// What every request goes through: the headers of every answer, how large a body may be, who is signed in, and the CSRF token.
import {isIP} from 'node:net'
import {getCookie, setCookie} from 'hono/cookie'
import {SESSION_COOKIE} from '../accounts/accounts.js'
import {forLog} from '../log.js'
import {languageOf, Problem, problemBody} from '../problems.js'
import {randomText, sameSecret} from '../secrets.js'

const CSRF_COOKIE = 'XSRF-TOKEN',
    CSRF_HEADER = 'x-xsrf-token',
    UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
/** An assistant proves itself with its key or code, without a cookie: no CSRF token is needed there. */
const WITHOUT_COOKIE = new Set(['/mcp', '/oauth/token', '/oauth/register'])

const isInternal = (address) => /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd])/i.test(address)
/** {address, base}: the network address of the visitor and the address at which he sees Plugged; those of a proxy count when it is an internal one. */
export const visitorOf = (c, settings) => {
    const remote = (c.env?.incoming?.socket?.remoteAddress || '127.0.0.1').replace(/^::ffff:/, ''),
        trusted = settings.forwardHeaders && isInternal(remote),
        forwarded = (name) => (trusted ? c.req.header(name) : undefined),
        // from the right: the first address that is not one of a proxy of our own
        chain = (forwarded('x-forwarded-for') || '').split(',').map((part) => part.trim()).filter((part) => isIP(part)),
        url = new URL(c.req.url),
        first = (value) => value?.split(',')[0].trim(),
        protocol = first(forwarded('x-forwarded-proto')) === 'https' ? 'https' : url.protocol.replace(':', ''),
        host = first(forwarded('x-forwarded-host')) || c.req.header('host') || url.host
    return {address: [...chain].reverse().find((address) => !isInternal(address)) || chain[0] || remote, secure: protocol === 'https', base: settings.publicUrl || protocol + '://' + host}
}

/** The headers of every answer. */
export const securityHeaders = (settings) => async (c, next) => {
    await next()
    const headers = c.res.headers
    if (settings.contentSecurityPolicy) headers.set('Content-Security-Policy', settings.contentSecurityPolicy)
    headers.set('X-Frame-Options', 'DENY')
    headers.set('X-Content-Type-Options', 'nosniff')
    headers.set('Referrer-Policy', 'same-origin')
    if (c.get('visitor')?.secure) headers.set('Strict-Transport-Security', 'max-age=31536000 ; includeSubDomains')
    if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store')
}

/** Refuses a body that is larger than allowed (413), before it is read into memory as a whole. `textOf(c)` reads it. */
export const bodyLimit = (settings) => async (c, next) => {
    const maximum = settings.maxRequestSize,
        tooLarge = () => c.json({...problemBody(new Problem(413, 'request.tooLarge', Math.floor(maximum / 1024 / 1024)), languageOf(c.req.header('accept-language'))), maxBytes: maximum}, 413, {'Content-Type': 'application/problem+json'})
    if (Number(c.req.header('content-length')) > maximum) return tooLarge()
    if (UNSAFE.has(c.req.method) && c.req.raw.body) {
        const parts = []
        let total = 0
        for await (const part of c.req.raw.body) {
            total += part.length
            if (total > maximum) return tooLarge()
            parts.push(part)
        }
        c.set('body', Buffer.concat(parts).toString('utf8'))
    }
    await next()
}
export const textOf = (c) => c.get('body') ?? ''
/** The body as an object; refuses (400) what is no JSON. */
export const jsonOf = (c) => {
    try {
        return JSON.parse(textOf(c)) ?? {}
    } catch {
        throw new Problem(400, 'request.invalidJson')
    }
}

/** Who is signed in (`c.get('user')`), and the token against requests from other sites: a cookie that the editor sends back in a header. */
export const session = ({accounts, settings}) => async (c, next) => {
    const visitor = visitorOf(c, settings),
        path = c.req.path
    c.set('visitor', visitor)
    c.set('language', languageOf(c.req.header('accept-language')))
    if (WITHOUT_COOKIE.has(path) || path.startsWith('/.well-known/')) return next()
    const token = getCookie(c, CSRF_COOKIE),
        secure = settings.secureCookies || visitor.secure
    if (!token) setCookie(c, CSRF_COOKIE, randomText(), {path: '/', secure, sameSite: 'Lax'})
    const user = accounts.userOfSession(getCookie(c, SESSION_COOKIE))
    c.set('user', user)
    if (UNSAFE.has(c.req.method) && !sameSecret(token || null, c.req.header(CSRF_HEADER) || null)) throw new Problem(user || path.startsWith('/api/auth/') || path.startsWith('/api/public/sign/') ? 403 : 401, 'auth.signInRequired')
    // a temporary password only allows to choose a new one
    if (user?.mustChangePassword && path.startsWith('/api/') && !path.startsWith('/api/auth/') && path !== '/api/info') throw new Problem(403, 'auth.passwordChangeRequired')
    await next()
}
/** Only for who is signed in (401), or for an administrator (403). */
export const signedIn = async (c, next) => {
    if (!c.get('user')) throw new Problem(401, 'auth.signInRequired')
    await next()
}
/** Not for a student in educational mode (403): what the teacher does not allow. */
export const unrestricted = (accounts) => async (c, next) => {
    if (c.get('user') && accounts.isRestricted(c.get('user'))) throw new Problem(403, 'ai.notAllowed')
    await next()
}
export const administrator = async (c, next) => {
    if (!c.get('user')) throw new Problem(401, 'auth.signInRequired')
    if (!c.get('user').admin) throw new Problem(403, 'auth.adminOnly')
    await next()
}

export const answerProblem = (log) => (error, c) => {
    const known = error instanceof Problem ? error : new Problem(500, 'request.failed')
    if (!(error instanceof Problem)) log.error(c.req.method + ' ' + forLog(c.req.path) + ' failed: ' + (error.stack || error))
    return c.body(JSON.stringify(problemBody(known, c.get('language') || 'en')), known.status, {'Content-Type': 'application/problem+json'})
}
/** A number in the address; anything else does not exist (404). */
export const idOf = (c, name = 'id', key = 'project.notFound') => {
    const text = c.req.param(name)
    if (!/^\d{1,15}$/.test(text)) throw new Problem(404, key, text)
    return Number(text)
}
