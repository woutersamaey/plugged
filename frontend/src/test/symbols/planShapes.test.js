// SPDX-License-Identifier: AGPL-3.0-only
import {planShapesOf} from '../../symbols/planShapes.js'
import {unionBounds} from '../../symbols/shapeHit.js'
import {typeOf} from '../../symbols/symbolLibrary.js'

const arcs = (shapes) => shapes.filter((shape) => shape.t === 'arc'),
    single = typeOf({}, 'stopcontact_pekid')

test('one socket, and everything that is not a socket, is drawn as on the eendraadschema', () => {
    expect(planShapesOf(single)).toBe(single.shapes)
    const light = typeOf({}, 'lichtpunt')
    expect(planShapesOf(light, {aantal: 3})).toBe(light.shapes)
})
test('a triple socket is three sockets of the normal size next to each other, around the same middle', () => {
    const three = arcs(planShapesOf(single, {aantal: 3})),
        [one] = arcs(single.shapes)
    expect(three.map((arc) => [arc.cx, arc.cy, arc.r])).toEqual([-14.5, 0, 14.5].map((dy) => [one.cx, one.cy + dy, one.r]))
})
test('above each other in the wall: one behind the other, away from the wall', () => {
    const two = arcs(planShapesOf(single, {aantal: 2}, true)),
        [one] = arcs(single.shapes)
    expect(two.map((arc) => [arc.cx, arc.cy])).toEqual([[one.cx, one.cy], [one.cx + 12.25, one.cy]])
})
test('the double and triple socket of the library too; a waterproof one keeps a single h; a hanging one its number', () => {
    expect(arcs(planShapesOf(typeOf({}, 'stopcontact3')))).toHaveLength(3)
    const wet = planShapesOf(single, {aantal: 2, h: true})
    expect(wet.filter((shape) => shape.t === 'text' && shape.s === 'h')).toHaveLength(1)
    expect(arcs(planShapesOf(single, {aantal: 2, hor: false}))).toHaveLength(1)
    // nothing falls on top of the socket next to it
    const [first, second] = arcs(planShapesOf(single, {aantal: 2}))
    expect(unionBounds([first]).y2).toBeLessThanOrEqual(unionBounds([second]).y1)
})
