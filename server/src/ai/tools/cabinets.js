// SPDX-License-Identifier: AGPL-3.0-only
// The tools for the page Kasten: the distribution boards as they hang on the wall, what is clipped where, and what every output of a module switches.
// Rows and places count from 1, from the top left, as somebody counts them who stands in front of the board.
import {
    CABINET_LIMITS,
    CABINET_MODELS,
    cabinetsOf,
    changedCabinet,
    changedDevice,
    changedOutput,
    countedPlace,
    DEVICE_KIND_ORDER,
    DEVICE_KINDS,
    deviceFor,
    devicesOf,
    deviceWidth,
    freeModules,
    gapsOf,
    MAX_OUTPUTS,
    modelOf,
    MODULE_TYPES,
    modulesOf,
    newCabinet,
    newDevice,
    outputsOf,
    PHASES,
    placedDevice,
    withCabinet,
    withCabinetAdded,
    withCabinetMoved,
    withDeviceToCabinet,
    withoutCabinet,
    withoutDevices,
} from '../../../../frontend/src/model/cabinets.js'
import {branchesOf, cabinetWorld, COLOUR_MODES, describeLoads, deviceView, elementName, findInCabinets, linkChoices, pathTo, unplacedOf} from '../../../../frontend/src/model/cabinetView.js'
import {findNode, flatten} from '../../../../frontend/src/model/tree.js'
import {drawing, partOf, pngOf} from '../drawing.js'
import {Refused} from '../work.js'
import {filled, PROJECT, READ, text, WRITE} from './circuits.js'
import {limited} from './projects.js'

const ID = {type: 'string'},
    CABINET = {type: 'string', description: 'The name or id of a board (get_cabinets)'},
    MODULES = {type: 'number', minimum: 1, maximum: 288}
const OUTPUT = {
    code: {type: 'string', maxLength: 12, description: "What it is called: 'A', '1', 'VS9'"},
    name: {type: 'string', maxLength: 60, description: 'Only when no element of the eendraadschema tells it'},
    element: {type: 'string', description: 'The id of the relay, dimmer, shutter, lamp, ... of the eendraadschema that it is; "" takes it away'},
    contactor: {type: 'string', description: 'The id (or ref) of the contactor in the board that it switches; "" takes it away'},
    unsure: {type: 'boolean'},
}
const DEVICE = {
    kind: {type: 'string', enum: DEVICE_KIND_ORDER},
    type: {type: 'string', maxLength: 40, description: `What is printed on it. Known modules: ${Object.keys(MODULE_TYPES).join(', ')}`},
    element: {type: 'string', description: 'The id of the circuit, differential, connection, relay, ... of the eendraadschema that it is; "" takes the link away'},
    name: {type: 'string', maxLength: 60, description: 'The name on the device, only when it is not that of its element'},
    spec: {type: 'string', maxLength: 40, description: 'Its rating, only when it is not in its element: 25A, 15V 4A'},
    row: {type: 'integer', minimum: 1, maximum: CABINET_LIMITS.rows[1]},
    module: {...MODULES, description: 'The first module it takes, from the left; halves are allowed'},
    width: {type: 'number', minimum: 0.5, maximum: 48, description: 'In modules of 17.5 mm; halves are allowed'},
    phase: {type: 'string', enum: [...PHASES, '']},
    feed: {type: 'string', description: 'module: the id of the circuit that feeds it, when its outputs do not tell'},
    note: {type: 'string', maxLength: 500},
    unsure: {type: 'boolean', description: 'What is written here is a guess: it is shown with a question mark'},
    off: {type: 'boolean', description: 'It is switched off for good (a spare one)'},
    loose: {type: 'boolean', description: 'It is in or beside the board but on no rail'},
}

const same = (a, b) => text(a).toLowerCase() === text(b).toLowerCase()
const cabinetOf = (document, given, refuse) => {
    const list = cabinetsOf(document)
    return list.find((cabinet) => cabinet.id === given) || list.find((cabinet) => same(cabinet.name, given)) || refuse(`no board "${given}". There is: ${list.map((cabinet) => cabinet.name).join(', ') || 'none yet'}`)
}
const placeText = (device) => (device.loose ? 'loose' : `row ${countedPlace(device).row}, place ${countedPlace(device).place}`)
const whereOf = (place) => place && filled({board: place.cabinet.name, device: place.device.id, output: place.output?.code, place: placeText(place.device)})

