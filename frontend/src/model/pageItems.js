// Copyright 2026 Pleysier Jeroen
// SPDX-License-Identifier: AGPL-3.0-only
// What is on a page of the situatieschema or the bedradingsschema, as it is drawn: the size of its symbols, the points a wire attaches to, and the
// changes that touch several lists of the page at once (deleting, a new wire, the plan of a floor taken over). The editor and the server use it.
import {boardEndPoint, boardItemPins, boardsById, contentsOf, crossesRow, isBoardKind, railWireStyle, terminalWireStyle, withBoardBoxes} from './dinBoard.js'
import {pageScaleOf} from './geometry.js'
import {rescaledPage} from './pageScale.js'
import {itemTypeOf, PLAN_DEFAULT_SIZE, PLAN_SYMBOL_SCALE_DEFAULT, PLAN_WALL_WIDTH} from './planItems.js'
import {kindOfType} from './planKinds.js'
import {circuitMarks, placeableNodes} from './project.js'
import {linksOf, linksWithout} from './symbolLinks.js'
import {newId} from './tree.js'
import {nearestOnWall} from './wallArc.js'
import {DEFAULT_PEN, detachFrom, endResolver, pinPosition, symbolPins} from './wiring.js'

/** Are the lengths of walls (and wires) written? On a plan unless switched off, on a page of the bedradingsschema only when switched on. */
export const showsLengths = (page) => (page.wires ? page.dims === true : page.dims !== false)
// the connections between symbols (Verbinden) are shown unless the sheet hides them (the button Verbindingen); printing and the PDF follow it
export const showsLinks = (page) => !page.wires && page.hideLinks !== true

/**
 * The symbols of a plan are drawn bigger than their own size by the symbol size of the page (the slider "Symbolen" under the plan): they do not
 * follow the scale of the drawing, they have to be easy to see and to pick. A page without its own size has the default. A page of the
 * bedradingsschema (with wires) draws its symbols at their own size: there they connect to wires.
 */
export const SYMBOL_SCALE = {min: 0.5, max: 4, step: 0.1, default: PLAN_SYMBOL_SCALE_DEFAULT}
export const symbolScaleOf = (page) => (page.wires ? 1 : Number(page.symScale) || SYMBOL_SCALE.default)
/** The items of a page as they are drawn: the symbols at their size times the symbol size of the page. */
export const shownItems = (page) => {
    const factor = symbolScaleOf(page)
    // the distribution boards of the bedradingsschema: their devices and rails get their box on the sheet (model/dinBoard.js)
    if (page.wires) return withBoardBoxes(page.items)
    return factor === 1
        ? page.items
        : page.items.map((item) => (item.kind === 'sym' ? {...item, s: Math.round((item.s || PLAN_DEFAULT_SIZE.sym) * factor * 100) / 100} : item))
}

/** The size of an item on the sheet (mm). */
export const sizeOfItem = (item) => item.s || item.w || PLAN_DEFAULT_SIZE[item.kind]

/**
 * The connection points of the symbols of a page on the sheet: pinsOf(item) = [{x, y}] (see model/wiring.js). `items` = the items of the page:
 * the devices and rails of a distribution board find their board there (model/dinBoard.js).
 */
export const pagePins = (project, nodes = placeableNodes(project), items = []) => {
    const cache = new Map(),
        boards = boardsById(items)
    return (item) => {
        if (isBoardKind(item)) return boardItemPins(item, boards)
        const key = `${item.id}:${item.x},${item.y},${item.r},${item.s},${item.type}`
        if (!cache.has(key))
            cache.set(
                key,
                symbolPins(itemTypeOf(project, item, nodes)).map((pin) => pinPosition(item, pin, sizeOfItem(item))),
            )
        return cache.get(key)
    }
}

/** Finds the place of a wire end on a page of the bedradingsschema (model/wiring.js endResolver). */
export const pageResolver = (project, page) => endResolver(page.items, pagePins(project, undefined, page.items), boardEndPoint(page.items))

/**
 * What changes on a page when the elements of `ids` go: a board goes with its devices and rails, a wire on a deleted symbol keeps its end where it
 * was, and a line between two symbols goes with either of them. `resolve`: see pageResolver (only for a page with wires).
 */
export const withoutElements = (page, given, resolve) => {
    const {walls, items} = page,
        ids = new Set([...given, ...contentsOf(items, given)]),
        deletedItems = new Set(items.filter((item) => ids.has(item.id)).map((item) => item.id))
    return {
        walls: walls.filter((wall) => !ids.has(wall.id)),
        items: items.filter((item) => !ids.has(item.id)),
        ...(page.wires
            ? {
                  wires: detachFrom(
                      page.wires.filter((wire) => !ids.has(wire.id)),
                      deletedItems,
                      resolve,
                  ),
                  boxes: (page.boxes || []).filter((box) => !ids.has(box.id)),
              }
            : {links: linksWithout(linksOf(page), ids)}),
    }
}

/**
 * A new wire {id, a, b, points} between two ends, drawn with `pen` ({style, color, w, ortho}). On a conductor (a rail first, else a terminal L, N,
 * ...) it takes the colour, and on a board the thickness, of that conductor; from the top of a device to the bottom of one in the same row it runs
 * straight, behind the DIN rail.
 */
export const newWire = (items, {id, a, b, points = []}, pen = {}) => {
    const {style, color, w, ortho} = {...DEFAULT_PEN, ortho: true, ...pen},
        conductor = railWireStyle(items, a) || railWireStyle(items, b) || terminalWireStyle(items, a) || terminalWireStyle(items, b) || {}
    return {id, a, b, points, style, color, w, ortho: ortho && !(!points.length && crossesRow(items, a, b)), ...conductor}
}

