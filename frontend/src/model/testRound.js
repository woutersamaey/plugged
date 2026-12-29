// SPDX-License-Identifier: AGPL-3.0-only
// What a test with a breaker off brings to light puts the drawing right: something went off that was not drawn on this circuit (a loose symbol of
// a plan, a point of another circuit, or something not drawn yet), or something drawn on it kept its power. Pure.
import {addPoint} from './circuitPoints.js'
import {pointsOf} from './circuitRows.js'
import {LIGHT_TYPES} from './circuitTypes.js'
import {isFixedAppliance} from './rules.js'
import {itemRooms} from './rooms.js'
import {findNode, flatten, newId, removeNode, updateNode} from './tree.js'
import {symbolName, typeOf} from '../symbols/symbolLibrary.js'

const SOCKET = 'stopcontact_pekid',
    LAMP = 'lichtpunt',
    UNKNOWN_CONTROL = 'schakelaar'

/** The kind of socket this project uses most: what a new one most likely is. */
export const usualSocket = (project) => {
    const counts = new Map()
    project.een.flatMap((page) => flatten(page.tree)).filter((node) => typeOf(project, node.type).sock).forEach((node) => counts.set(node.type, (counts.get(node.type) || 0) + 1))
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || SOCKET
}
/** The type of a new point: 'socket', 'light', or the type of an appliance itself. */
export const typeOfNew = (project, kind) => (kind === 'socket' ? usualSocket(project) : kind === 'light' ? LAMP : kind)

// a board on a circuit would make it one that only feeds that board
const NO_POINT = new Set(['bord', 'subbord', 'vrij', 'leeg'])
const mayHangUnder = (project, type, parent) => (typeOf(project, type).parents || []).includes(parent)
const changeNode = (project, id, change) => ({...project, een: project.een.map((page) => ({...page, tree: updateNode(page.tree, id, change)}))})

/** What can switch a lamp on this circuit: its switches, relays, dimmers, ...: [{id, name}]. */
export const controlsOf = (project, circuit) =>
    flatten(circuit.children)
        .filter((node) => !LIGHT_TYPES.has(node.type) && mayHangUnder(project, LAMP, node.type))
        .map((node) => ({id: node.id, name: node.label?.trim() || symbolName(typeOf(project, node.type))}))

/**
 * A point that was not drawn yet, at the end of the circuit: {project, id}. A lamp does not hang under a circuit itself: it comes behind
 * `controlId` (controlsOf), or, when it is not known yet what switches it, behind a switch with a question mark to look up later.
 */
export const withNewPoint = (project, circuitId, type, name = '', controlId = null) => {
    if (!controlId && mayHangUnder(project, type, 'kring')) {
        const {project: next, id} = addPoint(project, circuitId, type)
        return {project: changeNode(next, id, (node) => ({...node, label: name.trim()})), id}
    }
    const lamp = {id: newId(), type, label: name.trim(), info: '', children: []},
        {project: next, id: control} = controlId ? {project, id: controlId} : addPoint(project, circuitId, UNKNOWN_CONTROL)
    return {project: changeNode(next, control, (node) => ({...node, ...(controlId ? {} : {label: '?'}), children: [...node.children, lamp]})), id: lamp.id}
}

/** A loose symbol of a plan becomes a point of the circuit, at its place on the plan: {project, id}. */
export const withLoosePoint = (project, circuitId, itemId) => {
    const item = project.sit.flatMap((page) => page.items).find((candidate) => candidate.id === itemId),
        {project: added, id} = withNewPoint(project, circuitId, item.type)
    return {
        project: {
            ...added,
            // waterproof, a switch with a pilot light
            ...(item.h || item.v ? {een: changeNode(added, id, (node) => ({...node, p: {...node.p, ...(item.h ? {h: true} : {}), ...(item.v ? {v: true} : {})}})).een} : {}),
            sit: added.sit.map((page) => ({
                ...page,
                items: page.items.map((candidate) => {
                    if (candidate.id !== itemId) return candidate
                    const {type: _type, mark: _mark, h: _h, v: _v, ...rest} = candidate
                    return {...rest, node: id}
                }),
            })),
        },
        id,
    }
}

const seenGoingOff = (project, type) => !!typeOf(project, type).sock || LIGHT_TYPES.has(type) || isFixedAppliance({type, children: []})
const parentIn = (nodes, id) => {
    for (const node of nodes) {
        if (node.children.some((child) => child.id === id)) return node
        const found = parentIn(node.children, id)
        if (found) return found
    }
    return null
}
/**
 * What moves along with a point: the point itself, or the switch, relay or dimmer it hangs behind when that one serves nothing else (then
 * it is on that circuit too). Null when the point is behind something it shares with others.
 */
const movesAs = (project, id) => {
    const circuit = project.een.flatMap((page) => flatten(page.tree)).filter((node) => node.type === 'kring').findLast((node) => findNode(node.children, id))
    for (let current = id; circuit; ) {
        const above = parentIn([circuit], current)
        if (above === circuit) return current
        if (!above || above.children.length > 1 || seenGoingOff(project, above.type)) return null
        current = above.id
    }
    return null
}
const withoutNumber = ({p, ...node}) => {
    // its number was its place on the other circuit
    const {nr: _nr, ...properties} = p || {}
    return Object.keys(properties).length ? {...node, p: properties} : node
}
const taken = (project, id) => ({...project, een: project.een.map((page) => ({...page, tree: removeNode(page.tree, id)}))})
const hung = (project, circuitId, node) => changeNode(project, circuitId, (circuit) => ({...circuit, children: [...circuit.children, node]}))

