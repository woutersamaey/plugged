// SPDX-License-Identifier: AGPL-3.0-only
// The shipped catalog of standard symbols (standard-symbols.json), validation of symbols, the one-symbol-per-line file format and the
// release rules (checked before downloading a catalog for the next release).
import {readFileSync} from 'node:fs'
import {Problem} from '../problems.js'
import {normalizeShape, shapeProblem} from './shapes.js'

/** Raising this replaces every unedited stored copy of a standard symbol at the next start. */
export const VERSION = 17
export const CATALOG_FILE = 'standard-symbols.json'
/** Category of an own symbol that has none (stored in Dutch, translated by the editor). */
export const DEFAULT_CATEGORY = 'Eigen'
/** Keys that are part of the URLs of the API. */
export const RESERVED_KEYS = ['template', 'restore', 'groups']
/** Hidden rows that hold the standard chosen with "make standard", and markers for deleted standard symbols. */
export const CHOSEN_STANDARD_PREFIX = 'std:'
export const DELETED_MARKER_PREFIX = 'del:'
export const MIN_SOCKETS = 1
export const MAX_SOCKETS = 20
export const MAX_NAME_LENGTH = 120
export const MAX_CATEGORY_LENGTH = 60
export const MAX_SHAPES = 500
export const MAX_PARENTS = 500
export const MAX_GROUPS = 200
export const MAX_PINS = 60
export const KEY_PATTERN = /^[A-Za-z0-9_.:-]{1,100}$/

/** The symbols that can hang in a circuit: the default for "may hang under" of a new symbol. */
export const ELEMENT_KEYS = [
    'kring', 'diff', 'domotica', 'subbord', 'schakelaar', 'schakelaar2', 'schakelaar3', 'verklikker', 'wissel', 'omschakelaar', 'kruis',
    'dimmer', 'drukknop', 'lichtpunt', 'stopcontact', 'stopcontact_alg', 'stopcontact_kid', 'stopcontact_pekid', 'stopcontact2',
    'stopcontact3', 'stopcontact4', 'trafo', 'modulaire', 'motor', 'bel', 'zoemer', 'sirene', 'klok', 'data', 'tv', 'vrij',
    'lichtcircuit', 'microgolf', 'zonnepanelen', 'omvormer', 'batterij', 'oven', 'kookplaat', 'wasmachine', 'droogkast', 'vaatwas',
    'koelkast', 'diepvries', 'airco', 'ventilatie', 'laadpaal', 'boiler', 'verwarming', 'thermostaat', 'rookmelder', 'aftakdoos',
    'wandlamp', 'tl', 'noodlicht', 'spot', 'led', 'wissel2', 'rolluik', 'beweging', 'teleruptor', 'dimmermodule', 'relais', 'minuterie',
]

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/** Hidden rows (chosen standards and deletion markers) never show up in the catalog. */
export const isHidden = (key) => typeof key === 'string' && (key.startsWith(CHOSEN_STANDARD_PREFIX) || key.startsWith(DELETED_MARKER_PREFIX))

export const isValidKey = (key) => typeof key === 'string' && KEY_PATTERN.test(key) && !RESERVED_KEYS.includes(key) && !isHidden(key)

export const normalizeSocket = (sock) => {
    if (!isObject(sock)) return null
    const clean = {}
    if ('pe' in sock && sock.pe !== undefined) clean.pe = sock.pe === true
    if ('kid' in sock && sock.kid !== undefined) clean.kid = sock.kid === true
    if ('h' in sock && sock.h !== undefined) clean.h = sock.h === true
    if (typeof sock.n === 'number' && Number.isFinite(sock.n)) clean.n = Math.trunc(sock.n)
    return Object.keys(clean).length ? clean : null
}

export const normalizePins = (pins) => (pins == null ? null : pins.map(([x, y]) => [Number(x), Number(y)]))

/** The `drawing` JSON stored in the database, in canonical order so two definitions compare cleanly. */
export const normalizeDrawing = (symbol, defaultParents = ELEMENT_KEYS) => ({
    parents: [...new Set(symbol.parents == null ? defaultParents : symbol.parents)],
    shapes: (symbol.shapes || []).map(normalizeShape),
    sock: normalizeSocket(symbol.sock),
    details: symbol.details === true,
    een: typeof symbol.een === 'boolean' ? symbol.een : null,
    wire: typeof symbol.wire === 'boolean' ? symbol.wire : null,
    pins: normalizePins(symbol.pins),
})

/** Same drawing and settings (name, category, placement, palettes, pins, parents, shapes, socket parameters)? Flags and version are ignored. */
export const sameDefinition = (a, b) =>
    a.name === b.name &&
    a.cat === b.cat &&
    a.place === b.place &&
    JSON.stringify(normalizeDrawing(a, [])) === JSON.stringify(normalizeDrawing(b, []))

