// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {createLog} from '../src/log.js'
import {
    asStandards,
    CATALOG_FILE,
    catalogProblems,
    ELEMENT_KEYS,
    findStandard,
    isValidKey,
    orderOfStandard,
    readCatalog,
    sameDefinition,
    STANDARD_SYMBOLS,
    touchesLine,
    validateSymbol,
    VERSION,
    writeCatalog,
} from '../src/symbols/catalog.js'
import {normalizeShape, shapeProblem, WEIGHT_MAX} from '../src/symbols/shapes.js'
import {start} from './helpers.js'

const BOX = {t: 'rect', x: 2, y: 2, w: 10, h: 8}
const NEW_LAMP = {t: 'circle', cx: 12, cy: 12, r: 6}

const symbolBody = (key, name, shapes = [BOX], extra = {}) => ({k: key, name, cat: 'Eigen', parents: ['kring'], place: true, shapes, ...extra})

test('standard catalog: unique valid keys, release rules, wiring, sockets and file round-trip', () => {
    const keys = new Set()
    for (const symbol of STANDARD_SYMBOLS) {
        assert.ok(!keys.has(symbol.k), 'duplicate key ' + symbol.k)
        keys.add(symbol.k)
        assert.ok(isValidKey(symbol.k), 'invalid key ' + symbol.k)
        assert.equal(symbol.builtin, true)
        assert.equal(symbol.modified, false)
        assert.equal(symbol.v, VERSION)
        assert.doesNotThrow(() => validateSymbol(symbol.k, symbol), symbol.k)
    }
    assert.equal(findStandard(STANDARD_SYMBOLS[3].k), STANDARD_SYMBOLS[3])
    assert.equal(findStandard('custom:x'), null)
    assert.equal(orderOfStandard('custom:x'), -1)
    assert.equal(orderOfStandard(STANDARD_SYMBOLS[0].k), 0)
    assert.deepEqual(catalogProblems(STANDARD_SYMBOLS), [])
    for (const key of ELEMENT_KEYS) assert.ok(keys.has(key), 'unknown element key ' + key)

    // sockets draw one arch per socket
    let sockets = 0
    for (const symbol of STANDARD_SYMBOLS) {
        if (!symbol.sock) continue
        sockets++
        const arches = symbol.shapes.filter((shape) => shape.t === 'arc').length
        assert.equal(arches, symbol.sock.n ?? 1, symbol.k)
    }
    assert.ok(sockets >= 6)
    assert.deepEqual(findStandard('stopcontact3').sock, {pe: true, kid: true, n: 3})
    assert.deepEqual(findStandard('stopcontact4').sock, {pe: true, kid: true, n: 4})

    // file format: one symbol per line, exact match with shipped file and clean round-trip
    const written = writeCatalog(STANDARD_SYMBOLS),
        shipped = readFileSync(new URL('../src/symbols/' + CATALOG_FILE, import.meta.url), 'utf8')
    assert.equal(written, shipped)
    assert.equal(written.trimEnd().split('\n').length, STANDARD_SYMBOLS.length + 2)
    assert.ok(!written.includes('"builtin"'))
    assert.ok(!written.includes('"v"'))
    assert.ok(written.includes('"details":true'))
    assert.deepEqual(asStandards(readCatalog(written)), STANDARD_SYMBOLS)

    // defaults for fields missing from a catalog file
    const minimal = asStandards(readCatalog('[{"k":"x","name":"X","cat":"Overig","shapes":[{"t":"line","x1":1,"y1":12,"x2":5,"y2":12}]}]'))
    assert.equal(minimal.length, 1)
    assert.deepEqual(minimal[0].parents, [])
    assert.equal(minimal[0].place, true)
    assert.equal(minimal[0].details, false)
    assert.deepEqual(asStandards([{k: 'y', name: 'Y', cat: 'Overig', place: false}])[0].shapes, [])
    assert.deepEqual(readCatalog('null'), [])
})

