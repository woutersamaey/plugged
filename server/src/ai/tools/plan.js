// SPDX-License-Identifier: AGPL-3.0-only
// The tools for the situatieschema and for the sheets of all schemas: drawing floors, placing and changing what is on them, the title block.
// Places are in metres. draw_floor_plan counts from the corner of the building; on a sheet that is there already they count from the corner of the
// sheet (x to the right, y down), as get_plan gives them.
import {defaultTree} from '../../../../frontend/src/model/boardLayout.js'
import {withoutFeeds} from '../../../../frontend/src/model/boardFeeds.js'
import {pageScaleOf, rectangleWalls, scaleNumberOf} from '../../../../frontend/src/model/geometry.js'
import {billOfMaterials} from '../../../../frontend/src/model/materials.js'
import {showsColours, withColours} from '../../../../frontend/src/model/planKinds.js'
import {planPaperOf, withPlanPaper} from '../../../../frontend/src/model/planPaper.js'
import {PAGE_SCALES, rescaledPage} from '../../../../frontend/src/model/pageScale.js'
import {bestScaleForTemplate, fitsAt, PLAN_TEMPLATES, roomLabel, roomWalls, TEMPLATE_AREA, templatePages, TEXT_WIDTH_FACTOR} from '../../../../frontend/src/model/planTemplates.js'
import {circuitMarks, hiddenNodes, nodeName, placeableNodes, unplacedNodes} from '../../../../frontend/src/model/project.js'
import {REQUIRED_FOOTER_FIELDS} from '../../../../frontend/src/model/rules.js'
import {formatArea, itemRooms, roomArea, roomAt, roomFaces} from '../../../../frontend/src/model/rooms.js'
import {againstWall, sameWall, standingAt, SYMBOL_SCALE, withoutElements} from '../../../../frontend/src/model/pageItems.js'
import {rotatedDrawing} from '../../../../frontend/src/model/rotateDrawing.js'
import {connect, linksOf, markGroup, sameMarkLinks} from '../../../../frontend/src/model/symbolLinks.js'
import {newId, withNewIds} from '../../../../frontend/src/model/tree.js'
import {openingOnWall, withWallBent} from '../../../../frontend/src/model/wallArc.js'
import {calibratedUnderlay, fittedUnderlay, imageBytes, MAX_IMAGE_BYTES, MAX_PROJECT_IMAGE_BYTES, movedUnderlay, projectImageBytes} from '../../../../frontend/src/model/underlay.js'
import {emptyWiringPage} from '../../../../frontend/src/model/wiring.js'
import {allTypes, symbolName, typeOf} from '../../../../frontend/src/symbols/symbolLibrary.js'
import {Refused} from '../work.js'
import {filled, PROJECT, READ, text, WRITE} from './circuits.js'
import {limited, TITLE_BLOCK} from './projects.js'
import {ID, pageOf} from './schema.js'

const SYMBOL_SIZE = 7,
    MAX_METRES = 500,
    MAX_PER_KIND = 2000,
    MARK = /^\s*\p{L}[\p{L}\d]{0,9}\s*[-.]?\s*\d{1,3}\s*$/u
const MEASUREMENTS = ['aardingsweerstand', 'isolatieweerstand', 'meetdatum', 'netimpedantie']
const round = (value) => Math.round(value * 1000) / 1000,
    turned = (degrees) => ((((degrees || 0) % 360) + 360) % 360),
    metres = (value, scale) => Math.round((value * scale) / 10) / 100,
    markOf = (mark) => text(mark).toUpperCase().replace(/\s/g, '')
const DESTROY = {...WRITE, destructiveHint: true},
    NUMBER = {type: 'number', minimum: -MAX_METRES, maximum: MAX_METRES},
    LENGTH = {type: 'number', exclusiveMinimum: 0, maximum: MAX_METRES}
const OPENING = {type: 'object', properties: {x: {...NUMBER, description: 'centre (m)'}, y: NUMBER, rotation: {type: 'integer', enum: [0, 90], description: '0 on a horizontal wall, 90 on a vertical one'}, width: {...LENGTH, description: 'm'}, flip: {type: 'boolean', description: 'door opens to the other side'}, mirror: {type: 'boolean', description: 'hinge on the other side'}}, required: ['x', 'y', 'rotation', 'width'], additionalProperties: false}

