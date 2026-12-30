// SPDX-License-Identifier: AGPL-3.0-only
// What the devices in the boards (model/cabinets.js) are for, read from the eendraadschema: their name, breaker, rooms and status, what hangs on every
// output of a module, the way of the current from the main switch to a lamp, and where in which board something is. Pure.
import {childrenAcrossPages, elementsBefore} from './boardFeeds.js'
import {cabinetsOf, countedPlace, CONTROL_ELEMENTS, DEVICE_KINDS, devicesOf, fieldsOf, placesOf} from './cabinets.js'
import {circuitRows, pointsOf} from './circuitRows.js'
import {differentialInfo, differentialProperties} from './differentialValues.js'
import {KIND_COLOURS, kindOfType} from './planKinds.js'
import {ancestorIdsOf, findNode, flatten} from './tree.js'
import {symbolName, typeOf} from '../symbols/symbolLibrary.js'

/** What a device is for, each in a colour of its own; sockets, lights, controls and appliances have the colour they have on the plans. */
export const CABINET_COLOURS = {
    socket: KIND_COLOURS.socket,
    light: KIND_COLOURS.light,
    appliance: KIND_COLOURS.appliance,
    blind: '#8a5a00',
    control: KIND_COLOURS.control,
    protection: '#b0165f',
    feed: '#26364d',
    spare: '#77808c',
}
export const CABINET_COLOUR_ORDER = Object.keys(CABINET_COLOURS)
/** The colours of the differentials: every one its own, as long as there are enough. */
const GROUP_COLOURS = ['#0b4f9e', '#b93a08', '#0b6b63', '#6428c8', '#8a5a00', '#b0165f', '#3d6b12', '#0e7490', '#7f1d1d', '#4b5563']
export const STATUS_COLOURS = {tested: '#166534', assumed: '#b45309', unknown: '#64748b'}
// as the wires of this installation and of most: brown, black and grey
export const PHASE_COLOURS = {L1: '#8a4b20', L2: '#1f2328', L3: '#7b858f'}
/** The ways to colour a board. */
export const COLOUR_MODES = ['kind', 'group', 'status', 'phase']

const BLIND_TYPES = new Set(['rolluik']),
    text = (value) => String(value ?? '').trim()

/** Everything about the project that the boards need, looked up once: for one version of the project. */
export const cabinetWorld = (project, rows = circuitRows(project)) => {
    const nodes = new Map(),
        walk = (list, page, top, circuit, group) =>
            list.forEach((node) => {
                nodes.set(node.id, {node, page, top: top || node, circuit, group})
                walk(node.children, page, top || node, node.type === 'kring' ? node : circuit, node.type === 'diff' ? node : group)
            })
    project.een.forEach((page) => walk(page.tree, page, null, null, null))
    const drivers = new Map(),
        devices = new Map()
    cabinetsOf(project).forEach((cabinet) =>
        cabinet.devices.forEach((device) => {
            devices.set(device.id, {cabinet, device})
            ;(device.outputs || []).forEach((output) => output.device && drivers.set(output.device, [...(drivers.get(output.device) || []), {cabinet, device, output}]))
        }),
    )
    const rowOf = new Map(rows.map((row) => [row.id, row])),
        pointInfo = new Map(rows.flatMap((row) => row.points.map((point) => [point.id, point])))
    return {project, rows, rowOf, pointInfo, nodes, devices, drivers, places: placesOf(project), groups: [...nodes.values()].filter(({node}) => node.type === 'diff').map(({node}) => node.id), behind: childrenAcrossPages(project)}
}

/** What hangs behind an element, as somebody sees it in the house: [{id, type, name, room, count, colour}]. */
export const loadsOf = (world, id) => {
    const found = world.nodes.get(id)
    if (!found) return []
    const {project} = world,
        colourOf = (type) => (BLIND_TYPES.has(type) ? 'blind' : kindOfType(typeOf(project, type)))
    // a roller shutter: its motor has the name of the window
    if (BLIND_TYPES.has(found.node.type)) {
        const motor = found.node.children[0],
            point = motor && world.pointInfo.get(motor.id)
        return [{id: motor?.id || id, type: found.node.type, name: text(motor?.label) || text(found.node.label), room: point?.places[0]?.room || '', count: 1, colour: 'blind'}]
    }
    const points = found.node.type === 'kring' ? world.rowOf.get(id)?.points || [] : pointsOf(project, {children: [found.node]})
    return points.map((point) => {
        const shown = world.pointInfo.get(point.id) || point
        return {id: point.id, type: point.type, name: text(point.name) || point.plugged.join(', ') || point.typeName, named: !!(text(point.name) || point.plugged.length), room: shown.places?.[0]?.room || '', count: point.count, colour: colourOf(point.type)}
    })
}

