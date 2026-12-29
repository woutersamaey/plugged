// SPDX-License-Identifier: AGPL-3.0-only
import {againstWall, doubledSymbols, sameWall, standingAt} from '../../model/pageItems.js'
import {elementAt, heldBy} from '../../features/situation/touch.js'
import {baseProject} from '../utils.jsx'

const sym = (id, type, x, y, extra = {}) => ({id, kind: 'sym', type, x, y, r: 0, s: 5, ...extra}),
    wall = (id, x1, y1, x2, y2) => ({id, x1, y1, x2, y2}),
    page = (items, walls = []) => ({id: 'p', name: 'Plan 1', items, walls})

test('what stands already on a spot: a symbol on a symbol, a door on a door; not furniture, and not the thing itself', () => {
    const project = baseProject(),
        sheet = page([sym('lamp', 'lichtpunt', 50, 50), sym('tafel', 'tafel', 80, 80, {s: 20}), {id: 'deur', kind: 'door', x: 20, y: 20, w: 9, r: 0}])
    expect(standingAt(project, sheet, sym('n', 'lichtpunt', 51, 50)).id).toBe('lamp')
    expect(standingAt(project, sheet, sym('n', 'stopcontact', 51, 51)).id).toBe('lamp')
    // next to each other, as switches and sockets often are
    expect(standingAt(project, sheet, sym('n', 'stopcontact', 54, 50))).toBeNull()
    expect(standingAt(project, sheet, sym('n', 'lichtpunt', 80, 80))).toBeNull()
    expect(standingAt(project, sheet, sym('lamp', 'lichtpunt', 50, 50))).toBeNull()
    expect(standingAt(project, sheet, {id: 'n', kind: 'door', x: 21, y: 20, w: 9}).id).toBe('deur')
    expect(doubledSymbols(project, page([sym('a', 'lichtpunt', 50, 50), sym('b', 'lichtpunt', 50.3, 50), sym('c', 'lichtpunt', 60, 50)])).map(([item, under]) => [item.id, under.id])).toEqual([['b', 'a']])
})

test('a wall that is there already, drawn from either end', () => {
    const walls = [wall('w', 10, 10, 60, 10)]
    expect(sameWall(walls, {x1: 60, y1: 10, x2: 10, y2: 10})).toBe(true)
    expect(sameWall(walls, {x1: 10, y1: 10, x2: 50, y2: 10})).toBe(false)
})

test('a socket goes against the wall on its own side, with its line to it; a lamp stays where it is', () => {
    const project = baseProject(),
        sheet = page([], [wall('boven', 0, 10, 100, 10), wall('links', 10, 0, 10, 100)]),
        put = (type, x, y) => againstWall(project, sheet, sym('n', type, x, y), 6)
    // under a wall, above it, right of a wall
    expect(put('stopcontact', 50, 13)).toMatchObject({x: 50, r: 90})
    expect(put('stopcontact', 50, 13).y).toBeCloseTo(10 + 0.8 + (5 * 1.5 * 11) / 24, 1)
    expect(put('stopcontact', 50, 8)).toMatchObject({r: 270})
    expect(put('stopcontact', 50, 8).y).toBeLessThan(10)
    expect(put('stopcontact', 13, 60)).toMatchObject({y: 60, r: 0})
    expect(put('stopcontact', 50, 40)).toMatchObject({x: 50, y: 40, r: 0})
    expect(put('lichtpunt', 50, 13)).toMatchObject({x: 50, y: 13, r: 0})
})

test('a finger takes the nearest thing in its reach: a symbol before the wall it stands on, and only what is selected can be dragged', () => {
    const drawn = {items: [sym('a', 'stopcontact', 50, 13), sym('b', 'lichtpunt', 70, 30)], walls: [wall('w', 0, 10, 100, 10)]}
    expect(elementAt(drawn, {x: 54, y: 17}, 6)).toEqual({k: 'item', id: 'a'})
    expect(elementAt(drawn, {x: 20, y: 12}, 6)).toEqual({k: 'wall', id: 'w'})
    expect(elementAt(drawn, {x: 20, y: 60}, 6)).toBeNull()
    expect(heldBy(drawn, [{k: 'item', id: 'b'}], {x: 72, y: 33}, 6)).toEqual({k: 'item', id: 'b'})
    expect(heldBy(drawn, [{k: 'item', id: 'b'}], {x: 50, y: 13}, 6)).toBeNull()
})
