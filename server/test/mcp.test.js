// SPDX-License-Identifier: AGPL-3.0-only
// The MCP endpoint as an assistant uses it: the protocol in its two generations, and the tools on a small house.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {test} from 'node:test'
import {TOOLS} from '../src/ai/tools/index.js'
import {start} from './helpers.js'

const VERSION = '2026-07-28'
const node = (id, type, children = [], extra = {}) => ({id, type, label: '', info: '', ...extra, children})
const HOUSE = {
    name: 'Woning',
    een: [
        {
            id: 'e1',
            name: 'Kast berging',
            tree: [
                node('a', 'aansluiting', [
                    node('b', 'bord', [
                        node('k1', 'kring', [node('s1', 'stopcontact_pekid', [], {label: 'spoelbak'}), node('s2', 'stopcontact_pekid', [], {label: 'eiland'})], {p: {tekst: 'Keuken', amp: 20, curve: 'C', polen: 2}}),
                        node('k2', 'kring', [node('o', 'oven', [], {label: 'oven'}), node('r', 'relais', [node('l', 'lichtpunt', [], {label: 'lamp'})], {label: 'VR1'})], {p: {tekst: 'Oven', amp: 20, curve: 'C', polen: 2}}),
                    ]),
                ]),
            ],
        },
    ],
    sit: [{id: 'p1', name: 'Gelijkvloers', walls: [], items: [{id: 'x1', kind: 'sym', type: 'stopcontact_pekid', x: 50, y: 50, r: 0, s: 7}]}],
    wire: [],
    footer: {},
}
const assistant = async () => {
    const world = start()
    const user = await world.signedIn(),
        {key} = (await user.post('/api/ai/keys', {name: 'proef', days: 30})).body,
        {id} = (await user.post('/api/projects', HOUSE)).body
    let number = 0
    const modern = async (method, params = {}, headers = {}) => {
        const response = await world.plugged.app.request('http://plugged.test/mcp', {
            method: 'POST',
            headers: {Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': VERSION, 'Mcp-Method': method, ...(params.name ? {'Mcp-Name': params.name} : {}), ...headers},
            body: JSON.stringify({jsonrpc: '2.0', id: ++number, method, params: {...params, _meta: {'io.modelcontextprotocol/protocolVersion': VERSION, 'io.modelcontextprotocol/clientCapabilities': {}}}}),
        })
        return {status: response.status, body: await response.json()}
    }
    const call = async (name, args) => (await modern('tools/call', {name, arguments: {project_id: id, ...args}})).body.result
    return {...world, user, key, id, modern, call, value: async (name, args) => (await call(name, args)).structuredContent}
}

test('the stateless protocol: every request stands on its own', async () => {
    const {modern} = await assistant(),
        discovered = await modern('server/discover')
    assert.equal(discovered.status, 200)
    assert.ok(discovered.body.result.supportedVersions.includes(VERSION))
    assert.equal(discovered.body.result.resultType, 'complete')
    const {tools, ttlMs, cacheScope} = (await modern('tools/list')).body.result
    assert.deepEqual(tools.map((tool) => tool.name), TOOLS.map((tool) => tool.name))
    assert.ok(ttlMs > 0 && cacheScope === 'public')
    // what the headers say has to be what the body says; an unknown method and version are named as such
    assert.equal((await modern('tools/list', {}, {'Mcp-Method': 'tools/call'})).body.error.code, -32020)
    assert.equal((await modern('bestaat/niet')).status, 404)
    assert.equal((await modern('tools/list', {}, {'MCP-Protocol-Version': '1900-01-01'})).status, 400)
})
test('an older program with a handshake still works', async () => {
    const {plugged, key} = await assistant(),
        send = async (body) => {
            const response = await plugged.app.request('http://plugged.test/mcp', {method: 'POST', headers: {Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream'}, body: JSON.stringify({jsonrpc: '2.0', id: 1, ...body})}),
                text = await response.text()
            return JSON.parse(/^data: (.*)$/m.exec(text)?.[1] ?? text).result
        }
    const hello = await send({method: 'initialize', params: {protocolVersion: '2025-11-25', capabilities: {}, clientInfo: {name: 'oud', version: '1'}}})
    assert.equal(hello.protocolVersion, '2025-11-25')
    assert.equal((await send({method: 'tools/list'})).tools.length, TOOLS.length)
})
test('without a key, with a wrong one, or from a page of another site there is no way in', async () => {
    const {plugged, key} = await assistant(),
        ask = (headers) => plugged.app.request('http://plugged.test/mcp', {method: 'POST', headers, body: '{}'})
    const refused = await ask({})
    assert.equal(refused.status, 401)
    assert.match(refused.headers.get('www-authenticate'), /resource_metadata="http:\/\/plugged\.test\/\.well-known\/oauth-protected-resource\/mcp"/)
    assert.equal((await ask({Authorization: 'Bearer plg_fout'})).status, 401)
    assert.equal((await ask({Authorization: 'Bearer ' + key, Origin: 'https://elders.example'})).status, 403)
})
test('a test with the breaker off: what the user said, and tested only when he confirms it', async () => {
    const {value, call} = await assistant()
    const half = await value('record_test', {circuit: 'Keuken', off: ['s1']})
    assert.equal(half.counts_as_tested, false)
    assert.match(half.why_not, /1 point/)
    // everything went off, but nobody confirmed it
    const taps = await value('record_test', {circuit: 'k1', off: ['s2']})
    assert.equal(taps.counts_as_tested, false)
    assert.match(taps.why_not, /confirmed_by/)
    const done = await value('record_test', {circuit: 'k1', everything_off: true, confirmed_by: 'Jan', date: '2026-12-29'})
    assert.equal(done.counts_as_tested, true)
    assert.equal(done.next_to_test.id, 'k2')
    assert.equal(done.circuit.tested_on, '2026-12-29')
    // something that stayed on takes the proof away; a point of another circuit has to be moved first
    assert.equal((await value('record_test', {circuit: 'k1', off: ['s1'], stayed_on: ['s2'], confirmed_by: 'Jan'})).counts_as_tested, false)
    const elsewhere = await call('record_test', {circuit: 'k1', off: ['o'], confirmed_by: 'Jan'})
    assert.equal(elsewhere.isError, true)
    assert.match(elsewhere.content[0].text, /now on Oven.*move_point/)
})
test('the drawing put right: a loose symbol, a new point, and a lamp that goes along with its relay', async () => {
    const {value, call, plugged, id} = await assistant()
    await value('confirm_circuit', {circuit: 'k1', confirmed_by: 'Jan'})
    const added = await value('add_point', {circuit: 'k1', loose_symbol: 'x1', name: 'hoek'})
    assert.equal(added.circuit.status, 'assumed')
    assert.equal(added.circuit.not_seen_yet, 1)
    const moved = await value('move_point', {point: 'l', to_circuit: 'k1'})
    assert.ok(moved.to.points.some((point) => point.id === 'l' && point.controlled_by === 'VR1'))
    assert.equal((await value('add_point', {circuit: 'k2', kind: 'light', name: 'nieuw'})).circuit.points.length, 2)
    assert.equal((await call('remove_point', {point: 'bestaatniet'})).isError, true)
    // the symbol of the plan belongs to the new point now
    const {document} = plugged.projects.read(plugged.accounts.findByEmail('admin@example.be'), id)
    assert.equal(JSON.parse(document).sit[0].items[0].node, added.point)
})
test('some of a frame, a note that is settled, and where the breaker sits', async () => {
    const {value, call} = await assistant()
    const three = await value('add_point', {circuit: 'k1', kind: 'socket', name: 'werkblad', count: 3}),
        split = await value('split_point', {point: three.point, count: 2})
    assert.deepEqual(split.circuit.points.filter((point) => point.name === 'werkblad').map((point) => point.count ?? 1), [2, 1])
    assert.match((await call('split_point', {point: 's1', count: 2})).content[0].text, /stands for 1/)
    await value('write_notes', {circuit: 'k1', ask: 'ook de trap?', fix: 'losse draad', by: 'Jan'})
    const settled = await value('write_notes', {circuit: 'k1', done: ['trap']})
    assert.equal(settled.circuit.ask, undefined)
    assert.deepEqual(settled.circuit.fix, ['losse draad'])
    assert.match(settled.circuit.settled_notes[0], /^ook de trap\? \(/)
    assert.match((await call('write_notes', {circuit: 'k1', done: ['trap']})).content[0].text, /no open note.*losse draad/)
    const placed = await value('update_circuits', {circuits: ['k1'], row: 2, place: 4})
    assert.equal(placed.circuits[0].in_board, 'row 2, place 4')
    assert.match((await value('get_overview')).next_to_test.why, /./)
})
test('a whole document: never tested by itself, and put together with what somebody else saved', async () => {
    const {value, call, user, id} = await assistant(),
        {version, document} = await value('get_project')
    const sneaky = await call('save_project', {version, document: {...document, checks: {k1: {status: 'tested', off: ['s1', 's2']}}}})
    assert.equal(sneaky.isError, true)
    assert.match(sneaky.content[0].text, /k1.*Only the user/)
    // he renames the project while the assistant fills in the title block, both from the same version
    await user.put('/api/projects/' + id, {...HOUSE, een: [{...HOUSE.een[0], name: 'Kast garage'}]}, {'If-Match': '"' + version + '"'})
    const saved = await value('save_project', {version, document: {...document, footer: {gemeente: 'Gent'}}})
    assert.equal(saved.version, version + 2)
    const after = (await value('get_project')).document
    assert.deepEqual([after.een[0].name, after.footer.gemeente], ['Kast garage', 'Gent'])
    const clash = await call('save_project', {version, document: {...document, een: [{...document.een[0], name: 'Iets anders'}]}})
    assert.match(clash.content[0].text, /somebody saved/)
})
test('several changes in one go: all of them or none', async () => {
    const {value, call} = await assistant()
    const refused = await call('edit_schema', {steps: [{op: 'add', type: 'kring', under: 'b', properties: {tekst: 'Nieuw'}}, {op: 'delete', id: 'k1'}]})
    assert.match(refused.content[0].text, /step 2.*with_children.*Nothing was changed/)
    assert.equal((await value('list_circuits')).count, 2)
    const {ids} = await value('edit_schema', {steps: [{op: 'add', ref: 'n', type: 'kring', under: 'b', properties: {tekst: 'Nieuw'}}, {op: 'add', type: 'stopcontact', under: 'n'}]})
    const made = await value('get_circuit', {circuit: ids[0]})
    // nothing that nobody said: no letter, rating or cable
    assert.deepEqual([made.circuit, made.breaker, made.cable], ['Nieuw', 'B?', undefined])
})
test('somebody else sees nothing of it, and a student in educational mode has no assistant', async () => {
    const {user: admin, plugged, user: _user, id, ...world} = await assistant(),
        els = await world.visitor && (await (async () => {
            const person = world.visitor()
            const {body} = await person.post('/api/auth/register', {name: 'Els', surname: 'Test', email: 'els@example.be', password: 'geheim123'})
            await admin.post('/api/admin/users/' + body.id + '/approve', {})
            await person.post('/api/auth/login', {email: 'els@example.be', password: 'geheim123'})
            return {...person, id: body.id}
        })()),
        account = () => plugged.accounts.find(els.id)
    assert.match(plugged.mcp.run(account(), 'get_overview', {project_id: id}).content[0].text, /not found|does not exist|no project/i)
    const group = (await admin.post('/api/admin/groups', {name: 'Klas'})).body.id
    await admin.put(`/api/admin/groups/${group}/members/${els.id}`, {})
    await admin.put(`/api/groups/${group}/educational`, {educational: true})
    assert.match(plugged.mcp.run(account(), 'list_projects').content[0].text, /educational mode/)
})
test('signing in: the user agrees, the code works once, and a used refresh key does not', async () => {
    const {user, plugged, visitor} = await assistant(),
        redirect = 'http://127.0.0.1:4711/callback',
        program = visitor(),
        verifier = 'v'.repeat(50),
        challenge = createHash('sha256').update(verifier).digest('base64url')
    const {client_id: client} = (await program.post('/oauth/register', {client_name: 'Proef', redirect_uris: ['http://127.0.0.1/callback']})).body
    assert.equal((await program.post('/oauth/register', {client_name: 'Fout', redirect_uris: ['http://elders.example/x']})).body.error, 'invalid_redirect_uri')
    const {redirect: target} = (await user.post('/api/ai/authorize', {client_id: client, redirect_uri: redirect, state: 's', approve: 'true', code_challenge: challenge, code_challenge_method: 'S256'})).body,
        answer = new URL(target).searchParams
    assert.deepEqual([answer.get('state'), answer.get('iss')], ['s', 'http://plugged.test'])
    const token = (fields) => program.request('POST', '/oauth/token', new URLSearchParams(fields).toString(), {'Content-Type': 'application/x-www-form-urlencoded'}),
        exchange = {grant_type: 'authorization_code', code: answer.get('code'), code_verifier: verifier, client_id: client, redirect_uri: redirect}
    const keys = (await token(exchange)).body
    assert.equal((await token(exchange)).body.error, 'invalid_grant')
    assert.ok(plugged.assistants.userOf(keys.access_token))
    assert.equal(plugged.assistants.userOf(keys.refresh_token), null)
    const next = (await token({grant_type: 'refresh_token', refresh_token: keys.refresh_token, client_id: client})).body
    assert.equal(plugged.assistants.userOf(keys.access_token), null)
    assert.equal((await token({grant_type: 'refresh_token', refresh_token: keys.refresh_token})).body.error, 'invalid_grant')
    // he ends it himself
    const {connections} = (await user.get('/api/ai')).body,
        connection = connections.find((entry) => entry.name === 'Proef')
    assert.equal((await user.delete('/api/ai/connections/' + connection.id)).status, 204)
    assert.equal(plugged.assistants.userOf(next.access_token), null)
})