const COMMON = ['light', 'socket', 'appliance', 'blind', 'control']
const mostly = (colours) => {
    const count = new Map()
    colours.forEach((colour) => count.set(colour, (count.get(colour) || 0) + 1))
    return COMMON.filter((colour) => count.has(colour)).sort((a, b) => count.get(b) - count.get(a))[0] || null
}
/** What a circuit is for: {colour, symbol (type)}. */
const useOfCircuit = (world, node) => {
    const row = world.rowOf.get(node.id)
    if (row?.feeder) return {colour: 'feed', symbol: 'subbord'}
    const blinds = flatten(node.children).filter((child) => BLIND_TYPES.has(child.type)),
        loads = [...loadsOf(world, node.id).filter((load) => !blinds.some((blind) => findNode(blind.children, load.id))), ...blinds.map((blind) => ({type: blind.type, colour: 'blind'}))],
        colour = mostly(loads.map((load) => load.colour))
    if (colour) return {colour, symbol: loads.find((load) => load.colour === colour).type}
    const control = flatten(node.children).find((child) => child.type !== 'vrij' && child.type !== 'leeg')
    return control ? {colour: 'control', symbol: control.type} : {colour: 'spare', symbol: null}
}

/** The name of an element for a device: a circuit its title, a differential its marking, anything else what it switches. */
export const elementName = (world, id) => {
    const found = world.nodes.get(id)
    if (!found) return ''
    const {node, page} = found
    if (node.type === 'kring') return world.rowOf.get(id)?.title || ''
    if (node.type === 'aansluiting') return text(node.label) || page.name
    const loads = loadsOf(world, id).filter((load) => load.named !== false).map((load) => load.name)
    if (CONTROL_ELEMENTS.includes(node.type) && loads.length) return [...new Set(loads)].join(', ')
    return text(node.label) || symbolName(typeOf(world.project, node.type))
}
/** What is written on a device about its rating, from its element: 'C20', '40A 30mA A'. */
const ratingOf = (world, id) => {
    const node = world.nodes.get(id)?.node
    if (!node) return ''
    const p = node.type === 'diff' ? differentialProperties(node) : node.p || {}
    if (node.type === 'diff' || p.bescherming === 'differentieel') return differentialInfo({...p, polen: undefined}).replace(' type ', ' ')
    if (node.type === 'kring') {
        const row = world.rowOf.get(id)
        return row?.unprotected || !row?.amp ? '' : row.curve ? row.curve + row.amp : row.amp + 'A'
    }
    return node.type === 'aansluiting' && p.amp && p.bescherming !== 'geen' ? p.amp + 'A' : ''
}

/** An output of a module: {id, code, name, colour, symbol, loads, node, via: {cabinet, device} of its contactor, unsure, free}. */
const outputView = (world, device, output) => {
    const via = output.device ? world.devices.get(output.device) || null : null,
        node = via ? via.device.node : output.node,
        loads = loadsOf(world, node),
        element = world.nodes.get(node)?.node,
        name = text(output.name) || (node ? elementName(world, node) : '') || (via ? text(via.device.name) : '')
    return {
        id: output.id,
        code: text(output.code),
        name,
        colour: mostly(loads.map((load) => load.colour)) || (node || via ? 'control' : 'spare'),
        symbol: loads[0]?.type || element?.type || (via ? (DEVICE_KINDS[via.device.kind] || DEVICE_KINDS.other).symbol : null),
        control: element?.type || null,
        loads,
        node: node || null,
        circuit: world.nodes.get(node)?.circuit?.id || null,
        via,
        gone: !!(output.node && !element) || !!(output.device && !via),
        unsure: !!output.unsure,
        free: !name && !node && !via,
    }
}

/**
 * A device as it is shown: {id, device, cabinet, kind, name, spec, letter, colour, symbol, circuit (its row, or null), circuits: [ids that feed it],
 * group (the differential in front of it), phase, status, loads, outputs, drivers: [{cabinet, device, output}] that switch it, gone, unsure, spare}.
 */
