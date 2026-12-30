// SPDX-License-Identifier: AGPL-3.0-only
// The distribution boards (verdeelkasten) as they really hang on the wall: which one it is, its rows of DIN rail, and what is clipped where. Pure.
// What a device is for is not written here but in the eendraadschema: a device points at its element there, so its name, its breaker, its rooms and
// whether it was tested are always those of the circuit itself (model/cabinetView.js puts the two together). A link to an element that was taken out
// of the eendraadschema stays, so undoing that brings it back; until then the device says that its element is gone.
//
// project.cabinets = [{id, name, place, model, rows, fields, sheets, note, devices}]
//   model: a key of CABINET_MODELS, or nothing for another board; rows: how many rows of DIN rail; fields: the modules of each field beside another,
//   [12, 12, 12] is three fields with 36 modules on a row. The cover plate of each field has an opening of its own: between two fields is plastic, so no
//   device and no rail goes on from one into the other; sheets: the ids of the sheets of the eendraadschema that are in this board
// device = {id, kind, row, mod, w, node, name, spec, type, phase, feed, outputs, note, unsure, off, loose}
//   row (0 = top) and mod (0 = left, in half modules) say where it is, w how many modules it takes; loose: it is in the board but on no rail
//   node: the element of the eendraadschema it is (a circuit, a differential, the connection, a relay, ...); name, spec: only what is written on
//   the device itself and does not follow from that element; feed: the circuit that feeds a module when its outputs do not tell
// output = {id, code, name, node, device, unsure}: an output of a module: what it switches is an element (node), or a contactor (device: its id)
import {newId} from './tree.js'

/** Boards that are for sale, with what their maker says: outside width, height and depth, the distance between the rails and the width of a field (mm). */
export const CABINET_MODELS = {
    'abb-ca38rt': {brand: 'ABB', name: 'ComfortLine CA38RT', article: '2CPX052261R9999', rows: 7, fields: [12, 12, 12], size: [800, 1250, 160], pitch: 150, field: 250},
    'abb-ca38r': {brand: 'ABB', name: 'ComfortLine CA38R', article: '2CPX052244R9999', rows: 7, fields: [12, 12, 12], size: [800, 1250, 160], pitch: 150, field: 250},
    'abb-ca38': {brand: 'ABB', name: 'ComfortLine CA38', article: '2CPX052158R9999', rows: 8, fields: [12, 12, 12], size: [800, 1250, 160], field: 250},
    'abb-ca24r': {brand: 'ABB', name: 'ComfortLine CA24R', article: '2CPX052235R9999', rows: 3, fields: [12, 12], size: [550, 650, 160], pitch: 150, field: 250},
    'abb-ca24rt': {brand: 'ABB', name: 'ComfortLine CA24RT', article: '2CPX052252R9999', rows: 3, fields: [12, 12], size: [550, 650, 160], pitch: 150, field: 250},
    'abb-ca24': {brand: 'ABB', name: 'ComfortLine CA24', article: '2CPX052149R9999', rows: 4, fields: [12, 12], size: [550, 650, 160], field: 250},
    'abb-ca23': {brand: 'ABB', name: 'ComfortLine CA23', article: '2CPX052148R9999', rows: 3, fields: [12, 12], size: [550, 500, 160], field: 250},
    'abb-for150-18': {brand: 'ABB', name: 'Fix-O-Rail 150, 18', article: '4TBR661797C0200', rows: 1, fields: [18], size: [355, 270, 150]},
    'abb-for150-36': {brand: 'ABB', name: 'Fix-O-Rail 150, 36', article: '4TBR661798C0200', rows: 2, fields: [18], size: [355, 450, 150], pitch: 150},
    'abb-for150-54': {brand: 'ABB', name: 'Fix-O-Rail 150, 54', rows: 3, fields: [18], size: [355, 600, 150], pitch: 150},
    'abb-for150-72': {brand: 'ABB', name: 'Fix-O-Rail 150, 72', rows: 4, fields: [18], size: [355, 750, 150], pitch: 150},
    'ide-40as96po': {brand: 'IDE', name: 'Atlantic 40AS96PO', article: '40AS96PO150BW', rows: 4, fields: [24], size: [670, 710, 212], pitch: 150},
}
// a module is 17.5 mm; between the openings of two fields of a board of which the measures are not known: about two of those
const MODULE_MM = 17.5,
    USUAL_COVER = 2