test('catalog release rules catch every violation', () => {
    const lamp = [{t: 'circle', cx: 12, cy: 12, r: 5}],
        catalog = [
            ...STANDARD_SYMBOLS.filter((symbol) => symbol.k !== 'relais'),
            {k: 'teller', name: 'Dubbel', cat: 'Overig', parents: [], place: true, shapes: lamp},
            {k: 'Bad Key', name: 'X', cat: 'Overig', parents: [], place: true, shapes: lamp},
            {k: 'naamloos', name: ' ', cat: 'Overig', parents: [], place: true, shapes: lamp},
            {k: 'leeg', name: 'Leeg', cat: 'Overig', parents: [], place: true, shapes: []},
            {k: 'vorm', name: 'Vorm', cat: 'Overig', parents: [], place: true, shapes: [{t: 'circle', cx: 12, cy: 12, r: -1}]},
            {k: 'wees', name: 'Wees', cat: 'Overig', parents: ['custom:eigen'], place: true, shapes: lamp},
            {k: 'zwevend', name: 'Zwevend', cat: 'Overig', parents: ['kring'], place: true, shapes: [{t: 'line', x1: 0, y1: 2, x2: 9, y2: 2}]},
            {
                k: 'dubbel',
                name: 'Dubbel',
                cat: 'Stopcontacten',
                parents: ['kring'],
                place: true,
                shapes: [
                    {t: 'arc', cx: 12, cy: 12, r: 5, a1: 90, a2: 270},
                    {t: 'arc', cx: 16, cy: 12, r: 5, a1: 90, a2: 270},
                ],
                sock: {pe: true},
            },
        ]
    const found = catalogProblems(catalog).map((problem) => problem.key + ' ' + problem.rule)
    for (const expected of [
        'teller duplicateKey',
        'Bad Key invalidKey',
        'naamloos noName',
        'leeg noShapes',
        'vorm invalidShape',
        'wees unknownParent',
        'zwevend notOnLine',
        'dubbel socketCount',
        'relais missingElement',
    ])
        assert.ok(found.includes(expected), 'missing ' + expected + ' in ' + JSON.stringify(found))
    assert.equal(touchesLine({t: 'path', d: 'M0 0'}), true)
    assert.equal(touchesLine({t: 'text', x: 1, y: 12, s: 'T'}), false)
})

test('shape validation and canonical normalization', () => {
    for (const good of ['M0,0 C2,-5 8,-5 10,0 S18,5 20,0', 'M1 1 L5 1 L5 5 Z', 'M3 4 A5 5 0 0 1 8 9', 'M1e-3 -2.5e2 L-3 4'])
        assert.equal(shapeProblem({t: 'path', d: good}), null, good)
    for (const bad of ['', '  ', 'M0 0 <script>', 'M0 0 url(#x)', 'M0 0; alert(1)', 'M0 0 "onload=', "M0 0 L1 1'", 'M0 0 &amp;', 'M0 0 x1 y1', 'N1 2'])
        assert.notEqual(shapeProblem({t: 'path', d: bad}), null, bad)
    assert.notEqual(shapeProblem({t: 'path', d: 'M0 0 ' + 'L1 1 '.repeat(300)}), null)
    assert.notEqual(shapeProblem({t: 'path'}), null)
    assert.notEqual(shapeProblem({t: 'path', d: 5}), null)

    assert.equal(shapeProblem({t: 'line', x1: 0, y1: 0, x2: 1, y2: 1, sw: 1.5}), null)
    assert.equal(shapeProblem({t: 'circle', cx: 5, cy: 5, r: 2, sw: WEIGHT_MAX}), null)
    for (const sw of [0, -1, WEIGHT_MAX + 1, '2', Number.NaN])
        assert.notEqual(shapeProblem({t: 'line', x1: 0, y1: 0, x2: 1, y2: 1, sw}), null, String(sw))

    for (const shape of [
        {t: 'path', d: 'M1 1 L5 1 L5 5 Z', f: 1},
        {t: 'path', d: 'M1 1 L5 5', sw: 2},
        {t: 'circle', cx: 1, cy: 1, r: 1, f: 2},
        {t: 'rect', x: 0, y: 0, w: 2, h: 2, f: 2, sw: 1.5},
        {t: 'arc', cx: 9, cy: 12, r: 3, a1: 90, a2: 270, sw: 1.5},
        {t: 'text', x: 5, y: 5, s: 'M', fs: 4, b: 1},
    ]) {
        assert.deepEqual(normalizeShape(shape), shape)
        assert.deepEqual(Object.keys(normalizeShape(shape)), Object.keys(shape))
    }
    assert.equal('f' in normalizeShape({t: 'path', d: 'M0 0 L1 1'}), false)
    assert.equal(normalizeShape({t: 'rect', x: 1, y: 1, w: 1, h: 1, f: true}).f, 1)
})