export const deviceView = (world, cabinet, device) => {
    const found = world.nodes.get(device.node),
        node = found?.node || null,
        kind = DEVICE_KINDS[device.kind] || DEVICE_KINDS.other,
        row = node?.type === 'kring' ? world.rowOf.get(node.id) : null,
        outputs = (device.outputs || []).map((output) => outputView(world, device, output)),
        loads = node ? loadsOf(world, node.id) : [],
        own = node?.type === 'kring' ? useOfCircuit(world, node) : null,
        colour =
            own?.colour ||
            (device.kind === 'rcd' ? 'protection' : null) ||
            (device.kind === 'main' || device.kind === 'meter' ? 'feed' : null) ||
            // (a power supply for lamps belongs to those; any other one works for the control)
            (['psu', 'bell', 'interface'].includes(device.kind) ? (loads.some((load) => load.colour === 'light') ? 'light' : 'control') : null) ||
            mostly(loads.map((load) => load.colour)) ||
            (outputs.some((output) => !output.free) ? mostly(outputs.filter((output) => !output.free).map((output) => output.colour)) : null) ||
            (['mcb', 'rcbo', 'fuse', 'terminal', 'socket'].includes(device.kind) ? 'spare' : 'control'),
        circuits = [...new Set([row?.id, found?.circuit?.id, ...outputs.map((output) => (output.via ? null : output.circuit)), device.feed].filter((id) => id && world.nodes.has(id)))],
        group = node?.type === 'diff' ? node : found?.group || world.nodes.get(circuits[0])?.group || null,
        guard = group && world.places.get(group.id)?.device
    return {
        id: device.id,
        device,
        cabinet,
        kind: device.kind,
        name: text(device.name) || (node ? elementName(world, node.id) : ''),
        spec: text(device.spec) || (node ? ratingOf(world, node.id) : ''),
        letter: row?.letter || '',
        colour,
        symbol: own ? own.symbol : ['psu', 'bell', 'interface'].includes(device.kind) ? kind.symbol : loads[0]?.type || kind.symbol,
        node,
        circuit: row || null,
        circuits,
        group: group?.id || null,
        phase: device.phase || (device.kind !== 'main' && guard?.phase) || '',
        status: row && !row.feeder ? row.status : null,
        loads,
        outputs,
        drivers: world.drivers.get(device.id) || [],
        gone: !!device.node && !node,
        unsure: !!device.unsure,
        spare: colour === 'spare',
    }
}
/** The colour of a device or an output in a way of colouring; grey when that says nothing about it. */
export const colourIn = (world, view, mode, output = null) => {
    if (mode === 'group') {
        const group = output?.circuit ? world.nodes.get(output.circuit)?.group?.id : view.group,
            index = world.groups.indexOf(group)
        return index < 0 ? CABINET_COLOURS.spare : GROUP_COLOURS[index % GROUP_COLOURS.length]
    }
    if (mode === 'status') {
        const row = output ? world.rowOf.get(output.circuit) : view.circuit || world.rowOf.get(view.circuits[0])
        return (row && !row.feeder && STATUS_COLOURS[row.status]) || CABINET_COLOURS.spare
    }
    if (mode === 'phase') return PHASE_COLOURS[view.phase] || CABINET_COLOURS.spare
    return CABINET_COLOURS[output ? output.colour : view.colour]
}
/** What the colours of a board mean in a way of colouring: [{key, colour, label (only for a differential)}], only what is in it. */
export const legendOf = (world, cabinet, mode) => {
    const views = cabinet.devices.map((device) => deviceView(world, cabinet, device))
    if (mode === 'group')
        return world.groups
            .filter((id) => views.some((view) => view.group === id || view.outputs.some((output) => world.nodes.get(output.circuit)?.group?.id === id)))
            .map((id) => ({key: id, colour: colourIn(world, {group: id}, 'group'), label: [elementName(world, id), ratingOf(world, id)].filter(Boolean).join(' · ')}))
    if (mode === 'status') return Object.keys(STATUS_COLOURS).map((key) => ({key, colour: STATUS_COLOURS[key]}))
    if (mode === 'phase') return Object.keys(PHASE_COLOURS).map((key) => ({key, colour: PHASE_COLOURS[key]}))
    const used = new Set(views.flatMap((view) => (view.outputs.length ? view.outputs.filter((output) => !output.free).map((output) => output.colour) : [view.colour])))
    return CABINET_COLOUR_ORDER.filter((key) => used.has(key)).map((key) => ({key, colour: CABINET_COLOURS[key]}))
}
/** The devices beside each other on a row behind the same differential: [{group, from, to, label, colour}], for a line above them. */
export const groupSpans = (world, cabinet, row) => {
    const spans = []
    devicesOf(cabinet, row).forEach((device) => {
        const view = deviceView(world, cabinet, device),
            last = spans.at(-1),
            end = device.mod + (Number(device.w) || 1),
            // the comb busbar stops at the cover between two fields
            begins = fieldsOf(cabinet).some(({from}) => from === device.mod)
        if (!view.group || device.kind === 'rcd' || !['mcb', 'rcbo', 'fuse'].includes(device.kind)) return
        if (last?.group === view.group && last.to === device.mod && !begins) last.to = end
        else spans.push({group: view.group, from: device.mod, to: end, label: [elementName(world, view.group), ratingOf(world, view.group)].filter(Boolean).join(' · '), colour: colourIn(world, view, 'group')})
    })
    return spans
}

