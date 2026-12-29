// SPDX-License-Identifier: AGPL-3.0-only
// How an AI assistant gets the right to work in Plugged as a user (OAuth 2.1 with PKCE), and the personal keys:
//  - an assistant says who it is: it registers itself (RFC 7591), or its id is the address of a document about it (Client ID Metadata Document);
//  - the user, signed in to Plugged, agrees: a code that works once, for two minutes, only for that assistant and address, and only with the PKCE
//    verifier of the assistant;
//  - the code becomes an access key (an hour) and a refresh key (60 days); a refresh gives new ones and ends the old ones;
//  - a personal key is made by the user himself for an assistant that is set up with a fixed key.
// Only hashes of the keys are stored. The user sees and ends his connections under Account → AI-assistent.
import {createHash} from 'node:crypto'
import {randomText, sha256} from '../secrets.js'
import {fetchClientDocument} from './client-document.js'

const MINUTE = 60_000,
    HOUR = 60 * MINUTE,
    DAY = 24 * HOUR
export const PERSONAL_DAYS = [30, 90, 365]
const CODE_LIFETIME = 2 * MINUTE,
    ACCESS_LIFETIME = HOUR,
    REFRESH_LIFETIME = 60 * DAY,
    MAX_REGISTRATIONS_PER_HOUR = 30,
    MAX_CLIENTS = 1000

/** A refused request: an OAuth error code (RFC 6749, section 5.2) and why. */
export class OAuthError extends Error {
    constructor(code, description) {
        super(description)
        this.code = code
    }
}
const isLoopback = (host) => ['localhost', '127.0.0.1', '[::1]'].includes(host.toLowerCase())
const parsed = (address) => {
    try {
        return new URL(address)
    } catch {
        return null
    }
}
/** https anywhere, or http on this computer (a program of the user). No fragment, no name and password in it, no other schemes. */
export const isAcceptableRedirect = (address) => {
    const url = typeof address === 'string' && address.length <= 400 && !address.includes('#') ? parsed(address) : null
    return !!url && !url.username && !url.password && (url.protocol === 'https:' || (url.protocol === 'http:' && isLoopback(url.hostname)))
}
/** Is this one of the addresses of the assistant? On this computer any port is fine (RFC 8252, 7.3): a program asks for a new one every time. */
export const redirectMatches = (known, asked) => {
    if (known.includes(asked)) return true
    const url = parsed(asked)
    if (!url || url.protocol !== 'http:' || !isLoopback(url.hostname)) return false
    return known.map(parsed).some((one) => one?.protocol === 'http:' && one.hostname === url.hostname && one.pathname === url.pathname && one.search === url.search)
}
const cleanName = (name) => (String(name ?? '').trim().replace(/\p{Cc}/gu, ' ') || 'AI-assistent').slice(0, 100)