/**
 * A copy of the drawing of a situatieschema page for the bedradingsschema: walls, doors, windows and texts, and (withSymbols) its symbols as
 * loose symbols with the marking they have there (A7). New ids, nothing points to the situatieschema afterwards.
 */
export const copyPlan = (project, sitPage, withSymbols) => {
    const nodes = placeableNodes(project),
        marks = circuitMarks(project)
    // the symbols as big as they are drawn on the plan
    const items = shownItems(sitPage).flatMap((item) => {
        if (item.kind !== 'sym') return [{...item, id: newId()}]
        if (!withSymbols) return []
        if (!item.node) return [{...item, id: newId()}]
        const node = nodes.find((candidate) => candidate.id === item.node)
        if (!node) return []
        const {node: _node, ...rest} = item
        return [{...rest, id: newId(), type: node.type, mark: item.mark ?? marks.get(node.id) ?? '', ...(node.p?.h ? {h: true} : {})}]
    })
    return {walls: sitPage.walls.map((wall) => ({...wall, id: newId()})), items}
}

/** What changes on a page of the bedradingsschema when the plan of a floor is put on it: an empty page takes over its scale, else the plan is redrawn at the scale of the page. */
export const withPlanCopied = (project, page, sitPage, withSymbols) => {
    const empty = !['walls', 'items', 'wires', 'boxes'].some((list) => page[list]?.length),
        [scale, sourceScale] = [pageScaleOf(project, page), pageScaleOf(project, sitPage)]
    let copied = copyPlan(project, sitPage, withSymbols)
    if (sourceScale !== scale && !empty) copied = rescaledPage(copied, sourceScale / scale)
    return {walls: [...page.walls, ...copied.walls], items: [...page.items, ...copied.items], ...(sourceScale !== scale && empty ? {schaal: '1:' + sourceScale} : {})}
}

/**
 * What stands already where something would be placed: an item of the page whose middle is closer than half of the smallest of both, or null. Two symbols
 * on one spot are never meant: on paper they are one, and in the schema they are two. Furniture does not count: a lamp hangs over a table. `item`: what
 * would be placed ({kind, type or node, x, y, s, w}); an item with the same id is the thing itself.
 */
export const standingAt = (project, page, item, nodes = placeableNodes(project)) => {
    const factor = symbolScaleOf(page),
        drawn = (one) => sizeOfItem(one) * (one.kind === 'sym' ? factor : 1),
        isFurniture = (one) => one.kind === 'sym' && kindOfType(itemTypeOf(project, one, nodes)) === 'furnishing',
        alike = item.kind === 'sym' ? (one) => one.kind === 'sym' && !isFurniture(one) : (one) => one.kind === item.kind
    if (!['sym', 'door', 'window', 'text'].includes(item.kind) || isFurniture(item)) return null
    return page.items.find((one) => one.id !== item.id && alike(one) && Math.hypot(one.x - item.x, one.y - item.y) < Math.min(drawn(one), drawn(item)) / 2) || null
}

/** The symbols of a page that stand (nearly) exactly on another one: [[item, the one it stands on]]. */
export const doubledSymbols = (project, page, nodes = placeableNodes(project)) => {
    const symbols = page.items.filter((item) => item.kind === 'sym' && kindOfType(itemTypeOf(project, item, nodes)) !== 'furnishing')
    return symbols.flatMap((item, index) => {
        const under = symbols.slice(0, index).find((one) => Math.hypot(one.x - item.x, one.y - item.y) < 1)
        return under ? [[item, under]] : []
    })
}

/** A wall that is on the page already, from end to end. */
export const sameWall = (walls, {x1, y1, x2, y2}) => {
    const at = (a, b, c, d) => Math.hypot(a - c, b - d) < 0.05
    return walls.some((wall) => (at(wall.x1, wall.y1, x1, y1) && at(wall.x2, wall.y2, x2, y2)) || (at(wall.x1, wall.y1, x2, y2) && at(wall.x2, wall.y2, x1, y1)))
}

/** The symbols that belong against a wall with their line on it: the socket outlets, network and TV. */
const hangsOnWall = (symbolType) => !!symbolType?.builtin && kindOfType(symbolType) === 'socket'
/**
 * A socket close to a wall ({x, y, r}): against the face of the wall on its own side, turned with its line to it. Unchanged when no wall is within
 * `reach` mm, or for a symbol that does not hang on a wall.
 */
export const againstWall = (project, page, item, reach, nodes) => {
    if (item.kind !== 'sym' || page.wires || !hangsOnWall(itemTypeOf(project, item, nodes))) return item
    const near = (page.walls || []).map((wall) => ({wall, ...nearestOnWall(wall, item)})).sort((a, b) => a.distance - b.distance)[0]
    if (!near || near.distance > reach) return item
    // the direction away from the wall; exactly on the wall: the side that is the inside of most walls drawn from left to right is as good as any
    const along = ((near.angle || 0) * Math.PI) / 180,
        [dx, dy] = near.distance > 0.05 ? [(item.x - near.x) / near.distance, (item.y - near.y) / near.distance] : [-Math.sin(along), Math.cos(along)],
        away = PLAN_WALL_WIDTH / 2 + (sizeOfItem(item) * symbolScaleOf(page) * 11) / 24
    return {...item, x: round2(near.x + dx * away), y: round2(near.y + dy * away), r: ((Math.round((Math.atan2(dy, dx) * 180) / Math.PI) % 360) + 360) % 360}
}
const round2 = (value) => Math.round(value * 100) / 100
