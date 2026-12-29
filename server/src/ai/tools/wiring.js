// SPDX-License-Identifier: AGPL-3.0-only
// The tools for the bedradingsschema: symbols with wires between their terminals, frames, and the front view of a distribution board with its DIN
// components and comb busbars. Places are in millimetres on the sheet (x to the right, y down, the drawing area is 297 x 185); rows and modules of a
// board count from 1, from the top left.
import {
    BOARD_KINDS,
    BOARD_MODULE_LIMITS,
    BOARD_ROW_LIMITS,
    boardsById,
    deviceTerminals,
    DIN_TYPE_ORDER,
    DIN_TYPES,
    firstFree,
    isFree,
    MODULE_WIDTH_LIMITS,
    newBoard,
    newRail,
    RAIL_TYPE_ORDER,
    RAIL_TYPES,
    resizedBoard,
    shiftBoardItems,
    variantOf,
    widthOf,
} from '../../../../frontend/src/model/dinBoard.js'
import {pageScaleOf} from '../../../../frontend/src/model/geometry.js'
import {newWire, pagePins, pageResolver, showsLengths, withoutElements, withPlanCopied} from '../../../../frontend/src/model/pageItems.js'
import {rotatedDrawing} from '../../../../frontend/src/model/rotateDrawing.js'
import {newId} from '../../../../frontend/src/model/tree.js'
import {DEFAULT_PEN, emptyWiringPage, inWiring, lengthOf, moveWire, WIRE_COLOURS, WIRE_STYLES, WIRE_WIDTHS, wirePoints} from '../../../../frontend/src/model/wiring.js'
import {allTypes, symbolName, typeOf} from '../../../../frontend/src/symbols/symbolLibrary.js'
import {Refused} from '../work.js'
import {filled, PROJECT, READ, text, WRITE} from './circuits.js'
import {limited} from './projects.js'
import {pageOf} from './schema.js'

const SYMBOL_SIZE = 10,
    SHEET = {x: 297, y: 185},
    COLOURS = Object.keys(WIRE_COLOURS)
const round = (value) => Math.round(value * 100) / 100,
    turned = (degrees) => ((((degrees || 0) % 360) + 360) % 360)
const MM = {type: 'number', minimum: -50, maximum: 350},
    ID = {type: 'string'},
    END = {
        type: 'object',
        description: 'The end of a wire: {item, terminal} on a symbol, device or busbar, or a place {x, y}',
        properties: {item: ID, terminal: {type: 'string', description: "symbol: its number ('1', '2'); device: the side and the label ('top L', 'bottom N'); busbar: the conductor ('L', 'N', 'L1')"}, at: {type: 'number', description: 'busbar: how many modules from its start the wire goes on it'}, x: MM, y: MM},
        additionalProperties: false,
    }
const LINE = {style: {type: 'string', enum: WIRE_STYLES}, colour: {type: 'string', enum: COLOURS}, width: {type: 'number', enum: WIRE_WIDTHS}}

