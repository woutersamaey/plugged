// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {start} from './helpers.js'

test('the first start, registering, approving and signing in', async () => {
    const {visitor, plugged} = start({PLUGGED_PAYPAL_URL: 'https://paypal.example/donate'})
    const admin = visitor()
    assert.deepEqual((await admin.get('/api/info')).body, {donateUrl: 'https://paypal.example/donate', contactEmail: 'admin@example.be'})
    assert.deepEqual((await admin.get('/api/auth/status')).body, {setupRequired: true, adminEmail: 'admin@example.be', user: null})
    assert.equal((await admin.post('/api/auth/setup', {name: 'An', surname: 'Beheer', password: 'geheim123', setupKey: 'fout'})).status, 403)
    const made = await admin.post('/api/auth/setup', {name: 'An', surname: 'Beheer', password: 'geheim123', setupKey: 'sleutel'})
    assert.equal(made.status, 200)
    assert.equal(made.body.admin, true)
    const jan = visitor(),
        details = {name: 'Jan', surname: 'Peeters', email: ' Jan@Example.be ', password: 'geheim123'}
    assert.equal((await jan.post('/api/auth/register', details)).body.email, 'jan@example.be')
    assert.equal((await visitor().post('/api/auth/register', details)).body.messageKey, 'auth.emailTaken')
    assert.equal((await jan.post('/api/auth/login', details)).body.messageKey, 'auth.notApproved')
    const id = plugged.accounts.findByEmail('jan@example.be').id
    assert.equal((await jan.post('/api/admin/users/' + id + '/approve', {})).status, 401)
    assert.equal((await admin.post('/api/admin/users/' + id + '/approve', {})).body.approved, true)
    assert.equal((await jan.post('/api/auth/login', details)).body.loginCount, 1)
    assert.equal((await jan.get('/api/admin/users')).status, 403)
    // the session ends with the approval of the account, or with a new password
    assert.equal((await jan.get('/api/projects')).status, 200)
    const {password} = (await admin.post('/api/admin/users/' + id + '/password', {})).body
    assert.equal((await jan.get('/api/projects')).status, 401)
    assert.equal((await jan.post('/api/auth/login', {email: 'jan@example.be', password})).body.mustChangePassword, true)
    assert.equal((await jan.get('/api/projects')).body.messageKey, 'auth.passwordChangeRequired')
    assert.equal((await jan.put('/api/auth/password', {currentPassword: password, newPassword: 'nieuwgeheim'})).status, 200)
    assert.equal((await jan.get('/api/projects')).status, 200)
    await jan.post('/api/auth/logout', {})
    assert.equal((await jan.get('/api/projects')).status, 401)
})
test('a request without the token of the page is refused, and too many wrong passwords lock an account', async () => {
    const {visitor, signedIn} = start()
    await signedIn()
    const other = visitor()
    await other.get('/api/auth/status')
    assert.equal((await other.request('POST', '/api/auth/login', {email: 'admin@example.be', password: 'geheim123'}, {'X-XSRF-TOKEN': ''})).status, 403)
    for (let attempt = 0; attempt < 4; attempt++) assert.equal((await other.post('/api/auth/login', {email: 'admin@example.be', password: 'fout'})).status, 401)
    assert.equal((await other.post('/api/auth/login', {email: 'admin@example.be', password: 'fout'})).status, 423)
    assert.equal((await other.post('/api/auth/login', {email: 'admin@example.be', password: 'geheim123'})).status, 423)
    // an address without an account answers the same
    for (let attempt = 0; attempt < 4; attempt++) assert.equal((await other.post('/api/auth/login', {email: 'niemand@example.be', password: 'fout'})).status, 401)
    assert.equal((await other.post('/api/auth/login', {email: 'niemand@example.be', password: 'fout'})).status, 423)
})
test('projects: versions, history, trash, and who may do what', async () => {
    const {signedIn, user} = start()
    const admin = await signedIn(),
        jan = await user('jan'),
        els = await user('els')
    const document = {een: [{id: 'e1', name: 'Kast', tree: []}], footer: {titel: 'Huis'}},
        {id, version} = (await jan.post('/api/projects?name=Huis', document)).body
    assert.equal(version, 0)
    assert.deepEqual((await jan.get('/api/projects/' + id)).body, document)
    assert.equal((await jan.put('/api/projects/' + id, document)).status, 428)
    const saved = await jan.put('/api/projects/' + id + '?name=Huis', {...document, footer: {titel: 'Nieuw'}}, {'If-Match': '"0"'})
    assert.equal(saved.status, 204)
    assert.equal(saved.headers.get('etag'), '"1"')
    assert.equal((await jan.put('/api/projects/' + id, document, {'If-Match': '"0"'})).body.messageKey, 'project.changedElsewhere')
    assert.deepEqual((await jan.get('/api/projects/' + id + '/versions')).body.map((entry) => [entry.version, entry.savedBy, entry.current]), [[1, 'jan Test', true], [0, 'jan Test', false]])
    assert.equal((await jan.post('/api/projects/' + id + '/versions/0/restore', {})).body.version, 2)
    // somebody else does not see it, until it is shared with a group of his
    assert.equal((await els.get('/api/projects/' + id)).status, 404)
    const group = (await admin.post('/api/admin/groups', {name: 'Thuis'})).body.id
    for (const person of [jan, els]) await admin.put('/api/admin/groups/' + group + '/members/' + person.id, {})
    assert.equal((await els.put('/api/projects/' + id + '/groups', {groupIds: [group]})).status, 404)
    assert.deepEqual((await jan.put('/api/projects/' + id + '/groups', {groupIds: [group]})).body.groups, [{id: group, name: 'Thuis'}])
    assert.deepEqual((await els.get('/api/projects/summaries')).body.map(({mine, canManage}) => ({mine, canManage})), [{mine: false, canManage: false}])
    assert.equal((await els.delete('/api/projects/' + id)).status, 403)
    assert.equal((await els.post('/api/projects/' + id + '/presence', {window: 'w1', editing: true, seq: 1})).body.version, 2)
    assert.deepEqual((await jan.post('/api/projects/' + id + '/presence', {window: 'w2', editing: false, seq: 1})).body.others.map(({name, editing, me}) => ({name, editing, me})), [{name: 'els Test', editing: true, me: false}])
    // the trash, and gone for good
    await jan.delete('/api/projects/' + id)
    assert.equal((await els.get('/api/projects/' + id)).status, 404)
    assert.equal((await jan.get('/api/projects/trash')).body.length, 1)
    assert.equal((await jan.post('/api/projects/' + id + '/untrash', {})).body.id, id)
    assert.equal((await jan.post('/api/projects', [1, 2])).body.messageKey, 'project.invalidStructure')
    assert.equal((await jan.post('/api/projects', {checks: {k: {status: 'getest'}}})).body.messageKey, 'project.invalidStructure')
})
test('the code of the QR sticker: only with its secret, and only the newest one', async () => {
    const {signedIn, visitor} = start()
    const admin = await signedIn(),
        {id} = (await admin.post('/api/projects', {een: []})).body,
        {key} = (await admin.get('/api/projects/' + id + '/qr-key')).body,
        scan = (secret) => visitor().get('/api/public/schemas/' + id, {'X-Schema-Key': secret})
    assert.equal((await scan(key)).status, 200)
    assert.equal((await scan('fout')).status, 404)
    const next = (await admin.post('/api/projects/' + id + '/qr-key', {})).body.key
    assert.equal((await scan(key)).status, 404)
    assert.equal((await scan(next)).status, 200)
})