/** A device with what it is for, for an assistant. */
const deviceAnswer = (world, cabinet, device) => {
    const view = deviceView(world, cabinet, device)
    return filled({
        id: device.id,
        kind: device.kind,
        type: device.type,
        ...(device.loose ? {loose: true} : {row: device.row + 1, module: device.mod + 1}),
        width: deviceWidth(device),
        name: view.name,
        spec: view.spec,
        for: view.colour,
        element: device.node,
        circuit: view.circuit?.id,
        letter: view.letter,
        status: view.status,
        fed_by: view.circuits.filter((id) => id !== view.circuit?.id).map((id) => elementName(world, id)),
        differential: view.group && view.group !== device.node ? elementName(world, view.group) : undefined,
        phase: view.phase,
        switched_by: view.drivers.map((driver) => `${deviceView(world, driver.cabinet, driver.device).name} ${driver.output.code}`),
        outputs: view.outputs.map((output) => filled({id: output.id, code: output.code, name: output.name, switches: describeLoads(output.loads), element: output.node && !output.via ? output.node : undefined, contactor: output.via && {device: output.via.device.id, place: placeText(output.via.device)}, unsure: output.unsure, gone: output.gone, free: output.free})),
        on_it: view.outputs.length ? undefined : describeLoads(view.loads, 20),
        note: device.note,
        unsure: device.unsure,
        off: device.off,
        gone: view.gone && 'its element is no longer in the eendraadschema',
    })
}
const cabinetAnswer = (cabinet) => {
    const model = modelOf(cabinet)
    return {
        ...filled({id: cabinet.id, name: cabinet.name, place: cabinet.place, model: cabinet.model, make: model && `${model.brand} ${model.name}`, size_mm: model?.size, note: cabinet.note}),
        rows: cabinet.rows,
        fields: cabinet.fields,
        modules: modulesOf(cabinet) * cabinet.rows,
        free: freeModules(cabinet),
        devices: cabinet.devices.length,
        sheets: cabinet.sheets || [],
    }
}