const terminalNames = (board, device) => deviceTerminals(board, device).map(({side, label}) => side + ' ' + label)
/** What an end of a wire says to an assistant. */
const endView = (page) => {
    const items = new Map(page.items.map((item) => [item.id, item])),
        boards = boardsById(page.items)
    return (end) => {
        const item = end?.item != null && items.get(end.item)
        if (!item) return filled({x: round(end?.x ?? 0), y: round(end?.y ?? 0)})
        const terminal = item.kind === 'din' ? terminalNames(boards.get(item.board), item)[end.pin] : item.kind === 'rail' ? (RAIL_TYPES[item.cond] || RAIL_TYPES.LN)[end.pin] : String(end.pin + 1)
        return filled({item: item.id, terminal, at: end.at})
    }
}
const pageView = (document, page) => {
    const pins = pagePins(document, undefined, page.items),
        resolve = pageResolver(document, page),
        view = endView(page),
        of = (kind) => page.items.filter((item) => item.kind === kind),
        on = (board, kind) => of(kind).filter((item) => item.board === board.id)
    return {
        id: page.id,
        name: page.name,
        scale: '1:' + pageScaleOf(document, page),
        lengths_shown: showsLengths(page),
        symbols: of('sym').map((item) => filled({id: item.id, type: item.type, name: symbolName(typeOf(document, item.type)), mark: item.mark, x: round(item.x), y: round(item.y), rotation: item.r || undefined, size: item.s, terminals: pins(item).map(({x, y}) => [round(x), round(y)])})),
        boards: of('board').map((board) => ({
            ...filled({id: board.id, name: board.name, x: board.x, y: board.y, rows: board.rows, modules: board.mods, module_width: board.mw}),
            devices: on(board, 'din')
                .sort((a, b) => a.row - b.row || a.mod - b.mod)
                .map((device) => filled({id: device.id, type: device.type, poles: device.poles, row: device.row + 1, module: device.mod + 1, width: widthOf(device), mark: device.lbl, spec: device.spec, terminals: terminalNames(board, device)})),
            busbars: on(board, 'rail').map((rail) => filled({id: rail.id, row: rail.row + 1, from: rail.from + 1, to: rail.to, conductors: rail.cond, side: rail.side || 'bottom', feed: rail.feed})),
        })),
        wires: (page.wires || []).map((wire) => filled({id: wire.id, a: view(wire.a), b: view(wire.b), points: wire.points?.map(({x, y}) => [round(x), round(y)]), style: wire.style, colour: wire.color, width: wire.w, right_angles: !!wire.ortho, length_mm: Math.round(lengthOf(wirePoints(wire, resolve)))})),
        frames: (page.boxes || []).map(({id, x1, y1, x2, y2, style, color, w}) => filled({id, x1, y1, x2, y2, style, colour: color, width: w})),
        texts: of('text').map(({id, txt, x, y, s}) => filled({id, text: txt, x: round(x), y: round(y), size: s})),
        drawing: {walls: page.walls.length, doors: of('door').length, windows: of('window').length},
    }
}

const FIELDS = {
    symbol: ['x', 'y', 'rotation', 'size', 'mark'],
    text: ['x', 'y', 'text', 'size', 'rotation'],
    board: ['x', 'y', 'name', 'rows', 'modules', 'module_width'],
    device: ['type', 'poles', 'row', 'module', 'width', 'mark', 'spec'],
    busbar: ['row', 'from', 'to', 'conductors', 'side', 'feed'],
    wire: ['a', 'b', 'points', 'style', 'colour', 'width', 'right_angles'],
    frame: ['x1', 'y1', 'x2', 'y2', 'style', 'colour', 'width'],
}
const KIND_NAMES = {sym: 'symbol', din: 'device', rail: 'busbar'}

