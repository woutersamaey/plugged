// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {start} from './helpers.js'

test('groups include created timestamp and sort members by name then surname ignoring case', async () => {
    const {signedIn, visitor} = start()
    const admin = await signedIn()

    const makeUser = async (name, surname, email) => {
        const person = visitor()
        const {body} = await person.post('/api/auth/register', {name, surname, email, password: 'geheim123'})
        await admin.post('/api/admin/users/' + body.id + '/approve', {})
        await person.post('/api/auth/login', {email, password: 'geheim123'})
        return {...person, id: body.id}
    }
    // surnames intentionally oppose first-name order to verify name-first case-insensitive sorting
    const bob = await makeUser('bob', 'Alpha', 'bob@example.be'),
        aliceZ = await makeUser('Alice', 'Zebra', 'alicez@example.be'),
        aliceB = await makeUser('alice', 'beta', 'aliceb@example.be'),
        charlie = await makeUser('Charlie', 'Aaa', 'charlie@example.be')

    const created = await admin.post('/api/admin/groups', {name: ' Team '})
    assert.equal(created.status, 201)
    assert.equal(created.body.name, 'Team')
    assert.ok(created.body.created, 'group must include created timestamp')
    assert.equal(created.body.educational, false)
    const id = created.body.id

    // case-insensitive uniqueness and rename
    assert.equal((await admin.post('/api/admin/groups', {name: 'team'})).body.messageKey, 'group.nameTaken')
    const renamed = await admin.put('/api/admin/groups/' + id, {name: 'TEAM'})
    assert.equal(renamed.status, 200)
    assert.equal(renamed.body.name, 'TEAM')
    assert.equal(renamed.body.created, created.body.created)

    for (const member of [charlie, bob, aliceZ, aliceB]) await admin.put('/api/admin/groups/' + id + '/members/' + member.id, {})
    const group = (await admin.put('/api/admin/groups/' + id + '/owners/' + aliceZ.id, {})).body
    assert.equal(group.created, created.body.created)
    assert.deepEqual(
        group.members.map((m) => [m.name, m.surname, m.owner]),
        [
            ['alice', 'beta', false],
            ['Alice', 'Zebra', true],
            ['bob', 'Alpha', false],
            ['Charlie', 'Aaa', false],
        ],
    )

    // /api/groups/owned and educational mode also return created and the same member ordering
    const owned = (await aliceZ.get('/api/groups/owned')).body
    assert.equal(owned.length, 1)
    assert.equal(owned[0].created, created.body.created)
    assert.deepEqual(
        owned[0].members.map((m) => m.email),
        ['aliceb@example.be', 'alicez@example.be', 'bob@example.be', 'charlie@example.be'],
    )
    const edu = await aliceZ.put('/api/groups/' + id + '/educational', {educational: true})
    assert.equal(edu.status, 200)
    assert.equal(edu.body.educational, true)
    assert.equal(edu.body.created, created.body.created)
    assert.equal((await bob.put('/api/groups/' + id + '/educational', {educational: false})).body.messageKey, 'group.notOwner')
    assert.equal((await bob.get('/api/auth/status')).body.user.restricted, true)
    assert.equal((await aliceZ.get('/api/auth/status')).body.user.restricted, false)
})