test('symbols CRUD, defaults, standard restore, makeStandard, deletion markers and wiring settings', async () => {
    const {signedIn, plugged} = start()
    const admin = await signedIn()

    // seeded catalog in order
    const list = await admin.get('/api/symbols')
    assert.equal(list.status, 200)
    assert.equal(list.body.length, STANDARD_SYMBOLS.length)
    assert.equal(list.body[0].k, 'teller')
    assert.equal(list.body[0].builtin, true)
    assert.equal(list.body[0].modified, false)
    assert.equal(list.body[0].v, VERSION)

    // every standard symbol survives store & reload identically
    const stop3 = (await admin.get('/api/symbols/stopcontact3')).body
    assert.equal(stop3.name, 'Drievoudig stopcontact')
    assert.equal(stop3.sock.n, 3)
    assert.equal(stop3.sock.pe, true)
    assert.equal(stop3.shapes[0].t, 'line')
    assert.equal(stop3.shapes.filter((s) => s.t === 'arc').length, 3)
    assert.equal((await admin.get('/api/symbols/lichtpunt')).body.sock, null)
    assert.equal((await admin.get('/api/symbols/nope')).status, 404)

    // wiring diagram symbols shipped with their connection points
    const contactor = (await admin.get('/api/symbols/contactor3')).body
    assert.equal(contactor.cat, 'Relais, spoelen & starters')
    assert.equal(contactor.een, false)
    assert.equal(contactor.wire, true)
    assert.equal(contactor.place, false)
    assert.equal(contactor.pins.length, 6)
    const auto = (await admin.get('/api/symbols/auto')).body
    assert.equal(auto.cat, 'Inrichting')
    assert.deepEqual(auto.pins, [])
    assert.equal((await admin.get('/api/symbols/kring')).body.wire, true)

    // template
    const tpl = (await admin.get('/api/symbols/template')).body
    assert.match(tpl.k, /^custom:[0-9a-f]{12}$/)
    assert.equal(tpl.cat, 'Eigen')
    assert.ok(tpl.parents.includes('kring') && tpl.parents.includes('stopcontact'))
    assert.deepEqual(tpl.shapes, [])

    // create, update, delete own symbol (with URL-encoded colon)
    const created = await admin.put('/api/symbols/' + encodeURIComponent('custom:a1'), symbolBody('custom:a1', 'Mijn ding'))
    assert.equal(created.status, 200)
    assert.equal(created.body.builtin, false)
    assert.equal(created.body.modified, false)
    assert.equal(created.body.shapes[0].w, 10)
    assert.equal((await admin.get('/api/symbols')).body.at(-1).k, 'custom:a1')
    assert.equal((await admin.put('/api/symbols/custom:a1', symbolBody('custom:a1', 'Ander'))).body.name, 'Ander')
    assert.equal((await admin.get('/api/symbols')).body.length, STANDARD_SYMBOLS.length + 1)
    assert.equal((await admin.delete('/api/symbols/custom:a1')).status, 204)
    assert.equal((await admin.get('/api/symbols/custom:a1')).status, 404)
    assert.equal((await admin.delete('/api/symbols/custom:a1')).status, 404)

    // missing parts get defaults, filled shapes survive
    const defaulted = (
        await admin.put('/api/symbols/custom:d', {
            name: 'Punt',
            shapes: [
                {t: 'circle', cx: 12, cy: 12, r: 2, f: 1},
                {t: 'text', x: 3, y: 4, s: 'x', fs: 6},
            ],
        })
    ).body
    assert.equal(defaulted.cat, 'Eigen')
    assert.equal(defaulted.place, true)
    assert.ok(defaulted.parents.includes('kring'))
    assert.equal(defaulted.shapes[0].f, 1)
    assert.equal(defaulted.shapes[1].fs, 6)
    await admin.delete('/api/symbols/custom:d')

    // editing a standard symbol marks modified, saving same drawing again is not modified, restore brings it back
    const zekering = (await admin.get('/api/symbols/zekering')).body
    assert.equal((await admin.put('/api/symbols/zekering', zekering)).body.modified, false)
    const edited = (await admin.put('/api/symbols/lichtpunt', symbolBody('lichtpunt', 'Lamp'))).body
    assert.equal(edited.builtin, true)
    assert.equal(edited.modified, true)
    assert.equal(edited.name, 'Lamp')
    const restored = (await admin.post('/api/symbols/lichtpunt/restore', {})).body
    assert.equal(restored.name, 'Lichtpunt')
    assert.equal(restored.modified, false)
    assert.equal(restored.shapes.length, findStandard('lichtpunt').shapes.length)

    // makeStandard changes what restore and restoreAll go back to; hidden std:* unreachable
    await admin.put('/api/symbols/lichtpunt', symbolBody('lichtpunt', 'Lamp'))
    const chosen = (await admin.post('/api/symbols/lichtpunt/standard', {})).body
    assert.equal(chosen.name, 'Lamp')
    assert.equal(chosen.builtin, true)
    assert.equal(chosen.modified, false)
    assert.equal((await admin.put('/api/symbols/lichtpunt', symbolBody('lichtpunt', 'Nog een lamp'))).body.modified, true)
    assert.equal((await admin.post('/api/symbols/lichtpunt/restore', {})).body.name, 'Lamp')
    const allRestored = (await admin.post('/api/symbols/restore', {})).body
    assert.equal(allRestored.length, STANDARD_SYMBOLS.length)
    assert.equal(allRestored.find((s) => s.k === 'lichtpunt').name, 'Lamp')
    assert.equal((await admin.get('/api/symbols/std:lichtpunt')).status, 404)
    assert.equal((await admin.delete('/api/symbols/std:lichtpunt')).status, 404)

    // only standard symbols can become standard or be restored
    await admin.put('/api/symbols/custom:s', symbolBody('custom:s', 'S'))
    assert.equal((await admin.post('/api/symbols/custom:s/standard', {})).status, 409)
    assert.equal((await admin.post('/api/symbols/nope/standard', {})).status, 404)
    assert.equal((await admin.post('/api/symbols/custom:s/restore', {})).status, 409)
    assert.equal((await admin.post('/api/symbols/nope/restore', {})).status, 404)

    // restoreAll restores edited & deleted standards while keeping own symbols
    await admin.put('/api/symbols/tl', symbolBody('tl', 'Buis'))
    plugged.db.run("delete from symbols where key = 'klok'")
    const afterRestoreAll = (await admin.post('/api/symbols/restore', {})).body
    assert.equal(afterRestoreAll.length, STANDARD_SYMBOLS.length + 1)
    assert.equal(afterRestoreAll.find((s) => s.k === 'tl').name, 'TL-armatuur')
    assert.equal(afterRestoreAll.find((s) => s.k === 'klok').name, 'Horloge')
    assert.equal(afterRestoreAll.find((s) => s.k === 'custom:s').name, 'S')
    await admin.delete('/api/symbols/custom:s')

    // deleted standard symbol stays away across seeding until restored
    assert.equal((await admin.delete('/api/symbols/hoofdschakelaar')).status, 204)
    assert.equal((await admin.get('/api/symbols/hoofdschakelaar')).status, 404)
    assert.equal((await admin.get('/api/symbols')).body.length, STANDARD_SYMBOLS.length - 1)
    assert.equal((await admin.get('/api/symbols/del:hoofdschakelaar')).status, 404)
    assert.equal((await admin.delete('/api/symbols/del:hoofdschakelaar')).status, 404)
    assert.equal((await admin.delete('/api/symbols/hoofdschakelaar')).status, 404)
    plugged.symbols.seed()
    assert.equal((await admin.get('/api/symbols/hoofdschakelaar')).status, 404)
    assert.equal((await admin.post('/api/symbols/hoofdschakelaar/restore', {})).status, 200)
    assert.equal((await admin.get('/api/symbols/hoofdschakelaar')).status, 200)
    await admin.delete('/api/symbols/stopcontact')
    await admin.delete('/api/symbols/klok')
    assert.equal((await admin.post('/api/symbols/restore', {})).body.length, STANDARD_SYMBOLS.length)
    plugged.symbols.seed()
    assert.equal((await admin.get('/api/symbols')).body.length, STANDARD_SYMBOLS.length)

    // wiring settings stored and validated
    const wiring = {name: 'Contact', shapes: [BOX], een: false, wire: true, pins: [[12, 0], [12, 24], [2.5, 12]]}
    const savedWire = (await admin.put('/api/symbols/custom:w', wiring)).body
    assert.equal(savedWire.een, false)
    assert.equal(savedWire.wire, true)
    assert.deepEqual(savedWire.pins, [[12, 0], [12, 24], [2.5, 12]])
    assert.deepEqual((await admin.put('/api/symbols/custom:w', {...wiring, pins: []})).body.pins, [])
    const cleared = (await admin.put('/api/symbols/custom:w', symbolBody('custom:w', 'Contact'))).body
    assert.equal(cleared.pins, null)
    assert.equal(cleared.een, null)
    for (const badPins of [[[12, 25]], [[-1, 0]], [[12]], [[1, 2, 3]], [null], [[12, null]]])
        assert.equal((await admin.put('/api/symbols/custom:w', {...wiring, pins: badPins})).status, 400)
    await admin.delete('/api/symbols/custom:w')

    // invalid symbols rejected & localized error messages (nl, fr, en, de)
    assert.equal((await admin.put('/api/symbols/custom:v', symbolBody('custom:v', ' '))).status, 400)
    assert.equal((await admin.put('/api/symbols/custom:v', symbolBody('custom:v', 'a'.repeat(121)))).body.messageKey, 'symbol.nameTooLong')
    assert.equal((await admin.put('/api/symbols/custom:v', symbolBody('custom:v', 'V', [BOX], {cat: 'c'.repeat(61)}))).body.messageKey, 'symbol.categoryTooLong')
    assert.equal((await admin.put('/api/symbols/custom:v', symbolBody('custom:v', 'V', []))).status, 400)
    assert.equal((await admin.put('/api/symbols/custom:v', symbolBody('custom:v', 'V', [{t: 'blob'}]))).status, 400)
    assert.equal((await admin.put('/api/symbols/custom:v', symbolBody('custom:v', 'V', [{t: 'circle', cx: 1, cy: 1, r: 0}]))).status, 400)
    assert.equal((await admin.put('/api/symbols/custom:v', symbolBody('custom:v', 'V', [{t: 'rect', x: 1, y: 1, w: -1, h: 2}]))).status, 400)
    assert.equal((await admin.put('/api/symbols/custom:v', symbolBody('custom:v', 'V', [{t: 'text', x: 1, y: 1, s: ''}]))).status, 400)
    assert.equal((await admin.put('/api/symbols/custom:v', symbolBody('custom:v', 'V', [{t: 'text', x: 1, y: 1, s: 'A', fs: 0}]))).status, 400)
    assert.equal((await admin.put('/api/symbols/custom:v', symbolBody('custom:v', 'V', [{t: 'line', x1: 1, y1: 1, x2: 1001, y2: 1}]))).status, 400)
    assert.equal((await admin.put('/api/symbols/custom:v', symbolBody('custom:v', 'V', [{t: 'line', x1: 1, y1: 1, x2: 2}]))).status, 400)
    for (const badN of [0, 21, 1.5, '2']) assert.equal((await admin.put('/api/symbols/custom:v', symbolBody('custom:v', 'V', [BOX], {sock: {n: badN}}))).body.messageKey, 'symbol.socketCount')
    assert.equal((await admin.put('/api/symbols/custom:other', symbolBody('custom:v', 'V'))).status, 400)
    assert.equal((await admin.put('/api/symbols/template', symbolBody('template', 'T'))).status, 400)
    const badCircle = symbolBody('custom:i18n', 'Cirkel', [{t: 'circle', cx: 1, cy: 1, r: 0}])
    assert.equal((await admin.put('/api/symbols/custom:i18n', badCircle, {'Accept-Language': 'nl'})).body.detail, 'Ongeldige vorm: circle: straal moet groter zijn dan 0')
    assert.equal((await admin.put('/api/symbols/custom:i18n', badCircle, {'Accept-Language': 'en'})).body.detail, 'Invalid shape: circle: the radius must be larger than 0')
    assert.equal((await admin.put('/api/symbols/custom:i18n', badCircle, {'Accept-Language': 'fr'})).body.detail, 'Forme non valable : circle : le rayon doit être supérieur à 0')
    assert.equal((await admin.get('/api/symbols/nope', {'Accept-Language': 'fr-BE,fr;q=0.9'})).body.detail, 'Symbole introuvable : nope')
})

