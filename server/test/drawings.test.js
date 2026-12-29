// SPDX-License-Identifier: AGPL-3.0-only
// The tools of an assistant that draw: the bedradingsschema with its distribution boards, the plan behind a sheet, and a sheet as a picture.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {drawing} from '../src/ai/drawing.js'
import {assistant} from './assistant.js'

// a white PNG of 2 x 1 pixels
const PICTURE = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAD0lEQVR4nGP4DwUMMAYAV9wL9Z6Xt3gAAAAASUVORK5CYII='

test('a distribution board: devices on their row, a busbar, and wires from terminal to terminal', async () => {
    const {value, call} = await assistant()
    const {ids, page} = await value('edit_wiring', {
        steps: [
            {op: 'board', ref: 'kast', rows: 2, modules: 12, name: 'Kast'},
            {op: 'device', ref: 'diff', board: 'kast', type: 'rcd', poles: '2P'},
            {op: 'device', ref: 'q1', board: 'kast', type: 'mcb', row: 2, module: 3, mark: 'A', spec: 'C20'},
            {op: 'device', ref: 'q2', board: 'kast', type: 'mcb', row: 2},
            {op: 'busbar', ref: 'kam', board: 'kast', row: 2, from: 1, to: 6, conductors: 'LN', side: 'top'},
            {op: 'wire', ref: 'draad', a: {item: 'diff', terminal: 'bottom N'}, b: {item: 'kam', terminal: 'N'}},
            {op: 'frame', x1: 5, y1: 5, x2: 200, y2: 150, style: 'dashed'},
        ],
    })
    assert.ok(page)
    const read = async () => value('get_wiring', {page}),
        sheet = await read(),
        [board] = sheet.boards
    assert.deepEqual([board.rows, board.modules, board.devices.map((device) => [device.row, device.module, device.width, device.mark])], [2, 12, [[1, 1, 2, undefined], [2, 1, 2, undefined], [2, 3, 2, 'A']]])
    // a wire on a neutral is blue, and says on which terminals it is
    const [wire] = sheet.wires
    assert.deepEqual([wire.colour, wire.a, wire.b], ['blue', {item: ids.diff, terminal: 'bottom N'}, {item: ids.kam, terminal: 'N'}])
    assert.equal(sheet.frames[0].style, 'dashed')
    const refused = async (steps, why) => assert.match((await call('edit_wiring', {page, steps})).content[0].text, why)
    await refused([{op: 'device', board: ids.kast, type: 'rcd', row: 2, module: 2}], /step 1.*no room.*Nothing was changed/)
    await refused([{op: 'wire', a: {item: ids.q1, terminal: 'top X'}, b: {x: 10, y: 10}}], /has no terminal "top X", it has top L, top N/)
    await refused([{op: 'update', id: ids.kast, rows: 1}], /fall off the board/)
    await refused([{op: 'update', id: ids.q1, conductors: 'L'}], /a device has type.*not conductors/)
    await refused([{op: 'symbol', type: 'bestaatniet', x: 1, y: 1}], /list_symbols/)
    // a device moves with its wires; a board that goes takes everything on it along, and leaves the wire where it was
    await value('edit_wiring', {page, steps: [{op: 'move', ids: [ids.diff], modules_right: 4}, {op: 'update', id: ids.q2, spec: 'C16', poles: '3P', module: 5}, {op: 'lengths', shown: true}]})
    const moved = await read()
    assert.deepEqual([moved.boards[0].devices[0].module, moved.boards[0].devices[2].width, moved.lengths_shown], [5, 3, true])
    await value('edit_wiring', {page, steps: [{op: 'delete', ids: [ids.kast]}]})
    const empty = await read()
    assert.equal(empty.boards.length, 0)
    assert.ok(Number.isFinite(empty.wires[0].a.x))
})
test('symbols with wires, turned as a whole, and the plan of a floor taken over', async () => {
    const {value} = await assistant()
    const {ids, page} = await value('edit_wiring', {steps: [{op: 'symbol', ref: 's', type: 'schakelaar', x: 40, y: 40}, {op: 'symbol', ref: 'l', type: 'lichtpunt', x: 90, y: 60, mark: 'B4'}, {op: 'text', text: 'Hal', x: 20, y: 20}, {op: 'wire', a: {item: 's', terminal: '1'}, b: {item: 'l', terminal: '1'}, colour: 'brown', points: [[60, 60]]}]})
    await value('edit_wiring', {page, steps: [{op: 'turn', rotation: 90}, {op: 'copy_plan', plan: 'Gelijkvloers'}, {op: 'update', id: ids.l, mark: 'B5'}]})
    const sheet = await value('get_wiring', {page})
    assert.equal(sheet.symbols.length, 3)
    assert.equal(sheet.symbols.find((symbol) => symbol.id === ids.l).mark, 'B5')
    assert.equal(sheet.symbols.find((symbol) => symbol.id === ids.s).rotation, 90)
    assert.deepEqual([sheet.wires[0].a, sheet.wires[0].colour], [{item: ids.s, terminal: '1'}, 'brown'])
    assert.deepEqual((await value('get_wiring')).pages.map(({name, symbols, wires}) => [name, symbols, wires]), [[page, 4, 1]])
})
test('the plan of the architect behind a sheet: put there, brought to size, and away again', async () => {
    const {value, call} = await assistant()
    assert.match((await call('plan_background', {opacity: 0.3})).content[0].text, /no plan behind/)
    assert.match((await call('plan_background', {picture: 'aGFsbG8='})).content[0].text, /JPEG or PNG/)
    const {background} = await value('plan_background', {picture: 'data:image/png;base64,' + PICTURE, name: 'plan.png', printed: false})
    assert.deepEqual([background.name, background.printed, Math.round(background.width / background.height)], ['plan.png', false, 2])
    // two places 10 m apart on the sheet are really 5 m apart: the plan halves
    const sized = await value('plan_background', {measured: {x1: 0, y1: 0, x2: 10, y2: 0, metres: 5}, opacity: 0.3})
    assert.ok(Math.abs(sized.background.width - background.width / 2) < 0.02)
    assert.equal((await value('get_plan')).background.opacity, 0.3)
    // the picture itself never goes to an assistant, and stays when he saves the whole document
    const {version, document} = await value('get_project')
    assert.equal(document.sit[0].underlay.src, '(picture kept)')
    await value('save_project', {version, document: {...document, footer: {gemeente: 'Gent'}}})
    assert.equal((await value('plan_background', {remove: true})).background, null)
})
test('the plan: a room in one step, a mark for everything that is connected, and what is printed', async () => {
    const {value, call} = await assistant()
    await value('edit_plan', {steps: [{op: 'room', x: 2, y: 2, width: 4, height: 3, text: 'Keuken'}, {op: 'place', type: 'schakelaar', x: 3, y: 3, mark: 'B1'}, {op: 'place', type: 'lichtpunt', x: 4, y: 3, mark: 'B1'}, {op: 'connect_same_marks'}, {op: 'show_on_sheet', lengths: false, symbol_scale: 1}]})
    const plan = await value('get_plan')
    assert.deepEqual(plan.rooms.map((room) => room.names), [['Keuken']])
    const lamp = plan.symbols.find((symbol) => symbol.type === 'lichtpunt')
    await value('edit_plan', {steps: [{op: 'update', id: lamp.id, mark: 'C2'}, {op: 'turn', rotation: 90}]})
    const after = await value('get_plan')
    assert.deepEqual(after.symbols.filter((symbol) => symbol.mark).map((symbol) => symbol.mark), ['C2', 'C2'])
    assert.equal(after.symbols.find((symbol) => symbol.id === lamp.id).rotation, 90)
    assert.match((await call('edit_plan', {steps: [{op: 'show_on_sheet'}]})).content[0].text, /give lengths/)
})
test('the rules of Controleer, the page behind the QR code, and what the title block still misses', async () => {
    const {value, user, id} = await assistant()
    // (these rules are of the user, not of a project)
    const change = (args) => value('inspection_rules', {project_id: undefined, ...args}),
        before = await change()
    assert.ok(before.rules.length > 30 && before.rules.every((rule) => !rule.name.includes(rule.id) && !rule.off))
    const {rules} = await change({off: ['spd', 'footer']})
    assert.deepEqual(rules.filter((rule) => rule.off).map((rule) => rule.id).sort(), ['footer', 'spd'])
    assert.deepEqual((await user.get('/api/account/rules')).body.disabled, ['footer', 'spd'])
    assert.equal((await change({on: ['footer', 'spd']})).rules.filter((rule) => rule.off).length, 0)
    const shown = await value('share_project', {public_page: 'show'})
    assert.match(shown.public_page, new RegExp(`/\\?schema=${id}&key=.{16,}$`))
    assert.equal((await value('share_project', {public_page: 'show'})).public_page, shown.public_page)
    assert.notEqual((await value('share_project', {public_page: 'renew'})).public_page, shown.public_page)
    assert.ok((await value('title_block')).missing.includes('straat'))
    assert.ok(!(await value('title_block', {fields: {straat: 'Kerkstraat'}})).missing.includes('straat'))
})
test('a sheet as it is printed', {skip: !drawing && 'the drawing is not built (npm run build in frontend)'}, async () => {
    const {value, call} = await assistant()
    const {sheets} = await value('view_sheet')
    assert.deepEqual(sheets.map((sheet) => sheet.schema), ['one_wire', 'plan', 'legend'])
    const {content, structuredContent} = await call('view_sheet', {sheet: 'Gelijkvloers', pixels: 600}),
        bytes = Buffer.from(content[0].data, 'base64')
    assert.deepEqual([content[0].type, content[0].mimeType, bytes.readUInt32BE(16), structuredContent.schema], ['image', 'image/png', 600, 'plan'])
    const {svg} = await value('view_sheet', {sheet: 1, format: 'svg', part: {x: 0, y: 0, width: 100, height: 50}})
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*viewBox="0 0 100 50"/)
    assert.match(svg, /spoelbak/)
    assert.match((await call('view_sheet', {sheet: 'zolder'})).content[0].text, /no sheet "zolder".*1 /)
})
test('nothing is drawn on top of something, and a socket goes against its wall', async () => {
    const {value, call} = await assistant()
    await value('edit_plan', {steps: [{op: 'room', x: 2, y: 2, width: 6, height: 5, text: 'Keuken'}, {op: 'place', type: 'lichtpunt', x: 5, y: 5}]})
    const taken = await call('edit_plan', {steps: [{op: 'place', type: 'lichtpunt', x: 5.1, y: 5}]})
    assert.match(taken.content[0].text, /step 1 .*stands there already: \w+ \(Lichtpunt at 5, 5\).*Nothing was changed/)
    assert.match((await call('edit_plan', {steps: [{op: 'wall', x1: 8, y1: 2, x2: 2, y2: 2}]})).content[0].text, /there already/)
    // against the wall above it, on the side that was given
    const {ids} = await value('edit_plan', {steps: [{op: 'place', type: 'stopcontact', x: 4, y: 2.4, against_wall: true}]}),
        socket = (await value('get_plan')).symbols.find((symbol) => symbol.id === ids[0])
    assert.equal(socket.rotation, 90)
    assert.ok(socket.y > 2 && socket.y < 2.6 && socket.x === 4)
    const drawn = await value('draw_floor_plan', {floors: [{name: 'Boven', rooms: [{name: 'Kamer', x: 0, y: 0, w: 4, h: 4}], symbols: [{type: 'lichtpunt', x: 2, y: 2}, {type: 'lichtpunt', x: 2, y: 2}]}]})
    assert.equal(drawn.symbols, 1)
    assert.match(drawn.notes[0], /drawn once/)
})