/** The new sheets of these floors at a scale, with the plan in the middle: {pages, symbols, marked, warnings}. */
const drawn = (floors, scale, box, placeable) => {
    const sheet = (value) => (value * 1000) / scale,
        left = TEMPLATE_AREA.x + (TEMPLATE_AREA.w - sheet(box.x1 - box.x0)) / 2 - sheet(box.x0),
        top = TEMPLATE_AREA.y + (TEMPLATE_AREA.h - sheet(box.y1 - box.y0)) / 2 - sheet(box.y0),
        at = (x, y) => ({x: round(left + sheet(x)), y: round(top + sheet(y))}),
        warnings = []
    let symbols = 0,
        marked = 0
    const pages = floors.map((floor, index) => {
        const wall = ({x1, y1, x2, y2}) => {
                const [a, b] = [at(x1, y1), at(x2, y2)]
                return {id: newId(), x1: a.x, y1: a.y, x2: b.x, y2: b.y}
            },
            opening = (kind) => (entry) => ({id: newId(), kind, ...at(entry.x, entry.y), r: entry.rotation, w: round(sheet(entry.width)), ...(entry.flip ? {f: true} : {}), ...(entry.mirror ? {m: true} : {})}),
            label = (txt, place, size, area) => ({id: newId(), kind: 'text', x: round(place.x), y: round(place.y), txt, s: size, r: 0, ...(area ? {area: true} : {})})
        const {rooms = [], walls = [], doors = [], windows = [], passages = [], texts = []} = floor
        const names = rooms
            .filter((room) => text(room.name))
            .map((room) => {
                const txt = limited(room.name, 60),
                    // smaller text in a narrow room, so the name stays inside it
                    size = sheet(room.w) < txt.length * 4 * TEXT_WIDTH_FACTOR + 4 ? 3 : 4,
                    centre = at(room.x + room.w / 2, room.y + room.h / 2)
                return label(txt, {x: centre.x - (txt.length * size * TEXT_WIDTH_FACTOR) / 2, y: centre.y + size * 0.35}, size, true)
            })
        const taken = []
        const placed = (floor.symbols || []).flatMap((symbol) => {
            if (!placeable.has(symbol.type)) return warnings.push(`symbol type "${limited(symbol.type, 60)}" cannot be placed on a plan: left out (list_symbols)`), []
            const mark = markOf(symbol.mark),
                fine = !mark || MARK.test(mark)
            if (!fine) warnings.push(`mark "${limited(symbol.mark, 20)}" is no circuit and point such as B4: left out`)
            const place = at(symbol.x, symbol.y)
            if (taken.some((one) => one.type === symbol.type && Math.hypot(one.x - place.x, one.y - place.y) < 1)) return warnings.push(`two times "${symbol.type}" at ${symbol.x}, ${symbol.y}: drawn once`), []
            taken.push({type: symbol.type, ...place})
            symbols++
            if (mark && fine) marked++
            return [{id: newId(), kind: 'sym', type: symbol.type, ...at(symbol.x, symbol.y), r: turned(symbol.rotation), s: SYMBOL_SIZE, ...(mark && fine ? {mark} : {})}]
        })
        return {
            id: newId(),
            name: limited(floor.name, 60) || 'Plan ' + (index + 1),
            walls: [...roomWalls(rooms, passages.map((passage) => ({x: passage.x, y: passage.y, r: passage.rotation, w: passage.width}))), ...walls].map(wall),
            items: [...doors.map(opening('door')), ...windows.map(opening('window')), ...names, ...texts.filter((entry) => text(entry.text)).map((entry) => label(limited(entry.text, 120), at(entry.x, entry.y), Math.min(12, Math.max(2, entry.size ?? 4)), entry.area)), ...placed],
        }
    })
    return {pages, symbols, marked, warnings}
}
const boxOf = (floors) => {
    const points = floors.flatMap((floor) => [
        ...(floor.rooms || []).flatMap(({x, y, w, h}) => [[x, y], [x + w, y + h]]),
        ...(floor.walls || []).flatMap(({x1, y1, x2, y2}) => [[x1, y1], [x2, y2]]),
        ...['doors', 'windows', 'passages', 'symbols', 'texts'].flatMap((kind) => (floor[kind] || []).map(({x, y}) => [x, y])),
    ])
    if (!points.length) throw new Refused('nothing to draw: give rooms, walls or symbols')
    const [xs, ys] = [0, 1].map((index) => points.map((point) => point[index]))
    return {x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys)}
}
const withFloors = (document, pages, scale, fresh) => ({...document, sit: fresh ? pages : [...document.sit, ...pages], footer: fresh ? {...document.footer, schaal: '1:' + scale} : document.footer})

