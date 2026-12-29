// SPDX-License-Identifier: AGPL-3.0-only
// The tools for the eendraadschema: reading it as a compact tree, and changing it with the rules of the editor (what may hang under what, a free
// letter for a new circuit, the text of a circuit after its properties).
import {circuitInfo, defaultProperties, defaultTree} from '../../../../frontend/src/model/boardLayout.js'
import {withoutFeeds} from '../../../../frontend/src/model/boardFeeds.js'
import {circuitProperties} from '../../../../frontend/src/model/cables.js'
import {feedChoices} from '../../../../frontend/src/model/boardFeeds.js'
import {moveBehind} from '../../../../frontend/src/model/differentials.js'
import {differentialNote, differentialProperties, differentialText} from '../../../../frontend/src/model/differentialValues.js'
import {generateOneWire, planOneWire} from '../../../../frontend/src/model/generateOneWire.js'
import {addSibling, addSiblingBefore, canHangUnder, insertAt, parentOf} from '../../../../frontend/src/model/insertion.js'
import {applyLetters, boardLabels, labelsCsv, proposeLetters} from '../../../../frontend/src/model/letters.js'
import {circuitMarks} from '../../../../frontend/src/model/project.js'
import {findNode, flatten, newId, removeNode, replaceNode, rotateNode, updateNode, withNewIds} from '../../../../frontend/src/model/tree.js'
import {allTypes, symbolName, typeOf} from '../../../../frontend/src/symbols/symbolLibrary.js'
import {Refused} from '../work.js'
import {filled, PROJECT, READ, text, WRITE} from './circuits.js'

const DISTRIBUTION = new Set(['aansluiting', 'teller', 'hoofdschakelaar', 'bord', 'diff', 'kring', 'subbord'])
const pageOf = (document, list, wanted) => {
    const pages = document[list] || []
    if (wanted == null) {
        if (pages.length === 1) return 0
        throw new Refused(`page: which one? ${pages.map((page) => page.name).join(', ')}`)
    }
    const index = pages.findIndex((page) => page.id === wanted || text(page.name).toLowerCase() === text(wanted).toLowerCase())
    if (index < 0) throw new Refused(`no page "${wanted}". There is: ${pages.map((page) => page.name).join(', ')}`)
    return index
}
const compact = (document, marks) => {
    const view = (node) => filled({id: node.id, type: node.type, label: node.label, mark: marks.get(node.id), specs: node.info, properties: node.p && Object.keys(node.p).length ? filled(node.p) : undefined, rotation: node.r || undefined, children: node.children.map(view)})
    return view
}
const TEXTS = new Set(['tekst', 'kabel', 'kortsl', 'curve', 'plaatsing', 'diffType'])
const properties = (node, patch) => {
    const known = node.type === 'kring' ? circuitProperties(node) : node.type === 'diff' ? differentialProperties(node) : node.p || {},
        // a text that looks like a number stays a text (a cable '5', a name '12')
        given = Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, typeof value === 'number' && (TEXTS.has(key) || typeof known[key] === 'string') ? String(value) : value])),
        p = Object.fromEntries(Object.entries({...known, ...given}).filter(([, value]) => value !== null))
    return {...node, p, ...(node.type === 'kring' ? {info: circuitInfo(p)} : node.type === 'diff' ? {info: differentialText(p, differentialNote(node))} : {})}
}
const ID = {type: 'string', description: 'The id of an element (get_schema, get_circuit)'}