/** Makes the steps of edit_cabinets one after the other; answers {document, ids}. */
const changed = (start, steps) => {
    let document = start
    const names = new Map(),
        ids = {},
        elements = new Set(start.een.flatMap((page) => flatten(page.tree)).map((node) => node.id))
    steps.forEach((step, number) => {
        const refuse = (why) => {
                throw new Refused(`step ${number + 1} (${step.op}): ${why}. Nothing was changed.`)
            },
            need = (...fields) => fields.forEach((field) => step[field] === undefined && refuse(field + ' is missing')),
            idOf = (given) => names.get(given) || given,
            made = (id) => {
                if (step.ref) names.set(step.ref, id)
                ids[step.ref || `step ${number + 1}`] = id
            },
            board = (given) => cabinetOf(document, idOf(given), refuse),
            holder = (given) => cabinetsOf(document).find((cabinet) => cabinet.devices.some((device) => device.id === idOf(given))) || refuse(`no device ${given} in the boards`),
            element = (given) => (given === '' ? undefined : elements.has(given) ? given : refuse(`no element ${given} in the eendraadschema (get_schema, find_points)`)),
            sheets = (list) => list.map((given) => (document.een.find((page) => page.id === given || same(page.name, given)) || refuse(`no sheet "${given}" in the eendraadschema. There is: ${document.een.map((page) => page.name).join(', ')}`)).id),
            fields = () => {
                const patch = {}
                if (step.name !== undefined) patch.name = limited(step.name, 60)
                if (step.place !== undefined) patch.place = limited(step.place, 60)
                if (step.model !== undefined) patch.model = !step.model || CABINET_MODELS[step.model] ? step.model || undefined : refuse(`model: one of ${Object.keys(CABINET_MODELS).join(', ')}, or leave it out and give rows and fields`)
                if (step.rows !== undefined) patch.rows = step.rows
                if (step.fields !== undefined) patch.fields = step.fields
                if (step.sheets !== undefined) patch.sheets = sheets(step.sheets)
                if (step.note !== undefined) patch.note = limited(step.note, 500)
                return patch
            },
            output = (given) =>
                filled({
                    code: given.code === undefined ? undefined : limited(given.code, 12),
                    name: given.name === undefined ? undefined : limited(given.name, 60),
                }),
            target = (given) => ({
                ...(given.element === undefined ? {} : {node: element(given.element)}),
                ...(given.contactor === undefined ? {} : {device: given.contactor === '' ? undefined : holder(given.contactor) && idOf(given.contactor)}),
                ...(given.name === undefined ? {} : {name: limited(given.name, 60)}),
                ...(given.unsure === undefined ? {} : {unsure: given.unsure}),
            }),
            // what a device gets of a step; without its place
            given = () =>
                Object.fromEntries(
                    [
                        ['kind', step.kind],
                        ['type', step.type === undefined ? undefined : limited(step.type, 40)],
                        ['node', step.element === undefined ? undefined : element(step.element) || ''],
                        ['feed', step.feed === undefined ? undefined : element(step.feed) || ''],
                        ['name', step.name === undefined ? undefined : limited(step.name, 60)],
                        ['spec', step.spec === undefined ? undefined : limited(step.spec, 40)],
                        ['note', step.note === undefined ? undefined : limited(step.note, 500)],
                        ['w', step.width],
                        ['phase', step.phase],
                        ['unsure', step.unsure],
                        ['off', step.off],
                        ['loose', step.loose],
                    ].filter(([, value]) => value !== undefined),
                ),
            withOutputs = (device) => {
                if (!step.outputs) return device
                const list = outputsOf(step.outputs.length, device.outputs).map((one, index) => ({...one, ...output(step.outputs[index])}))
                return step.outputs.reduce((next, one, index) => changedOutput(next, list[index].id, target(one)), {...device, outputs: list})
            },
            spot = (cabinet) => {
                if (step.row === undefined && step.module === undefined) return null
                if (step.row === undefined) refuse('give the row along with the module')
                if (step.row > cabinet.rows) refuse(`${cabinet.name} has ${cabinet.rows} rows`)
                return {row: step.row - 1, mod: (step.module ?? 1) - 1}
            },
            room = (cabinet, w) => `there is no room for ${w} module(s) there (a device cannot lie across two fields); free in ${cabinet.name}: ${Array.from({length: cabinet.rows}, (_, row) => gapsOf(cabinet, row).map((gap) => `row ${row + 1} from ${gap.mod + 1} (${gap.w})`)).flat().join(', ') || 'nothing'}`
        switch (step.op) {
            case 'add_cabinet': {
                need('name')
                if (!step.model && !step.rows) refuse('give a model, or rows and fields')
                const cabinet = newCabinet(fields())
                document = withCabinetAdded(document, cabinet)
                return made(cabinet.id)
            }
            case 'update_cabinet': {
                need('cabinet')
                const cabinet = board(step.cabinet)
                // another model brings its own rows and fields, unless they are given
                const known = step.model && step.model !== cabinet.model ? {rows: CABINET_MODELS[step.model]?.rows, fields: CABINET_MODELS[step.model]?.fields} : {},
                    next = changedCabinet(cabinet, {...filled(known), ...fields()}) || refuse('a device would fall off its rail: move or delete it first')
                document = withCabinet(document, cabinet.id, () => next)
                if (step.position !== undefined) document = withCabinetMoved(document, cabinet.id, step.position - 1 - cabinetsOf(document).findIndex((one) => one.id === cabinet.id))
                return
            }
            case 'delete_cabinet':
                need('cabinet')
                document = withoutCabinet(document, board(step.cabinet).id)
                return
            case 'place': {
                need('cabinet')
                const cabinet = board(step.cabinet)
                if (!step.kind && !step.element) refuse('give a kind, or the element of the eendraadschema that it is')
                const node = step.element && start.een.map((page) => findNode(page.tree, step.element)).find(Boolean)
                if (step.element && !node) element(step.element)
                const known = step.kind ? newDevice(step.kind, {type: step.type}) : deviceFor(node),
                    device = withOutputs({...known, ...given()}),
                    next = placedDevice(cabinet, device, spot(cabinet), step.module !== undefined) || refuse(room(cabinet, deviceWidth(device)))
                document = withCabinet(document, cabinet.id, () => next)
                return made(device.id)
            }
            case 'update': {
                need('device')
                const cabinet = holder(step.device),
                    device = cabinet.devices.find((one) => one.id === idOf(step.device)),
                    // a module of another type gets the width and outputs of that type
                    type = step.type !== undefined && step.type !== device.type ? MODULE_TYPES[step.type] : null,
                    next = withOutputs({...device, ...(type && {w: type.w, outputs: outputsOf(type.outputs, device.outputs)}), ...given()})
                const place = spot(cabinet)
                document = withCabinet(document, cabinet.id, () => changedDevice(cabinet, device.id, {...next, ...(place ? {...place, loose: undefined} : {})}) || refuse(room(cabinet, deviceWidth(next))))
                return
            }
            case 'move': {
                need('device')
                const from = holder(step.device),
                    to = step.cabinet === undefined ? from : board(step.cabinet),
                    id = idOf(step.device),
                    place = spot(to)
                if (!place && to === from) refuse('give a row and a module, or another board')
                const width = deviceWidth(from.devices.find((one) => one.id === id)),
                    freed = {...to, devices: to.devices.filter((one) => one.id !== id)}
                // (it does not stay loose when it gets a place)
                const loose = withCabinet(document, from.id, (cabinet) => ({...cabinet, devices: cabinet.devices.map((one) => (one.id === id ? {...one, loose: undefined} : one))}))
                document = withDeviceToCabinet(loose, id, to.id, place, step.module !== undefined) || refuse(room(freed, width))
                return
            }
            case 'output': {
                need('device', 'output')
                const cabinet = holder(step.device),
                    device = cabinet.devices.find((one) => one.id === idOf(step.device)),
                    found = (device.outputs || []).find((one) => one.id === step.output || same(one.code, step.output)) || refuse(`${step.device} has no output "${step.output}", it has ${(device.outputs || []).map((one) => one.code).join(', ') || 'none'}`),
                    renamed = {...device, outputs: device.outputs.map((one) => (one === found ? {...one, ...output({code: step.code})} : one))}
                document = withCabinet(document, cabinet.id, () => ({...cabinet, devices: cabinet.devices.map((one) => (one === device ? changedOutput(renamed, found.id, target(step)) : one))}))
                return
            }
            default:
                need('devices')
                step.devices.forEach(holder)
                document = withoutDevices(document, step.devices.map(idOf))
        }
    })
    return {document, ids}
}