/** Makes the steps of edit_wiring one after the other on a page; answers {page, ids}. */
const changePage = (document, start, steps) => {
    let page = start
    const names = new Map(),
        ids = {},
        change = (patch) => (page = {...page, ...patch})
    steps.forEach((step, number) => {
        const refuse = (why) => {
                throw new Refused(`step ${number + 1} (${step.op}): ${why}. Nothing was changed.`)
            },
            need = (...fields) => fields.forEach((field) => step[field] === undefined && refuse(field + ' is missing')),
            idOf = (given) => names.get(given) || given,
            made = (id) => {
                if (step.ref) names.set(step.ref, id)
                ids[step.ref || `step ${number + 1}`] = id
                return id
            },
            itemOf = (given, kind, what) => {
                const item = page.items.find((candidate) => candidate.id === idOf(given))
                return item && (!kind || item.kind === kind) ? item : refuse(`${what}: no ${KIND_NAMES[kind] || kind || 'item'} ${given} on this sheet`)
            },
            add = (item) => (change({items: [...page.items, item]}), made(item.id)),
            // places of a drawing outside the sheet would not be printed
            place = (x, y) => (x < 0 || y < 0 || x > SHEET.x || y > SHEET.y ? refuse(`${x}, ${y} is not on the sheet (297 x 185 mm)`) : {x: round(x), y: round(y)}),
            end = (given, what) => {
                if (given.item === undefined) return given.x === undefined || given.y === undefined ? refuse(`${what}: give item and terminal, or x and y`) : place(given.x, given.y)
                const item = itemOf(given.item, null, what)
                const names = item.kind === 'sym' ? pagePins(document, undefined, page.items)(item).map((_, index) => String(index + 1)) : item.kind === 'din' ? terminalNames(itemOf(item.board, 'board', what), item) : item.kind === 'rail' ? RAIL_TYPES[item.cond] || RAIL_TYPES.LN : []
                if (!names.length) refuse(`${what}: ${given.item} has no terminals`)
                const pin = given.terminal === undefined && names.length === 1 ? 0 : names.findIndex((name) => name.toLowerCase() === text(given.terminal).toLowerCase())
                if (pin < 0) refuse(`${what}: ${given.item} has no terminal "${given.terminal ?? ''}", it has ${names.join(', ')}`)
                const attached = {item: item.id, pin, ...(given.at !== undefined && item.kind === 'rail' ? {at: given.at} : {})},
                    point = pageResolver(document, page)(attached)
                return {...attached, x: round(point.x), y: round(point.y)}
            },
            points = (list) => list.map(([x, y]) => place(x, y)),
            poles = (type, wanted) => {
                const {variants, def} = DIN_TYPES[type]
                if (wanted === undefined) return def
                return wanted in variants ? wanted : refuse(`poles of ${type}: ${Object.keys(variants).join(', ')}`)
            },
            rowOf = (board, row) => (row > board.rows ? refuse(`the board has ${board.rows} rows`) : row - 1)
        switch (step.op) {
            case 'symbol': {
                need('type', 'x', 'y')
                if (!allTypes(document).some((type) => type.k === step.type && inWiring(type))) refuse(`no symbol "${step.type}" for the wiring diagram (list_symbols, where: wiring)`)
                return add({id: newId(), kind: 'sym', type: step.type, ...place(step.x, step.y), r: turned(step.rotation), s: step.size || SYMBOL_SIZE, ...(step.mark ? {mark: text(step.mark)} : {})})
            }
            case 'text':
                need('text', 'x', 'y')
                return add({id: newId(), kind: 'text', ...place(step.x, step.y), txt: limited(step.text, 200), s: Math.min(12, step.size || 4), r: turned(step.rotation)})
            case 'board': {
                need('rows', 'modules')
                const board = newBoard(newId(), {x: step.x ?? 12, y: step.y ?? 12}, step.rows, step.modules, limited(step.name, 60))
                return add(step.module_width ? {...board, mw: step.module_width} : board)
            }
            case 'device': {
                need('board', 'type')
                const board = itemOf(step.board, 'board', 'board')
                if (!DIN_TYPES[step.type]) refuse(`type: one of ${DIN_TYPE_ORDER.join(', ')}`)
                const device = {id: newId(), kind: 'din', board: board.id, type: step.type, poles: poles(step.type, step.poles), ...(step.width ? {w: step.width} : {})},
                    w = widthOf(device)
                let spot
                if (step.module !== undefined) {
                    spot = {row: rowOf(board, step.row ?? 1), mod: step.module - 1}
                    if (!isFree(page.items, board, spot.row, spot.mod, w)) refuse(`row ${spot.row + 1} has no room for ${w} module(s) from module ${step.module}`)
                } else if (step.row !== undefined) {
                    const row = rowOf(board, step.row),
                        mod = Array.from({length: board.mods}, (_, index) => index).find((index) => isFree(page.items, board, row, index, w))
                    if (mod === undefined) refuse(`row ${step.row} is full`)
                    spot = {row, mod}
                } else spot = firstFree(page.items, board, w) || refuse('the board is full')
                const spec = step.spec ?? DIN_TYPES[step.type].spec
                return add({...device, ...spot, ...(spec ? {spec: limited(spec, 40)} : {}), ...(step.mark ? {lbl: limited(step.mark, 20)} : {})})
            }
            case 'busbar': {
                need('board', 'row', 'from', 'to')
                const board = itemOf(step.board, 'board', 'board')
                return add({...newRail(newId(), board, rowOf(board, step.row), step.from - 1, step.to, step.conductors || 'LN', step.side || 'bottom'), ...(step.feed ? {feed: step.feed} : {})})
            }
            case 'wire': {
                need('a', 'b')
                const wire = newWire(page.items, {id: newId(), a: end(step.a, 'a'), b: end(step.b, 'b'), points: points(step.points || [])}, {...filled({style: step.style, color: step.colour, w: step.width}), ...(step.right_angles === undefined ? {} : {ortho: step.right_angles})})
                // what was asked goes before the colour of the conductor it is on
                change({wires: [...page.wires, {...wire, ...filled({style: step.style, color: step.colour, w: step.width})}]})
                return made(wire.id)
            }
            case 'frame': {
                need('x1', 'y1', 'x2', 'y2')
                const [from, to] = [place(step.x1, step.y1), place(step.x2, step.y2)]
                if (from.x === to.x || from.y === to.y) refuse('a frame needs a width and a height')
                const frame = {id: newId(), x1: from.x, y1: from.y, x2: to.x, y2: to.y, style: step.style || DEFAULT_PEN.style, color: step.colour || DEFAULT_PEN.color, w: step.width || DEFAULT_PEN.w}
                change({boxes: [...page.boxes, frame]})
                return made(frame.id)
            }
            case 'copy_plan':
                return change(withPlanCopied(document, page, document.sit[pageOf(document, 'sit', step.plan)], step.symbols !== false))
            case 'move': {
                need('ids')
                const chosen = new Set(step.ids.map(idOf)),
                    [dx, dy] = [step.dx || 0, step.dy || 0],
                    onBoard = page.items.filter((item) => chosen.has(item.id) && (item.kind === 'din' || item.kind === 'rail'))
                const known = new Set([...page.items, ...page.walls, ...page.wires, ...page.boxes].map((one) => one.id)),
                    unknown = step.ids.filter((id) => !known.has(idOf(id)))
                if (unknown.length) refuse(`nothing with id ${unknown.join(', ')} on this sheet`)
                if (step.rows || step.modules_right) {
                    if (onBoard.length !== chosen.size) refuse('rows and modules_right are for devices and busbars')
                    return change({items: shiftBoardItems(page.items, chosen, step.rows || 0, step.modules_right || 0) || refuse('there is no room there')})
                }
                if (onBoard.length) refuse('a device or busbar moves with rows and modules_right')
                const line = (one) => (chosen.has(one.id) ? {...one, x1: round(one.x1 + dx), y1: round(one.y1 + dy), x2: round(one.x2 + dx), y2: round(one.y2 + dy)} : one)
                return change({
                    items: page.items.map((item) => (chosen.has(item.id) ? {...item, x: round(item.x + dx), y: round(item.y + dy)} : item)),
                    walls: page.walls.map(line),
                    boxes: page.boxes.map(line),
                    wires: page.wires.map((wire) => (chosen.has(wire.id) ? moveWire(wire, dx, dy) : wire)),
                })
            }
            case 'update': {
                need('id')
                const id = idOf(step.id),
                    item = page.items.find((candidate) => candidate.id === id),
                    wire = page.wires.find((candidate) => candidate.id === id),
                    frame = page.boxes.find((candidate) => candidate.id === id),
                    kind = item ? KIND_NAMES[item.kind] || item.kind : wire ? 'wire' : frame ? 'frame' : refuse(`nothing with id ${step.id} on this sheet`)
                const given = Object.keys(step).filter((field) => !['op', 'id', 'ref'].includes(field)),
                    wrong = given.filter((field) => !(FIELDS[kind] || []).includes(field))
                if (wrong.length || !given.length) refuse(`a ${kind} has ${(FIELDS[kind] || []).join(', ') || 'nothing to change here'}${wrong.length ? `, not ${wrong.join(', ')}` : ''}`)
                const look = filled({style: step.style, color: step.colour, w: step.width})
                if (wire) {
                    const next = {...wire, ...look, ...(step.a ? {a: end(step.a, 'a')} : {}), ...(step.b ? {b: end(step.b, 'b')} : {}), ...(step.points ? {points: points(step.points)} : {}), ...(step.right_angles === undefined ? {} : {ortho: step.right_angles})}
                    return change({wires: page.wires.map((one) => (one === wire ? next : one))})
                }
                if (frame) return change({boxes: page.boxes.map((one) => (one === frame ? {...one, ...look, ...filled({x1: step.x1, y1: step.y1, x2: step.x2, y2: step.y2})} : one))})
                let next
                if (kind === 'board') {
                    const patch = filled({x: step.x, y: step.y, rows: step.rows, mods: step.modules, mw: step.module_width})
                    next = resizedBoard(page.items, item, {...patch, ...(step.name === undefined ? {} : {name: limited(step.name, 60)})}) || refuse('a device or busbar would fall off the board: move or delete it first')
                } else if (kind === 'device') {
                    const type = step.type ?? item.type,
                        board = itemOf(item.board, 'board', 'board')
                    if (!DIN_TYPES[type]) refuse(`type: one of ${DIN_TYPE_ORDER.join(', ')}`)
                    const {w: _w, ...rest} = item,
                        base = step.type || step.poles ? {...rest, type, poles: poles(type, step.poles ?? (type === item.type ? item.poles : undefined))} : item
                    next = {...base, ...(step.width ? {w: step.width} : {}), ...(step.row ? {row: rowOf(board, step.row)} : {}), ...(step.module ? {mod: step.module - 1} : {}), ...(step.mark === undefined ? {} : {lbl: limited(step.mark, 20) || undefined}), ...(step.spec === undefined ? (step.type ? {spec: DIN_TYPES[type].spec || undefined} : {}) : {spec: limited(step.spec, 40) || undefined})}
                    if (!isFree(page.items, board, next.row, next.mod, widthOf(next), new Set([item.id]))) refuse(`no room for ${widthOf(next)} module(s) on row ${next.row + 1} from module ${next.mod + 1}`)
                    const lost = page.wires.filter((one) => [one.a, one.b].some((side) => side.item === item.id && side.pin >= variantOf(next).top.length + variantOf(next).bottom.length))
                    if (lost.length) refuse(`wires ${lost.map((one) => one.id).join(', ')} are on terminals the new device does not have: change them first`)
                } else if (kind === 'busbar') {
                    const board = itemOf(item.board, 'board', 'board'),
                        rail = {...item, ...filled({cond: step.conductors, side: step.side}), ...(step.row ? {row: rowOf(board, step.row)} : {}), ...(step.from ? {from: step.from - 1} : {}), ...(step.to ? {to: step.to} : {}), ...(step.feed === undefined ? {} : {feed: step.feed})}
                    if (rail.from >= rail.to || rail.to > board.mods) refuse(`from and to: modules 1 to ${board.mods}`)
                    next = rail
                } else next = {...item, ...(step.x === undefined ? {} : {x: round(step.x)}), ...(step.y === undefined ? {} : {y: round(step.y)}), ...(step.rotation === undefined ? {} : {r: turned(step.rotation)}), ...(step.size ? {s: step.size} : {}), ...(step.mark === undefined ? {} : {mark: text(step.mark)}), ...(step.text === undefined ? {} : {txt: limited(step.text, 200)})}
                return change({items: page.items.map((one) => (one === item ? next : one))})
            }
            case 'delete': {
                need('ids')
                const known = new Set([...page.items, ...page.walls, ...page.wires, ...page.boxes].map((one) => one.id)),
                    chosen = step.ids.map(idOf),
                    unknown = chosen.filter((id) => !known.has(id))
                if (unknown.length) refuse(`nothing with id ${unknown.join(', ')} on this sheet`)
                return change(withoutElements(page, new Set(chosen), pageResolver(document, page)))
            }
            case 'turn':
                return change(rotatedDrawing(page, step.ids ? new Set(step.ids.map(idOf)) : null, (step.rotation ?? 90) / 90).page)
            default:
                need('shown')
                return change({dims: step.shown})
        }
    })
    return {page, ids}
}

