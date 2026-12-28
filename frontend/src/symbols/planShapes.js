// SPDX-License-Identifier: AGPL-3.0-only
// How a placed symbol is drawn on the situatieschema.
import {translateShape} from './shapeEdit.js'
import {placedShapesOf, socketShapes, socketStackOf, waterproofMark} from './symbolShapes.js'

// on the situatieschema: from one socket of a multiple one to the next, along the wall (their feet just apart) and away from it (the supply
// line of the next one starts where the arch before it ends)
const PLAN_PITCH_ALONG = 14.5,
    PLAN_PITCH_AWAY = 12.25

/**
 * The drawing of a placed symbol on the situatieschema: as on the eendraadschema (placedShapesOf), but a multiple socket is drawn as that many
 * sockets of the normal size, as on a plan drawn by hand: next to each other along the wall or, when they sit above each other (`vertical`,
 * Montage of the symbol), one behind the other from the wall. There are too many symbols on a plan for the small arches of a stack.
 */
export const planShapesOf = (symbolType, properties = {}, vertical = false) => {
    const stack = socketStackOf(symbolType, properties)
    if (!stack || stack.n < 2 || !stack.hor) return placedShapesOf(symbolType, properties)
    const single = (symbolType.sock.n || 1) === 1 ? symbolType.shapes : socketShapes({...symbolType.sock, h: false, n: 1}),
        shapes = Array.from({length: stack.n}, (_, index) =>
            single.map((shape) => (vertical ? translateShape(shape, index * PLAN_PITCH_AWAY, 0) : translateShape(shape, 0, (index - (stack.n - 1) / 2) * PLAN_PITCH_ALONG))),
        ).flat(),
        marked = single.some((shape) => shape.t === 'text' && shape.s === 'h')
    return (symbolType.sock.h || properties?.h) && !marked ? [...shapes, waterproofMark(shapes)] : shapes
}