/** One change of the tree of a page; answers the new tree, and the id of what it is about. */
const changeTree = (document, tree, step) => {
    const type = (key) => {
            const symbol = allTypes(document).find((entry) => entry.k === key)
            if (!symbol || symbol.een === false) throw new Refused(`no element "${key}" (list_symbols, where: one_wire)`)
            return symbol
        },
        element = (id, what = 'id') => {
            const node = id && findNode(tree, id)
            if (!node) throw new Refused(`${what}: no element ${id} on this page`)
            return node
        },
        mustFit = (symbol, parent) => {
            if (parent ? !canHangUnder(symbol, parent.type) : (symbol.parents || []).length) throw new Refused(`${symbolName(symbol)} cannot hang ${parent ? 'under ' + symbolName(typeOf(document, parent.type)) : 'at the top'}: only under ${(symbol.parents || []).map((key) => key).join(', ')}`)
        },
        // {under}, {after} or {before} (next to), {above} (between it and what it hangs under)
        place = (node, symbol, {under, after, before, above}) => {
            const given = [under, after, before, above].filter(Boolean)
            if (given.length !== 1) throw new Refused('say where it goes with exactly one of under, after, before or above')
            if (under) return mustFit(symbol, element(under, 'under')), insertAt(tree, under, 'after', node)
            const next = element(given[0], 'after/before/above'),
                parent = parentOf(tree, next.id)
            mustFit(symbol, parent)
            if (above) {
                if (!canHangUnder(typeOf(document, next.type), node.type)) throw new Refused(`${symbolName(typeOf(document, next.type))} cannot hang under ${symbolName(symbol)}`)
                return insertAt(tree, next.id, 'before', node)
            }
            return after ? addSibling(tree, next.id, node) : addSiblingBefore(tree, next.id, node)
        }
    switch (step.op) {
        case 'add': {
            const symbol = type(step.type),
                start = {...defaultProperties(symbol.k)},
                node = {id: newId(), type: symbol.k, label: step.label ?? '', info: step.specs || '', children: []}
            // (a circuit gets no letter, rating or cable that nobody said: they would look as if they were known)
            const base = symbol.k === 'kring' ? {...start, amp: '', kabel: ''} : start
            const made = Object.keys(base).length || step.properties ? properties({...node, p: base}, step.properties || {}) : node
            return {tree: place(made, symbol, step), id: node.id}
        }
        case 'update': {
            const node = element(step.id)
            if (step.type && step.type !== node.type) {
                const symbol = type(step.type)
                mustFit(symbol, parentOf(tree, node.id))
                const wrong = node.children.find((child) => !canHangUnder(typeOf(document, child.type), symbol.k))
                if (wrong) throw new Refused(`${symbolName(typeOf(document, wrong.type))} hangs behind it and cannot hang under ${symbolName(symbol)}`)
            }
            return {
                id: node.id,
                tree: updateNode(tree, node.id, (current) => {
                    const next = {...current, ...(step.type ? {type: step.type} : {}), ...(step.label !== undefined ? {label: step.label} : {}), ...(step.specs !== undefined && !['kring', 'diff'].includes(current.type) ? {info: step.specs} : {})}
                    return step.properties ? properties(next, step.properties) : next
                }),
            }
        }
        case 'move': {
            const node = element(step.id)
            if (step.behind_differential !== undefined) {
                const target = step.behind_differential
                if (node.type !== 'kring') throw new Refused('only a circuit goes behind a differential')
                const moved = moveBehind(tree, node.id, target === 'none' ? null : target)
                if (moved === tree && target !== 'new' && target !== 'none' && !findNode(tree, target)) throw new Refused(`no differential ${target} on this board`)
                return {tree: moved, id: node.id}
            }
            const target = step.under || step.after || step.before || step.above
            if (target && findNode([node], target)) throw new Refused('an element cannot move into itself')
            const without = removeNode(tree, node.id)
            // (the place is looked up in the tree without it: the ids stay the same)
            return {tree: changeTree.place(document, without, node, step), id: node.id}
        }
        case 'delete': {
            const node = element(step.id)
            if (node.children.length && !step.with_children) throw new Refused(`${node.children.length} element(s) hang behind ${node.label || node.type}: say with_children: true to delete them too, or move them first`)
            return {tree: removeNode(tree, node.id), id: node.id}
        }
        case 'duplicate': {
            const node = element(step.id),
                [copy] = withoutFeeds(withNewIds([node])),
                named = copy.type === 'kring' ? {...copy, label: ''} : copy
            return {tree: replaceNode(tree, node.id, (existing) => [existing, named]), id: copy.id}
        }
        case 'rotate':
            if (DISTRIBUTION.has(element(step.id).type)) throw new Refused('a part of the board is not turned')
            return {tree: rotateNode(tree, step.id, step.degrees || 90), id: step.id}
        default:
            throw new Refused('op: add, update, move, delete, duplicate or rotate')
    }
}
changeTree.place = (document, tree, node, step) => {
    const symbol = typeOf(document, node.type),
        given = ['under', 'after', 'before', 'above'].filter((key) => step[key])
    if (given.length !== 1) throw new Refused('say where it goes with exactly one of under, after, before or above')
    const target = findNode(tree, step[given[0]])
    if (!target) throw new Refused(`no element ${step[given[0]]} on this page`)
    const parent = given[0] === 'under' ? target : parentOf(tree, target.id)
    if (parent ? !canHangUnder(symbol, parent.type) : (symbol.parents || []).length) throw new Refused(`${symbolName(symbol)} cannot hang ${parent ? 'under ' + symbolName(typeOf(document, parent.type)) : 'at the top'}`)
    if (given[0] === 'above') throw new Refused('above is only for a new element')
    return given[0] === 'under' ? insertAt(tree, target.id, 'after', node) : given[0] === 'after' ? addSibling(tree, target.id, node) : addSiblingBefore(tree, target.id, node)
}