/**
 * A point goes to the circuit it really hangs on, with everything behind it. Behind a switch or relay of its own: that one goes along. Behind one
 * that also serves others (which stay): only the point itself, and a lamp then comes behind a switch with a question mark, because it is not
 * known any more what switches it.
 */
export const withMovedPoint = (project, circuitId, id) => {
    const point = project.een.map((page) => findNode(page.tree, id)).find(Boolean),
        target = project.een.map((page) => findNode(page.tree, circuitId)).find(Boolean)
    if (!point || !target || findNode(target.children, id)) return project
    const along = movesAs(project, id),
        moving = along ? project.een.map((page) => findNode(page.tree, along)).find(Boolean) : point
    if (along || mayHangUnder(project, point.type, 'kring')) return hung(taken(project, moving.id), circuitId, withoutNumber(moving))
    const {project: next, id: control} = addPoint(taken(project, id), circuitId, UNKNOWN_CONTROL)
    return changeNode(next, control, (node) => ({...node, label: '?', children: [...node.children, withoutNumber(point)]}))
}

/**
 * Of a point that stands for several in one frame (Aantal) only `count` went off: the others hang on another circuit. They become a point of their
 * own, next to it on the circuit and on the plan, that can then be moved: {project, id (of the others)}. Null when it cannot be split so.
 */
export const withSplitPoint = (project, id, count) => {
    const point = project.een.map((page) => findNode(page.tree, id)).find(Boolean),
        total = Number(point?.p?.aantal) || 1
    if (!(count > 0 && count < total)) return null
    const others = {...withoutNumber(point), id: newId(), children: []},
        amount = (node, number) => {
            const {aantal: _aantal, ...p} = node.p || {}
            return {...node, p: number > 1 ? {...p, aantal: number} : p}
        },
        beside = (nodes) => nodes.flatMap((node) => (node.id === id ? [amount(node, count), amount(others, total - count)] : [{...node, children: beside(node.children)}]))
    return {
        project: {
            ...project,
            een: project.een.map((page) => ({...page, tree: beside(page.tree)})),
            sit: project.sit.map((page) => ({
                ...page,
                // (beside it along the wall it stands on)
                items: page.items.flatMap((item) => {
                    if (item.kind !== 'sym' || item.node !== id) return [item]
                    const turn = ((item.r || 0) * Math.PI) / 180
                    return [item, {...item, id: newId(), node: others.id, x: Math.round((item.x - Math.sin(turn) * 9) * 10) / 10, y: Math.round((item.y + Math.cos(turn) * 9) * 10) / 10}]
                }),
            })),
        },
        id: others.id,
    }
}

/** An appliance that is drawn on a socket but kept its power: it hangs on its own, right on the circuit, until it is known where it belongs. */
export const withUnplugged = (project, circuitId, id) => {
    const appliance = project.een.map((page) => findNode(page.tree, id)).find(Boolean)
    if (!appliance || !mayHangUnder(project, appliance.type, 'kring')) return project
    const {samen: _samen, ...p} = appliance.p || {}
    return hung(taken(project, id), circuitId, withoutNumber({...appliance, p}))
}

/** A point off its circuit: its symbol stays on the plan, without a circuit (App.jsx, keepOrphanSymbols). */
export const withoutPoint = (project, id) => ({...project, een: project.een.map((page) => ({...page, tree: removeNode(page.tree, id)}))})

/**
 * What else may have gone off: [{kind: 'loose' | 'point', id, name, socket, typeName, room, sheet, circuit (title), circuitId}]: the symbols of the plans
 * without a circuit first, then the points of the other circuits. rows: circuitRows(project).
 */
export const otherCandidates = (project, rows, circuitId) => {
    const roomOf = itemRooms(project),
        elements = new Set(project.een.flatMap((page) => flatten(page.tree)).map((node) => node.id)),
        loose = project.sit.flatMap((page) =>
            page.items
                .filter((item) => item.kind === 'sym' && !elements.has(item.node) && item.type && !NO_POINT.has(item.type) && (LIGHT_TYPES.has(item.type) || mayHangUnder(project, item.type, 'kring')))
                .map((item) => ({kind: 'loose', id: item.id, name: item.txt || '', socket: !!typeOf(project, item.type).sock, typeName: symbolName(typeOf(project, item.type)), room: roomOf.get(item.id) || '', sheet: page.name, consumer: seenGoingOff(project, item.type), circuit: '', circuitId: null})),
        ),
        points = rows
            .filter((row) => row.id !== circuitId && !row.feeder)
            .flatMap((row) => row.points.map((point) => ({kind: 'point', id: point.id, name: point.name || point.plugged[0] || '', socket: point.kind === 'socket', typeName: point.typeName, room: point.places[0]?.room || '', sheet: '', circuit: row.title, circuitId: row.id})))
    // what is seen going off comes first; the switches and sensors after it
    const rank = (entry) => (entry.kind === 'loose' && !entry.consumer ? 1 : 0)
    return [...loose.sort((a, b) => rank(a) - rank(b) || a.room.localeCompare(b.room)), ...points]
}
export {pointsOf}
