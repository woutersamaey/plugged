// SPDX-License-Identifier: AGPL-3.0-only
// Drawing with a finger. A finger is wide and covers what it points at: it takes the nearest element within its reach, not only the one exactly under it.
import {itemBox, wallBox} from '../../model/geometry.js'
import {boxBox, nearestOnSegment, wirePoints} from '../../model/wiring.js'
import {nearestOnWall} from '../../model/wallArc.js'

/** How far (px) from the middle of a finger an element may be. */
export const FINGER = 22

const distanceToBox = (point, box) => Math.hypot(Math.max(box.x0 - point.x, 0, point.x - box.x1), Math.max(box.y0 - point.y, 0, point.y - box.y1))
const areaOf = (box) => (box.x1 - box.x0) * (box.y1 - box.y0)
/** How far (mm) a point is from the edge of a rectangle. */
const distanceToEdge = (point, {x0, y0, x1, y1}) => {
    const outside = distanceToBox(point, {x0, y0, x1, y1})
    return outside || Math.min(point.x - x0, x1 - point.x, point.y - y0, y1 - point.y)
}

/**
 * What is on a page, with how far each is from a point (mm): [{k, id, distance, rank}]. page: {items (as they are drawn), walls, wires, boxes}; resolve
 * finds the ends of a wire. Items go before the walls and wires they stand on, and a small one before the large one it stands in (a device on its board).
 */
const distances = ({items, walls, wires = [], boxes = []}, point, resolve) => [
    ...items.map((item) => {
        const box = item._box || itemBox(item)
        return {k: 'item', id: item.id, distance: distanceToBox(point, box), rank: 0, middle: Math.hypot(point.x - (box.x0 + box.x1) / 2, point.y - (box.y0 + box.y1) / 2), area: areaOf(box)}
    }),
    ...wires.map((wire) => {
        const points = wirePoints(wire, resolve)
        return {k: 'wire', id: wire.id, distance: Math.min(...points.slice(1).map((to, index) => nearestOnSegment(point, points[index], to).distance)), rank: 1}
    }),
    ...walls.map((wall) => ({k: 'wall', id: wall.id, distance: nearestOnWall(wall, point).distance, rank: 2, area: areaOf(wallBox(wall))})),
    ...boxes.map((box) => ({k: 'box', id: box.id, distance: distanceToEdge(point, boxBox(box)), rank: 3})),
]

/** The element a finger at `point` means, {k, id}, or null when there is none within `reach` (mm). */
export const elementAt = (page, point, reach, resolve) => {
    const [hit] = distances(page, point, resolve)
        // a line has to be nearer than a symbol: there is always one close by
        .filter(({rank, distance}) => distance <= (rank ? reach / 2 : reach))
        .sort((a, b) => a.rank - b.rank || (a.distance && b.distance ? a.distance - b.distance : a.distance ? 1 : b.distance ? -1 : (a.area ?? 0) - (b.area ?? 0) || (a.middle ?? 0) - (b.middle ?? 0)))
    return hit ? {k: hit.k, id: hit.id} : null
}

/** The element of the selection a finger takes hold of, {k, id}, or null: then the finger moves the map. */
export const heldBy = (page, selection, point, reach, resolve) => {
    const chosen = new Set(selection.map(({id}) => id)),
        [held] = distances(page, point, resolve)
            .filter(({id, distance}) => chosen.has(id) && distance <= reach)
            .sort((a, b) => a.distance - b.distance)
    return held ? {k: held.k, id: held.id} : null
}