export const createAssistants = ({db, settings, log, accounts, now = Date.now, fetchDocument = fetchClientDocument}) => {
    const codes = new Map(),
        registrations = new Map(),
        iso = (moment = now()) => new Date(moment).toISOString(),
        client = (id) => {
            const row = db.get('select * from ai_clients where client_id = ?', id ?? '')
            return row && {id: row.client_id, name: row.name, redirectUris: JSON.parse(row.redirect_uris), created: row.created}
        },
        keep = (id, name, uris) => {
            db.run('insert into ai_clients (client_id, name, redirect_uris, created) values (?, ?, ?, ?) on conflict (client_id) do update set name = excluded.name, redirect_uris = excluded.redirect_uris', id, cleanName(name), JSON.stringify(uris), iso())
            return client(id)
        },
        checkedRedirects = (uris) => {
            if (!Array.isArray(uris) || !uris.length || uris.length > 10) throw new OAuthError('invalid_redirect_uri', 'redirect_uris: 1 to 10 addresses')
            const wrong = uris.find((uri) => !isAcceptableRedirect(uri))
            if (wrong !== undefined) throw new OAuthError('invalid_redirect_uri', 'not allowed: ' + wrong)
            return uris
        },
        addToken = (key, kind, userId, grant, {id = null, name}, lifetime) =>
            db.run('insert into ai_tokens (hash, kind, user_id, grant_id, client_id, name, created, expires) values (?, ?, ?, ?, ?, ?, ?, ?)', sha256(key), kind, userId, grant, id, name, iso(), iso(now() + lifetime)),
        issue = (userId, grant, assistant) => {
            const access = 'plga_' + randomText(),
                refresh = 'plgr_' + randomText()
            addToken(access, 'ACCESS', userId, grant, assistant, ACCESS_LIFETIME)
            addToken(refresh, 'REFRESH', userId, grant, assistant, REFRESH_LIFETIME)
            return {access_token: access, token_type: 'Bearer', expires_in: ACCESS_LIFETIME / 1000, refresh_token: refresh, scope: 'plugged'}
        },
        isActive = (userId) => !!accounts.findOrNull(userId)?.approved,
        endGrant = (grant) => db.run('delete from ai_tokens where grant_id = ?', grant)
    /** The assistant that asks to connect, when the address it wants to be sent back to is one of its own. */
    const checkRequest = async (id, redirectUri) => {
        let found = client(id)
        if (settings.clientDocuments && /^https:\/\/[^/]+\/./.test(id || '')) {
            const document = await fetchDocument(id, now)
            found = keep(id, document.client_name, checkedRedirects(document.redirect_uris))
        }
        if (!found) throw new OAuthError('invalid_client', 'unknown client_id')
        if (!redirectMatches(found.redirectUris, redirectUri)) throw new OAuthError('invalid_request', 'redirect_uri is not registered for this client')
        return found
    }
    return {
        checkRequest,
        register(name, uris, address) {
            for (const [other, moments] of registrations) if (moments.at(-1) <= now() - HOUR) registrations.delete(other)
            if (db.get('select count(*) as count from ai_clients').count >= MAX_CLIENTS) throw new OAuthError('invalid_client_metadata', 'too many registered programs, try again tomorrow')
            const recent = (registrations.get(address) || []).filter((moment) => moment > now() - HOUR)
            if (recent.length >= MAX_REGISTRATIONS_PER_HOUR) throw new OAuthError('invalid_client_metadata', 'too many registrations, try again later')
            registrations.set(address, [...recent, now()])
            const made = keep('plg-' + randomText(18), name, checkedRedirects(uris))
            log.info('AI assistant registered (' + made.id + ')')
            return made
        },
        /** The user agreed: the code for the assistant. */
        async approve(userId, id, redirectUri, challenge, method) {
            await checkRequest(id, redirectUri)
            if (method !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge || '')) throw new OAuthError('invalid_request', 'PKCE with code_challenge_method S256 is required')
            for (const [code, granted] of codes) if (granted.expires < now()) codes.delete(code)
            const code = randomText()
            codes.set(code, {userId, credentials: accounts.findOrNull(userId)?.credentialsVersion, clientId: id, redirectUri, challenge, expires: now() + CODE_LIFETIME})
            return code
        },
        /** Code and verifier become keys. The code works once. */
        exchange(code, verifier, id, redirectUri) {
            const granted = codes.get(code)
            codes.delete(code)
            const refuse = (why) => {
                throw new OAuthError('invalid_grant', why)
            }
            if (!granted || granted.expires < now()) refuse('unknown or expired code')
            if (granted.clientId !== id) refuse('the code is for another client')
            if (redirectUri && granted.redirectUri !== redirectUri) refuse('redirect_uri differs')
            if (!verifier || createHash('sha256').update(verifier).digest('base64url') !== granted.challenge) refuse('code_verifier does not match')
            if (!isActive(granted.userId)) refuse('the account is no longer active')
            // a new password ends every connection, also one that is only being made
            if (accounts.findOrNull(granted.userId).credentialsVersion !== granted.credentials) refuse('the password was changed')
            const assistant = client(id)
            log.info('User ' + granted.userId + ' connected an AI assistant')
            return db.transaction(() => issue(granted.userId, randomText(16), assistant))
        },
        /**
         * New keys for a refresh key; the old ones of this connection stop. A refresh key works once: when a used one comes back later, somebody has a
         * copy of it, and the connection ends. (Within a minute it is the assistant itself, asking twice at the same time: only refused.)
         */
        refresh(key, id) {
            const token = db.get("select * from ai_tokens where hash = ? and kind in ('REFRESH', 'SPENT')", sha256(key || ''))
            if (!token || (id && id !== token.client_id)) throw new OAuthError('invalid_grant', 'not a refresh token of this client')
            if (token.kind === 'SPENT') {
                if (Date.parse(token.created) < now() - MINUTE) {
                    endGrant(token.grant_id)
                    log.warn('A used refresh key of user ' + token.user_id + ' came back: that connection has ended')
                }
                throw new OAuthError('invalid_grant', 'this refresh token was used already')
            }
            if (Date.parse(token.expires) < now() || !isActive(token.user_id)) {
                endGrant(token.grant_id)
                throw new OAuthError('invalid_grant', 'the connection has ended')
            }
            return db.transaction(() => {
                db.run("delete from ai_tokens where grant_id = ? and kind <> 'SPENT'", token.grant_id)
                addToken(key, 'SPENT', token.user_id, token.grant_id, {id: token.client_id, name: token.name}, REFRESH_LIFETIME)
                return issue(token.user_id, token.grant_id, client(token.client_id) || {id: token.client_id, name: token.name})
            })
        },
        /** A personal key, shown to the user once. */
        createPersonalKey(userId, name, days) {
            const key = 'plg_' + randomText()
            addToken(key, 'PERSONAL', userId, randomText(16), {name: cleanName(name)}, days * DAY)
            log.info('User ' + userId + ' made a personal key for an AI assistant')
            return key
        },
        /** The connections and personal keys of the user, newest first. */
        connections: (userId) =>
            db
                .all("select t.*, (select max(last_used) from ai_tokens u where u.grant_id = t.grant_id) as used from ai_tokens t where t.user_id = ? and t.kind in ('REFRESH', 'PERSONAL') and t.expires > ? order by t.created desc", userId, iso())
                .map((token) => ({id: token.grant_id, kind: token.kind === 'PERSONAL' ? 'personal' : 'oauth', name: token.name, created: token.created, lastUsed: token.used, expires: token.expires})),
        /** Ends a connection or key of the user; false when it is not his. */
        end: (userId, grant) => db.run('delete from ai_tokens where grant_id = ? and user_id = ?', grant, userId).changes > 0,
        /** The user of an access or personal key, or null; notes when it was last used (by the minute). */
        userOf(key) {
            const token = key && db.get("select * from ai_tokens where hash = ? and kind in ('ACCESS', 'PERSONAL')", sha256(key))
            if (!token || Date.parse(token.expires) < now()) return null
            const user = accounts.findOrNull(token.user_id)
            if (!user?.approved) return null
            const minute = iso(Math.floor(now() / MINUTE) * MINUTE)
            if (token.last_used !== minute) db.run('update ai_tokens set last_used = ? where grant_id = ?', minute, token.grant_id)
            return user
        },
        /** Keys that have ended, and programs that registered a day ago or more and that nobody uses. */
        removeExpired() {
            db.run('delete from ai_tokens where expires < ?', iso())
            db.run('delete from ai_clients where created < ? and client_id not in (select client_id from ai_tokens where client_id is not null)', iso(now() - DAY))
        },
    }
}
