// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {start} from './helpers.js'

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const issueBody = (kind, date, creditFor = null) => ({
    kind,
    date,
    total: '121.00',
    clientName: 'Klant BV',
    projectId: 7,
    ...(creditFor == null ? {} : {creditFor}),
    document: {lines: []},
})

test('professional switch is off by default and required to create clients, invoices and sign requests', async () => {
    const {user} = start()
    const alice = await user('alice')
    assert.equal((await alice.get('/api/account/professional')).body.professional, false)
    assert.equal((await alice.get('/api/auth/status')).body.user.professional, false)
    const c = await alice.post('/api/customers', {document: {name: 'Klant BV'}})
    assert.equal(c.status, 403)
    assert.equal(c.body.messageKey, 'business.notProfessional')
    assert.equal((await alice.post('/api/invoices', issueBody('invoice', '2026-12-01'))).status, 403)
    assert.equal((await alice.post('/api/sign-requests', {projectId: 7, document: {}})).status, 403)

    assert.equal((await alice.put('/api/account/professional', {professional: true})).body.professional, true)
    assert.equal((await alice.get('/api/auth/status')).body.user.professional, true)
    const exported = (await alice.get('/api/account/export')).body
    assert.equal(exported.account.professional, true)
    assert.ok(Array.isArray(exported.customers))
    assert.ok(Array.isArray(exported.invoices))
    assert.ok(Array.isArray(exported.signRequests))
})

test('clients are own, validated and manageable', async () => {
    const {user} = start()
    const alice = await user('alice'),
        bob = await user('bob')
    await alice.put('/api/account/professional', {professional: true})
    await bob.put('/api/account/professional', {professional: true})

    assert.equal((await alice.post('/api/customers', {document: {name: ' '}})).body.messageKey, 'customer.nameRequired')
    assert.equal((await alice.post('/api/customers', {document: [1]})).body.messageKey, 'customer.invalid')
    const created = await alice.post('/api/customers', {document: {name: 'Voorbeeld BV', vat: 'BE0123456749'}})
    assert.equal(created.status, 201)
    const id = created.body.id
    assert.equal((await alice.put('/api/customers/' + id, {document: {name: 'Andere BV'}})).body.name, 'Andere BV')
    const list = (await alice.get('/api/customers')).body
    assert.equal(list.length, 1)
    assert.equal(list[0].document.name, 'Andere BV')
    assert.deepEqual((await bob.get('/api/customers')).body, [])
    assert.equal((await bob.put('/api/customers/' + id, {document: {name: 'x'}})).status, 404)
    assert.equal((await bob.delete('/api/customers/' + id)).status, 404)
    assert.equal((await alice.delete('/api/customers/' + id)).status, 204)
    assert.deepEqual((await alice.get('/api/customers')).body, [])
})

test('invoices are numbered per series in date order, validate dates strictly and never change', async () => {
    const {user} = start()
    const alice = await user('alice'),
        bob = await user('bob')
    await alice.put('/api/account/professional', {professional: true})
    await bob.put('/api/account/professional', {professional: true})

    // strict date validation (no JS Date rollover)
    assert.equal((await alice.post('/api/invoices', issueBody('invoice', '2026-02-30'))).body.messageKey, 'invoice.invalidDate')
    assert.equal((await alice.post('/api/invoices', issueBody('invoice', '2026-02-29'))).body.messageKey, 'invoice.invalidDate')

    const firstRes = await alice.post('/api/invoices', issueBody('invoice', '2026-12-01'))
    assert.equal(firstRes.status, 201)
    assert.equal(firstRes.body.number, 'F2026-0001')
    const first = firstRes.body.id
    assert.equal((await alice.post('/api/invoices', issueBody('invoice', '2026-12-03'))).body.number, 'F2026-0002')

    // cannot be dated before last of series
    const earlier = await alice.post('/api/invoices', {kind: 'invoice', date: '2026-12-02', total: '10', document: {}})
    assert.equal(earlier.status, 409)
    assert.equal(earlier.body.messageKey, 'invoice.dateBeforeLast')

    // new year and another user each get their own series
    assert.equal((await alice.post('/api/invoices', issueBody('invoice', '2027-01-02'))).body.number, 'F2027-0001')
    assert.equal((await bob.post('/api/invoices', issueBody('invoice', '2026-12-01'))).body.number, 'F2026-0001')

    // credit notes require an own invoice (not missing, not someone else's, not another credit note)
    assert.equal((await alice.post('/api/invoices', issueBody('credit', '2026-12-05'))).status, 400)
    assert.equal((await bob.post('/api/invoices', issueBody('credit', '2026-12-05', first))).status, 404)
    const credit = await alice.post('/api/invoices', issueBody('credit', '2026-12-05', first))
    assert.equal(credit.status, 201)
    assert.equal(credit.body.number, 'C2026-0001')
    assert.equal((await alice.post('/api/invoices', issueBody('credit', '2026-12-06', credit.body.id))).body.messageKey, 'invoice.creditWithoutInvoice')

    // listing, filtering, access and paid date
    assert.equal((await alice.get('/api/invoices?project=7')).body.length, 4)
    assert.equal((await alice.get('/api/invoices')).body[0].number, 'F2027-0001')
    assert.equal((await bob.get('/api/invoices/' + first)).status, 404)
    assert.equal((await alice.put('/api/invoices/' + first + '/paid', {paid: '2026-02-30'})).status, 400)
    assert.equal((await alice.put('/api/invoices/' + first + '/paid', {paid: '2026-12-20'})).body.paid, '2026-12-20')
    const full = (await alice.get('/api/invoices/' + first)).body
    assert.equal(full.paid, '2026-12-20')
    assert.ok(Array.isArray(full.document.lines))
    assert.equal((await alice.put('/api/invoices/' + first + '/paid', {paid: null})).body.paid, null)

    // invalid kind, total, project query param and oversized document (> 2 MB)
    assert.equal((await alice.post('/api/invoices', {kind: 'other', date: '2026-12-06', total: '10', document: {}})).body.messageKey, 'invoice.invalid')
    assert.equal((await alice.post('/api/invoices', {kind: 'invoice', date: '2026-12-06', total: '10.123', document: {}})).body.messageKey, 'invoice.invalid')
    assert.equal((await alice.get('/api/invoices?project=abc')).status, 400)
    const huge = await alice.post('/api/invoices', {kind: 'invoice', date: '2027-01-03', total: '10', document: {pad: 'x'.repeat(2_000_000)}})
    assert.equal(huge.status, 413)
    assert.equal(huge.body.messageKey, 'invoice.tooLarge')

    // switching professional off keeps issued invoices readable
    await alice.put('/api/account/professional', {professional: false})
    assert.equal((await alice.get('/api/invoices')).body.length, 4)
})