export const cabinetTools = [
    {
        name: 'get_cabinets',
        title: 'Read the boards',
        description:
            "The distribution boards of the house as they hang on the wall (page Kasten): which board, its rows of DIN rail, which device is clipped where, which circuit it is, and what every output of a relay, dimmer or shutter module switches. Without anything else: the list of the boards, and the models and kinds of devices there are. cabinet: one board, row by row. find: where is something (a lamp, a room, a circuit, 'VR5')? Answers its device or output, its place, and the way of the current to it from the main switch. device: one device, with everything behind it. unplaced: what of the eendraadschema has no place in this board yet, and the elements an output can be linked to.",
        input: {properties: {...PROJECT, cabinet: CABINET, find: {type: 'string', maxLength: 100}, device: ID, unplaced: {type: 'boolean'}}, required: ['project_id']},
        annotations: READ,
        run({project_id: id, cabinet: given, find, device: deviceId, unplaced}, work) {
            const {document, version, rows} = work.project(id),
                world = cabinetWorld(document, rows),
                refuse = (why) => {
                    throw new Refused(why)
                },
                way = (node) => pathTo(world, node).map((step) => filled({name: step.name, type: step.type, ...whereOf(step.place)}))
            if (find !== undefined)
                return {
                    version,
                    found: findInCabinets(world, find)
                        .slice(0, 40)
                        .map((hit) => {
                            const view = deviceView(world, hit.cabinet, hit.device),
                                output = view.outputs.find((one) => one.id === hit.output)
                            return filled({board: hit.cabinet.name, place: placeText(hit.device), device: hit.device.id, output: output?.code, name: hit.name, on_it: hit.detail, way: way(output ? output.node : hit.device.node), unsure: hit.device.unsure || output?.unsure})
                        }),
                }
            if (deviceId !== undefined) {
                const found = world.devices.get(deviceId) || refuse(`no device ${deviceId} in the boards`),
                    view = deviceView(world, found.cabinet, found.device)
                return {version, board: found.cabinet.name, ...deviceAnswer(world, found.cabinet, found.device), way: way(found.device.node || view.circuits[0]), behind: branchesOf(world, view).map((branch) => filled({code: branch.code, name: branch.name, spec: branch.spec, on_it: describeLoads(branch.loads, 20), ...whereOf(branch.place), contactor: branch.via && placeText(branch.via.device), unsure: branch.unsure}))}
            }
            if (given === undefined)
                return {
                    version,
                    cabinets: cabinetsOf(document).map(cabinetAnswer),
                    models: Object.fromEntries(Object.entries(CABINET_MODELS).map(([key, model]) => [key, `${model.brand} ${model.name}: ${model.rows} rows of ${model.fields.join(' + ')} modules, ${model.size.join(' x ')} mm`])),
                    kinds: Object.fromEntries(DEVICE_KIND_ORDER.map((kind) => [kind, {name: work.t('cabinets.kinds.' + kind), width: DEVICE_KINDS[kind].w}])),
                    modules: MODULE_TYPES,
                }
            const cabinet = cabinetOf(document, given, refuse)
            return {
                version,
                ...cabinetAnswer(cabinet),
                rows: Array.from({length: cabinet.rows}, (_, row) => ({row: row + 1, free: gapsOf(cabinet, row).map((gap) => ({from: gap.mod + 1, modules: gap.w})), devices: devicesOf(cabinet, row).map((device) => deviceAnswer(world, cabinet, device))})),
                loose: cabinet.devices.filter((device) => device.loose).map((device) => deviceAnswer(world, cabinet, device)),
                ...(unplaced
                    ? {
                          unplaced: unplacedOf(world, cabinet),
                          controls: linkChoices(world, ['relais', 'teleruptor', 'dimmermodule', 'rolluik', 'minuterie', 'domotica', 'modulaire', 'trafo'])
                              .map(({page, elements}) => ({page, elements: elements.filter((one) => !one.placed).map(({id: element, name}) => ({id: element, name}))}))
                              .filter(({elements}) => elements.length),
                      }
                    : {}),
            }
        },
    },
    {
        name: 'edit_cabinets',
        title: 'Change the boards',
        description:
            "Changes the boards on the page Kasten, one or many things in one go (all or none). Rows and modules count from 1, from the top left. ref: a name of your own for what a step makes, to use as its id in the next steps. op: add_cabinet {name, place, model, or rows and fields: the modules of each field, sheets: the sheets of the eendraadschema that are in it, note}; update_cabinet {cabinet, what changes, position}; delete_cabinet {cabinet}; place {cabinet, element and/or kind, type, row, module, ...}: puts a device on a rail (without row: the first free place; a circuit gives its own kind and width); update {device, what changes, also its row and module}; move {device, row, module, cabinet}; output {device, output: its code, element | contactor | name, unsure}: what an output of a module switches; delete {devices}. A device that has an element takes its name, rating, rooms and status from the eendraadschema: do not repeat them in name and spec. A device lies within one field: between two fields (12 + 12: after module 12) is the plastic of the cover plates, where nothing can be put and no rail or busbar goes on. Never invent where something is: what the user did not say or a photo does not show is unsure. Look at the result with view_cabinet.",
        input: {
            properties: {
                ...PROJECT,
                steps: {
                    type: 'array',
                    minItems: 1,
                    maxItems: 500,
                    items: {
                        type: 'object',
                        properties: {
                            op: {type: 'string', enum: ['add_cabinet', 'update_cabinet', 'delete_cabinet', 'place', 'update', 'move', 'output', 'delete']},
                            ref: {type: 'string', maxLength: 40},
                            cabinet: CABINET,
                            place: {type: 'string', maxLength: 60, description: 'add_cabinet: where it hangs'},
                            model: {type: 'string', maxLength: 40},
                            rows: {type: 'integer', minimum: CABINET_LIMITS.rows[0], maximum: CABINET_LIMITS.rows[1]},
                            fields: {type: 'array', minItems: CABINET_LIMITS.fields[0], maxItems: CABINET_LIMITS.fields[1], items: {type: 'integer', minimum: CABINET_LIMITS.modules[0], maximum: CABINET_LIMITS.modules[1]}},
                            sheets: {type: 'array', items: {type: 'string'}},
                            position: {type: 'integer', minimum: 1, description: 'update_cabinet: its place in the list of the boards'},
                            device: ID,
                            devices: {type: 'array', minItems: 1, items: ID},
                            ...DEVICE,
                            outputs: {type: 'array', maxItems: MAX_OUTPUTS, items: {type: 'object', properties: OUTPUT, additionalProperties: false}, description: 'All outputs of a module, in order'},
                            output: {type: 'string', description: 'output: the code or id of the output'},
                            code: OUTPUT.code,
                            contactor: OUTPUT.contactor,
                        },
                        required: ['op'],
                        additionalProperties: false,
                    },
                },
            },
            required: ['project_id', 'steps'],
        },
        annotations: {...WRITE, destructiveHint: true},
        run({project_id: id, steps}, work) {
            const result = work.change(id, (document) => changed(document, steps))
            return {version: result.version, ids: result.ids, cabinets: cabinetsOf(result.after.document).map(cabinetAnswer)}
        },
    },
    {
        name: 'view_cabinet',
        title: 'Look at a board',
        description: 'A picture of the front of a board as the page Kasten shows it: every device on its place, in the colour of what it is for; grey is the cover plate, where nothing can be put. device: only the drawing of one device with everything on its outputs. colours: kind (what it is for), group (the differential in front of it), status (tested or not), phase. part: a piece of the picture, larger. The user can print it from the page Kasten.',
        input: {
            properties: {
                ...PROJECT,
                cabinet: CABINET,
                device: ID,
                colours: {type: 'string', enum: COLOUR_MODES, default: 'kind'},
                part: {type: 'object', properties: {x: {type: 'number', minimum: 0, maximum: 420}, y: {type: 'number', minimum: 0, maximum: 297}, width: {type: 'number', minimum: 10, maximum: 420}, height: {type: 'number', minimum: 10, maximum: 297}}, required: ['x', 'y', 'width', 'height'], additionalProperties: false, description: 'In mm on the printed sheet, from the top left'},
                pixels: {type: 'integer', minimum: 400, maximum: 3000, default: 1800},
                format: {type: 'string', enum: ['png', 'svg'], default: 'png'},
            },
            required: ['project_id'],
        },
        annotations: READ,
        run({project_id: id, cabinet: given, device, colours = 'kind', part, pixels = 1800, format = 'png'}, work) {
            if (!drawing) throw new Refused('this installation cannot draw: the frontend was not built (npm run build)')
            const {document, version} = work.project(id),
                refuse = (why) => {
                    throw new Refused(why)
                },
                holder = device !== undefined && (cabinetsOf(document).find((cabinet) => cabinet.devices.some((one) => one.id === device)) || refuse(`no device ${device} in the boards`)),
                cabinet = holder || (given === undefined ? refuse('give a board or a device') : cabinetOf(document, given, refuse)),
                whole = drawing.cabinetDrawing({project: document, symbols: work.symbolsOf(work.user), language: work.language, cabinet: cabinet.id, device, colours}),
                shown = part && !holder ? partOf(whole.svg, part) : whole.svg,
                info = filled({version, board: cabinet.name, device, width_mm: whole.width, height_mm: whole.height})
            if (format === 'svg') return {...info, svg: shown}
            return {content: [{type: 'image', data: pngOf(shown, pixels).toString('base64'), mimeType: 'image/png'}, {type: 'text', text: JSON.stringify(info)}], structuredContent: info, isError: false}
        },
    },
]
