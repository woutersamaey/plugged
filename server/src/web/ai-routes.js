// SPDX-License-Identifier: AGPL-3.0-only
// The addresses for AI assistants: the endpoint /mcp, the sign-in (/.well-known, /oauth) and what the user sees and does himself (/api/ai).
import {Hono} from 'hono'
import {OAuthError, PERSONAL_DAYS} from '../ai/assistants.js'
import {Problem} from '../problems.js'
import {jsonOf, signedIn, textOf, unrestricted} from './context.js'

const SCOPE = 'plugged'

export const aiRoutes = ({accounts, assistants, mcp, settings}) => {
    const base = (c) => c.get('visitor').base,
        routes = new Hono(),
        kept = {'Cache-Control': 'public, max-age=3600'}
    routes.onError((error, c) => {
        if (!(error instanceof OAuthError)) throw error
        return c.json({error: error.code, error_description: error.message}, error.code === 'invalid_client' ? 401 : 400, {'Cache-Control': 'no-store'})
    })
    const resource = (c) => c.json({resource: base(c) + '/mcp', authorization_servers: [base(c)], scopes_supported: [SCOPE], bearer_methods_supported: ['header'], resource_name: 'Plugged'}, 200, kept),
        server = (c) =>
            c.json(
                {
                    issuer: base(c),
                    authorization_endpoint: base(c) + '/oauth/authorize',
                    token_endpoint: base(c) + '/oauth/token',
                    registration_endpoint: base(c) + '/oauth/register',
                    response_types_supported: ['code'],
                    grant_types_supported: ['authorization_code', 'refresh_token'],
                    code_challenge_methods_supported: ['S256'],
                    token_endpoint_auth_methods_supported: ['none'],
                    scopes_supported: [SCOPE],
                    // the answer says which server gave it (RFC 9207), so an assistant that knows several does not mix them up
                    authorization_response_iss_parameter_supported: true,
                    client_id_metadata_document_supported: settings.clientDocuments,
                },
                200,
                kept,
            )
    routes.get('/.well-known/oauth-protected-resource', resource)
    routes.get('/.well-known/oauth-protected-resource/mcp', resource)
    routes.get('/.well-known/oauth-authorization-server', server)
    routes.get('/.well-known/openid-configuration', server)
    routes.post('/oauth/register', (c) => {
        const {client_name: name, redirect_uris: uris} = jsonOf(c),
            client = assistants.register(name, uris, c.get('visitor').address)
        return c.json(
            {client_id: client.id, client_id_issued_at: Math.floor(Date.parse(client.created) / 1000), client_name: client.name, redirect_uris: client.redirectUris, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none'},
            201,
            {'Cache-Control': 'no-store'},
        )
    })
    routes.post('/oauth/token', (c) => {
        const form = new URLSearchParams(textOf(c)),
            get = (name) => form.get(name) || undefined
        if (get('grant_type') === 'authorization_code') return c.json(assistants.exchange(get('code'), get('code_verifier'), get('client_id'), get('redirect_uri')), 200, {'Cache-Control': 'no-store'})
        if (get('grant_type') === 'refresh_token') return c.json(assistants.refresh(get('refresh_token'), get('client_id')), 200, {'Cache-Control': 'no-store'})
        throw new OAuthError('unsupported_grant_type', 'grant_type must be authorization_code or refresh_token')
    })
    routes.use('/api/ai', signedIn, unrestricted(accounts))
    routes.use('/api/ai/*', signedIn, unrestricted(accounts))
    // the page of agreeing (the editor shows it at /oauth/authorize) asks who wants to connect, and sends the answer of the user
    routes.get('/api/ai/authorize', async (c) => {
        const uri = c.req.query('redirect_uri'),
            client = await assistants.checkRequest(c.req.query('client_id'), uri)
        return c.json({client: client.name, redirectHost: new URL(uri).hostname})
    })
    routes.post('/api/ai/authorize', async (c) => {
        const body = jsonOf(c),
            {client_id: id, redirect_uri: uri, state} = body
        await assistants.checkRequest(id, uri)
        const target = new URL(uri)
        if (String(body.approve) !== 'true') target.searchParams.set('error', 'access_denied')
        else target.searchParams.set('code', await assistants.approve(c.get('user').id, id, uri, body.code_challenge, body.code_challenge_method))
        if (state != null) target.searchParams.set('state', state)
        target.searchParams.set('iss', base(c))
        return c.json({redirect: target.href})
    })
    routes.get('/api/ai', (c) => c.json({url: base(c) + '/mcp', connections: assistants.connections(c.get('user').id), keyDays: PERSONAL_DAYS}))
    routes.post('/api/ai/keys', (c) => {
        const {name, days} = jsonOf(c)
        if (!PERSONAL_DAYS.includes(days)) throw new Problem(400, 'request.invalid')
        return c.json({key: assistants.createPersonalKey(c.get('user').id, name, days)}, 201)
    })
    routes.delete('/api/ai/connections/:id', (c) => c.body(null, assistants.end(c.get('user').id, c.req.param('id')) ? 204 : 404))
    routes.all('/mcp', async (c) => {
        const origin = c.req.header('origin')
        // a web page of another site does not get to the endpoint
        if (origin && origin !== base(c)) return c.body(null, 403)
        const user = assistants.userOf(/^bearer\s+(\S+)$/i.exec(c.req.header('authorization') || '')?.[1])
        if (!user) return c.body(null, 401, {'WWW-Authenticate': `Bearer resource_metadata="${base(c)}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"`})
        const {method, headers} = c.req.raw
        return mcp.fetch(new Request(c.req.url, {method, headers, ...(method === 'POST' ? {body: textOf(c)} : {})}), user, base(c))
    })
    return routes
}
