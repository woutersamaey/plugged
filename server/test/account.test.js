// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {start} from './helpers.js'

const BOX = {t: 'rect', x: 2, y: 2, w: 10, h: 8}

test('account export holds all user data (including trashed projects, symbols, price lists and business data) without password', async () => {
    const {signedIn, user} = start()
    const admin = await signedIn(),
        jan = await user('jan'),
        els = await user('els')
    const team = (await admin.post('/api/admin/groups', {name: 'Team'})).body.id
    await admin.put('/api/admin/groups/' + team + '/owners/' + jan.id, {})
    await admin.put('/api/admin/groups/' + team + '/members/' + els.id, {})
    await jan.put('/api/account/professional', {professional: true})
    await jan.put('/api/account/theme', {theme: 'werkbank'})
    await jan.put('/api/account/rules', {disabled: ['kring.light', 'spd']})

    // own project (shared) and trashed project; Els's shared project must NOT appear in Jan's export
    const p1 = (await jan.post('/api/projects?name=Woning Jan', {footer: {titel: 'Mijn huis'}})).body.id
    await jan.put('/api/projects/' + p1 + '/groups', {groupIds: [team]})
    const p2 = (await jan.post('/api/projects?name=Prullenbak', {een: []})).body.id
    await jan.delete('/api/projects/' + p2)
    const elsProject = (await els.post('/api/projects?name=Van Els', {een: []})).body.id
    await els.put('/api/projects/' + elsProject + '/groups', {groupIds: [team]})

    // own symbol, price list, customer, invoice and sign request
    await jan.put('/api/symbols/custom:jan', {name: 'Lamp van Jan', cat: 'Eigen', parents: [], place: true, shapes: [BOX], groups: [{id: team}]})
    await jan.post('/api/price-lists', {name: 'Tarieven', document: {margin: 10}, groupIds: [team]})
    await jan.post('/api/customers', {document: {name: 'Klant Jan'}})
    await jan.post('/api/invoices', {kind: 'invoice', date: '2026-12-01', total: '50.00', clientName: 'Klant Jan', projectId: p1, document: {lines: []}})
    await jan.post('/api/sign-requests', {projectId: p1, document: {details: {number: 'OFF-1'}}})

    const res = await jan.get('/api/account/export')
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-disposition') || '', /attachment; filename="plugged-mijn-gegevens\.json"/)
    assert.ok(!res.text.includes('password') && !res.text.includes('$2a$') && !res.text.includes('$2b$'))
    const data = res.body
    assert.equal(data.application, 'Plugged')
    assert.ok(data.exportedAt)
    assert.equal(data.account.email, 'jan@example.be')
    assert.equal(data.account.theme, 'werkbank')
    assert.equal(data.account.professional, true)
    assert.deepEqual(data.account.disabledRules, ['kring.light', 'spd'])
    assert.deepEqual(data.groups, [{name: 'Team', owner: true, educational: false}])
    assert.equal(data.projects.length, 2)
    assert.equal(data.projects[0].name, 'Woning Jan')
    assert.deepEqual(data.projects[0].sharedWith, ['Team'])
    assert.equal(data.projects[0].document.footer.titel, 'Mijn huis')
    assert.equal(data.projects[1].name, 'Prullenbak')
    assert.ok(data.projects[1].inTrashSince)
    assert.equal(data.symbols.length, 1)
    assert.equal(data.symbols[0].name, 'Lamp van Jan')
    assert.deepEqual(data.symbols[0].sharedWith, ['Team'])
    assert.equal(data.priceLists.length, 1)
    assert.equal(data.priceLists[0].name, 'Tarieven')
    assert.deepEqual(data.priceLists[0].sharedWith, ['Team'])
    assert.deepEqual(data.customers, [{name: 'Klant Jan'}])
    assert.equal(data.invoices.length, 1)
    assert.equal(data.invoices[0].number, 'F2026-0001')
    assert.ok(Array.isArray(data.invoices[0].document.lines))
    assert.equal(data.signRequests.length, 1)
    assert.equal(data.signRequests[0].project, p1)
})