test('the client signs an offerte once by link without an account, and links expire after 30 days', async () => {
    let clock = Date.parse('2026-12-01T10:00:00.000Z')
    const {user, visitor} = start({}, {now: () => clock})
    const alice = await user('alice'),
        bob = await user('bob')
    await alice.put('/api/account/professional', {professional: true})

    const created = await alice.post('/api/sign-requests', {projectId: 7, document: {details: {number: 'OFF-1'}}})
    assert.equal(created.status, 201)
    const {id, token} = created.body

    // client opens link without an account
    const client = visitor()
    const opened = await client.get('/api/public/sign/' + token)
    assert.equal(opened.status, 200)
    assert.match(opened.headers.get('cache-control') || '', /no-store/)
    assert.equal(opened.body.document.details.number, 'OFF-1')
    assert.equal(opened.body.signedAt, null)
    assert.equal((await client.get('/api/public/sign/nothing')).status, 404)

    // missing CSRF on public sign POST is 403
    assert.equal((await visitor().request('POST', '/api/public/sign/' + token, {name: 'A', signature: PNG}, {'X-XSRF-TOKEN': ''})).status, 403)

    // validation and signing once
    assert.equal((await client.post('/api/public/sign/' + token, {name: 'A. Klant', signature: 'data:text/html,x'})).body.messageKey, 'signing.invalidSignature')
    assert.equal((await client.post('/api/public/sign/' + token, {name: ' ', signature: PNG})).body.messageKey, 'signing.nameRequired')
    const signed = await client.post('/api/public/sign/' + token, {name: 'A. Klant', signature: PNG})
    assert.equal(signed.status, 200)
    assert.equal(signed.body.signerName, 'A. Klant')
    assert.ok(signed.body.signedAt)
    assert.equal((await client.post('/api/public/sign/' + token, {name: 'B', signature: PNG})).status, 409)

    // owner sees the signature; other user sees nothing and cannot delete
    const reqs = (await alice.get('/api/sign-requests?project=7')).body
    assert.equal(reqs[0].signerName, 'A. Klant')
    assert.match(reqs[0].signature, /^data:image\/png/)
    assert.equal((await alice.get('/api/sign-requests')).status, 400)
    assert.deepEqual((await bob.get('/api/sign-requests?project=7')).body, [])
    assert.equal((await bob.delete('/api/sign-requests/' + id)).status, 404)

    // unknown or overlong token -> 404; oversized sign document -> 413
    assert.equal((await client.get('/api/public/sign/' + 'a'.repeat(65))).status, 404)
    const hugeSign = await alice.post('/api/sign-requests', {projectId: 7, document: {pad: 'x'.repeat(2_000_000)}})
    assert.equal(hugeSign.status, 413)
    assert.equal(hugeSign.body.messageKey, 'signing.tooLarge')

    // second unsigned request expires after 30 days (410 Gone); already-signed request stays readable
    const second = (await alice.post('/api/sign-requests', {projectId: 7, document: {details: {number: 'OFF-2'}}})).body
    clock += 31 * 86_400_000
    const expired = await client.get('/api/public/sign/' + second.token)
    assert.equal(expired.status, 410)
    assert.equal(expired.body.title, 'Gone')
    assert.equal(expired.body.messageKey, 'signing.expired')
    assert.equal((await client.post('/api/public/sign/' + second.token, {name: 'Laat', signature: PNG})).status, 410)
    assert.equal((await client.get('/api/public/sign/' + token)).status, 200)

    // withdrawing removes the link (re-authenticate because 31 days passed the 8h session timeout)
    await alice.post('/api/auth/login', {email: 'alice@example.be', password: 'geheim123'})
    assert.equal((await alice.delete('/api/sign-requests/' + id)).status, 204)
    assert.equal((await client.get('/api/public/sign/' + token)).status, 404)
})
