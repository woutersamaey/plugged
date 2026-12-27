// Copyright 2026 Pleysier Jeroen
// SPDX-License-Identifier: AGPL-3.0-only
// Differentials of 30 mA that group circuits on a board (AREI 4.2.4.3 b): which circuits ask for one, a new group, spreading new circuits
// over groups of at most eight, and moving a circuit in or out of a group. Pure: every function returns new nodes.
import {CONTROL_TYPES, LIGHT_TYPES} from './circuitTypes.js'
import {differentialSensitivity, LIMITS, NEEDS_SENSITIVE_TYPES, parseSpecs} from './rules.js'
import {ancestorIdsOf, findNode, newId, removeNode, updateNode} from './tree.js'

const BOARDS = new Set(['bord', 'subbord'])
/** A group for a home: two poles, 40 A, 30 mA, type A. */
const GROUP = {polen: 2, amp: 40, delta: 30, diffType: 'A'}

/** The specs text of a differential from its properties, e.g. '2P 40A 30mA type A' ('2P C40 30mA type A' for one with a breaker). */
export const differentialInfo = ({polen, amp, curve, delta, diffType} = {}) =>
    [polen && `${polen}P`, amp && (curve ? `${curve}${amp}` : `${amp}A`), delta && `${delta}mA`, diffType && `type ${diffType}`].filter(Boolean).join(' ')

/** The properties of a differential: its own, else what its specs text says (a differential typed in by hand). */
export const differentialProperties = (node) => {
    const {amp, mA} = parseSpecs(node.info),
        poles = /(\d)\s*P\b/i.exec(node.info || '')?.[1],
        type = /type\s*([A-Z]+)\b/i.exec(node.info || '')?.[1]
    return {...(poles ? {polen: +poles} : {}), ...(amp ? {amp} : {}), ...(mA ? {delta: mA} : {}), ...(type ? {diffType: type} : {}), ...node.p}
}

/** Is this a differential of at most 30 mA (an element, or the protection of a circuit or the connection)? */
export const isSensitive = (node) => {
    const mA = differentialSensitivity(node)
    return mA != null && mA <= LIMITS.maxDifferentialMilliamps
}
export const newGroup = (circuits = []) => ({id: newId(), type: 'diff', label: '', info: differentialInfo(GROUP), p: {...GROUP}, children: circuits})

/** Does a circuit with these symbols ask for a differential of 30 mA (sockets, lighting, washing machine, dryer, dishwasher, car charger)? */
export const asksSensitive = (symbolTypes) =>
    symbolTypes.some((type) => !!type.sock || LIGHT_TYPES.has(type.k) || CONTROL_TYPES.has(type.k) || NEEDS_SENSITIVE_TYPES.has(type.k) || type.k === 'laadpaal')
/** A car charger has a differential for itself (AREI 7.22.4.1). */
export const asksOwnDifferential = (symbolTypes) => symbolTypes.some((type) => type.k === 'laadpaal')

const isGroup = (node) => node.type === 'diff' && !node.children.some((child) => child.type === 'bord') && node.children.every((child) => child.type === 'kring')
const roomIn = (group) => LIMITS.circuitsPerDifferential - group.children.length

/**
 * The children of a board with new circuits added: [{circuit, sensitive, alone}]. The sensitive ones go behind the differentials of 30 mA the
 * board has while there is room, the others over new groups of at most eight, evenly filled; `alone` gets a group for itself; the rest goes
 * straight on the board. The order of the circuits stays.
 */
export const withCircuits = (children, fresh) => {
    const together = fresh.filter((entry) => entry.sensitive && !entry.alone),
        filled = children.map((child) => {
            if (!isGroup(child) || !isSensitive(child) || !child.children.length) return child
            // a group with one car charger is full
            const added = child.children.length === 1 && child.children[0].children.some((element) => element.type === 'laadpaal') ? [] : together.splice(0, Math.max(0, roomIn(child)))
            return added.length ? {...child, children: [...child.children, ...added.map((entry) => entry.circuit)]} : child
        }),
        groups = Math.ceil(together.length / LIMITS.circuitsPerDifferential),
        groupOf = new Map()
    for (let index = 0, start = 0; index < groups; index++) {
        const size = Math.ceil((together.length - start) / (groups - index)),
            members = together.slice(start, start + size),
            group = newGroup(members.map((entry) => entry.circuit))
        members.forEach((entry) => groupOf.set(entry, group))
        start += size
    }
    const placed = new Set(),
        added = fresh.flatMap((entry) => {
            if (!entry.sensitive) return [entry.circuit]
            if (entry.alone) return [newGroup([entry.circuit])]
            const group = groupOf.get(entry)
            // (without a group: it went into one the board had)
            if (!group || placed.has(group)) return []
            placed.add(group)
            return [group]
        })
    return [...filled, ...added]
}

/**
 * Where a circuit hangs and what it can hang behind: {boardId, current: the id of the differential in front of it or null, groups: [the
 * differentials of that board that group circuits]}, or null for a circuit that is not on a board (or behind one of its differentials).
 */
export const placeOfCircuit = (tree, circuitId) => {
    const above = (ancestorIdsOf(tree, circuitId) || []).map((id) => findNode(tree, id)).reverse(),
        group = above[0]?.type === 'diff' ? above[0] : null,
        board = group ? above[1] : above[0]
    return board && BOARDS.has(board.type) ? {boardId: board.id, current: group?.id ?? null, groups: board.children.filter(isGroup)} : null
}

/** The circuit behind the differential `target` of its board (its id, 'new' for a new group of 30 mA, null: straight on the board). */
export const moveBehind = (tree, circuitId, target) => {
    const place = placeOfCircuit(tree, circuitId)
    if (!place || target === place.current) return tree
    const circuit = findNode(tree, circuitId),
        at = place.current ?? circuitId
    // in its place on the board: the circuit itself, or a new group around it
    const beside = (node) => updateNode(tree, place.boardId, (board) => ({
        ...board,
        children: board.children.flatMap((child) => {
            if (child.id !== at) return [child]
            return place.current ? [{...child, children: child.children.filter((other) => other.id !== circuitId)}, node] : [node]
        }),
    }))
    if (target === 'new') return beside(newGroup([circuit]))
    if (target === null) return beside(circuit)
    return updateNode(removeNode(tree, circuitId), target, (group) => ({...group, children: [...group.children, circuit]}))
}