export const schemaTools = [
    {
        name: 'get_schema',
        title: 'Read the eendraadschema',
        description: 'The eendraadschema as a tree of elements: id, type, label, mark (B4), specs and properties, with what hangs behind each. One page (a board) at a time, or only what hangs under one element. Without a page: the names of the pages.',
        input: {properties: {...PROJECT, page: {type: 'string', description: 'The name or id of a page'}, element: ID}, required: ['project_id']},
        annotations: READ,
        run({project_id: id, page, element}, work) {
            const {document, version} = work.project(id),
                view = compact(document, circuitMarks(document))
            if (element) {
                const at = document.een.find((candidate) => findNode(candidate.tree, element))
                if (!at) throw new Refused(`no element ${element}`)
                return {version, page: at.name, elements: [view(findNode(at.tree, element))]}
            }
            if (page == null && document.een.length > 1) return {version, pages: document.een.map((entry) => ({id: entry.id, name: entry.name, circuits: flatten(entry.tree).filter((node) => node.type === 'kring').length}))}
            const found = document.een[pageOf(document, 'een', page)]
            return {version, page: found.name, page_id: found.id, elements: found.tree.map(view)}
        },
    },
    {
        name: 'edit_schema',
        title: 'Change the eendraadschema',
        description:
            "Changes elements of the eendraadschema, one or many in one go (all or none). op: add {type, under|after|before|above, label, specs, properties}; update {id, label, type, specs, properties}; move {id, under|after|before} or {id, behind_differential: id|'new'|'none'} for a circuit; delete {id, with_children}; duplicate {id}; rotate {id, degrees}. `under` = behind it, `after`/`before` = next to it, `above` = between it and what it hangs under. ref: a name for a new element that later steps can use as an id. The label of a circuit is its letter: leave it out unless the user gave one (circuit_letters does that at the end). Properties of a circuit: tekst (name), amp, curve, polen, kabel, plaatsing, inbuis, lengte (m), bescherming (automatisch, differentieel, differentieelautomaat, zekering, geen), delta, diffType; of a socket: aantal (how many in one frame), h (waterproof), samen (counts together with its socket); of an aansluiting: voeding (the id of the sub board of another page it is). null takes a property out. For what a test brought to light use record_test, move_point and add_point.",
        input: {
            properties: {
                ...PROJECT,
                page: {type: 'string', description: 'The page (board); not needed when an id says it'},
                steps: {
                    type: 'array',
                    minItems: 1,
                    maxItems: 200,
                    items: {
                        type: 'object',
                        properties: {op: {type: 'string', enum: ['add', 'update', 'move', 'delete', 'duplicate', 'rotate']}, ref: {type: 'string'}, id: ID, type: {type: 'string', description: 'A key of list_symbols (where: one_wire)'}, label: {type: 'string', maxLength: 200}, specs: {type: 'string', maxLength: 200}, properties: {type: 'object'}, under: ID, after: ID, before: ID, above: ID, behind_differential: {type: 'string'}, with_children: {type: 'boolean'}, degrees: {type: 'integer'}},
                        required: ['op'],
                        additionalProperties: false,
                    },
                },
            },
            required: ['project_id', 'steps'],
        },
        annotations: {...WRITE, destructiveHint: true},
        run({project_id: id, page, steps}, work) {
            const result = work.change(id, (document) => {
                const refs = new Map(),
                    ids = []
                let current = document
                steps.forEach((given, index) => {
                    const step = Object.fromEntries(Object.entries(given).map(([key, value]) => [key, ['id', 'under', 'after', 'before', 'above', 'behind_differential'].includes(key) && refs.has(value) ? refs.get(value) : value]))
                    const wanted = [step.id, step.under, step.after, step.before, step.above].filter(Boolean),
                        at = wanted.length ? current.een.findIndex((entry) => wanted.some((candidate) => findNode(entry.tree, candidate))) : pageOf(current, 'een', page)
                    if (at < 0) throw new Refused(`step ${index + 1}: no element ${wanted.join(', ')}`)
                    try {
                        // from one page to another: a circuit that hangs on another board
                        const target = step.op === 'move' && [step.under, step.after, step.before].filter(Boolean)[0],
                            to = target ? current.een.findIndex((entry) => findNode(entry.tree, target)) : at,
                            from = step.op === 'move' ? current.een.findIndex((entry) => findNode(entry.tree, step.id)) : at
                        if (step.op === 'move' && target && to !== from && to >= 0 && from >= 0) {
                            const node = findNode(current.een[from].tree, step.id),
                                placed = changeTree.place(current, current.een[to].tree, node, step)
                            current = {...current, een: current.een.map((entry, number) => (number === from ? {...entry, tree: removeNode(entry.tree, step.id)} : number === to ? {...entry, tree: placed} : entry))}
                            return void ids.push(step.id)
                        }
                        const {tree, id: about} = changeTree(current, current.een[at].tree, step)
                        current = {...current, een: current.een.map((entry, number) => (number === at ? {...entry, tree} : entry))}
                        if (given.ref) refs.set(given.ref, about)
                        ids.push(about)
                    } catch (error) {
                        throw error instanceof Refused ? new Refused(`step ${index + 1} (${step.op}): ${error.message}. Nothing was changed.`) : error
                    }
                })
                return {document: current, ids}
            })
            const known = new Set(result.before.issues.map((issue) => issue.id))
            return {version: result.version, ids: result.ids, new_remarks: result.after.issues.filter((issue) => !known.has(issue.id) && issue.level !== 'info').slice(0, 30).map((issue) => issue.level + ': ' + issue.msg)}
        },
    },
    {
        name: 'board_feeds',
        title: 'Which board feeds which',
        description: 'A board on a page of its own is fed by a sub board of another page. Shows for each page which sub board it is, and which ones it can be. Set it with edit_schema on the aansluiting of the page (properties: {voeding: <id>}): Controleer then counts the differentials in front of it.',
        input: {properties: {...PROJECT}, required: ['project_id']},
        annotations: READ,
        run({project_id: id}, work) {
            const {document, version} = work.project(id)
            return {version, pages: document.een.flatMap((page) => page.tree.filter((top) => top.type === 'aansluiting').map((top) => filled({page: page.name, connection: top.id, fed_by: top.p?.voeding, can_be: feedChoices(document, top).map((choice) => ({id: choice.id ?? choice.board?.id, name: choice.name ?? choice.board?.label, page: choice.page ?? choice.pageName}))})))}
        },
    },
    {
        name: 'make_one_wire',
        title: 'Make the eendraadschema from the plan',
        description: 'Makes circuits and points in the eendraadschema of the loose symbols on the plans, by their marks (B4 = point 4 of circuit B; the same mark = one point). preview: only what it would make. board: the id of the board the new circuits come under. choices: per circuit letter {amp, kabel, sensitive (behind 30 mA)}; leave them out for what is usual.',
        input: {properties: {...PROJECT, preview: {type: 'boolean', default: false}, board: ID, choices: {type: 'object', additionalProperties: {type: 'object', properties: {amp: {type: 'integer'}, kabel: {type: 'string'}, sensitive: {type: 'boolean'}}, additionalProperties: false}}}, required: ['project_id']},
        annotations: WRITE,
        run({project_id: id, preview, board, choices = {}}, work) {
            const view = (plan) => ({circuits: plan.circuits.map((circuit) => filled({letter: circuit.letter, existing: !!circuit.existing, amp: circuit.amp, cable: circuit.kabel, points: circuit.points?.length ?? circuit.count, rooms: circuit.rooms})), left_out: plan.skipped?.length || 0})
            if (preview) {
                const {document, version} = work.project(id)
                return {version, ...view(planOneWire(document, typeOf, choices))}
            }
            const result = work.change(id, (document) => {
                const {project, plan} = generateOneWire(document, typeOf, choices, board ? {boardId: board} : {}),
                    {pending: _pending, ...rest} = project
                return {document: rest, plan}
            })
            return {version: result.version, ...view(result.plan)}
        },
    },
    {
        name: 'circuit_letters',
        title: 'Letters for the circuits, and labels for the boards',
        description: 'propose: a letter for every circuit that has none, in the order of the boards; letters that are there stay. apply: writes that proposal in the project. Only apply when the user asks for it: he does this at the very end, when no circuits are added any more. labels: the list for stickers in the boards (letter, name, breaker, rooms), also as CSV.',
        input: {properties: {...PROJECT, action: {type: 'string', enum: ['propose', 'apply', 'labels']}}, required: ['project_id', 'action']},
        annotations: WRITE,
        run({project_id: id, action}, work) {
            if (action === 'labels') {
                const {document, version} = work.project(id),
                    boards = boardLabels(document),
                    headers = ['board', 'letter', 'name', 'amps', 'room'].map((key) => work.t('inspection.labels.columns.' + key))
                return {version, boards: boards.map((board) => ({board: board.kast, labels: board.labels.map(({nodeId: _id, ...label}) => label)})), csv: labelsCsv(boards, headers)}
            }
            const view = (proposal) => ({assign: proposal.entries.filter((entry) => entry.action === 'assign').map((entry) => ({circuit: entry.nodeId, letter: entry.proposed, name: entry.name})), kept: proposal.keptCount, duplicates: proposal.duplicates.map((entry) => entry.letter)})
            if (action === 'propose') {
                const {document, version} = work.project(id)
                return {version, ...view(proposeLetters(document))}
            }
            const result = work.change(id, (document) => {
                const proposal = proposeLetters(document)
                return {document: applyLetters(document, proposal), proposal}
            })
            return {version: result.version, applied: result.proposal.assignedCount, ...view(result.proposal)}
        },
    },
]
export {ID, pageOf}