test('a setting with a typing error stops the server at the start, and a request that is too large says how much fits', async () => {
    assert.throws(() => start({PLUGGED_LOG_LEVEL: 'WARNING'}), /PLUGGED_LOG_LEVEL is one of DEBUG, INFO/)
    assert.throws(() => start({PLUGGED_FORWARD_HEADERS: 'off'}), /native, none/)
    assert.throws(() => start({PLUGGED_SESSION_TIMEOUT: 'lang'}), /not a duration/)
    const {signedIn} = start({PLUGGED_MAX_REQUEST_SIZE: '1MB'}),
        user = await signedIn(),
        {status, body} = await user.post('/api/projects', {name: 'x'.repeat(1_100_000)}, {'Accept-Language': 'nl'})
    assert.deepEqual([status, body.messageKey, body.detail, body.maxBytes], [413, 'request.tooLarge', 'Dit is te groot om te bewaren (hoogstens 1 MB)', 1024 * 1024])
})

test('a strange address is no error, groups have to be a list, and the headers of a proxy only count when there is one', async () => {
    const lines = [],
        world = start({}, {log: Object.fromEntries(['debug', 'info', 'warn', 'error'].map((level) => [level, (line) => lines.push(line)]))}),
        user = await world.signedIn()
    assert.equal((await user.get('/%')).status, 404)
    assert.equal((await user.get('/x%0Avalse regel%')).status, 404)
    assert.ok(!lines.some((line) => /valse regel/.test(line)))
    const {id} = (await user.post('/api/projects', {name: 'x'})).body
    assert.equal((await user.put(`/api/projects/${id}/groups`, {groupIds: 'alles'})).status, 400)
    const base = async (env) => (await (await start({...env}).plugged.app.request('http://plugged.test/.well-known/oauth-protected-resource', {headers: {'X-Forwarded-Host': 'elders.example', 'X-Forwarded-Proto': 'https'}})).json()).resource
    assert.equal(await base({}), 'http://plugged.test/mcp')
    assert.equal(await base({PLUGGED_FORWARD_HEADERS: 'native'}), 'https://elders.example/mcp')
})