export const CABINET_LIMITS = {rows: [1, 12], fields: [1, 6], modules: [2, 48]}

/** The elements of the eendraadschema that switch or control something: what an output of a module, a contactor or a relay can be. */
export const CONTROL_ELEMENTS = ['relais', 'teleruptor', 'dimmermodule', 'dimmer', 'rolluik', 'minuterie', 'modulaire', 'domotica', 'lichtcircuit']
/**
 * What can be clipped on a rail: w = its usual width in modules, elements = the types of the eendraadschema it can be, symbol = its own symbol
 * when nothing else tells what it is for.
 */
export const DEVICE_KINDS = {
    main: {w: 4, elements: ['aansluiting', 'hoofdschakelaar'], symbol: 'hoofdschakelaar'},
    rcd: {w: 2, elements: ['diff', 'aansluiting'], symbol: 'diff'},
    mcb: {w: 2, elements: ['kring', 'aansluiting'], symbol: 'kring'},
    rcbo: {w: 2, elements: ['kring', 'diff'], symbol: 'diff'},
    fuse: {w: 1, elements: ['kring', 'zekering'], symbol: 'zekering'},
    spd: {w: 4, elements: ['overspanning', 'aansluiting'], symbol: 'overspanning'},
    meter: {w: 4, elements: ['teller'], symbol: 'teller'},
    module: {w: 4, elements: [], symbol: 'domotica'},
    contactor: {w: 1, elements: CONTROL_ELEMENTS, symbol: 'relais'},
    relay: {w: 1, elements: CONTROL_ELEMENTS, symbol: 'teleruptor'},
    dimmer: {w: 1, elements: CONTROL_ELEMENTS, symbol: 'dimmermodule'},
    timer: {w: 1, elements: CONTROL_ELEMENTS, symbol: 'klok'},
    bell: {w: 2, elements: ['trafo', 'bel'], symbol: 'trafo'},
    psu: {w: 3, elements: ['trafo'], symbol: 'trafo'},
    interface: {w: 2, elements: [], symbol: 'data'},
    socket: {w: 3, elements: ['stopcontact_alg', 'stopcontact', 'stopcontact_kid', 'stopcontact_pekid'], symbol: 'stopcontact'},
    terminal: {w: 1, elements: [], symbol: 'klemmenstrook'},
    other: {w: 1, elements: [], symbol: 'vrij'},
}
export const DEVICE_KIND_ORDER = Object.keys(DEVICE_KINDS)

/** Modules of Velbus: their width and outputs, and how those are called (letters, or numbers for many). */
export const MODULE_TYPES = {
    VMB4RYLD: {w: 4, outputs: 4},
    'VMB4RYLD-20': {w: 4, outputs: 4},
    VMB4RYNO: {w: 4, outputs: 4},
    VMB2BLE: {w: 4, outputs: 2},
    VMBDMI: {w: 2, outputs: 1},
    'VMBDMI-R': {w: 2, outputs: 1},
    VMB4DC: {w: 2, outputs: 4},
    'VMB8DC-20': {w: 4, outputs: 8},
}
export const PHASES = ['L1', 'L2', 'L3']
export const MAX_OUTPUTS = 16

const clamp = (value, [min, max]) => Math.min(max, Math.max(min, value)),
    halves = (value) => Math.round(value * 2) / 2

