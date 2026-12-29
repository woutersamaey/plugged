// SPDX-License-Identifier: AGPL-3.0-only
// A server without a network and with a database in memory, and visitors that keep their cookies as a browser does.
import {createApp} from '../src/app.js'
import {readSettings} from '../src/settings.js'

export const start = (env = {}, options = {}) => {
    const plugged = createApp(readSettings({PLUGGED_DATABASE: ':memory:', PLUGGED_ADMIN_EMAIL: 'admin@example.be', PLUGGED_SETUP_KEY: 'sleutel', PLUGGED_LOG_LEVEL: 'OFF', PLUGGED_IP_MAX_ATTEMPTS: '1000', ...env}), options)
    const visitor = () => {
        const cookies = new Map()
        const request = async (method, path, body, headers = {}) => {
            const token = cookies.get('XSRF-TOKEN')
            if (method !== 'GET' && !token && !('X-XSRF-TOKEN' in headers)) await request('GET', '/api/auth/status')
            const response = await plugged.app.request('http://plugged.test' + path, {
                method,
                headers: {Cookie: [...cookies].map(([name, value]) => name + '=' + value).join('; '), 'X-XSRF-TOKEN': cookies.get('XSRF-TOKEN') || '', 'Content-Type': 'application/json', ...headers},
                ...(body === undefined || method === 'GET' ? {} : {body: typeof body === 'string' ? body : JSON.stringify(body)}),
            })
            for (const line of response.headers.getSetCookie()) {
                const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)
                if (/max-age=0/i.test(line)) cookies.delete(name)
                else cookies.set(name, value)
            }
            const text = await response.text()
            return {status: response.status, headers: response.headers, text, body: /json/.test(response.headers.get('content-type') || '') && text ? JSON.parse(text) : null}
        }
        return {
            request,
            get: (path, headers) => request('GET', path, undefined, headers),
            post: (path, body, headers) => request('POST', path, body, headers),
            put: (path, body, headers) => request('PUT', path, body, headers),
            delete: (path, body, headers) => request('DELETE', path, body, headers),
        }
    }
    let admin
    /** The administrator, signed in (made at the first call). */
    const signedIn = async () => {
        if (admin) return admin
        admin = visitor()
        const {body} = await admin.post('/api/auth/setup', {name: 'An', surname: 'Beheer', password: 'geheim123', setupKey: 'sleutel'})
        return (admin = {...admin, id: body.id})
    }
    /** A user <name>@example.be, approved and signed in. */
    const user = async (name) => {
        const boss = await signedIn(),
            person = visitor(),
            email = name + '@example.be'
        const {body} = await person.post('/api/auth/register', {name, surname: 'Test', email, password: 'geheim123'})
        await boss.post('/api/admin/users/' + body.id + '/approve', {})
        await person.post('/api/auth/login', {email, password: 'geheim123'})
        return {...person, id: body.id}
    }
    return {plugged, visitor, signedIn, user}
}