/** Parses a catalog file (a JSON array of symbols; null answers []). */
export const readCatalog = (text) => {
    const parsed = JSON.parse(text)
    return Array.isArray(parsed) ? parsed : []
}

/** One symbol per line so diffs between releases stay readable in git. */
export const writeCatalog = (symbols) => {
    const lines = symbols.map((symbol) => {
        const entry = {
            k: symbol.k,
            name: symbol.name,
            cat: symbol.cat,
            parents: symbol.parents,
            place: symbol.place,
            shapes: symbol.shapes,
            ...(symbol.sock != null ? {sock: symbol.sock} : {}),
            ...(symbol.details === true ? {details: true} : {}),
            ...(symbol.een != null ? {een: symbol.een} : {}),
            ...(symbol.wire != null ? {wire: symbol.wire} : {}),
            ...(symbol.pins != null ? {pins: symbol.pins} : {}),
        }
        return '  ' + JSON.stringify(entry)
    })
    return '[\n' + lines.join(',\n') + (lines.length ? '\n' : '') + ']\n'
}

/** Catalog entries normalized as built-in standard symbols with the current catalog VERSION. */
export const asStandards = (symbols) =>
    symbols.map((symbol) => {
        const drawing = normalizeDrawing(symbol, [])
        return {
            k: symbol.k,
            name: typeof symbol.name === 'string' ? symbol.name.trim() : symbol.name,
            cat: typeof symbol.cat === 'string' ? symbol.cat.trim() : symbol.cat,
            parents: drawing.parents,
            place: symbol.place !== false,
            shapes: drawing.shapes,
            sock: drawing.sock,
            v: VERSION,
            builtin: true,
            modified: false,
            details: drawing.details,
            een: drawing.een,
            wire: drawing.wire,
            pins: drawing.pins,
            groups: null,
            editable: null,
            shareable: null,
            owner: null,
        }
    })

export const STANDARD_SYMBOLS = Object.freeze(asStandards(readCatalog(readFileSync(new URL('./' + CATALOG_FILE, import.meta.url), 'utf8'))))
const BY_KEY = new Map(STANDARD_SYMBOLS.map((symbol) => [symbol.k, symbol]))
const ORDER = new Map(STANDARD_SYMBOLS.map((symbol, index) => [symbol.k, index]))

export const findStandard = (key) => BY_KEY.get(key) || null
export const orderOfStandard = (key) => (ORDER.has(key) ? ORDER.get(key) : -1)

/** Refuses (400) a symbol that cannot be stored. */
export const validateSymbol = (key, symbol) => {
    if (!isObject(symbol)) throw new Problem(400, 'symbol.missing')
    if (!isValidKey(key)) throw new Problem(400, 'symbol.invalidKey', key)
    if (symbol.k != null && symbol.k !== key) throw new Problem(400, 'symbol.keyMismatch')
    const name = typeof symbol.name === 'string' ? symbol.name.trim() : ''
    if (!name) throw new Problem(400, 'symbol.nameRequired')
    if (name.length > MAX_NAME_LENGTH) throw new Problem(400, 'symbol.nameTooLong', MAX_NAME_LENGTH)
    if (symbol.cat != null) {
        if (typeof symbol.cat !== 'string') throw new Problem(400, 'symbol.categoryTooLong', MAX_CATEGORY_LENGTH)
        if (symbol.cat.trim().length > MAX_CATEGORY_LENGTH) throw new Problem(400, 'symbol.categoryTooLong', MAX_CATEGORY_LENGTH)
    }
    if (symbol.parents != null) {
        if (!Array.isArray(symbol.parents)) throw new Problem(400, 'symbol.invalidParent', String(symbol.parents))
        if (symbol.parents.length > MAX_PARENTS) throw new Problem(400, 'symbol.tooManyParents', MAX_PARENTS)
        for (const parent of symbol.parents)
            if (typeof parent !== 'string' || !KEY_PATTERN.test(parent)) throw new Problem(400, 'symbol.invalidParent', String(parent))
    }
    if (symbol.place != null && typeof symbol.place !== 'boolean') throw new Problem(400, 'request.invalidJson')
    if (!Array.isArray(symbol.shapes) || !symbol.shapes.length) throw new Problem(400, 'symbol.shapeRequired')
    if (symbol.shapes.length > MAX_SHAPES) throw new Problem(400, 'symbol.tooManyShapes', MAX_SHAPES)
    if (symbol.details != null && typeof symbol.details !== 'boolean') throw new Problem(400, 'request.invalidJson')
    if (symbol.een != null && typeof symbol.een !== 'boolean') throw new Problem(400, 'request.invalidJson')
    if (symbol.wire != null && typeof symbol.wire !== 'boolean') throw new Problem(400, 'request.invalidJson')
    if (symbol.pins != null) {
        if (!Array.isArray(symbol.pins)) throw new Problem(400, 'symbol.invalidPin')
        if (symbol.pins.length > MAX_PINS) throw new Problem(400, 'symbol.tooManyPins', MAX_PINS)
        for (const pin of symbol.pins) {
            if (!Array.isArray(pin) || pin.length !== 2) throw new Problem(400, 'symbol.invalidPin')
            for (const coordinate of pin)
                if (typeof coordinate !== 'number' || !Number.isFinite(coordinate) || coordinate < 0 || coordinate > 24)
                    throw new Problem(400, 'symbol.invalidPin')
        }
    }
    if (symbol.groups != null) {
        if (!Array.isArray(symbol.groups)) throw new Problem(400, 'symbol.groupNotAllowed')
        if (symbol.groups.length > MAX_GROUPS) throw new Problem(400, 'symbol.tooManyGroups', MAX_GROUPS)
        for (const group of symbol.groups)
            if (!isObject(group) || !Number.isInteger(group.id)) throw new Problem(400, 'symbol.groupNotAllowed')
    }
    for (const shape of symbol.shapes) {
        const problem = shapeProblem(shape)
        if (problem) throw new Problem(400, 'symbol.invalidShape', problem)
    }
    if (symbol.sock != null) {
        if (!isObject(symbol.sock)) throw new Problem(400, 'request.invalidJson')
        const count = symbol.sock.n
        if (count != null && !(typeof count === 'number' && Number.isInteger(count) && count >= MIN_SOCKETS && count <= MAX_SOCKETS))
            throw new Problem(400, 'symbol.socketCount', MIN_SOCKETS, MAX_SOCKETS)
    }
}