/** The boards of a project; [] when it has none yet. */
export const cabinetsOf = (project) => (Array.isArray(project?.cabinets) ? project.cabinets : [])
/** How many modules fit on a row. */
export const modulesOf = (cabinet) => (cabinet.fields || []).reduce((sum, field) => sum + (Number(field) || 0), 0)
/** How many modules wide a device is. */
export const deviceWidth = (device) => Math.max(0.5, halves(Number(device?.w) || DEVICE_KINDS[device?.kind]?.w || 1))
export const devicesOf = (cabinet, row) => (cabinet.devices || []).filter((device) => (row === undefined ? true : !device.loose && device.row === row)).sort((a, b) => (a.loose ? 1 : 0) - (b.loose ? 1 : 0) || a.row - b.row || a.mod - b.mod)
export const modelOf = (cabinet) => CABINET_MODELS[cabinet.model] || null
/** Where each field begins and ends, in modules: [{from, to}]. A device lies within one of them. */
export const fieldsOf = (cabinet) => {
    let at = 0
    return (cabinet.fields || []).map((field) => ({from: at, to: (at += Number(field) || 0)}))
}
const inField = (cabinet, mod, w) => fieldsOf(cabinet).some(({from, to}) => mod >= from && mod + w <= to)
/** How wide the plastic between two fields is, in modules. Seldom a whole number: a comb busbar cannot go on either, its teeth would not meet the terminals. */
export const coverBetween = (cabinet) => {
    const field = modelOf(cabinet)?.field
    return field ? Math.round((field / MODULE_MM - cabinet.fields[0]) * 10) / 10 : USUAL_COVER
}

/** The parts of a board that are looked at one by one on a small screen: its fields, a wide one in pieces of about 12 modules: [{from, to}]. */
export const partsOf = (cabinet) => {
    let start = 0
    return (cabinet.fields || []).flatMap((field) => {
        const pieces = Math.max(1, Math.round(field / 12)),
            size = Math.ceil(field / pieces),
            from = start
        start += field
        return Array.from({length: pieces}, (_, index) => ({from: from + index * size, to: Math.min(from + field, from + (index + 1) * size)}))
    })
}

/** Are the `w` modules from `mod` on a row free (but for the devices in `ignore`), within one field? */
export const fits = (cabinet, row, mod, w, ignore = new Set()) =>
    Number.isInteger(row) && row >= 0 && row < cabinet.rows && inField(cabinet, mod, w) && !devicesOf(cabinet, row).some((device) => !ignore.has(device.id) && device.mod < mod + w && mod < device.mod + deviceWidth(device))
/** The free place on a row that is nearest to module `wanted`; null when the row has no room. */
export const nearestPlace = (cabinet, row, wanted, w, ignore) => {
    const start = halves(clamp(wanted, [0, Math.max(0, modulesOf(cabinet) - w)]))
    for (let step = 0; step <= modulesOf(cabinet); step += 0.5) for (const mod of step ? [start - step, start + step] : [start]) if (fits(cabinet, row, mod, w, ignore)) return mod
    return null
}
/** The first free place of a board: {row, mod}, or null when it is full. */
export const firstPlace = (cabinet, w) => {
    for (let row = 0; row < cabinet.rows; row++) for (let mod = 0; mod + w <= modulesOf(cabinet); mod += 0.5) if (fits(cabinet, row, mod, w)) return {row, mod}
    return null
}
/** What is free on a row, per field: [{mod, w}]. */
export const gapsOf = (cabinet, row) =>
    fieldsOf(cabinet).flatMap(({from, to}) => {
        const gaps = []
        let at = from
        for (const device of [...devicesOf(cabinet, row).filter((one) => one.mod < to && one.mod + deviceWidth(one) > from), {mod: to, w: 1}]) {
            if (device.mod > at) gaps.push({mod: at, w: device.mod - at})
            at = Math.max(at, device.mod + deviceWidth(device))
        }
        return gaps
    })
/** How many modules are still free in the whole board. */
export const freeModules = (cabinet) => Array.from({length: cabinet.rows}, (_, row) => gapsOf(cabinet, row)).flat().reduce((sum, gap) => sum + gap.w, 0)