/** The way of the current to an element, from the connection to the grid on: [{id, name, place (in a board, or undefined)}], across the sheets. */
export const pathTo = (world, id) => {
    const found = world.nodes.get(id)
    if (!found) return []
    const {project} = world,
        above = (ancestorIdsOf([found.top], id) || []).map((one) => findNode([found.top], one))
    return [...elementsBefore(project, found.top), ...above, found.node]
        .filter((node) => ['aansluiting', 'diff', 'kring', ...CONTROL_ELEMENTS].includes(node.type) || node.id === id)
        .map((node) => ({id: node.id, type: node.type, name: elementName(world, node.id), place: world.places.get(node.id)}))
}

const outputKey = (device, output) => device + ':' + output
/** What a device or an output is connected to in the boards: a set of the ids of devices and of 'device:output'. */
export const relatedTo = (world, deviceId, outputId = null) => {
    const found = world.devices.get(deviceId),
        related = new Set([deviceId])
    if (!found) return related
    const add = (place) => place && (related.add(place.device.id), place.output && related.add(outputKey(place.device.id, place.output.id))),
        upstream = (node) => node && pathTo(world, node).forEach(({place}) => add(place)),
        // what switches a contactor belongs to it, with the breaker in front of that module
        switchedBy = (id) => (world.drivers.get(id) || []).forEach((driver) => add(driver)),
        downstream = (node) => {
            const seen = new Set(),
                go = (one) => {
                    if (seen.has(one.id)) return
                    seen.add(one.id)
                    const place = world.places.get(one.id)
                    add(place)
                    if (place && !place.output) switchedBy(place.device.id)
                    world.behind(one).forEach(go)
                }
            if (world.nodes.has(node)) go(world.nodes.get(node).node)
        },
        {device} = found
    if (outputId) related.add(outputKey(deviceId, outputId))
    upstream(device.node)
    if (!outputId) downstream(device.node)
    switchedBy(deviceId)
    if (device.feed) upstream(device.feed)
    if (!device.outputs) return related
    device.outputs
        .filter((output) => !outputId || output.id === outputId)
        .forEach((output) => {
            related.add(outputKey(deviceId, output.id))
            upstream(output.node)
            const contactor = output.device && world.devices.get(output.device)
            if (contactor) add(contactor), upstream(contactor.device.node)
        })
    return related
}

/**
 * What is behind a device, line by line, for its drawing: [{id, code, name, spec, symbol, colour, via: {cabinet, device}, loads, target: {device, output},
 * unsure}]. A module: its outputs. A breaker: the points of its circuit, those behind a relay together. A differential or a main switch: the circuits.
 */
export const branchesOf = (world, view) => {
    if (view.outputs.length) return view.outputs.map((output) => ({...output, target: {device: view.id, output: output.id}}))
    const {node} = view
    if (!node) return []
    if (node.type !== 'kring') {
        const circuits = [],
            // the first circuits and differentials below: not what is behind those
            find = (list) => list.forEach((child) => (child.type === 'kring' || child.type === 'diff' ? circuits.push(child) : find(child.children)))
        if (['aansluiting', 'diff'].includes(node.type)) {
            find(node.children)
            return circuits.map((child) => {
                const place = world.places.get(child.id),
                    use = child.type === 'kring' ? useOfCircuit(world, child) : {colour: 'protection', symbol: 'diff'}
                return {id: child.id, code: '', name: elementName(world, child.id), spec: ratingOf(world, child.id), ...use, via: null, loads: [], place, target: place && {device: place.device.id}}
            })
        }
        return view.loads.map((load) => ({id: load.id, code: '', name: load.name, colour: load.colour, symbol: load.type, via: null, loads: [load]}))
    }
    return node.children
        .filter((child) => child.type !== 'vrij' && child.type !== 'leeg')
        .map((child) => {
            const place = world.places.get(child.id),
                control = CONTROL_ELEMENTS.includes(child.type),
                loads = loadsOf(world, child.id)
            return {
                id: child.id,
                code: place?.output ? [text(place.device.name), text(place.output.code)].filter(Boolean).join(' ') : control ? text(child.label) : '',
                name: elementName(world, child.id),
                colour: mostly(loads.map((load) => load.colour)) || 'control',
                symbol: loads[0]?.type || child.type,
                control: control ? child.type : null,
                via: null,
                loads,
                place,
                target: place && {device: place.device.id, output: place.output?.id},
            }
        })
}

