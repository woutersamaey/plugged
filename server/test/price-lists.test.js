// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {start} from './helpers.js'

const listBody = (name, groupIds = [], document = {articles: [{id: 'socket', price: '3,45'}]}) => ({name, document, groupIds})

test('price lists: own lists, read-only group sharing, versions and validation', async () => {
    const {signedIn, user, visitor} = start()
    const admin = await signedIn(),
        alice = await user('alice'),
        bob = await user('bob'),
        carol = await user('carol')
    const firm = (await admin.post('/api/admin/groups', {name: 'Firma'})).body.id,
        other = (await admin.post('/api/admin/groups', {name: 'Andere'})).body.id
    for (const member of [alice, bob]) await admin.put('/api/admin/groups/' + firm + '/members/' + member.id, {})

    // anonymous rejected
    assert.equal((await visitor().get('/api/price-lists')).status, 401)

    // create and read
    const created = await alice.post('/api/price-lists', listBody('Mijn prijzen', [firm]))
    assert.equal(created.status, 201)
    const id = created.body.id
    const fetched = (await alice.get('/api/price-lists/' + id)).body
    assert.equal(fetched.mine, true)
    assert.equal(fetched.owner, null)
    assert.equal(fetched.version, 0)
    assert.equal(fetched.document.articles[0].price, '3,45')
    assert.deepEqual(fetched.groups, [{id: firm, name: 'Firma'}])

    // group member sees it read-only; outsider gets 404
    const bobList = (await bob.get('/api/price-lists')).body
    assert.equal(bobList.length, 1)
    assert.equal(bobList[0].mine, false)
    assert.match(bobList[0].owner, /alice/)
    assert.equal(bobList[0].document, undefined)
    assert.equal((await bob.put('/api/price-lists/' + id, listBody('x', [], {}), {'If-Match': '"0"'})).status, 403)
    assert.equal((await bob.delete('/api/price-lists/' + id)).status, 403)
    assert.equal((await carol.get('/api/price-lists/' + id)).status, 404)
    assert.deepEqual((await carol.get('/api/price-lists')).body, [])

    // optimistic locking with If-Match
    const saved = await alice.put('/api/price-lists/' + id, listBody('Prijzen 2027', [], {margin: 15}), {'If-Match': '"0"'})
    assert.equal(saved.status, 200)
    assert.equal(saved.body.version, 1)
    assert.equal((await alice.put('/api/price-lists/' + id, listBody('Oud', [], {}), {'If-Match': '"0"'})).body.messageKey, 'priceList.changed')
    assert.equal((await alice.put('/api/price-lists/' + id, listBody('Geen versie', [], {}))).status, 409)
    // no longer shared
    assert.equal((await bob.get('/api/price-lists/' + id)).status, 404)

    // validation: own groups only, non-blank name, object document
    assert.equal((await alice.post('/api/price-lists', listBody('x', [other], {}))).body.messageKey, 'priceList.groupNotAllowed')
    assert.equal((await alice.post('/api/price-lists', listBody(' ', [], {}))).body.messageKey, 'priceList.nameRequired')
    assert.equal((await alice.post('/api/price-lists', listBody('\u0007', [], {}))).body.messageKey, 'priceList.nameRequired')
    assert.equal((await alice.post('/api/price-lists', listBody('x', [], [1]))).body.messageKey, 'priceList.invalid')
    assert.deepEqual((await alice.get('/api/price-lists/groups')).body, [{id: firm, name: 'Firma'}])

    // leaving a group does not lock the owner out of saving a list already shared with it
    const sharedAgain = (await alice.put('/api/price-lists/' + id, listBody('Met firma', [firm], {}), {'If-Match': '"1"'})).body
    await admin.delete('/api/admin/groups/' + firm + '/members/' + alice.id)
    const afterLeave = await alice.put('/api/price-lists/' + id, listBody('Na vertrek', [firm], {margin: 20}), {'If-Match': '"' + sharedAgain.version + '"'})
    assert.equal(afterLeave.status, 200)
    assert.deepEqual(afterLeave.body.groups, [{id: firm, name: 'Firma'}])
    // still cannot share a new list with the group she left
    assert.equal((await alice.post('/api/price-lists', listBody('Nieuw', [firm], {}))).status, 403)

    // student in educational mode gets no shareable groups
    const klas = (await admin.post('/api/admin/groups', {name: 'Klas'})).body.id
    await admin.put('/api/admin/groups/' + klas + '/members/' + bob.id, {})
    await admin.put('/api/groups/' + klas + '/educational', {educational: true})
    assert.deepEqual((await bob.get('/api/price-lists/groups')).body, [])

    // deleting a group unshares lists; owner deletes list
    assert.equal((await admin.delete('/api/admin/groups/' + firm)).status, 204)
    assert.deepEqual((await bob.get('/api/price-lists')).body, [])
    assert.equal((await alice.delete('/api/price-lists/' + id)).status, 204)
    assert.deepEqual((await alice.get('/api/price-lists')).body, [])
})

test('price lists: quota of 50 lists per user', async () => {
    const {user} = start()
    const alice = await user('alice')
    for (let i = 0; i < 50; i++) assert.equal((await alice.post('/api/price-lists', listBody('Lijst ' + i, [], {}))).status, 201)
    const extra = await alice.post('/api/price-lists', listBody('Te veel', [], {}))
    assert.equal(extra.status, 409)
    assert.equal(extra.body.messageKey, 'priceList.tooMany')
})
