// SPDX-License-Identifier: AGPL-3.0-only
// The document in which an assistant says who it is (OAuth Client ID Metadata Document): its id is the https address of it. The server fetches an
// address that a stranger gives, so: https only, no address inside a network (looked up once, and connected to that very address), no redirects, a
// small answer, and not for long.
import {lookup} from 'node:dns'
import {request} from 'node:https'
import {BlockList} from 'node:net'
import {OAuthError} from './assistants.js'

const MAX_BYTES = 64 * 1024,
    TIMEOUT = 5000,
    KEEP = 3_600_000
const inside = new BlockList()
for (const [address, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) inside.addSubnet(address, bits, 'ipv4')
for (const [address, bits] of [['::', 8], ['64:ff9b::', 96], ['100::', 64], ['2001:db8::', 32], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) inside.addSubnet(address, bits, 'ipv6')
/** Is this an address on the internet, not one inside a network or of this computer? */
export const isPublicAddress = (address, family) => !inside.check(address, family === 6 ? 'ipv6' : 'ipv4')

const publicLookup = (host, options, done) =>
    lookup(host, {all: true}, (error, addresses) => {
        const refused = error || (addresses.every(({address, family}) => isPublicAddress(address, family)) ? null : new Error('not a public address'))
        if (refused) return done(refused)
        return options.all ? done(null, addresses) : done(null, addresses[0].address, addresses[0].family)
    })
const download = (address) =>
    new Promise((resolve, reject) => {
        const call = request(address, {headers: {Accept: 'application/json', 'User-Agent': 'Plugged'}, lookup: publicLookup, signal: AbortSignal.timeout(TIMEOUT)}, (response) => {
            if (response.statusCode !== 200) return response.destroy(), reject(new Error('status ' + response.statusCode))
            const parts = []
            let size = 0
            response.on('data', (part) => ((size += part.length) > MAX_BYTES ? response.destroy(new Error('too large')) : parts.push(part)))
            response.on('end', () => resolve(Buffer.concat(parts).toString('utf8')))
            response.on('error', reject)
        })
        call.on('error', reject)
        call.end()
    })

const known = new Map()
/** The document at this address, checked: {client_id, client_name, redirect_uris}. */
export const fetchClientDocument = async (id, now = Date.now, get = download) => {
    const kept = known.get(id)
    if (kept && kept.until > now()) return kept.document
    const url = URL.canParse(id) ? new URL(id) : null,
        refuse = (why) => new OAuthError('invalid_client', 'client_id: ' + why)
    if (!url || url.protocol !== 'https:' || url.pathname === '/' || url.username || url.password || url.hash || id.length > 400 || isIPish(url.hostname)) throw refuse('not the address of a document')
    let document
    try {
        document = JSON.parse(await get(url))
    } catch {
        throw refuse('the document cannot be read')
    }
    if (document?.client_id !== id || typeof document.client_name !== 'string' || !Array.isArray(document.redirect_uris)) throw refuse('the document does not describe this client')
    if (known.size > 200) known.clear()
    known.set(id, {document, until: now() + KEEP})
    return document
}
const isIPish = (host) => host.startsWith('[') || /^[\d.]+$/.test(host) || host === 'localhost' || !host.includes('.')