export const wiringTools = [
    {
        name: 'get_wiring',
        title: 'Read a sheet of the bedradingsschema',
        description: `What is on a sheet of the bedradingsschema (wiring diagram): symbols with their terminals, distribution boards with their devices and comb busbars, wires (from which terminal to which), frames and texts. Places are in mm on the sheet; rows and modules count from 1. Without a page: the names of the sheets, and what a board can hold. A copied floor plan is only counted.`,
        input: {properties: {...PROJECT, page: {type: 'string', description: 'The name or id of a sheet'}}, required: ['project_id']},
        annotations: READ,
        run({project_id: id, page}, work) {
            const {document, version} = work.project(id),
                pages = document.wire || []
            if (page === undefined)
                return {
                    version,
                    pages: pages.map((entry) => ({id: entry.id, name: entry.name, symbols: entry.items.filter((item) => !BOARD_KINDS.has(item.kind)).length, boards: entry.items.filter((item) => item.kind === 'board').length, wires: entry.wires?.length || 0})),
                    device_types: Object.fromEntries(DIN_TYPE_ORDER.map((type) => [type, {name: work.t('dinBoard.types.' + type), poles: Object.keys(DIN_TYPES[type].variants)}])),
                    busbars: RAIL_TYPES,
                }
            return {version, ...pageView(document, pages[pageOf(document, 'wire', page)])}
        },
    },
    {
        name: 'edit_wiring',
        title: 'Change a sheet of the bedradingsschema',
        description:
            "Changes a sheet of the bedradingsschema, one or many things in one go (all or none). Places in mm on the sheet (297 x 185); rows and modules from 1. ref: a name of your own for what a step makes, to use as its id in the next steps. op: symbol {type, x, y, rotation, size, mark}; board {rows, modules, name, x, y}; device {board, type, poles, row, module, mark, spec} (without row and module: the first free place); busbar {board, row, from, to, conductors: L | LN | L3 | L3N, side}; wire {a, b, points: [[x, y]], colour, style, width, right_angles} (on a terminal L or N it takes the colour of that conductor); frame {x1, y1, x2, y2, style}; text {text, x, y, size}; copy_plan {plan: a sheet of the situatieschema, symbols}; update {id, and what changes}; move {ids, dx, dy}, for devices and busbars {ids, rows, modules_right}; delete {ids}; turn {ids or everything, rotation: 90 | 180 | 270}; lengths {shown}. A sheet is made with edit_pages. Look at the result with view_sheet.",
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
                        properties: {
                            op: {type: 'string', enum: ['symbol', 'board', 'device', 'busbar', 'wire', 'frame', 'text', 'copy_plan', 'update', 'move', 'delete', 'turn', 'lengths']},
                            ref: {type: 'string', maxLength: 40},
                            id: ID,
                            ids: {type: 'array', minItems: 1, items: ID},
                            type: {type: 'string'},
                            x: MM,
                            y: MM,
                            rotation: {type: 'integer'},
                            size: {type: 'number', minimum: 2, maximum: 150},
                            mark: {type: 'string', maxLength: 20},
                            name: {type: 'string', maxLength: 60},
                            rows: {type: 'integer', minimum: -BOARD_ROW_LIMITS[1], maximum: BOARD_ROW_LIMITS[1]},
                            modules: {type: 'integer', minimum: BOARD_MODULE_LIMITS[0], maximum: BOARD_MODULE_LIMITS[1]},
                            modules_right: {type: 'integer', minimum: -BOARD_MODULE_LIMITS[1], maximum: BOARD_MODULE_LIMITS[1]},
                            module_width: {type: 'number', minimum: MODULE_WIDTH_LIMITS[0], maximum: MODULE_WIDTH_LIMITS[1]},
                            board: ID,
                            poles: {type: 'string'},
                            row: {type: 'integer', minimum: 1},
                            module: {type: 'integer', minimum: 1},
                            spec: {type: 'string', maxLength: 40},
                            from: {type: 'integer', minimum: 1},
                            to: {type: 'integer', minimum: 1},
                            conductors: {type: 'string', enum: RAIL_TYPE_ORDER},
                            side: {type: 'string', enum: ['top', 'bottom']},
                            feed: {type: 'number', description: 'busbar: how many modules from its start the feed is'},
                            a: END,
                            b: END,
                            points: {type: 'array', maxItems: 50, items: {type: 'array', minItems: 2, maxItems: 2, items: MM}},
                            ...LINE,
                            width: {type: 'number', minimum: 0.25, maximum: 12, description: `wire or frame: ${WIRE_WIDTHS.join(', ')} mm; device: modules`},
                            right_angles: {type: 'boolean'},
                            x1: MM,
                            y1: MM,
                            x2: MM,
                            y2: MM,
                            text: {type: 'string', maxLength: 200},
                            plan: {type: 'string'},
                            symbols: {type: 'boolean'},
                            dx: MM,
                            dy: MM,
                            shown: {type: 'boolean'},
                        },
                        required: ['op'],
                        additionalProperties: false,
                    },
                },
            },
            required: ['project_id', 'steps'],
        },
        annotations: {...WRITE, destructiveHint: true},
        run({project_id: id, page, steps}, work) {
            for (const [number, step] of steps.entries()) if (step.width !== undefined && !(step.op === 'device' || step.op === 'update' ? step.width >= 1 || WIRE_WIDTHS.includes(step.width) : WIRE_WIDTHS.includes(step.width))) throw new Refused(`step ${number + 1} (${step.op}): width is one of ${WIRE_WIDTHS.join(', ')}`)
            const result = work.change(id, (document) => {
                // a project has a sheet as soon as somebody draws on it
                const pages = document.wire?.length ? document.wire : [emptyWiringPage(newId(), work.t('pages.wiringName', {number: 1}))],
                    index = document.wire?.length ? pageOf(document, 'wire', page) : 0,
                    base = {...pages[index], wires: pages[index].wires || [], boxes: pages[index].boxes || []},
                    changed = changePage(document, base, steps)
                return {document: {...document, wire: pages.map((entry, number) => (number === index ? changed.page : entry))}, ids: changed.ids, name: base.name}
            })
            return {version: result.version, page: result.name, ids: result.ids}
        },
    },
]