/**
 * Where is something? [{cabinet, device, output, name, detail, colour}] for every device and output with all words of `search` in its name, its
 * rooms, what hangs on it, its circuit, its type or its notes. What says it in its own name comes before what only has it among many things.
 */
export const findInCabinets = (world, search) => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean),
        matches = (parts) => {
            const all = parts.flat(3).filter(Boolean).join(' ').toLowerCase()
            return words.every((word) => all.includes(word))
        },
        loadWords = (loads) => loads.flatMap((load) => [load.name, load.room, symbolName(typeOf(world.project, load.type))])
    if (!words.length) return []
    const hits = cabinetsOf(world.project).flatMap((cabinet) =>
        devicesOf(cabinet).flatMap((device) => {
            const view = deviceView(world, cabinet, device),
                hits = view.outputs
                    .filter((output) => !output.free && matches([view.name, output.code, output.name, loadWords(output.loads), view.device.type]))
                    .map((output) => ({cabinet, device, output: output.id, own: true, name: [view.name, output.code].filter(Boolean).join(' '), detail: describeLoads(output.loads) || output.name, colour: output.colour}))
            // a module as a whole only when no output of it is meant
            if (!hits.length && matches([view.name, view.spec, view.letter, device.type, device.note, cabinet.name, view.circuit?.board, view.group && elementName(world, view.group), loadWords(view.loads)]))
                hits.push({cabinet, device, output: null, own: matches([view.name, view.letter, device.type]), name: view.name || view.spec || device.type || '', detail: view.outputs.length ? '' : describeLoads(view.loads), colour: view.colour})
            return hits
        }),
    )
    return [...hits.filter((hit) => hit.own), ...hits.filter((hit) => !hit.own)].map(({own: _own, ...hit}) => hit)
}
/** 'Eettafel (Living), 2 x spots': what hangs on something in one line. */
export const describeLoads = (loads, most = 4) => {
    const parts = loads.slice(0, most).map((load) => (load.count > 1 ? load.count + ' × ' : '') + load.name + (load.room && load.room !== load.name ? ` (${load.room})` : ''))
    return parts.join(', ') + (loads.length > most ? ', …' : '')
}

/** The circuits, differentials and connections of the sheets of a board that have no place in any board yet: [{id, type, name, spec, page}]. */
export const unplacedOf = (world, cabinet) =>
    world.project.een
        .filter((page) => (cabinet.sheets || []).includes(page.id))
        .flatMap((page) => flatten(page.tree).map((node) => ({node, page})))
        .filter(({node}) => ['kring', 'diff'].includes(node.type) || (node.type === 'aansluiting' && node.p?.bescherming !== 'geen'))
        .filter(({node}) => !world.places.has(node.id))
        .map(({node, page}) => ({id: node.id, type: node.type, name: elementName(world, node.id), spec: ratingOf(world, node.id), page: page.name}))

/** The elements a device or an output can be linked to, per sheet: [{page, elements: [{id, name, placed}]}]. */
export const linkChoices = (world, types) =>
    world.project.een
        .map((page) => ({
            page: page.name,
            elements: flatten(page.tree)
                .filter((node) => types.includes(node.type))
                .map((node) => {
                    const circuit = world.nodes.get(node.id).circuit,
                        label = text(node.label),
                        name = elementName(world, node.id)
                    return {id: node.id, name: [node.type !== 'kring' && node.type !== 'aansluiting' && label !== name && label, name, circuit && world.rowOf.get(circuit.id)?.title].filter(Boolean).join(' · ') || symbolName(typeOf(world.project, node.type)), placed: world.places.has(node.id)}
                }),
        }))
        .filter(({elements}) => elements.length)

export {countedPlace}