/** A place on a sheet where no other symbol stands, the nearest one to where it was asked. */
const freeSpot = (items, wanted) => {
    const taken = items.filter((item) => item.kind === 'sym')
    for (let ring = 0; ring < 12; ring++)
        for (let step = 0; step < Math.max(1, ring * 8); step++) {
            const angle = (step / Math.max(1, ring * 8)) * 2 * Math.PI,
                spot = {x: Math.min(290, Math.max(7, wanted.x + Math.cos(angle) * ring * 5)), y: Math.min(180, Math.max(7, wanted.y + Math.sin(angle) * ring * 5))}
            if (!taken.some((item) => Math.hypot(item.x - spot.x, item.y - spot.y) < 8)) return {x: round(spot.x), y: round(spot.y)}
        }
    return wanted
}
const backgroundView = ({x, y, w, h, opacity, print, name}, scale) => ({...filled({name}), x: metres(x, scale), y: metres(y, scale), width: metres(w, scale), height: metres(h, scale), opacity, printed: print !== false})
/** A picture given as base64 (or as a data URL): {src, width, height}; only what the editor can show and store. */
export const pictureOf = (given) => {
    const bytes = Buffer.from(text(given).replace(/^data:[^,]*,/, ''), 'base64')
    let type, width, height
    if (bytes.length > 24 && bytes.readUInt32BE(0) === 0x89504e47) [type, width, height] = ['png', bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
    else if (bytes.length > 4 && bytes.readUInt16BE(0) === 0xffd8) {
        // the size of a JPEG stands in its frame header (SOF); the segments before it are skipped by their length
        for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff; at += 2 + bytes.readUInt16BE(at + 2))
            if (bytes[at + 1] >= 0xc0 && bytes[at + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(bytes[at + 1])) {
                ;[type, height, width] = ['jpeg', bytes.readUInt16BE(at + 5), bytes.readUInt16BE(at + 7)]
                break
            }
    }
    if (!width || !height) throw new Refused('picture: a JPEG or PNG in base64 (make a picture of a PDF page first)')
    const src = `data:image/${type};base64,${bytes.toString('base64')}`
    if (imageBytes(src) > MAX_IMAGE_BYTES) throw new Refused(`picture: at most ${MAX_IMAGE_BYTES / 1024} kB; make it smaller (2400 pixels wide is plenty)`)
    return {src, width, height}
}
// how far (mm on the sheet) a socket may be from the wall it goes against
const WALL_REACH = 10
const LISTS = {one_wire: 'een', plan: 'sit', wiring: 'wire'}

export const planTools = [
    {
        name: 'get_plan',
        title: 'Read a floor of the situatieschema',
        description: 'What is on a sheet of the situatieschema: its rooms with their area, and every symbol with its id, place (metres on the sheet), mark, room and the element of the eendraadschema it belongs to. walls: true gives the walls, doors, windows and texts too. Without a page: the names of the sheets, and what is not on any plan yet.',
        input: {properties: {...PROJECT, page: {type: 'string', description: 'The name or id of a sheet'}, walls: {type: 'boolean', default: false}}, required: ['project_id']},
        annotations: READ,
        run({project_id: id, page, walls}, work) {
            const {document, version} = work.project(id),
                marks = circuitMarks(document)
            if (page == null && document.sit.length > 1)
                return {
                    version,
                    pages: document.sit.map((sheet) => ({id: sheet.id, name: sheet.name, symbols: sheet.items.filter((item) => item.kind === 'sym').length})),
                    not_on_a_plan: unplacedNodes(document).map((node) => filled({id: node.id, name: nodeName(document, node), type: node.type, mark: marks.get(node.id)})),
                    hidden: hiddenNodes(document).map((node) => ({id: node.id, name: nodeName(document, node)})),
                }
            const sheet = document.sit[pageOf(document, 'sit', page)],
                scale = pageScaleOf(document, sheet),
                rooms = itemRooms(document),
                nodes = new Map(placeableNodes(document).map((node) => [node.id, node])),
                faces = roomFaces(sheet.walls),
                place = (item) => ({x: metres(item.x, scale), y: metres(item.y, scale)})
            return {
                version,
                page: sheet.name,
                page_id: sheet.id,
                scale: '1:' + scale,
                ...(sheet.underlay ? {background: backgroundView(sheet.underlay, scale)} : {}),
                rooms: faces.map((face) => ({names: sheet.items.filter((item) => item.kind === 'text' && roomAt(faces, {x: item.x + (item.txt.length * item.s * TEXT_WIDTH_FACTOR) / 2, y: item.y - item.s / 3}) === face).map((item) => item.txt), area: formatArea(roomArea(face, scale))})).filter((room) => room.names.length),
                names: sheet.items.filter((item) => item.kind === 'text').map((item) => ({id: item.id, text: item.txt, ...place(item)})),
                symbols: sheet.items
                    .filter((item) => item.kind === 'sym')
                    .map((item) => {
                        const node = nodes.get(item.node)
                        return filled({id: item.id, element: item.node, name: node ? nodeName(document, node) : symbolName(typeOf(document, item.type)), type: node?.type || item.type, mark: item.mark ?? marks.get(item.node), room: rooms.get(item.id), rotation: item.r || undefined, ...place(item)})
                    }),
                ...(walls
                    ? {
                          walls: sheet.walls.map((wall) => filled({id: wall.id, x1: metres(wall.x1, scale), y1: metres(wall.y1, scale), x2: metres(wall.x2, scale), y2: metres(wall.y2, scale), bend: wall.b ? metres(wall.b, scale) : undefined})),
                          openings: sheet.items.filter((item) => ['door', 'window'].includes(item.kind)).map((item) => filled({id: item.id, kind: item.kind, ...place(item), rotation: item.r, width: metres(item.w, scale), flip: item.f, mirror: item.m})),
                      }
                    : {}),
            }
        },
    },
    {
        name: 'draw_floor_plan',
        title: 'Draw floor plans',
        description:
            "Draws one or more floors on the situatieschema, in real metres (x to the right, y down, from the top left corner of the building): rooms as rectangles (their walls are drawn and their name is shown with the floor area), extra walls, doors, windows, passages, texts, and the electrical symbols with their circuit mark (B4 = point 4 of circuit B). Plugged picks the scale and centres the plan. Read plugged_guide first. template: one of the example homes instead of floors.",
        input: {
            properties: {
                ...PROJECT,
                template: {type: 'string', enum: PLAN_TEMPLATES.map((template) => template.id)},
                floors: {
                    type: 'array',
                    minItems: 1,
                    maxItems: 10,
                    items: {
                        type: 'object',
                        additionalProperties: false,
                        properties: {
                            name: {type: 'string', description: "e.g. 'Gelijkvloers'"},
                            rooms: {type: 'array', maxItems: MAX_PER_KIND, items: {type: 'object', properties: {name: {type: 'string'}, x: NUMBER, y: NUMBER, w: {...LENGTH, description: 'width (m)'}, h: {...LENGTH, description: 'depth (m)'}}, required: ['x', 'y', 'w', 'h'], additionalProperties: false}},
                            walls: {type: 'array', maxItems: MAX_PER_KIND, items: {type: 'object', properties: {x1: NUMBER, y1: NUMBER, x2: NUMBER, y2: NUMBER}, required: ['x1', 'y1', 'x2', 'y2'], additionalProperties: false}},
                            doors: {type: 'array', maxItems: MAX_PER_KIND, items: OPENING},
                            windows: {type: 'array', maxItems: MAX_PER_KIND, items: OPENING},
                            passages: {type: 'array', maxItems: MAX_PER_KIND, items: OPENING, description: 'Openings without a door: cut out of the room walls'},
                            symbols: {type: 'array', maxItems: MAX_PER_KIND, items: {type: 'object', properties: {type: {type: 'string', description: 'A key from list_symbols (where: plan)'}, x: NUMBER, y: NUMBER, rotation: {type: 'integer'}, mark: {type: 'string', description: 'circuit and point number; everything with the same mark is one point (a switch and the lamps it switches)'}}, required: ['type', 'x', 'y'], additionalProperties: false}},
                            texts: {type: 'array', maxItems: MAX_PER_KIND, items: {type: 'object', properties: {text: {type: 'string'}, x: NUMBER, y: NUMBER, size: {type: 'number', description: 'mm on the sheet, 4 by default'}, area: {type: 'boolean', description: 'show the floor area of the room the text is in'}}, required: ['text', 'x', 'y'], additionalProperties: false}},
                        },
                    },
                },
                replace: {type: 'boolean', default: false, description: 'Replace all sheets of the situatieschema (else: added after them)'},
                make_one_wire: {type: 'boolean', default: true, description: 'Plugged offers the user to make the eendraadschema of the marks when he opens the project; make_one_wire does it now'},
            },
            required: ['project_id'],
        },
        annotations: DESTROY,
        run({project_id: id, floors, template, replace = false, make_one_wire: offer = true}, work) {
            if (!floors === !template) throw new Refused('give either floors or template')
            const result = work.change(id, (document) => {
                const fresh = replace || !document.sit.some((page) => page.walls.length || page.items.length || page.underlay),
                    now = scaleNumberOf(document.footer?.schaal) ?? 50
                if (template) {
                    const home = PLAN_TEMPLATES.find((entry) => entry.id === template),
                        scale = fresh ? bestScaleForTemplate(home) : fitsAt(home, now) ? now : null
                    if (!scale) throw new Refused(`this home does not fit on a sheet at 1:${now}: use replace: true, or a new project`)
                    const pages = templatePages(home, scale, work.t, newId).map((page) => ({id: newId(), ...page}))
                    return {document: withFloors(document, pages, scale, fresh), pages, symbols: 0, marked: 0, warnings: [], scale}
                }
                const box = boxOf(floors),
                    size = {w: Math.max(box.x1 - box.x0, 0.1), h: Math.max(box.y1 - box.y0, 0.1)},
                    scale = fresh ? bestScaleForTemplate(size) : fitsAt(size, now) ? now : null
                if (!scale) throw new Refused(fresh ? `the plan (${round(size.w)} x ${round(size.h)} m) is too large for a sheet: are the coordinates in metres?` : `the plan (${round(size.w)} x ${round(size.h)} m) does not fit at the scale of this project (1:${now}): use a new project, or replace: true`)
                const made = drawn(floors, scale, box, new Set(allTypes(document).filter((type) => type.place).map((type) => type.k)))
                return {...made, scale, document: {...withFloors(document, made.pages, scale, fresh), ...(offer && made.marked ? {pending: {generateOneWire: true}} : {})}}
            })
            return {version: result.version, pages: result.pages.map((page) => page.name), scale: '1:' + result.scale, symbols: result.symbols, marked: result.marked, notes: [...result.warnings, ...(offer && result.marked ? ['Plugged offers the user to make the eendraadschema of the marks when he opens the project'] : [])], url: work.link(id)}
        },
    },
    {
        name: 'edit_plan',
        title: 'Change a floor of the situatieschema',
        description:
            "Changes what is on a sheet of the situatieschema, one or many things in one go (all or none). Places are in metres on the sheet, as get_plan gives them. op: place {element: id of the eendraadschema, or type (a loose symbol, with mark)} with x and y, or room (somewhere free near the name of that room); against_wall: a socket within 1 m of a wall goes against it, turned with its line to the wall (so x and y only have to say on which side); update {id, and what changes: x, y, rotation, mark, size, width, flip, mirror, text}; delete {ids}; room {x, y (its top left corner), width, height, text (its name)}; wall {x1, y1, x2, y2, bend}; door / window {x, y, rotation, width, flip, mirror}; text {text, x, y, size, area}; connect {a, b} (a line between two symbols); connect_same_marks (all symbols with the same mark); turn {ids or everything, rotation: 90 | 180 | 270}; show_on_sheet {lengths, lines, symbol_scale} (what is printed: the lengths of the walls, the lines between symbols, how big the symbols are); hide / show {element}: it does not have to be on a plan. A symbol of the plan is something else than its element: deleting it leaves the element in the eendraadschema.",
        input: {
            properties: {
                ...PROJECT,
                page: {type: 'string', description: 'The name or id of the sheet'},
                steps: {
                    type: 'array',
                    minItems: 1,
                    maxItems: 500,
                    items: {
                        type: 'object',
                        properties: {op: {type: 'string', enum: ['place', 'update', 'delete', 'wall', 'door', 'window', 'room', 'text', 'connect', 'connect_same_marks', 'turn', 'show_on_sheet', 'hide', 'show']}, id: ID, ids: {type: 'array', items: {type: 'string'}}, element: ID, type: {type: 'string'}, room: {type: 'string'}, x: NUMBER, y: NUMBER, rotation: {type: 'integer'}, mark: {type: 'string'}, size: {type: 'number', minimum: 2, maximum: 40}, width: LENGTH, height: LENGTH, lengths: {type: 'boolean'}, lines: {type: 'boolean'}, symbol_scale: {type: 'number', minimum: SYMBOL_SCALE.min, maximum: SYMBOL_SCALE.max}, against_wall: {type: 'boolean'}, flip: {type: 'boolean'}, mirror: {type: 'boolean'}, text: {type: 'string', maxLength: 200}, area: {type: 'boolean'}, x1: NUMBER, y1: NUMBER, x2: NUMBER, y2: NUMBER, bend: {type: 'number'}, a: ID, b: ID},
                        required: ['op'],
                        additionalProperties: false,
                    },
                },
            },
            required: ['project_id', 'steps'],
        },
        annotations: DESTROY,
        run({project_id: id, page, steps}, work) {
            const result = work.change(id, (document) => {
                const index = pageOf(document, 'sit', page),
                    scale = pageScaleOf(document, document.sit[index]),
                    sheet = (value) => round((value * 1000) / scale),
                    nodes = new Map(placeableNodes(document).map((node) => [node.id, node])),
                    ids = []
                let current = document
                const marks = circuitMarks(document),
                    labelOf = (item) => item.mark ?? (item.node ? marks.get(item.node) || '' : '')
                const change = (patch) => (current = {...current, sit: current.sit.map((entry, number) => (number === index ? {...entry, ...patch(entry)} : entry))})
                const add = (item) => (change((entry) => ({items: [...entry.items, item]})), ids.push(item.id))
                steps.forEach((step, number) => {
                    const refuse = (why) => {
                            throw new Refused(`step ${number + 1} (${step.op}): ${why}. Nothing was changed.`)
                        },
                        need = (...fields) => fields.forEach((field) => step[field] === undefined && refuse(field + ' is missing')),
                        entry = current.sit[index],
                        size = step.size ?? undefined
                    if (step.op === 'place') {
                        if (!step.element === !step.type) refuse('give either element or type')
                        const node = step.element && nodes.get(step.element)
                        if (step.element && !node) refuse(`${step.element} is no element that goes on a plan`)
                        if (step.type && !allTypes(current).some((type) => type.k === step.type && type.place)) refuse(`"${step.type}" cannot be placed on a plan (list_symbols)`)
                        let spot
                        if (step.room !== undefined) {
                            const name = entry.items.find((item) => item.kind === 'text' && item.txt.toLowerCase() === text(step.room).toLowerCase())
                            if (!name) refuse(`no room "${step.room}" on this sheet`)
                            spot = freeSpot(entry.items, {x: name.x + 8, y: name.y + 8})
                        } else {
                            need('x', 'y')
                            spot = {x: sheet(step.x), y: sheet(step.y)}
                        }
                        const loose = {id: newId(), kind: 'sym', ...(node ? {node: node.id} : {type: step.type}), ...spot, r: turned(step.rotation), s: size ?? SYMBOL_SIZE, ...(!node && step.mark ? {mark: markOf(step.mark)} : {})},
                            symbol = step.against_wall ? againstWall(current, entry, loose, WALL_REACH) : loose,
                            there = standingAt(current, entry, symbol)
                        if (there) refuse(`something stands there already: ${there.id} (${symbolName(typeOf(current, there.type || nodes.get(there.node)?.type))} at ${metres(there.x, scale)}, ${metres(there.y, scale)}). Change that one, or give a place beside it`)
                        return add(symbol)
                    }
                    if (step.op === 'update') {
                        need('id')
                        const wall = entry.walls.find((candidate) => candidate.id === step.id)
                        if (!wall && !entry.items.some((item) => item.id === step.id)) refuse(`nothing with id ${step.id} on this sheet`)
                        const moved = Object.fromEntries(['x', 'y', 'x1', 'y1', 'x2', 'y2'].filter((field) => step[field] !== undefined && (wall ? field.length === 2 : field.length === 1)).map((field) => [field, sheet(step[field])]))
                        if (wall) {
                            if (Object.keys(moved).length) change(({walls}) => ({walls: walls.map((candidate) => (candidate.id === step.id ? {...candidate, ...moved} : candidate))}))
                            if (step.bend !== undefined) change((was) => withWallBent(was, step.id, sheet(step.bend)))
                        } else
                            change(({items, links}) => ({
                                // a new mark goes to everything it is connected with, as in the editor
                                items: (step.mark === undefined ? items : markGroup({items, links: links || []}, step.id, markOf(step.mark))).map((item) =>
                                    item.id === step.id
                                        ? {...item, ...moved, ...(step.rotation !== undefined ? {r: turned(step.rotation)} : {}), ...(size ? {s: size} : {}), ...(step.width ? {w: sheet(step.width)} : {}), ...(step.flip !== undefined ? {f: step.flip} : {}), ...(step.mirror !== undefined ? {m: step.mirror} : {}), ...(step.text !== undefined ? {txt: step.text} : {}), ...(step.area !== undefined ? {area: step.area} : {})}
                                        : item,
                                ),
                            }))
                        return ids.push(step.id)
                    }
                    if (step.op === 'delete') {
                        const gone = new Set(step.ids || (step.id ? [step.id] : []))
                        if (!gone.size) refuse('ids is missing')
                        const missing = [...gone].filter((one) => ![...entry.items, ...entry.walls].some((candidate) => candidate.id === one))
                        if (missing.length) refuse(`nothing with id ${missing.join(', ')} on this sheet`)
                        return change((was) => {
                            const {links, ...left} = withoutElements(was, gone)
                            return was.links ? {...left, links} : left
                        })
                    }
                    if (step.op === 'room') {
                        need('x', 'y', 'width', 'height')
                        const [corner, opposite] = [{x: sheet(step.x), y: sheet(step.y)}, {x: sheet(step.x + step.width), y: sheet(step.y + step.height)}],
                            walls = rectangleWalls(corner, opposite).map((wall) => ({id: newId(), ...wall})),
                            name = limited(step.text, 60)
                        change((was) => ({walls: [...was.walls, ...walls]}))
                        ids.push(...walls.map((wall) => wall.id))
                        return name ? add(roomLabel(name, corner, opposite, newId())) : undefined
                    }
                    if (step.op === 'connect_same_marks') {
                        const links = sameMarkLinks(entry.items, linksOf(entry), labelOf, newId)
                        ids.push(...links.map((link) => link.id))
                        return change((was) => ({links: [...linksOf(was), ...links]}))
                    }
                    if (step.op === 'turn') return change((was) => rotatedDrawing(was, step.ids ? new Set(step.ids) : null, (step.rotation ?? 90) / 90).page)
                    if (step.op === 'show_on_sheet') {
                        const {lengths, lines, symbol_scale: symbols} = step
                        if ([lengths, lines, symbols].every((value) => value === undefined)) refuse('give lengths, lines or symbol_scale')
                        return change(() => ({...(lengths === undefined ? {} : {dims: lengths}), ...(lines === undefined ? {} : {hideLinks: !lines}), ...(symbols === undefined ? {} : {symScale: symbols})}))
                    }
                    if (step.op === 'wall') {
                        need('x1', 'y1', 'x2', 'y2')
                        const wall = {id: newId(), x1: sheet(step.x1), y1: sheet(step.y1), x2: sheet(step.x2), y2: sheet(step.y2), ...(step.bend ? {b: sheet(step.bend)} : {})}
                        if (sameWall(entry.walls, wall)) refuse('that wall is there already')
                        ids.push(wall.id)
                        return change(({walls}) => ({walls: [...walls, wall]}))
                    }
                    if (step.op === 'door' || step.op === 'window') {
                        need('x', 'y', 'rotation', 'width')
                        // (a little beside its wall: on it)
                        return add(openingOnWall(entry.walls, {id: newId(), kind: step.op, r: turned(step.rotation), w: sheet(step.width), ...(step.flip ? {f: true} : {}), ...(step.mirror ? {m: true} : {})}, {x: sheet(step.x), y: sheet(step.y)}, 3))
                    }
                    if (step.op === 'text') {
                        need('text', 'x', 'y')
                        return add({id: newId(), kind: 'text', x: sheet(step.x), y: sheet(step.y), txt: step.text, s: size ?? 4, r: turned(step.rotation), ...(step.area ? {area: true} : {})})
                    }
                    if (step.op === 'connect') {
                        need('a', 'b')
                        if (step.a === step.b || [step.a, step.b].some((one) => !entry.items.some((item) => item.id === one && item.kind === 'sym'))) refuse('a and b: two symbols on this sheet')
                        const joined = connect({items: entry.items, links: entry.links || []}, step.a, step.b, labelOf, newId())
                        if (!joined) refuse('they are connected already')
                        return change(() => joined)
                    }
                    need('element')
                    if (!nodes.has(step.element)) refuse(`${step.element} is no element that goes on a plan`)
                    const others = (current.hidden || []).filter((one) => one !== step.element)
                    current = {...current, hidden: step.op === 'hide' ? [...others, step.element] : others}
                })
                return {document: current, ids}
            })
            return {version: result.version, ids: result.ids, not_on_a_plan: unplacedNodes(result.after.document).length}
        },
    },
    {
        name: 'plan_background',
        title: 'A plan behind a sheet, to draw on',
        description: 'The existing plan (of the architect) behind a sheet of the situatieschema, to draw the points on: picture puts one there (a JPEG or PNG in base64, at most 800 kB, instead of the one that is there); without picture it changes the one that is there. measured: two places on the sheet (metres, as get_plan gives them) and how many metres apart they really are: the plan grows or shrinks to that size. move_x, move_y: metres. opacity: 0.1 to 1. printed: also on paper and in the PDF. remove: true takes it away. Look at the result with view_sheet.',
        input: {
            properties: {
                ...PROJECT,
                page: {type: 'string', description: 'The name or id of the sheet'},
                picture: {type: 'string'},
                name: {type: 'string', maxLength: 120, description: 'The name of the file'},
                measured: {type: 'object', properties: {x1: NUMBER, y1: NUMBER, x2: NUMBER, y2: NUMBER, metres: LENGTH}, required: ['x1', 'y1', 'x2', 'y2', 'metres'], additionalProperties: false},
                move_x: NUMBER,
                move_y: NUMBER,
                opacity: {type: 'number', minimum: 0.1, maximum: 1},
                printed: {type: 'boolean'},
                remove: {type: 'boolean'},
            },
            required: ['project_id'],
        },
        annotations: DESTROY,
        run({project_id: id, page, picture, name, measured, move_x: dx = 0, move_y: dy = 0, opacity, printed, remove}, work) {
            const result = work.change(id, (document) => {
                const index = pageOf(document, 'sit', page),
                    sheet = document.sit[index],
                    scale = pageScaleOf(document, sheet),
                    mm = (value) => (value * 1000) / scale,
                    save = (underlay) => {
                        const {underlay: _old, ...rest} = sheet
                        return {document: {...document, sit: document.sit.map((entry, number) => (number === index ? {...rest, ...(underlay ? {underlay} : {})} : entry))}, index}
                    }
                if (remove) return save(null)
                let underlay = sheet.underlay
                if (picture) {
                    const {src, width, height} = pictureOf(picture)
                    if (projectImageBytes(document, sheet.id) + imageBytes(src) > MAX_PROJECT_IMAGE_BYTES) throw new Refused('the plans of this project together are too large: make this one smaller, or remove another')
                    underlay = fittedUnderlay(src, width, height, limited(name, 120) || undefined)
                }
                if (!underlay) throw new Refused('there is no plan behind this sheet: give picture')
                if (measured) underlay = calibratedUnderlay(underlay, {x: mm(measured.x1), y: mm(measured.y1)}, {x: mm(measured.x2), y: mm(measured.y2)}, measured.metres, scale)
                if (dx || dy) underlay = movedUnderlay(underlay, mm(dx), mm(dy))
                const {print, ...rest} = underlay
                return save({...rest, ...(opacity ? {opacity} : {}), ...((printed ?? print !== false) ? {} : {print: false})})
            })
            const sheet = result.after.document.sit[result.index]
            return {version: result.version, page: sheet.name, background: sheet.underlay ? backgroundView(sheet.underlay, pageScaleOf(result.after.document, sheet)) : null}
        },
    },
    {
        name: 'edit_pages',
        title: 'Add, rename, order or delete sheets',
        description: "The sheets (tabs) of a schema: one_wire (one per board), plan (one per floor) or wiring. op: add {name}, rename {page, name}, duplicate {page}, delete {page}, move {page, position (1 = first)}, scale {page, scale: '1:100'} (plan and wiring: the drawing is scaled along). Deleting a sheet of the eendraadschema deletes its circuits: only when the user asks for it.",
        input: {properties: {...PROJECT, schema: {type: 'string', enum: Object.keys(LISTS)}, op: {type: 'string', enum: ['add', 'rename', 'duplicate', 'delete', 'move', 'scale']}, page: {type: 'string'}, name: {type: 'string', maxLength: 60}, position: {type: 'integer', minimum: 1}, scale: {type: 'string'}}, required: ['project_id', 'schema', 'op']},
        annotations: DESTROY,
        run({project_id: id, schema, op, page, name, position, scale}, work) {
            const list = LISTS[schema]
            const result = work.change(id, (document) => {
                const pages = document[list] || [],
                    save = (next) => ({...document, [list]: next})
                if (op === 'add') {
                    const title = limited(name, 60) || work.t({een: 'pages.sheetName', sit: 'pages.planName', wire: 'pages.wiringName'}[list], {number: pages.length + 1})
                    return save([...pages, list === 'een' ? {id: newId(), name: title, tree: defaultTree()} : list === 'wire' ? emptyWiringPage(newId(), title) : {id: newId(), name: title, walls: [], items: []}])
                }
                const index = pageOf(document, list, page),
                    found = pages[index]
                if (op === 'rename') {
                    if (!limited(name, 60)) throw new Refused('name: the new name')
                    return save(pages.map((entry) => (entry === found ? {...entry, name: limited(name, 60)} : entry)))
                }
                if (op === 'delete') {
                    if (pages.length === 1) throw new Refused('the last sheet stays')
                    return save(pages.filter((entry) => entry !== found))
                }
                if (op === 'move') {
                    const others = pages.filter((entry) => entry !== found)
                    return save([...others.slice(0, (position || 1) - 1), found, ...others.slice((position || 1) - 1)])
                }
                if (op === 'scale') {
                    const wanted = scaleNumberOf(scale)
                    if (list === 'een' || !PAGE_SCALES.includes(wanted)) throw new Refused(`scale: one of ${PAGE_SCALES.map((one) => '1:' + one).join(', ')}, for a sheet of the plan or the wiring`)
                    return save(pages.map((entry) => (entry === found ? {...rescaledPage(entry, pageScaleOf(document, entry) / wanted), schaal: '1:' + wanted} : entry)))
                }
                const ids = new Map((found.items || []).map((item) => [item.id, newId()])),
                    end = (one) => (one?.item != null && ids.has(one.item) ? {...one, item: ids.get(one.item)} : one),
                    title = limited(name, 60) || found.name + ' (2)',
                    copy =
                        list === 'een'
                            ? {...found, id: newId(), name: title, tree: withoutFeeds(withNewIds(found.tree))}
                            : {
                                  ...found,
                                  id: newId(),
                                  name: title,
                                  walls: found.walls.map((wall) => ({...wall, id: newId()})),
                                  items: found.items.map((item) => ({...item, id: ids.get(item.id), ...(item.board ? {board: ids.get(item.board) || item.board} : {})})),
                                  ...(found.links ? {links: found.links.map((link) => ({...link, id: newId(), a: ids.get(link.a), b: ids.get(link.b)}))} : {}),
                                  ...(found.wires ? {wires: found.wires.map((wire) => ({...wire, id: newId(), a: end(wire.a), b: end(wire.b)}))} : {}),
                                  ...(found.boxes ? {boxes: found.boxes.map((box) => ({...box, id: newId()}))} : {}),
                              }
                return save([...pages.slice(0, index + 1), copy, ...pages.slice(index + 1)])
            })
            return {version: result.version, pages: (result.after.document[list] || []).map((entry) => ({id: entry.id, name: entry.name}))}
        },
    },
    {
        name: 'title_block',
        title: 'Kaderinfo, measurements and printing',
        description: `The title block on every sheet (Kaderinfo) and what the inspection asks for. Without values: what is filled in and what is missing. fields: ${TITLE_BLOCK.join(', ')}. measurements: aardingsweerstand (Ω), isolatieweerstand (MΩ), meetdatum, netimpedantie (Ω): only values that were really measured, from the user. colours and paper (a4, duplex = both sides of A4, a3): how the plans are printed. Never invent an address, an EAN number or a measurement.`,
        input: {properties: {...PROJECT, fields: {type: 'object', propertyNames: {enum: TITLE_BLOCK}, additionalProperties: {type: 'string', maxLength: 200}}, measurements: {type: 'object', propertyNames: {enum: MEASUREMENTS}, additionalProperties: {type: 'string', maxLength: 40}}, colours: {type: 'boolean'}, paper: {type: 'string', enum: ['a4', 'duplex', 'a3']}}, required: ['project_id']},
        annotations: WRITE,
        run({project_id: id, fields = {}, measurements = {}, colours, paper}, work) {
            const view = ({document, version}) => ({version, fields: filled(Object.fromEntries(TITLE_BLOCK.map((field) => [field, document.footer?.[field]]))), measurements: filled(Object.fromEntries(MEASUREMENTS.map((field) => [field, document.footer?.[field]]))), scale: document.footer?.schaal, colours: showsColours(document), paper: planPaperOf(document), missing: [...REQUIRED_FOOTER_FIELDS, ...MEASUREMENTS].filter((field) => !text(document.footer?.[field]))})
            const nothing = !Object.keys(fields).length && !Object.keys(measurements).length && colours === undefined && !paper
            if (nothing) return view(work.project(id))
            const {after} = work.change(id, (document) => {
                const filledIn = {...document, footer: {...document.footer, ...Object.fromEntries(Object.entries({...fields, ...measurements}).map(([field, value]) => [field, text(value)]))}},
                    coloured = colours === undefined ? filledIn : withColours(filledIn, colours)
                return paper ? withPlanPaper(coloured, paper) : coloured
            })
            return view(after)
        },
    },
    {
        name: 'list_materials',
        title: 'What is needed',
        description: 'The bill of materials of a project: protection, cables (with their length when it is known), sockets, lamps, appliances and boards, with the circuits that use each.',
        input: {properties: {...PROJECT}, required: ['project_id']},
        annotations: READ,
        run({project_id: id}, work) {
            const {document, version} = work.project(id)
            return {version, ...billOfMaterials(document)}
        },
    },
]