/** A board of a model, or of `rows` rows with `fields`; what is not given comes from the model. */
export const newCabinet = ({name = '', place = '', model, rows, fields, sheets = [], note} = {}) => {
    const known = CABINET_MODELS[model]
    return {
        id: newId(),
        name,
        ...(place ? {place} : {}),
        ...(known ? {model} : {}),
        rows: Math.round(clamp(rows ?? known?.rows ?? 2, CABINET_LIMITS.rows)),
        fields: (fields?.length ? fields : (known?.fields ?? [18])).slice(0, CABINET_LIMITS.fields[1]).map((field) => Math.round(clamp(field, CABINET_LIMITS.modules))),
        sheets,
        ...(note ? {note} : {}),
        devices: [],
    }
}
/** The name of output number `index`: A, B, C, D; a module with more than eight has numbers. */
export const outputCode = (index, count) => (count > 8 ? String(index + 1) : String.fromCharCode(65 + index))
/** `count` outputs, keeping those that are there already. */
export const outputsOf = (count, before = []) => Array.from({length: count}, (_, index) => before[index] || {id: newId(), code: outputCode(index, count)})
/** A device of a kind (a module: of a type, with its outputs), without a place yet. */
export const newDevice = (kind, {type, ...given} = {}) => {
    const known = kind === 'module' ? MODULE_TYPES[type] : null
    return {id: newId(), kind, w: known?.w ?? DEVICE_KINDS[kind].w, ...(type ? {type} : {}), ...(known ? {outputs: outputsOf(known.outputs)} : {}), ...given}
}
/** The device a circuit, a differential or the connection of the eendraadschema most likely is. */
export const deviceFor = (node) => {
    const poles = Number(node.p?.polen) || 2,
        kind = node.type === 'diff' ? 'rcd' : node.type === 'aansluiting' ? (node.p?.bescherming === 'differentieel' ? 'rcd' : 'main') : node.type === 'kring' ? (node.p?.bescherming === 'differentieel' ? 'rcbo' : 'mcb') : DEVICE_KIND_ORDER.find((candidate) => DEVICE_KINDS[candidate].elements.includes(node.type)) || 'other'
    return newDevice(kind, {node: node.id, ...(['rcd', 'mcb', 'rcbo', 'main'].includes(kind) ? {w: poles} : {})})
}

// what is empty is not kept
const clean = (thing) => Object.fromEntries(Object.entries(thing).filter(([, value]) => value !== undefined && value !== '' && value !== null && value !== false))
const withCabinets = (project, cabinets) => ({...project, cabinets})
/** The project with one board changed by `change(cabinet)`. */
export const withCabinet = (project, id, change) => withCabinets(project, cabinetsOf(project).map((cabinet) => (cabinet.id === id ? change(cabinet) : cabinet)))
export const withCabinetAdded = (project, cabinet) => withCabinets(project, [...cabinetsOf(project), cabinet])
/** A board `offset` places earlier or later in the list. */
export const withCabinetMoved = (project, id, offset) => {
    const list = [...cabinetsOf(project)],
        index = list.findIndex((cabinet) => cabinet.id === id),
        [moving] = list.splice(index, 1)
    list.splice(clamp(index + offset, [0, list.length]), 0, moving)
    return withCabinets(project, list)
}
// an output does not point at a contactor that is gone
const withoutLinksTo = (project, gone) =>
    withCabinets(
        project,
        cabinetsOf(project).map((cabinet) => ({
            ...cabinet,
            devices: cabinet.devices.map((device) =>
                device.outputs?.some((output) => gone.has(output.device)) ? {...device, outputs: device.outputs.map(({device: target, ...output}) => (gone.has(target) || !target ? output : {...output, device: target}))} : device,
            ),
        })),
    )
export const withoutCabinet = (project, id) => {
    const gone = cabinetsOf(project).find((cabinet) => cabinet.id === id)
    return withoutLinksTo(withCabinets(project, cabinetsOf(project).filter((cabinet) => cabinet.id !== id)), new Set((gone?.devices || []).map((device) => device.id)))
}
/** A board with other rows, fields, name, ...; null when a device would fall off its rails. */
export const changedCabinet = (cabinet, patch) => {
    const next = {...clean({...cabinet, ...patch}), name: patch.name ?? cabinet.name, devices: cabinet.devices, sheets: patch.sheets ?? cabinet.sheets ?? []}
    // (with the same rails nothing falls off, also not what was put across two fields before)
    const sameRails = next.rows === cabinet.rows && String(next.fields) === String(cabinet.fields)
    return sameRails || devicesOf(next).every((device) => device.loose || (device.row < next.rows && inField(next, device.mod, deviceWidth(device)))) ? next : null
}