test('symbol access control, sharing, educational mode, public endpoint and ownerless claiming', async () => {
    const {signedIn, user, visitor, plugged} = start()
    const admin = await signedIn(),
        alice = await user('alice'),
        bob = await user('bob'),
        carol = await user('carol')
    const team = (await admin.post('/api/admin/groups', {name: 'Team'})).body.id
    const club = (await admin.post('/api/admin/groups', {name: 'Club'})).body.id
    for (const member of [alice, bob]) await admin.put('/api/admin/groups/' + team + '/members/' + member.id, {})
    for (const member of [alice, carol]) await admin.put('/api/admin/groups/' + club + '/members/' + member.id, {})

    // unshared own symbol: only visible to owner
    const own = (await alice.put('/api/symbols/custom:a', symbolBody('custom:a', 'Van Alice'))).body
    assert.deepEqual(own.groups, [])
    assert.equal(own.editable, true)
    assert.equal(own.shareable, true)
    assert.equal(own.owner, 'alice Test')
    assert.equal((await bob.get('/api/symbols/custom:a')).status, 404)
    assert.equal((await bob.put('/api/symbols/custom:a', symbolBody('custom:a', 'Overgenomen'))).status, 404)
    assert.equal((await bob.delete('/api/symbols/custom:a')).status, 404)
    assert.equal((await admin.get('/api/symbols/custom:a')).status, 404)

    // shared with multiple groups: members can edit without wiping groups, cannot delete
    assert.deepEqual((await alice.get('/api/symbols/groups')).body.map((g) => g.name), ['Club', 'Team'])
    assert.deepEqual((await carol.get('/api/symbols/groups')).body.map((g) => g.name), ['Club'])
    const shared = (await alice.put('/api/symbols/custom:t', symbolBody('custom:t', 'Gedeeld', [BOX], {groups: [{id: team}, {id: club}]}))).body
    assert.deepEqual(shared.groups.map((g) => g.name), ['Club', 'Team'])
    const bobCopy = (await bob.get('/api/symbols')).body.find((s) => s.k === 'custom:t')
    assert.equal(bobCopy.editable, true)
    assert.equal(bobCopy.shareable, false)
    assert.equal(bobCopy.owner, 'alice Test')
    assert.equal((await bob.put('/api/symbols/custom:t', symbolBody('custom:t', 'Door Bob verbeterd'))).status, 200)
    assert.equal((await carol.get('/api/symbols/custom:t')).body.name, 'Door Bob verbeterd')
    assert.equal((await bob.delete('/api/symbols/custom:t')).body.messageKey, 'symbol.ownerOnly')
    // Alice stops sharing with Club
    assert.deepEqual((await alice.put('/api/symbols/custom:t', symbolBody('custom:t', 'Gedeeld', [BOX], {groups: [{id: team}]}))).body.groups.map((g) => g.name), ['Team'])
    assert.equal((await carol.get('/api/symbols/custom:t')).status, 404)

    // only own groups may be chosen; group owner left stays attached
    assert.equal((await carol.put('/api/symbols/custom:c', symbolBody('custom:c', 'Indringer', [BOX], {groups: [{id: team}]}))).body.messageKey, 'symbol.groupNotAllowed')
    assert.equal((await alice.put('/api/symbols/custom:x', symbolBody('custom:x', 'Onbekend', [BOX], {groups: [{id: 999_999}]}))).status, 403)
    await admin.delete('/api/admin/groups/' + team + '/members/' + alice.id)
    const afterLeave = (await alice.put('/api/symbols/custom:t', symbolBody('custom:t', 'Nieuw'))).body
    assert.deepEqual(afterLeave.groups.map((g) => g.name), ['Team'])
    await admin.put('/api/admin/groups/' + team + '/members/' + alice.id, {})

    // student in educational mode sees shared symbols read-only, cannot share own symbols
    const klas = (await admin.post('/api/admin/groups', {name: 'Klas'})).body.id
    await admin.put('/api/admin/groups/' + klas + '/members/' + bob.id, {})
    await admin.put('/api/groups/' + klas + '/educational', {educational: true})
    assert.equal((await bob.get('/api/symbols/custom:t')).body.editable, false)
    assert.equal((await bob.put('/api/symbols/custom:t', symbolBody('custom:t', 'Student'))).body.messageKey, 'symbol.notEditable')
    assert.equal((await bob.delete('/api/symbols/custom:t')).status, 403)
    assert.deepEqual((await bob.get('/api/symbols/groups')).body, [])
    assert.equal((await bob.put('/api/symbols/custom:b', symbolBody('custom:b', 'Eigen van Bob'))).status, 200)
    assert.equal((await bob.put('/api/symbols/custom:b2', symbolBody('custom:b2', 'Gedeeld', [BOX], {groups: [{id: team}]}))).status, 403)

    // only administrator edits/deletes/restores standard symbols
    assert.equal((await alice.get('/api/symbols/lichtpunt')).body.editable, false)
    assert.equal((await admin.get('/api/symbols/lichtpunt')).body.editable, true)
    assert.equal((await alice.put('/api/symbols/lichtpunt', symbolBody('lichtpunt', 'Lamp'))).body.messageKey, 'symbol.standardAdminOnly')
    assert.equal((await alice.delete('/api/symbols/lichtpunt')).status, 403)
    assert.equal((await alice.post('/api/symbols/lichtpunt/restore', {})).status, 403)
    assert.equal((await alice.post('/api/symbols/lichtpunt/standard', {})).status, 403)
    assert.equal((await alice.post('/api/symbols/restore', {})).status, 403)
    const adminEdit = (await admin.put('/api/symbols/lichtpunt', symbolBody('lichtpunt', 'Mijn lamp'))).body
    assert.equal(adminEdit.modified, true)
    assert.equal(adminEdit.groups, null)
    assert.equal((await bob.get('/api/symbols/lichtpunt')).body.name, 'Mijn lamp')

    // admin shares with any group and deletes shared symbols; deleted account transfers symbols; deleted group unshares
    assert.equal((await admin.put('/api/symbols/custom:x', symbolBody('custom:x', 'Voor team', [BOX], {groups: [{id: team}]}))).status, 200)
    assert.equal((await alice.get('/api/symbols/custom:x')).status, 200)
    assert.equal((await admin.get('/api/symbols/custom:t')).body.shareable, true)
    await carol.put('/api/symbols/custom:carol', symbolBody('custom:carol', 'Van Carol'))
    assert.equal((await admin.delete('/api/admin/users/' + carol.id)).status, 204)
    assert.equal(plugged.db.get("select owner_id from symbols where key = 'custom:carol'").owner_id, admin.id)
    assert.equal((await admin.delete('/api/admin/groups/' + team)).status, 204)
    assert.deepEqual((await alice.get('/api/symbols/custom:t')).body.groups, [])
    assert.equal((await bob.get('/api/symbols/custom:t')).status, 404)

    // public standard symbols endpoint: no auth required, no-store, only builtins
    const anon = visitor()
    assert.equal((await anon.get('/api/symbols')).status, 401)
    const pub = await anon.get('/api/public/symbols')
    assert.equal(pub.status, 200)
    assert.match(pub.headers.get('cache-control') || '', /no-store/)
    assert.equal(pub.body.length, STANDARD_SYMBOLS.length)
    assert.ok(pub.body.every((s) => s.builtin && !s.editable && !s.shareable && s.groups === null && s.owner === null))

    // ownerless custom symbol claimed by primary admin, while hidden del:/std: rows stay ownerless
    plugged.db.run(
        "insert into symbols (key, name, category, place, builtin, modified, standard_version, sort_order, drawing, owner_id) values ('custom:oud', 'Oud', 'Eigen', 1, 0, 0, 0, 100000, ?, null)",
        JSON.stringify({parents: [], shapes: [BOX], sock: null, details: false, een: null, wire: null, pins: null}),
    )
    await admin.delete('/api/symbols/motor')
    plugged.accounts.claimOwnerlessWork()
    assert.equal(plugged.db.get("select owner_id from symbols where key = 'custom:oud'").owner_id, admin.id)
    assert.equal(plugged.db.get("select owner_id from symbols where key = 'del:motor'").owner_id, null)
})

