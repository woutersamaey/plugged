// SPDX-License-Identifier: AGPL-3.0-only
// The boards of the page Kasten for an assistant: placing, moving, linking the outputs, finding something, and what is refused.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assistant} from './assistant.js'
import {start} from './helpers.js'

const BOARD = [
    {op: 'add_cabinet', ref: 'k', name: 'Kast berging', place: 'Berging', model: 'abb-ca24r', sheets: ['Kast berging']},
    {op: 'place', ref: 'keuken', cabinet: 'k', element: 'k1', row: 1, module: 5},
    {op: 'place', cabinet: 'k', element: 'k2'},
    {op: 'place', ref: 'c', cabinet: 'k', kind: 'contactor', type: 'iCT', spec: '25A', element: 'r', row: 3, module: 1},
    {op: 'place', ref: 'm', cabinet: 'k', kind: 'module', type: 'VMB4RYLD', name: 'VR1', row: 2, module: 1, outputs: [{contactor: 'c'}, {name: 'reserve', unsure: true}, {}, {}]},
]
const refused = async (call, steps, pattern) => {
    const result = await call('edit_cabinets', {steps})
    assert.equal(result.isError, true)
    assert.match(result.content[0].text, pattern)
}

test('a board is made in one go, and says what everything is for', async () => {
    const {call, value} = await assistant(),
        made = await value('edit_cabinets', {steps: BOARD})
    assert.deepEqual(Object.keys(made.ids), ['k', 'keuken', 'step 3', 'c', 'm'])
    assert.equal(made.cabinets[0].modules, 72)
    assert.equal(made.cabinets[0].free, 72 - 2 - 2 - 1 - 4)
    const board = await value('get_cabinets', {cabinet: 'kast berging', unplaced: true})
    assert.deepEqual(board.rows[0].devices.map(({name, module, spec}) => [name, module, spec]), [['Oven', 1, 'C20'], ['Keuken', 5, 'C20']])
    assert.deepEqual(board.rows[1].devices[0].outputs.map(({code, name, free}) => [code, name, free]), [['A', 'lamp', undefined], ['B', 'reserve', undefined], ['C', undefined, true], ['D', undefined, true]])
    assert.deepEqual(board.rows[2].devices[0].switched_by, ['VR1 A'])
    // the connection of the sheet has no place yet
    assert.deepEqual(board.unplaced.map(({id}) => id), ['a'])
    const {cabinets, models, kinds, modules} = await value('get_cabinets', {})
    assert.equal(cabinets.length, 1)
    assert.match(models['abb-ca38rt'], /7 rows of 12 \+ 12 \+ 12/)
    assert.equal(kinds.mcb.name, 'Automaat')
    assert.equal(modules.VMB4RYLD.outputs, 4)
    // the circuits know where their breaker is
    assert.equal((await value('get_circuit', {circuit: 'k1'})).in_board, 'row 1, place 5')
    const other = await call('update_circuits', {circuits: ['k1'], row: 2, place: 1})
    assert.match(other.content[0].text, new RegExp(`move its device there.*${made.ids.keuken}`))
})
test('where is it: the device, its place and the way to it', async () => {
    const {value} = await assistant(),
        {ids} = await value('edit_cabinets', {steps: BOARD}),
        {found} = await value('get_cabinets', {find: 'lamp'})
    assert.deepEqual(found.slice(0, 2).map(({name, place}) => [name, place]), [['VR1 A', 'row 2, place 1'], ['lamp', 'row 3, place 1']])
    assert.deepEqual(found[0].way.map(({name}) => name), ['Kast berging', 'Oven', 'lamp'])
    const module = await value('get_cabinets', {device: ids.m})
    assert.equal(module.behind[0].contactor, 'row 3, place 1')
    assert.equal((await value('get_cabinets', {find: 'zwembad'})).found.length, 0)
})
test('everything about a device can be changed', async () => {
    const {value} = await assistant(),
        {ids} = await value('edit_cabinets', {steps: BOARD})
    await value('edit_cabinets', {
        steps: [
            {op: 'update', device: ids.keuken, phase: 'L2', note: 'nakijken', width: 1.5, unsure: true},
            {op: 'move', device: ids.keuken, row: 2, module: 10},
            {op: 'output', device: ids.m, output: 'b', element: 'l', name: '', code: '2'},
            {op: 'output', device: ids.m, output: 'A', contactor: ''},
            {op: 'update', device: ids.c, loose: true},
            {op: 'add_cabinet', ref: 'n', name: 'Klein', rows: 1, fields: [18]},
            {op: 'move', device: ids['step 3'], cabinet: 'n'},
            {op: 'update_cabinet', cabinet: 'n', position: 1, place: 'Tuinhuis', note: 'nieuw'},
        ],
    })
    const {cabinets} = await value('get_cabinets', {})
    assert.deepEqual(cabinets.map(({name, devices}) => [name, devices]), [['Klein', 1], ['Kast berging', 3]])
    const board = await value('get_cabinets', {cabinet: 'Kast berging'}),
        [module, keuken] = board.rows[1].devices
    assert.deepEqual([keuken.module, keuken.width, keuken.phase, keuken.unsure], [10, 1.5, 'L2', true])
    assert.deepEqual(module.outputs.slice(0, 2).map(({code, name, free}) => [code, name, free]), [['A', undefined, true], ['2', 'lamp', undefined]])
    assert.equal(board.loose[0].id, ids.c)
    await value('edit_cabinets', {steps: [{op: 'update', device: ids.m, type: 'VMB2BLE'}, {op: 'update', device: ids.c, loose: false, row: 3, module: 4}, {op: 'delete', devices: [ids.keuken]}, {op: 'delete_cabinet', cabinet: 'Klein'}, {op: 'update_cabinet', cabinet: 'Kast berging', model: 'abb-ca24'}]})
    const after = await value('get_cabinets', {cabinet: 'Kast berging'})
    assert.equal(after.rows.length, 4)
    assert.equal(after.rows[1].devices[0].outputs.length, 2)
    assert.equal(after.rows[2].devices[0].module, 4)
})
test('what cannot be is refused, with what to do instead, and nothing is changed', async () => {
    const {call, value} = await assistant(),
        {ids, version} = await value('edit_cabinets', {steps: BOARD})
    await refused(call, [{op: 'place', cabinet: 'Kast berging', kind: 'module', type: 'VMB4RYLD', row: 1, module: 4}], /no room for 4 module\(s\).*row 1 from 3 \(2\).*Nothing was changed/)
    // between two fields is the plastic of the cover plates
    await refused(call, [{op: 'place', cabinet: 'Kast berging', kind: 'module', type: 'VMB4RYLD', row: 2, module: 11}], /cannot lie across two fields/)
    await refused(call, [{op: 'place', cabinet: 'zolder', kind: 'mcb'}], /There is: Kast berging/)
    await refused(call, [{op: 'place', cabinet: 'Kast berging', element: 'weg'}], /no element weg/)
    await refused(call, [{op: 'place', cabinet: 'Kast berging'}], /give a kind, or the element/)
    await refused(call, [{op: 'place', cabinet: 'Kast berging', kind: 'mcb', module: 3}], /give the row/)
    await refused(call, [{op: 'place', cabinet: 'Kast berging', kind: 'mcb', row: 9}], /has 3 rows/)
    await refused(call, [{op: 'move', device: ids.m}], /give a row and a module/)
    await refused(call, [{op: 'output', device: ids.m, output: 'Z'}], /it has A, B, C, D/)
    await refused(call, [{op: 'output', device: ids.m, output: 'A', contactor: 'weg'}], /no device weg/)
    await refused(call, [{op: 'update_cabinet', cabinet: 'Kast berging', rows: 2}], /fall off its rail/)
    await refused(call, [{op: 'add_cabinet', name: 'x'}], /give a model, or rows/)
    await refused(call, [{op: 'add_cabinet', name: 'x', model: 'zelfbouw'}], /model: one of abb-ca38rt/)
    await refused(call, [{op: 'add_cabinet', name: 'x', rows: 1, sheets: ['Zolder']}], /no sheet "Zolder"/)
    await refused(call, [{op: 'update'}], /device is missing/)
    for (const args of [{cabinet: 'zolder'}, {device: 'weg'}]) assert.equal((await call('get_cabinets', args)).isError, true)
    for (const args of [{}, {cabinet: 'zolder'}, {device: 'weg'}]) assert.equal((await call('view_cabinet', args)).isError, true)
    assert.equal((await value('get_cabinets', {})).version, version)
})
test('a picture of the front, and of one device', async (context) => {
    const {call, value} = await assistant(),
        {ids} = await value('edit_cabinets', {steps: BOARD}),
        front = await call('view_cabinet', {cabinet: 'Kast berging', colours: 'group'})
    if (/not built/.test(front.content[0].text || '')) return context.skip('the frontend is not built')
    assert.equal(front.content[0].type, 'image')
    assert.equal(front.structuredContent.width_mm, 297)
    const {svg} = await value('view_cabinet', {device: ids.m, format: 'svg'})
    assert.match(svg, /^<svg xmlns/)
    assert.match(svg, /lamp/)
})
test('the server refuses a board that the pages cannot show', async () => {
    const world = start(),
        user = await world.signedIn(),
        project = (cabinets) => ({name: 'x', een: [{id: 'e', name: 'e', tree: []}], sit: [], cabinets}),
        sound = {id: 'c', name: 'K', rows: 1, fields: [12], devices: []}
    assert.equal((await user.post('/api/projects', project([sound]))).status, 201)
    for (const wrong of ['x', [1], [{...sound, rows: 0}], [{...sound, fields: []}], [{...sound, devices: [{id: 'd'}]}], [{...sound, devices: [{id: 'd', row: 0, mod: 0, outputs: 'A'}]}], [{...sound, id: undefined}]]) assert.equal((await user.post('/api/projects', project(wrong))).status, 400, JSON.stringify(wrong))
})