/** A device put on a board: at {row, mod}, at the free place nearest to it on that row, or at the first free place; null when there is no room. */
export const placedDevice = (cabinet, device, place = null, exact = false) => {
    if (device.loose) return {...cabinet, devices: [...cabinet.devices, clean(device)]}
    const w = deviceWidth(device),
        mod = !place ? null : exact ? (fits(cabinet, place.row, place.mod, w) ? place.mod : null) : nearestPlace(cabinet, place.row, place.mod, w),
        spot = place ? (mod === null ? null : {row: place.row, mod}) : firstPlace(cabinet, w)
    return spot && {...cabinet, devices: [...cabinet.devices, clean({...device, ...spot})]}
}
/** A device changed by `patch`, on its place or on another one; null when it does not fit there. */
export const changedDevice = (cabinet, id, patch) => {
    const device = cabinet.devices.find((candidate) => candidate.id === id)
    if (!device) return null
    let next = {...device, ...patch}
    if (next.loose) next = {...next, row: undefined, mod: undefined}
    else {
        // back on a rail: the first free place, unless one was given
        const spot = next.row === undefined || next.mod === undefined ? firstPlace(cabinet, deviceWidth(next)) : {row: next.row, mod: halves(next.mod)}
        // (what stays where it is always fits)
        const stays = !device.loose && spot?.row === device.row && spot.mod === device.mod && deviceWidth(next) <= deviceWidth(device)
        if (!spot || (!stays && !fits(cabinet, spot.row, spot.mod, deviceWidth(next), new Set([id])))) return null
        next = {...next, ...spot}
    }
    return {...cabinet, devices: cabinet.devices.map((candidate) => (candidate === device ? clean(next) : candidate))}
}
/** A device dropped at module `mod` of a row: there, or at the nearest free place of that row; null when that row has no room. */
export const droppedDevice = (cabinet, id, row, mod) => {
    const device = cabinet.devices.find((candidate) => candidate.id === id),
        place = device && nearestPlace(cabinet, row, mod, deviceWidth(device), new Set([id]))
    return place === null || place === undefined ? null : changedDevice(cabinet, id, {row, mod: place, loose: undefined})
}
/** A device goes to another board, to its first free place or to `place`; null when that one is full. What pointed at it still does. */
export const withDeviceToCabinet = (project, id, targetId, place = null, exact = false) => {
    const from = cabinetsOf(project).find((cabinet) => cabinet.devices.some((device) => device.id === id)),
        device = from?.devices.find((candidate) => candidate.id === id),
        target = cabinetsOf(project).find((cabinet) => cabinet.id === targetId)
    if (!device || !target) return null
    const taken = {...target, devices: target.devices.filter((candidate) => candidate.id !== id)},
        placed = placedDevice(taken, device, place, exact)
    return placed && withCabinets(project, cabinetsOf(project).map((cabinet) => (cabinet.id === targetId ? placed : cabinet.id === from.id ? {...cabinet, devices: cabinet.devices.filter((candidate) => candidate.id !== id)} : cabinet)))
}
/** The project without some devices. */
export const withoutDevices = (project, ids) => {
    const gone = new Set(ids)
    return withoutLinksTo(withCabinets(project, cabinetsOf(project).map((cabinet) => ({...cabinet, devices: cabinet.devices.filter((device) => !gone.has(device.id))}))), gone)
}
/** An output of a module changed by `patch`; it switches an element or a contactor, never both. */
export const changedOutput = (device, id, patch) => ({
    ...device,
    outputs: (device.outputs || []).map((output) => (output.id === id ? {id, code: output.code, ...clean({...output, ...patch, ...(patch.node ? {device: undefined} : patch.device ? {node: undefined} : {})})} : output)),
})

/** Where every element of the eendraadschema is in the boards: Map(id of the element → {cabinet, device, output (when it is one)}). */
export const placesOf = (project) => {
    const places = new Map(),
        add = (id, place) => id && !places.has(id) && places.set(id, place)
    cabinetsOf(project).forEach((cabinet) =>
        devicesOf(cabinet).forEach((device) => {
            add(device.node, {cabinet, device})
            ;(device.outputs || []).forEach((output) => add(output.node, {cabinet, device, output}))
        }),
    )
    return places
}
/** The row and place of a device as somebody counts them, from 1: {row, place}; nothing for a loose one. */
export const countedPlace = (device) => (device.loose ? {} : {row: device.row + 1, place: Math.floor(device.mod) + 1})