test('admin catalog download, changes, release problems, and seeding survival rules', async () => {
    const lines = []
    const {signedIn, user, visitor, plugged} = start({}, {log: createLog('INFO', (line) => lines.push(line))})
    const admin = await signedIn(),
        jan = await user('jan')

    // admin-only (401 anonymous, 403 ordinary user)
    assert.equal((await visitor().get('/api/admin/symbols/catalog')).status, 401)
    assert.equal((await jan.get('/api/admin/symbols/catalog')).status, 403)
    assert.equal((await jan.get('/api/admin/symbols/catalog/changes')).status, 403)
    assert.equal((await jan.get('/api/admin/symbols/catalog/problems')).status, 403)

    // untouched download equals shipped catalog
    assert.deepEqual((await admin.get('/api/admin/symbols/catalog/changes')).body, [])
    const download = await admin.get('/api/admin/symbols/catalog')
    assert.equal(download.status, 200)
    assert.match(download.headers.get('content-disposition') || '', /filename="standard-symbols\.json"/)
    assert.equal(download.text, writeCatalog(STANDARD_SYMBOLS))

    // edit alone does not enter catalog; makeStandard does
    await admin.put('/api/symbols/lichtpunt', {k: 'lichtpunt', name: 'Lamp', cat: 'Verlichting & bediening', parents: ['kring'], place: true, shapes: [NEW_LAMP]})
    assert.deepEqual((await admin.get('/api/admin/symbols/catalog/changes')).body, [])
    await admin.post('/api/symbols/lichtpunt/standard', {})
    const changes = (await admin.get('/api/admin/symbols/catalog/changes')).body
    assert.equal(changes.length, 1)
    assert.equal(changes[0].k, 'lichtpunt')
    assert.equal(changes[0].name, 'Lamp')
    // later edit or deleting another symbol does not change download
    await admin.put('/api/symbols/lichtpunt', {k: 'lichtpunt', name: 'Nog een lamp', cat: 'Verlichting & bediening', parents: ['kring'], place: true, shapes: [NEW_LAMP]})
    await admin.delete('/api/symbols/motor')
    const parsed = readCatalog((await admin.get('/api/admin/symbols/catalog')).text)
    assert.deepEqual(parsed.map((s) => s.k), STANDARD_SYMBOLS.map((s) => s.k))
    assert.equal(parsed.find((s) => s.k === 'lichtpunt').name, 'Lamp')
    assert.ok(parsed.some((s) => s.k === 'motor'))

    // download filters out custom parents and completes missing socket count from shipped catalog
    await admin.put('/api/symbols/custom:tweepolig', symbolBody('custom:tweepolig', 'Tweepolig', [NEW_LAMP]))
    const general = findStandard('stopcontact_alg')
    await admin.put('/api/symbols/stopcontact_alg', {...general, parents: [...general.parents, 'custom:tweepolig']})
    await admin.post('/api/symbols/stopcontact_alg/standard', {})
    const doubleRow = plugged.db.get("select drawing from symbols where key = 'stopcontact2'"),
        doubleDrawing = JSON.parse(doubleRow.drawing)
    delete doubleDrawing.sock.n
    plugged.db.run("update symbols set drawing = ?, modified = 1 where key = 'stopcontact2'", JSON.stringify(doubleDrawing))
    await admin.post('/api/symbols/stopcontact2/standard', {})
    const filtered = readCatalog((await admin.get('/api/admin/symbols/catalog')).text)
    assert.deepEqual(filtered.find((s) => s.k === 'stopcontact_alg').parents, general.parents)
    assert.equal(filtered.find((s) => s.k === 'stopcontact2').sock.n, 2)
    assert.deepEqual((await admin.get('/api/admin/symbols/catalog/problems')).body, [])

    // problem reported before download
    await admin.put('/api/symbols/lichtpunt', {k: 'lichtpunt', name: 'Lamp', cat: 'Verlichting & bediening', parents: ['kring'], place: true, shapes: [{t: 'circle', cx: 12, cy: 4, r: 2}]})
    await admin.post('/api/symbols/lichtpunt/standard', {})
    const problems = (await admin.get('/api/admin/symbols/catalog/problems')).body
    assert.equal(problems.length, 1)
    assert.equal(problems[0].key, 'lichtpunt')
    assert.equal(problems[0].rule, 'notOnLine')

    // seeding rules: unedited outdated/differing copies update; edited copies survive; retired unedited removed; retired edited kept
    await admin.post('/api/symbols/restore', {})
    plugged.db.run("delete from symbols where key like 'std:%' or key like 'del:%'")
    plugged.symbols.seed()
    // simulate edited copy, unedited stale copy, outdated version, retired unedited, retired edited, deleted, missing
    plugged.db.run("update symbols set name = 'Oud lichtpunt' where key = 'lichtpunt'") // unedited (modified = 0)
    await admin.put('/api/symbols/motor', symbolBody('motor', 'Mijn motor', [NEW_LAMP])) // edited (modified = 1)
    plugged.db.run("update symbols set standard_version = ? where key = 'klok'", VERSION - 1) // outdated version
    plugged.db.run(
        "insert into symbols (key, name, category, place, builtin, modified, standard_version, sort_order, drawing, owner_id) values ('weg', 'Weg', 'Overig', 1, 1, 0, ?, 999, ?, null)",
        VERSION,
        JSON.stringify({parents: [], shapes: [BOX], sock: null, details: false, een: null, wire: null, pins: null}),
    )
    plugged.db.run(
        "insert into symbols (key, name, category, place, builtin, modified, standard_version, sort_order, drawing, owner_id) values ('oud_bewerk', 'Bewerkt', 'Overig', 1, 1, 1, ?, 998, ?, null)",
        VERSION,
        JSON.stringify({parents: [], shapes: [BOX], sock: null, details: false, een: null, wire: null, pins: null}),
    )
    await admin.delete('/api/symbols/tv')
    plugged.db.run("delete from symbols where key = 'teller'")
    lines.length = 0
    plugged.symbols.seed()
    assert.equal(plugged.db.get("select name from symbols where key = 'lichtpunt'").name, 'Lichtpunt')
    assert.equal(plugged.db.get("select name from symbols where key = 'motor'").name, 'Mijn motor')
    assert.equal(plugged.db.get("select standard_version from symbols where key = 'klok'").standard_version, VERSION)
    assert.equal(plugged.db.get("select 1 from symbols where key = 'weg'"), undefined)
    assert.ok(plugged.db.get("select 1 from symbols where key = 'oud_bewerk'"))
    assert.equal(plugged.db.get("select 1 from symbols where key = 'tv'"), undefined)
    assert.ok(plugged.db.get("select 1 from symbols where key = 'teller'"))
    assert.ok(lines.some((line) => line.includes('1 added, 2 updated to the catalog, 1 removed')))
    assert.ok(lines.some((line) => line.includes('removed: [weg]')))
    assert.ok(lines.some((line) => line.includes('kept, because a user edited them') && line.includes('[motor]')))
    assert.ok(lines.some((line) => line.includes('deleted by a user, not put back: [tv]')))

    // re-editing a retired modified builtin symbol keeps it builtin (fixes Java fallback to ownerless custom)
    const reEdited = (await admin.put('/api/symbols/oud_bewerk', symbolBody('oud_bewerk', 'Bewerkt 2'))).body
    assert.equal(reEdited.builtin, true)
    assert.equal(reEdited.modified, true)

    // sameDefinition ignores flags and checks wiring/pins
    const original = findStandard('contact_no')
    assert.equal(sameDefinition(original, {...original, modified: true, v: 1}), true)
    assert.equal(sameDefinition(original, {...original, pins: [[12, 0]]}), false)
    assert.equal(sameDefinition(original, {...original, een: true}), false)
    assert.equal(sameDefinition(original, {...original, wire: null}), false)
})