test('removing the own account removes everything belonging to the user; primary administrator cannot leave', async () => {
    const {signedIn, user, plugged} = start()
    const admin = await signedIn(),
        jan = await user('jan')
    const team = (await admin.post('/api/admin/groups', {name: 'Team'})).body.id
    await admin.put('/api/admin/groups/' + team + '/owners/' + jan.id, {})
    await jan.put('/api/account/professional', {professional: true})
    await jan.post('/api/projects', {})
    const trashed = (await jan.post('/api/projects', {})).body.id
    await jan.delete('/api/projects/' + trashed)
    await jan.put('/api/symbols/custom:jan', {name: 'Lamp', cat: 'Eigen', parents: [], place: true, shapes: [BOX]})
    await jan.post('/api/price-lists', {name: 'Prijzen', document: {}, groupIds: []})
    await jan.post('/api/customers', {document: {name: 'Klant'}})
    await jan.post('/api/invoices', {kind: 'invoice', date: '2026-12-01', total: '10', document: {}})
    await jan.post('/api/sign-requests', {projectId: 1, document: {}})

    // wrong password refused
    assert.equal((await jan.delete('/api/account', {password: 'fout'})).body.messageKey, 'auth.currentPasswordWrong')
    assert.equal((await jan.delete('/api/account', {password: 'geheim123'})).status, 204)
    assert.equal((await jan.get('/api/auth/status')).body.user, null)
    assert.equal(plugged.accounts.findByEmail('jan@example.be'), undefined)
    assert.equal(plugged.db.get('select count(*) as n from projects where owner_id = ?', jan.id).n, 0)
    assert.equal(plugged.db.get("select count(*) as n from symbols where key = 'custom:jan'").n, 0)
    assert.equal(plugged.db.get('select count(*) as n from price_lists where owner_id = ?', jan.id).n, 0)
    assert.equal(plugged.db.get('select count(*) as n from customers where owner_id = ?', jan.id).n, 0)
    assert.equal(plugged.db.get('select count(*) as n from invoices where owner_id = ?', jan.id).n, 0)
    assert.equal(plugged.db.get('select count(*) as n from sign_requests where owner_id = ?', jan.id).n, 0)
    assert.deepEqual((await admin.get('/api/admin/groups')).body[0].members, [])

    // primary administrator cannot remove his account, but a secondary administrator can
    const primary = await admin.delete('/api/account', {password: 'geheim123'})
    assert.equal(primary.status, 409)
    assert.equal(primary.body.messageKey, 'account.primaryCannotLeave')
    const second = await user('second')
    await admin.put('/api/admin/users/' + second.id + '/admin', {admin: true})
    assert.equal((await second.get('/api/account/export')).body.account.theme, 'marine')
    assert.equal((await second.delete('/api/account', {password: 'geheim123'})).status, 204)
})

test('disabled rules and theme preferences per user', async () => {
    const {signedIn, user, visitor} = start()
    const admin = await signedIn(),
        jan = await user('jan')

    // rules: empty, sorted & deduplicated, per-user, validated
    assert.deepEqual((await jan.get('/api/account/rules')).body.disabled, [])
    assert.deepEqual((await jan.put('/api/account/rules', {disabled: ['kring.light', 'spd', 'kring.light', 'docs.cableType']})).body.disabled, ['docs.cableType', 'kring.light', 'spd'])
    assert.deepEqual((await jan.get('/api/account/rules')).body.disabled, ['docs.cableType', 'kring.light', 'spd'])
    assert.deepEqual((await admin.get('/api/account/rules')).body.disabled, [])
    assert.deepEqual((await jan.put('/api/account/rules', {disabled: []})).body.disabled, [])
    for (const bad of [{disabled: ['<script>']}, {disabled: ['a.b.c']}, {disabled: [null]}, {disabled: [123]}, {}]) {
        const res = await jan.put('/api/account/rules', bad)
        assert.equal(res.status, 400)
        assert.equal(res.body.messageKey, 'account.invalidRules')
    }
    assert.equal((await visitor().get('/api/account/rules')).status, 401)

    // theme: marine default, validated, per-user
    assert.equal((await jan.get('/api/account/theme')).body.theme, 'marine')
    assert.equal((await jan.put('/api/account/theme', {theme: 'werkbank'})).body.theme, 'werkbank')
    assert.equal((await jan.get('/api/account/theme')).body.theme, 'werkbank')
    assert.equal((await admin.get('/api/account/theme')).body.theme, 'marine')
    for (const bad of [{theme: 'pink'}, {theme: '<b>'}, {theme: null}, {}]) {
        const res = await jan.put('/api/account/theme', bad)
        assert.equal(res.status, 400)
        assert.equal(res.body.messageKey, 'account.invalidTheme')
    }
    assert.equal((await visitor().get('/api/account/theme')).status, 401)
})