/** The eendraadschema chains symbols along y = 12: a symbol in a circuit touches that line. A path is assumed to. */
export const touchesLine = (shape) => {
    const number = (field) => (typeof shape?.[field] === 'number' ? shape[field] : NaN)
    let low = 1000,
        high = 1000
    switch (shape?.t) {
        case 'line':
            low = Math.min(number('y1'), number('y2'))
            high = Math.max(number('y1'), number('y2'))
            break
        case 'circle':
        case 'arc':
            low = number('cy') - number('r')
            high = number('cy') + number('r')
            break
        case 'rect':
            low = Math.min(number('y'), number('y') + number('h'))
            high = Math.max(number('y'), number('y') + number('h'))
            break
        case 'path':
            low = 0
            high = 24
            break
    }
    return low <= 12 && high >= 12
}

/** Release checks on a standard catalog: [{key, rule, details}]. */
export const catalogProblems = (catalog) => {
    const problems = [],
        keys = new Set()
    for (const symbol of catalog) {
        if (keys.has(symbol.k)) problems.push({key: symbol.k, rule: 'duplicateKey', details: {}})
        else keys.add(symbol.k)
        if (!isValidKey(symbol.k)) problems.push({key: symbol.k, rule: 'invalidKey', details: {}})
    }
    for (const symbol of catalog) {
        const key = symbol.k,
            shapes = symbol.shapes || []
        if (typeof symbol.name !== 'string' || !symbol.name.trim()) problems.push({key, rule: 'noName', details: {}})
        if (!shapes.length) problems.push({key, rule: 'noShapes', details: {}})
        for (const shape of shapes) {
            const problem = shapeProblem(shape)
            if (problem) problems.push({key, rule: 'invalidShape', details: {problem: problem.key + ' ' + JSON.stringify(problem.values)}})
        }
        for (const parent of symbol.parents || [])
            if (!keys.has(parent)) problems.push({key, rule: 'unknownParent', details: {parent}})
        if (symbol.parents?.includes('kring') && !shapes.some(touchesLine)) problems.push({key, rule: 'notOnLine', details: {}})
        if (symbol.sock != null) {
            const arches = shapes.filter((shape) => shape?.t === 'arc').length,
                sockets = typeof symbol.sock.n === 'number' ? Math.trunc(symbol.sock.n) : 1
            if (arches !== sockets) problems.push({key, rule: 'socketCount', details: {arches, sockets}})
        }
        if (!problems.some((problem) => problem.key === key)) {
            try {
                validateSymbol(key, symbol)
            } catch (error) {
                problems.push({key, rule: 'invalid', details: {problem: error.message}})
            }
        }
    }
    for (const key of ELEMENT_KEYS) if (!keys.has(key)) problems.push({key, rule: 'missingElement', details: {}})
    return problems
}
